import "@babylonjs/core/Engines/Extensions/engine.rawTexture";
import "@babylonjs/core/Lights/Shadows/shadowGeneratorSceneComponent";
import "@babylonjs/core/Meshes/instancedMesh";
import "@babylonjs/core/Meshes/thinInstanceMesh";
import "@babylonjs/core/PostProcesses/RenderPipeline/postProcessRenderPipelineManagerSceneComponent";
import "@babylonjs/core/Rendering/prePassRendererSceneComponent";
import { Constants } from "@babylonjs/core/Engines/constants";
import { DirectionalLight } from "@babylonjs/core/Lights/directionalLight";
import { HemisphericLight } from "@babylonjs/core/Lights/hemisphericLight";
import { PointLight } from "@babylonjs/core/Lights/pointLight";
import { ShadowGenerator } from "@babylonjs/core/Lights/Shadows/shadowGenerator";
import { FresnelParameters } from "@babylonjs/core/Materials/fresnelParameters";
import { ImageProcessingConfiguration } from "@babylonjs/core/Materials/imageProcessingConfiguration";
import { Material } from "@babylonjs/core/Materials/material";
import type { MaterialDefines } from "@babylonjs/core/Materials/materialDefines";
import { MaterialPluginBase } from "@babylonjs/core/Materials/materialPluginBase";
import { PBRMaterial } from "@babylonjs/core/Materials/PBR/pbrMaterial";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import type { BaseTexture } from "@babylonjs/core/Materials/Textures/baseTexture";
import { RawCubeTexture } from "@babylonjs/core/Materials/Textures/rawCubeTexture";
import { RawTexture } from "@babylonjs/core/Materials/Textures/rawTexture";
import { Texture } from "@babylonjs/core/Materials/Textures/texture";
import type { UniformBuffer } from "@babylonjs/core/Materials/uniformBuffer";
import { Color3, Color4 } from "@babylonjs/core/Maths/math.color";
import { Matrix, Quaternion, Vector3 } from "@babylonjs/core/Maths/math.vector";
import type { AbstractMesh } from "@babylonjs/core/Meshes/abstractMesh";
import { CreateBox } from "@babylonjs/core/Meshes/Builders/boxBuilder";
import { CreateCylinder } from "@babylonjs/core/Meshes/Builders/cylinderBuilder";
import { CreateGround } from "@babylonjs/core/Meshes/Builders/groundBuilder";
import { CreateIcoSphere } from "@babylonjs/core/Meshes/Builders/icoSphereBuilder";
import { CreatePlane } from "@babylonjs/core/Meshes/Builders/planeBuilder";
import { CreateSphere } from "@babylonjs/core/Meshes/Builders/sphereBuilder";
import { CreateTorus } from "@babylonjs/core/Meshes/Builders/torusBuilder";
import type { InstancedMesh } from "@babylonjs/core/Meshes/instancedMesh";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { VertexData } from "@babylonjs/core/Meshes/mesh.vertexData";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import { CubeMapToSphericalPolynomialTools } from "@babylonjs/core/Misc/HighDynamicRange/cubemapToSphericalPolynomial";
import { DefaultRenderingPipeline } from "@babylonjs/core/PostProcesses/RenderPipeline/Pipelines/defaultRenderingPipeline";
import { SSAO2RenderingPipeline } from "@babylonjs/core/PostProcesses/RenderPipeline/Pipelines/ssao2RenderingPipeline";
import { Scene } from "@babylonjs/core/scene";
import type { FloatArray, IndicesArray } from "@babylonjs/core/types";
import type { ModelInstance } from "../../shared/modelAssets.ts";
import {
  BEACH_SAND_ALBEDO_ASSET,
  BEACH_SAND_NORMAL_ASSET,
  COASTAL_CLIFF_ALBEDO_ASSET,
  COASTAL_CLIFF_NORMAL_ASSET,
  FOLIAGE_GRASS_CARD_ASSET,
  MEADOW_GRASS_ALBEDO_ASSET,
  MEADOW_GRASS_NORMAL_ASSET,
  SKY_DAY_DOME_ASSET,
  SKY_DUSK_DOME_ASSET,
  SKY_NIGHT_DOME_ASSET,
  VFX_CAMPFIRE_FLAME_ASSET,
  VFX_SKY_BEAM_ASSET,
} from "./assets/assets.generated.ts";
import {
  DAY_MINUTES,
  ISLAND_HALF_SIZE,
  OBELISK_PLATEAU_Y,
  OBELISK_POS,
  PLAYER_EYE_HEIGHT,
  PLAYER_SPAWN,
  SNAP_GRID_SIZE,
  SUPPLY_BEACON_COLORS,
  WATER_Y,
} from "./constants.ts";
import type { PrimalModelCatalog } from "./modelCatalog.ts";
import { computeModularSnapPose, isModularStructureKind } from "./survivalSystems.ts";
import type {
  PrimalModelId,
  PrimalSnapshot,
  ArtifactCaveSnapshot,
  BeaconTier,
  FieldJournalSnapshot,
  ResourceNodeKind,
  ResourceNodeSnapshot,
  StructureKind,
  StructureSnapshot,
  StructureTier,
  SupplyBeaconSnapshot,
  WeatherKind,
} from "./types.ts";
import {
  ARTIFACT_CAVE_SPEC,
  DISTANT_OBELISKS,
  sampleBiome,
  sampleCoastRadius,
  sampleRiverCenterZ,
  sampleTerrainHeight,
} from "./worldData.ts";

interface LightingKeyframe {
  readonly minute: number;
  readonly skyZenith: Color3;
  readonly skyHorizon: Color3;
  readonly fog: Color3;
  readonly fogStart: number;
  readonly fogEnd: number;
  readonly hemiDiffuse: Color3;
  readonly hemiGround: Color3;
  readonly hemiIntensity: number;
  readonly sunDir: Vector3;
  readonly sunColor: Color3;
  readonly sunIntensity: number;
  readonly envIntensity: number;
  readonly waterTint: Color3;
  readonly sunVisible: number;
  readonly moonVisible: number;
}

const LIGHTING_KEYFRAMES: readonly LightingKeyframe[] = [
  {
    // 00:00 Midnight — dramatic deep indigo-black nocturnal sky so bloomed campfire, torch & beacons carve golden pools
    minute: 0,
    skyZenith: Color3.FromHexString("#040914"),
    skyHorizon: Color3.FromHexString("#081426"),
    fog: Color3.FromHexString("#050a14"),
    fogStart: 40,
    fogEnd: 185,
    hemiDiffuse: Color3.FromHexString("#3a5a8e"),
    hemiGround: Color3.FromHexString("#080e18"),
    hemiIntensity: 0.2,
    sunDir: new Vector3(0.32, -0.78, -0.54).normalize(),
    sunColor: Color3.FromHexString("#8fb0e6"),
    sunIntensity: 0.6,
    envIntensity: 0.26,
    waterTint: Color3.FromHexString("#0b1c2c"),
    sunVisible: 0,
    moonVisible: 1,
  },
  {
    // 05:30 Pre-Dawn — golden-apricot tropical sunrise horizon melting into steel-indigo zenith
    minute: 330,
    skyZenith: Color3.FromHexString("#1e3463"),
    skyHorizon: Color3.FromHexString("#e8aa6e"),
    fog: Color3.FromHexString("#d3a482"),
    fogStart: 56,
    fogEnd: 260,
    hemiDiffuse: Color3.FromHexString("#c8b4b4"),
    hemiGround: new Color3(0.32, 0.26, 0.22),
    hemiIntensity: 0.42,
    sunDir: new Vector3(-0.82, -0.28, -0.5).normalize(),
    sunColor: Color3.FromHexString("#ffc894"),
    sunIntensity: 2.4,
    envIntensity: 0.68,
    waterTint: Color3.FromHexString("#244c62"),
    sunVisible: 0.55,
    moonVisible: 0.35,
  },
  {
    // 08:30 Tropical Morning — crisp azure zenith, warm-azure coastal aerial perspective & bright sunlit sand bounce
    minute: 510,
    skyZenith: Color3.FromHexString("#1e62c8"),
    skyHorizon: Color3.FromHexString("#c2e2f8"),
    fog: Color3.FromHexString("#c4e0f2"),
    fogStart: 74,
    fogEnd: 330,
    hemiDiffuse: Color3.FromHexString("#d4ecff"),
    hemiGround: new Color3(0.47, 0.42, 0.3),
    hemiIntensity: 0.48,
    sunDir: new Vector3(-0.54, -0.72, -0.44).normalize(),
    sunColor: Color3.FromHexString("#fff4d8"),
    sunIntensity: 3.35,
    envIntensity: 0.82,
    waterTint: Color3.FromHexString("#145272"),
    sunVisible: 1,
    moonVisible: 0,
  },
  {
    // 13:00 High Noon — vivid tropical midday sunlight with warm golden sand bounce & crisp aerial perspective
    minute: 780,
    skyZenith: Color3.FromHexString("#1a5ec6"),
    skyHorizon: Color3.FromHexString("#c4e4fa"),
    fog: Color3.FromHexString("#c6e2f4"),
    fogStart: 78,
    fogEnd: 340,
    hemiDiffuse: Color3.FromHexString("#dcf0ff"),
    hemiGround: new Color3(0.49, 0.44, 0.31),
    hemiIntensity: 0.52,
    sunDir: new Vector3(-0.32, -0.86, -0.38).normalize(),
    sunColor: Color3.FromHexString("#fff5dc"),
    sunIntensity: 3.45,
    envIntensity: 0.86,
    waterTint: Color3.FromHexString("#185a7c"),
    sunVisible: 1,
    moonVisible: 0,
  },
  {
    // 18:15 Sunset Dusk — deep steel-indigo zenith melting into rich golden-orange rim sunlight
    minute: 1095,
    skyZenith: Color3.FromHexString("#1d3566"),
    skyHorizon: Color3.FromHexString("#dda46c"),
    fog: Color3.FromHexString("#d3a07a"),
    fogStart: 60,
    fogEnd: 270,
    hemiDiffuse: Color3.FromHexString("#c4b0b4"),
    hemiGround: new Color3(0.34, 0.25, 0.2),
    hemiIntensity: 0.46,
    sunDir: new Vector3(0.84, -0.28, -0.47).normalize(),
    sunColor: Color3.FromHexString("#ffbd84"),
    sunIntensity: 3.1,
    envIntensity: 0.8,
    waterTint: Color3.FromHexString("#204158"),
    sunVisible: 0.75,
    moonVisible: 0.25,
  },
  {
    // 20:30 Nightfall — dramatic deep indigo-black night settles over the coast
    minute: 1230,
    skyZenith: Color3.FromHexString("#050a14"),
    skyHorizon: Color3.FromHexString("#0a1628"),
    fog: Color3.FromHexString("#050a14"),
    fogStart: 40,
    fogEnd: 185,
    hemiDiffuse: Color3.FromHexString("#3a5a8e"),
    hemiGround: Color3.FromHexString("#09101c"),
    hemiIntensity: 0.2,
    sunDir: new Vector3(0.35, -0.76, -0.54).normalize(),
    sunColor: Color3.FromHexString("#8fb0e6"),
    sunIntensity: 0.6,
    envIntensity: 0.26,
    waterTint: Color3.FromHexString("#0c1e30"),
    sunVisible: 0,
    moonVisible: 1,
  },
];

// Scratch objects for zero per-frame allocations inside sync()
const SCRATCH_ZENITH = new Color3();
const SCRATCH_HORIZON = new Color3();
const SCRATCH_FOG = new Color3();
const SCRATCH_HAZE = new Color3();
const SCRATCH_HEMI_DIFF = new Color3();
const SCRATCH_HEMI_GND = new Color3();
const SCRATCH_SUN_COL = new Color3();
const SCRATCH_SKY_TINT = new Color3();
const SCRATCH_WATER = new Color3();
const SCRATCH_GLITTER = new Color3();
const SCRATCH_UW_FOG = new Color3();
const SCRATCH_FLASH_ZENITH = new Color3();
const SCRATCH_FLASH_HORIZON = new Color3();
const SCRATCH_SUN_DIR = new Vector3();
const SCRATCH_SCALE = new Vector3();
const SCRATCH_POS = new Vector3();
const SCRATCH_QUAT = new Quaternion();
const SCRATCH_MATRIX = new Matrix();
const SCRATCH_NODE_MATRIX = new Matrix();
const SCRATCH_TEMP_MATRIX = new Matrix();

const COLOR_BLACK = new Color3(0, 0, 0);
const COLOR_WHITE = new Color3(1, 1, 1);
const COLOR_LOW_SPEC = new Color3(0.07, 0.07, 0.07);
const COLOR_TERRAIN_DRY = new Color3(1, 1, 1);
const COLOR_TERRAIN_WET = Color3.FromHexString("#c2ccd2").toLinearSpace();
const COLOR_CAMPFIRE_LIGHT = Color3.FromHexString("#ff8b2c");
const COLOR_CAMPFIRE_SPEC = Color3.FromHexString("#ffb868");
const COLOR_TORCH_LIGHT = Color3.FromHexString("#ff9030");
const COLOR_TORCH_SPEC = Color3.FromHexString("#ffc072");
const COLOR_GHOST_VALID = Color3.FromHexString("#3be87a");
const COLOR_GHOST_SNAPPED = Color3.FromHexString("#22f2c8");
const COLOR_GHOST_INVALID = Color3.FromHexString("#ff4b4b");
const COLOR_RAIN_SKY = Color3.FromHexString("#2a3b4c");
const COLOR_RAIN_HORIZON = Color3.FromHexString("#4e6272");
const COLOR_RAIN_SUN = Color3.FromHexString("#b5c7d6");
const COLOR_SKY_RAIN_TINT = Color3.FromHexString("#7b8fa3");
const COLOR_SKY_FOG_DAY_TINT = Color3.FromHexString("#b6cad9");
const COLOR_SKY_FOG_NIGHT_TINT = Color3.FromHexString("#3d5168");
const COLOR_LIGHTNING_FLASH = Color3.FromHexString("#cfe8ff");
const COLOR_FOG_MIST = Color3.FromHexString("#7b96a6");
const COLOR_FOG_NIGHT = Color3.FromHexString("#1e3145");
const COLOR_UNDERWATER_SHALLOW = Color3.FromHexString("#1f7a90");
const COLOR_UNDERWATER_DEEP = Color3.FromHexString("#0f4d66");
const COLOR_UNDERWATER_LIGHT = Color3.FromHexString("#a8e6ea");
const COLOR_UNDERWATER_GND = Color3.FromHexString("#2a6470");
const COLOR_UNDERWATER_SURFACE_GLOW = Color3.FromHexString("#6fc4cf");
const WATER_NOON_TINT = Color3.FromHexString("#185a7c");
const SEABED_VERTEX_COLOR = new Color3(0.62, 0.55, 0.42);

const TERRAIN_DRY_ROUGHNESS = 0.96;
const TERRAIN_WET_ROUGHNESS = 0.55;
const TERRAIN_SUBDIVISIONS = 96;
const TERRAIN_SPLAT_TILE_SCALE = 28.0;
// Both caustic layers drift a whole number of tiles in this period, so the clock can wrap without a jump
const CAUSTIC_TIME_PERIOD_SEC = 100;
const OCEAN_TIME_PERIOD_SEC = 200;
const SKY_DOME_RADIUS = 380;
// Sine of the elevation where clear-weather horizon haze has fully given way to open sky
const SKY_HAZE_ELEVATION = 0.13;
const CLEAR_FAR_HAZE_END = 460;
const OVERCAST_RAIN = 0.92;
const OVERCAST_FOG = 0.97;
const SSAO_TOTAL_STRENGTH = 1.35;
const SSAO_MAX_DISTANCE = 180;
const METAL_NODE_WIDTH = 2.5;
const METAL_NODE_SINK_Y = -0.12;
const DISTANT_OBELISK_SCALE = 1.9;
const DISTANT_OBELISK_HOVER_Y = 5.5;
const DISTANT_OBELISK_BEAM_CENTER_Y = 132;
const DISTANT_OBELISK_GLOW_HEX = { red: "#ff3626", blue: "#2468ff" } as const;
const UNDERWATER_ENV_INTENSITY = 0.6;
const OCEAN_SIZE = 960;
const OCEAN_COAST_HALF = 116;
const OCEAN_COAST_SUBDIVISIONS = 80;
const OCEAN_OUTER_RINGS: readonly number[] = [132, 156, 192, 244, 320, 400, OCEAN_SIZE * 0.5];
const SEABED_Y = -5.7;
const SHORE_FOAM_REPEATS = 72;
const CAMPFIRE_LIGHT_RANGE = 28;
const CAMPFIRE_LIGHT_RANGE_SQ = 36 * 36;
const CAMPFIRE_NIGHT_BASE_INTENSITY = 2.9;
const CAMPFIRE_DAY_BASE_INTENSITY = 0.72;
const CAMPFIRE_MAX_INTENSITY = 3.3;
const TORCH_LIGHT_RANGE = 20;
const TORCH_NIGHT_BASE_INTENSITY = 1.65;
const TORCH_DAY_BASE_INTENSITY = 0.35;
const TORCH_MAX_INTENSITY = 1.9;
const SHADOW_MAP_SIZE = 2048;
const SHADOW_ORTHO_HALF = 42;
const SHADOW_ORTHO_SCALE = 0.12;
const SHADOW_SNAP_GRID = 2;
const SHADOW_FILTERING_QUALITY = ShadowGenerator.QUALITY_LOW;
const SHADOW_FRUSTUM_EDGE_FALLOFF = 0.08;
const SHADOW_CASTER_MAX_DIST = 50;
const SHADOW_CASTER_MAX_DIST_SQ = SHADOW_CASTER_MAX_DIST * SHADOW_CASTER_MAX_DIST;
const STRUCTURE_SHADOW_CASTER_MAX_DIST = 32;
const STRUCTURE_SHADOW_CASTER_MAX_DIST_SQ =
  STRUCTURE_SHADOW_CASTER_MAX_DIST * STRUCTURE_SHADOW_CASTER_MAX_DIST;
const PROP_REBUILD_MOVE_DIST = 12;
const PROP_REBUILD_MOVE_DIST_SQ = PROP_REBUILD_MOVE_DIST * PROP_REBUILD_MOVE_DIST;
const GRASS_TUFT_CULL_RADIUS = 95;
const GRASS_TUFT_CULL_RADIUS_SQ = GRASS_TUFT_CULL_RADIUS * GRASS_TUFT_CULL_RADIUS;
const PROP_SHADOW_CULL_RADIUS = 85;
const PROP_SHADOW_CULL_RADIUS_SQ = PROP_SHADOW_CULL_RADIUS * PROP_SHADOW_CULL_RADIUS;
const GROUND_CLUTTER_CULL_RADIUS = 85;
const GROUND_CLUTTER_CULL_RADIUS_SQ = GROUND_CLUTTER_CULL_RADIUS * GROUND_CLUTTER_CULL_RADIUS;
const CANOPY_SHADOW_RADIUS = 36;
const CANOPY_SHADOW_RADIUS_SQ = CANOPY_SHADOW_RADIUS * CANOPY_SHADOW_RADIUS;
const MAX_CANOPY_SHADOW_PALMS = 2;
const MAX_CANOPY_SHADOW_JUNGLE = 2;
const SHADOW_FILTER_INTERVAL_SEC = 0.25;
const MAX_SHADOW_CASTERS = 18;
const MAX_PROP_SHADOWS = 400;
const ARTIFACT_CAVE_CULL_DIST = 55;
const ARTIFACT_CAVE_CULL_DIST_SQ = ARTIFACT_CAVE_CULL_DIST * ARTIFACT_CAVE_CULL_DIST;
const FIELD_JOURNAL_CULL_DIST = 75;
const FIELD_JOURNAL_CULL_DIST_SQ = FIELD_JOURNAL_CULL_DIST * FIELD_JOURNAL_CULL_DIST;
const STRUCTURE_SHADOW_SKIP_PATTERN =
  /flame|ember|coal|fire|glow|hinge|strap|buckle|handle|nail|bolt|rivet|latch|lock|rope|lash|trim/i;
const FOLIAGE_LEAF_MAT_PATTERN = /JungleCanopyMat|PalmFrondMat|BushLeafMat|BushFoliageMat/i;
// Backlit glow added to sunlit leaves: grass is StandardMaterial (display space), tree leaves are PBR (linear)
const FOLIAGE_TRANSLUCENCY_DAY = new Color3(0.11, 0.17, 0.06);
const LEAF_TRANSLUCENCY_DAY = new Color3(0.035, 0.066, 0.014);
const IBL_CUBE_SIZE = 16;
const RAIN_FALL_HEIGHT = 14;
const CAMPFIRE_EMBER_COUNT = 14;
const CAMPFIRE_SMOKE_COUNT = 5;
const OBELISK_MOTE_COUNT = 16;
const UNDERWATER_CAUSTIC_STRENGTH = 0.55;
const SURFACE_CAUSTIC_STRENGTH = 0.4;
const UNDERWATER_BUBBLE_COUNT = 18;
const UNDERWATER_BUBBLE_BASE_RADIUS = 0.048;
const DOOR_OPEN_ANGLE_RAD = -1.48;
// Smallest ambient change worth rebinding every frozen PBR material for (~25 refreshes per in-game day)
const FROZEN_AMBIENCE_STEP = 0.04;
const HDR_CONTRAST = 1.14;
const HDR_EXPOSURE = 1.28;
const HDR_BLOOM_THRESHOLD = 0.66;
const HDR_BLOOM_WEIGHT = 0.44;
const HDR_BLOOM_KERNEL = 64;
const HDR_BLOOM_SCALE = 0.25;
const HDR_VIGNETTE_WEIGHT = 1.15;
const HDR_VIGNETTE_STRETCH = 0.3;
const HDR_VIGNETTE_COLOR = new Color4(0.02, 0.04, 0.07, 0);
const SKY_BEAM_HDR_EMISSIVE_SCALE = 1.65;
const SUN_DISC_HDR_SCALE = 2.6;
const SUN_CORONA_HDR_SCALE = 2.15;

type ResourceBatchKey =
  | "palm-tree"
  | "jungle-tree"
  | "island-boulder"
  | "berry-bush"
  | "beach-stone"
  | "metal-node"
  | "silica-pearl";

const RESOURCE_PROP_CULL_RADIUS_BY_KEY: Readonly<Record<ResourceBatchKey, number>> = {
  "palm-tree": 145,
  "jungle-tree": 140,
  "island-boulder": 120,
  "berry-bush": 85,
  "beach-stone": 66,
  "metal-node": 66,
  "silica-pearl": 66,
};

/** Distance at which ambient occlusion must have fully faded for the given fog range. */
export function computeAmbientOcclusionRange(fogStart: number, fogEnd: number): number {
  return Math.min(SSAO_MAX_DISTANCE, fogStart + (fogEnd - fogStart) * 0.45);
}

function formatGlslVec3(color: Color3): string {
  return `${color.r.toFixed(4)}, ${color.g.toFixed(4)}, ${color.b.toFixed(4)}`;
}

/** Symmetric ocean grid coordinates: even fine cells over the coast, then widening outer rings. */
function createOceanAxis(): number[] {
  const axis: number[] = [];
  for (let i = OCEAN_OUTER_RINGS.length - 1; i >= 0; i -= 1) {
    axis.push(-(OCEAN_OUTER_RINGS[i] ?? 0));
  }
  for (let i = 0; i <= OCEAN_COAST_SUBDIVISIONS; i += 1) {
    axis.push(-OCEAN_COAST_HALF + (i / OCEAN_COAST_SUBDIVISIONS) * OCEAN_COAST_HALF * 2);
  }
  axis.push(...OCEAN_OUTER_RINGS);
  return axis;
}

export type SkyDomePhase = "day" | "dusk" | "night";

export interface SkyDomeBlendState {
  readonly base: SkyDomePhase;
  readonly blend: SkyDomePhase;
  readonly blendAlpha: number;
}

/**
 * Computes smooth crossfading weights across the 3 photorealistic 360° volumetric sky domes:
 * - Midday (08:20–16:30): crisp volumetric cumulus clouds (`day`)
 * - Dawn (05:30–08:20) & Dusk (16:30–20:00): dramatic golden-hour apricot sunset (`dusk`)
 * - Night (20:00–04:45): obsidian Milky Way starry night (`night`)
 */
export function computeSkyDomeBlend(timeMinutes: number): SkyDomeBlendState {
  const m = ((timeMinutes % DAY_MINUTES) + DAY_MINUTES) % DAY_MINUTES;
  if (m < 285) {
    return { base: "night", blend: "night", blendAlpha: 0 };
  }
  if (m < 360) {
    return { base: "night", blend: "dusk", blendAlpha: smoothstep01((m - 285) / 75) };
  }
  if (m < 420) {
    return { base: "dusk", blend: "dusk", blendAlpha: 0 };
  }
  if (m < 500) {
    return { base: "dusk", blend: "day", blendAlpha: smoothstep01((m - 420) / 80) };
  }
  if (m < 990) {
    return { base: "day", blend: "day", blendAlpha: 0 };
  }
  if (m < 1075) {
    return { base: "day", blend: "dusk", blendAlpha: smoothstep01((m - 990) / 85) };
  }
  if (m < 1125) {
    return { base: "dusk", blend: "dusk", blendAlpha: 0 };
  }
  if (m < 1200) {
    return { base: "dusk", blend: "night", blendAlpha: smoothstep01((m - 1125) / 75) };
  }
  return { base: "night", blend: "night", blendAlpha: 0 };
}

export interface TerrainSplatTextures {
  readonly sandAlbedo: BaseTexture;
  readonly grassAlbedo: BaseTexture;
  readonly cliffAlbedo: BaseTexture;
  readonly sandNormal: BaseTexture;
  readonly grassNormal: BaseTexture;
  readonly cliffNormal: BaseTexture;
  /** Seamless single-channel sun-caustic web, projected from above in world space. */
  readonly caustic: BaseTexture;
}

/**
 * Lightweight Babylon 9 PBRMaterial plugin that tri-blends 3 tiled photorealistic biomes (Beach Sand,
 * Meadow Grass, Coastal Cliff) + tangent-space normal maps, paints the wet shoreline, and projects
 * seamless moving sun caustics onto every surface below the waterline. Built-in directional shadows,
 * fog, 4-light firelight and image-based ambient light all apply unchanged.
 */
export class PrimalTerrainSplatPlugin extends MaterialPluginBase {
  private readonly splatTextures: TerrainSplatTextures;
  private readonly tileScale: number;
  private isSplatEnabled: boolean;
  private causticTime = 0;
  private causticStrength = 0;

  constructor(
    material: PBRMaterial,
    textures: TerrainSplatTextures,
    tileScale = TERRAIN_SPLAT_TILE_SCALE,
    enabled = true,
  ) {
    super(material, "PrimalTerrainSplat", 200, { PRIMAL_TERRAIN_SPLAT: false }, true, enabled);
    this.splatTextures = textures;
    this.tileScale = tileScale;
    this.isSplatEnabled = enabled;
    this._bindsMaterialValuesOnly = true;
    this._enable(enabled);
  }

  public getTileScale(): number {
    return this.tileScale;
  }

  public getIsEnabled(): boolean {
    return this.isSplatEnabled;
  }

  /** Per-frame caustic animation clock and brightness (0 = off). Allocation-free. */
  public setCaustics(elapsedSeconds: number, strength: number): void {
    this.causticTime = elapsedSeconds % CAUSTIC_TIME_PERIOD_SEC;
    this.causticStrength = strength;
  }

  public getCausticStrength(): number {
    return this.causticStrength;
  }

  public override getClassName(): string {
    return "PrimalTerrainSplatPlugin";
  }

  public override isReadyForSubMesh(_defines: MaterialDefines, scene: Scene): boolean {
    if (!this.isSplatEnabled || !scene.texturesEnabled) {
      return true;
    }
    return (
      this.splatTextures.sandAlbedo.isReady() &&
      this.splatTextures.grassAlbedo.isReady() &&
      this.splatTextures.cliffAlbedo.isReady() &&
      this.splatTextures.sandNormal.isReady() &&
      this.splatTextures.grassNormal.isReady() &&
      this.splatTextures.cliffNormal.isReady() &&
      this.splatTextures.caustic.isReady()
    );
  }

  public override prepareDefinesBeforeAttributes(defines: MaterialDefines): void {
    // The splat weights live in uv2; without a UV-mapped texture of its own PBRMaterial would drop them
    defines._needUVs = true;
  }

  public override prepareDefines(defines: MaterialDefines, scene: Scene): void {
    defines["PRIMAL_TERRAIN_SPLAT"] = this.isSplatEnabled && scene.texturesEnabled;
  }

  public override getSamplers(samplers: string[]): void {
    samplers.push(
      "sandAlbedoSampler",
      "grassAlbedoSampler",
      "cliffAlbedoSampler",
      "sandNormalSampler",
      "grassNormalSampler",
      "cliffNormalSampler",
      "causticSampler",
    );
  }

  public override getUniforms(): {
    ubo: { name: string; size: number; type: string }[];
    fragment: string;
  } {
    return {
      ubo: [
        { name: "splatTileScale", size: 1, type: "float" },
        { name: "causticInfo", size: 2, type: "vec2" },
      ],
      fragment: `#ifdef PRIMAL_TERRAIN_SPLAT
uniform float splatTileScale;
uniform vec2 causticInfo;
#endif`,
    };
  }

  public override bindForSubMesh(uniformBuffer: UniformBuffer, scene: Scene): void {
    if (!this.isSplatEnabled) {
      return;
    }
    const isFrozen = this._material.isFrozen;
    if (!uniformBuffer.useUbo || !isFrozen || !uniformBuffer.isSync) {
      uniformBuffer.updateFloat("splatTileScale", this.tileScale);
      uniformBuffer.updateFloat2("causticInfo", this.causticTime, this.causticStrength);
    }
    if (scene.texturesEnabled) {
      uniformBuffer.setTexture("sandAlbedoSampler", this.splatTextures.sandAlbedo);
      uniformBuffer.setTexture("grassAlbedoSampler", this.splatTextures.grassAlbedo);
      uniformBuffer.setTexture("cliffAlbedoSampler", this.splatTextures.cliffAlbedo);
      uniformBuffer.setTexture("sandNormalSampler", this.splatTextures.sandNormal);
      uniformBuffer.setTexture("grassNormalSampler", this.splatTextures.grassNormal);
      uniformBuffer.setTexture("cliffNormalSampler", this.splatTextures.cliffNormal);
      uniformBuffer.setTexture("causticSampler", this.splatTextures.caustic);
    }
  }

  public override hasTexture(texture: BaseTexture): boolean {
    return (
      texture === this.splatTextures.sandAlbedo ||
      texture === this.splatTextures.grassAlbedo ||
      texture === this.splatTextures.cliffAlbedo ||
      texture === this.splatTextures.sandNormal ||
      texture === this.splatTextures.grassNormal ||
      texture === this.splatTextures.cliffNormal ||
      texture === this.splatTextures.caustic
    );
  }

  public override getActiveTextures(activeTextures: BaseTexture[]): void {
    activeTextures.push(
      this.splatTextures.sandAlbedo,
      this.splatTextures.grassAlbedo,
      this.splatTextures.cliffAlbedo,
      this.splatTextures.sandNormal,
      this.splatTextures.grassNormal,
      this.splatTextures.cliffNormal,
      this.splatTextures.caustic,
    );
  }

  public override getCustomCode(shaderType: string): Record<string, string> | null {
    if (shaderType === "vertex") {
      return {
        CUSTOM_VERTEX_DEFINITIONS: `#ifdef PRIMAL_TERRAIN_SPLAT
varying vec3 vSplatWeights;
#endif`,
        CUSTOM_VERTEX_MAIN_END: `#ifdef PRIMAL_TERRAIN_SPLAT
#ifdef UV2
vSplatWeights = vec3(uv2Updated.x, max(0.0, 1.0 - uv2Updated.x - uv2Updated.y), uv2Updated.y);
#else
vSplatWeights = vec3(0.0, 1.0, 0.0);
#endif
#endif`,
      };
    }
    if (shaderType === "fragment") {
      return {
        CUSTOM_FRAGMENT_DEFINITIONS: `#ifdef PRIMAL_TERRAIN_SPLAT
varying vec3 vSplatWeights;
uniform sampler2D sandAlbedoSampler;
uniform sampler2D grassAlbedoSampler;
uniform sampler2D cliffAlbedoSampler;
uniform sampler2D sandNormalSampler;
uniform sampler2D grassNormalSampler;
uniform sampler2D cliffNormalSampler;
uniform sampler2D causticSampler;
float primalWetness = 0.0;
#endif`,
        CUSTOM_FRAGMENT_BEFORE_LIGHTS: `#ifdef PRIMAL_TERRAIN_SPLAT
vec2 splatUV = vPositionW.xz * (splatTileScale / 220.0);
vec3 sw = max(vSplatWeights, vec3(0.0));
#ifdef NORMAL
vec3 splatBaseN = normalize(vNormalW) * (gl_FrontFacing ? 1.0 : -1.0);
#else
vec3 splatBaseN = vec3(0.0, 1.0, 0.0);
#endif
float slopeCliff = smoothstep(0.90, 0.76, splatBaseN.y) * smoothstep(2.0, 3.8, vPositionW.y);
sw.b = max(sw.b, slopeCliff);
float swTotal = max(sw.r + sw.g + sw.b, 0.0001);
sw /= swTotal;

vec3 cSand = texture2D(sandAlbedoSampler, splatUV).rgb;
vec3 cGrass = texture2D(grassAlbedoSampler, splatUV).rgb;
vec3 cCliff = texture2D(cliffAlbedoSampler, splatUV).rgb;
vec3 splatAlbedo = cSand * vec3(0.87, 0.81, 0.71) * sw.r + cGrass * sw.g + cCliff * sw.b;

float macroWave = 0.5 + 0.5 * (
  sin(vPositionW.x * 0.085 + vPositionW.z * 0.065) * 0.6 +
  cos(vPositionW.x * 0.048 - vPositionW.z * 0.092) * 0.4
);
splatAlbedo *= mix(0.90, 1.09, macroWave);

float grassWarmLift = mix(1.04, 1.18, clamp((vPositionW.y - 3.0) * 0.14, 0.0, 1.0));
splatAlbedo *= mix(vec3(1.0), vec3(grassWarmLift * 1.04, grassWarmLift, grassWarmLift * 0.90), sw.g);

float wetShoreDryT = smoothstep(-0.10, 0.55, vPositionW.y);
float wetShoreBand = (1.0 - wetShoreDryT) * smoothstep(-0.30, -0.04, vPositionW.y) * sw.r;
splatAlbedo *= mix(0.62, 1.0, mix(1.0, max(wetShoreDryT, smoothstep(-0.4, -1.6, vPositionW.y)), sw.r));
// Water swallows red first: sand stays readable as sand while cooling gently with depth
float seabedT = smoothstep(-0.35, -4.5, vPositionW.y);
splatAlbedo = mix(splatAlbedo, splatAlbedo * vec3(0.74, 0.88, 1.02), seabedT);

#if defined(VERTEXCOLOR)
float vcLuma = dot(vColor.rgb, vec3(0.299, 0.587, 0.114));
float darkStoneMask = smoothstep(0.28, 0.16, vcLuma) * step(0.2, vPositionW.y);
splatAlbedo = mix(splatAlbedo, splatAlbedo * vec3(0.52, 0.56, 0.62), darkStoneMask);
#endif

surfaceAlbedo = toLinearSpace(clamp(splatAlbedo, 0.0, 1.0)) * vAlbedoColor.rgb;
primalWetness = max(wetShoreBand, 0.0);

// Seamless sun caustics: the darker of two drifting cell webs focuses sunlight into thin moving lines
vec2 causticUV = vPositionW.xz * 0.23;
float causticA = texture2D(causticSampler, causticUV + causticInfo.x * vec2(0.03, 0.02)).r;
float causticB = texture2D(causticSampler, causticUV.yx * 0.8125 + causticInfo.x * vec2(-0.02, 0.03)).r;
float causticMask = causticInfo.y * smoothstep(-0.08, -0.9, vPositionW.y) * clamp(splatBaseN.y, 0.0, 1.0);
surfaceAlbedo *= 1.0 + causticMask * (min(causticA, causticB) * 3.2 - 0.34);

vec3 nSand = texture2D(sandNormalSampler, splatUV).xyz * 2.0 - 1.0;
vec3 nGrass = texture2D(grassNormalSampler, splatUV).xyz * 2.0 - 1.0;
vec3 nCliff = texture2D(cliffNormalSampler, splatUV).xyz * 2.0 - 1.0;
vec3 blendedTanN = normalize(nSand * sw.r + nGrass * sw.g + nCliff * sw.b);
vec3 splatT = normalize(cross(splatBaseN, vec3(0.0, 0.0, 1.0)));
vec3 splatB = normalize(cross(splatT, splatBaseN));
float splatNormalStrength = mix(0.72, 0.36, wetShoreBand);
normalW = normalize(
  splatT * (blendedTanN.x * splatNormalStrength) +
  splatB * (blendedTanN.y * splatNormalStrength) +
  splatBaseN * max(blendedTanN.z, 0.25)
);
#endif`,
        CUSTOM_FRAGMENT_UPDATE_METALLICROUGHNESS: `#ifdef PRIMAL_TERRAIN_SPLAT
metallicRoughness.g = mix(metallicRoughness.g, 0.24, primalWetness);
#endif`,
      };
    }
    return null;
  }

  public override dispose(forceDisposeTextures?: boolean): void {
    this.isSplatEnabled = false;
    if (forceDisposeTextures) {
      this.splatTextures.sandAlbedo.dispose();
      this.splatTextures.grassAlbedo.dispose();
      this.splatTextures.cliffAlbedo.dispose();
      this.splatTextures.sandNormal.dispose();
      this.splatTextures.grassNormal.dispose();
      this.splatTextures.cliffNormal.dispose();
      this.splatTextures.caustic.dispose();
    }
  }
}

/** Haze settings shared by both crossfading sky domes. */
export class SkyHazeState {
  readonly color = new Color3(0.77, 0.88, 0.95);
  overcast = 0;
  elevation = 0.13;

  set(color: Color3, overcast: number, elevation: number): void {
    this.color.copyFrom(color);
    this.overcast = overcast;
    this.elevation = Math.max(0.001, elevation);
  }
}

/**
 * Blends a sky dome into the scene fog colour at and below the horizon, and toward a soft overcast
 * ceiling in fog and rain, so distant land, sea and sky always meet in one colour.
 */
export class PrimalSkyHazePlugin extends MaterialPluginBase {
  private readonly haze: SkyHazeState;

  constructor(material: StandardMaterial, haze: SkyHazeState) {
    super(material, "PrimalSkyHaze", 200, undefined, true, true);
    this.haze = haze;
    this._bindsMaterialValuesOnly = true;
  }

  public override getClassName(): string {
    return "PrimalSkyHazePlugin";
  }

  public override getUniforms(): {
    ubo: { name: string; size: number; type: string }[];
    fragment: string;
  } {
    return {
      ubo: [
        { name: "skyHazeColor", size: 3, type: "vec3" },
        { name: "skyHazeInfo", size: 2, type: "vec2" },
      ],
      fragment: "uniform vec3 skyHazeColor;\nuniform vec2 skyHazeInfo;",
    };
  }

  public override bindForSubMesh(uniformBuffer: UniformBuffer): void {
    uniformBuffer.updateColor3("skyHazeColor", this.haze.color);
    uniformBuffer.updateFloat2("skyHazeInfo", this.haze.overcast, this.haze.elevation);
  }

  public override getCustomCode(shaderType: string): Record<string, string> | null {
    if (shaderType !== "fragment") {
      return null;
    }
    return {
      CUSTOM_FRAGMENT_BEFORE_FOG: `float skyElev = normalize(vPositionW - vEyePosition.xyz).y;
float skyLuma = dot(color.rgb, vec3(0.299, 0.587, 0.114));
// Overcast keeps a faint trace of the cloud shapes and lifts slightly toward the zenith
vec3 overcastSky = skyHazeColor * (0.9 + skyLuma * 0.12 + 0.08 * clamp(skyElev, 0.0, 1.0));
overcastSky = mix(skyHazeColor, overcastSky, smoothstep(0.02, 0.35, skyElev));
color.rgb = mix(color.rgb, overcastSky, skyHazeInfo.x);
float skyHazeT = 1.0 - smoothstep(0.0, skyHazeInfo.y, skyElev);
color.rgb = mix(color.rgb, skyHazeColor, skyHazeT * skyHazeT);`,
    };
  }
}

/**
 * Ocean surface shading on a flat mesh: three wave-normal layers at unrelated scales and rotations
 * (no visible tile), sky reflection that brightens toward grazing angles, depth tint and opacity from
 * vertex colour, sun glitter, its own long-range haze, and a see-through window when viewed from below.
 */
export class PrimalOceanPlugin extends MaterialPluginBase {
  private readonly normalTexture: BaseTexture;
  private readonly horizonColor = new Color3(0.77, 0.88, 0.95);
  private readonly zenithColor = new Color3(0.1, 0.37, 0.78);
  private readonly sunDirection = new Vector3(0, -1, 0);
  private readonly glitterColor = new Color3(1, 1, 1);
  private time = 0;
  private waveStrength = 1;
  private underwater = 0;
  private fogStart = 60;
  private fogEnd = 460;

  constructor(material: StandardMaterial, normalTexture: BaseTexture) {
    super(material, "PrimalOcean", 200, undefined, true, true);
    this.normalTexture = normalTexture;
    this._bindsMaterialValuesOnly = true;
  }

  public setTime(elapsedSeconds: number): void {
    this.time = elapsedSeconds % OCEAN_TIME_PERIOD_SEC;
  }

  public getTime(): number {
    return this.time;
  }

  public setFogRange(start: number, end: number): void {
    this.fogStart = start;
    this.fogEnd = Math.max(start + 1, end);
  }

  public getFogEnd(): number {
    return this.fogEnd;
  }

  public isUnderwater(): boolean {
    return this.underwater > 0;
  }

  public getHorizonColor(): Color3 {
    return this.horizonColor;
  }

  public setSurface(
    horizon: Color3,
    zenith: Color3,
    sunDirection: Vector3,
    glitter: Color3,
    waveStrength: number,
  ): void {
    this.underwater = 0;
    this.horizonColor.copyFrom(horizon);
    this.zenithColor.copyFrom(zenith);
    this.sunDirection.copyFrom(sunDirection);
    this.glitterColor.copyFrom(glitter);
    this.waveStrength = waveStrength;
  }

  /** Seen from below: `deep` fills the mirror-like outer region, `glow` the bright window overhead. */
  public setUnderwater(deep: Color3, glow: Color3): void {
    this.underwater = 1;
    this.horizonColor.copyFrom(deep);
    this.zenithColor.copyFrom(glow);
    this.waveStrength = 1;
  }

  public override getClassName(): string {
    return "PrimalOceanPlugin";
  }

  public override isReadyForSubMesh(): boolean {
    return this.normalTexture.isReady();
  }

  public override getSamplers(samplers: string[]): void {
    samplers.push("oceanNormalSampler");
  }

  public override getUniforms(): {
    ubo: { name: string; size: number; type: string }[];
    fragment: string;
  } {
    return {
      ubo: [
        { name: "oceanHorizon", size: 3, type: "vec3" },
        { name: "oceanZenith", size: 3, type: "vec3" },
        { name: "oceanSunDir", size: 3, type: "vec3" },
        { name: "oceanGlitter", size: 3, type: "vec3" },
        { name: "oceanInfo", size: 3, type: "vec3" },
        { name: "oceanFog", size: 2, type: "vec2" },
      ],
      fragment: `uniform vec3 oceanHorizon;
uniform vec3 oceanZenith;
uniform vec3 oceanSunDir;
uniform vec3 oceanGlitter;
uniform vec3 oceanInfo;
uniform vec2 oceanFog;`,
    };
  }

  public override bindForSubMesh(uniformBuffer: UniformBuffer): void {
    uniformBuffer.updateColor3("oceanHorizon", this.horizonColor);
    uniformBuffer.updateColor3("oceanZenith", this.zenithColor);
    uniformBuffer.updateVector3("oceanSunDir", this.sunDirection);
    uniformBuffer.updateColor3("oceanGlitter", this.glitterColor);
    uniformBuffer.updateFloat3("oceanInfo", this.time, this.waveStrength, this.underwater);
    uniformBuffer.updateFloat2("oceanFog", this.fogStart, this.fogEnd);
    uniformBuffer.setTexture("oceanNormalSampler", this.normalTexture);
  }

  public override hasTexture(texture: BaseTexture): boolean {
    return texture === this.normalTexture;
  }

  public override getActiveTextures(activeTextures: BaseTexture[]): void {
    activeTextures.push(this.normalTexture);
  }

  public override getCustomCode(shaderType: string): Record<string, string> | null {
    if (shaderType !== "fragment") {
      return null;
    }
    return {
      CUSTOM_FRAGMENT_DEFINITIONS: `uniform sampler2D oceanNormalSampler;
vec2 oceanWave(vec2 uv) { return texture2D(oceanNormalSampler, uv).xy * 2.0 - 1.0; }
vec2 oceanSwell(vec2 p, vec2 dir, float k, float phase) { return dir * cos(dot(p, dir) * k + phase); }`,
      CUSTOM_FRAGMENT_BEFORE_FOG: `vec2 seaP = vPositionW.xz;
float seaT = oceanInfo.x;
float seaDist = length(vPositionW - vEyePosition.xyz);
// Three rotated layers whose tile sizes share no common multiple; drift wraps on whole tiles
vec2 seaA = mat2(0.829, 0.559, -0.559, 0.829) * seaP / 17.3 + seaT * vec2(0.03, 0.02);
vec2 seaB = mat2(0.391, -0.920, 0.920, 0.391) * seaP / 6.1 + seaT * vec2(-0.05, 0.04);
vec2 seaC = mat2(0.982, -0.191, 0.191, 0.982) * seaP / 71.0 + seaT * vec2(0.01, -0.005);
vec2 seaSlope = oceanWave(seaA) * 0.5 + oceanWave(seaB) * 0.34 + oceanWave(seaC) * 0.55;
seaSlope *= oceanInfo.y * 0.62 / (1.0 + seaDist * 0.006);
if (oceanInfo.z > 0.5) {
  // Only a few metres overhead when diving: smooth warped swells instead of a magnified texture
  float swellT = seaT * 0.0314159265;
  vec2 swellP = seaP + 0.15 * sin(seaP.yx * 3.7 + vec2(38.0, -31.0) * swellT);
  seaSlope = oceanSwell(swellP, vec2(0.8, 0.6), 4.6, 45.0 * swellT)
    + oceanSwell(swellP, vec2(-0.5, 0.866), 7.9, -57.0 * swellT) * 0.8
    + oceanSwell(swellP, vec2(0.966, -0.259), 13.1, 74.0 * swellT) * 0.6
    + oceanSwell(swellP, vec2(-0.2, -0.98), 21.7, 91.0 * swellT) * 0.4;
  seaSlope *= 0.17 / (1.0 + seaDist * 0.09);
}
vec3 seaN = normalize(vec3(seaSlope.x, 1.0, seaSlope.y));
vec3 seaBody = vColor.rgb * vDiffuseColor.rgb / vec3(${formatGlslVec3(WATER_NOON_TINT)});
float seaFog = clamp((seaDist - oceanFog.x) / (oceanFog.y - oceanFog.x), 0.0, 1.0);
if (oceanInfo.z < 0.5) {
  float seaNdV = max(dot(viewDirectionW, seaN), 0.0);
  float seaFresnel = 0.03 + 0.74 * pow(1.0 - seaNdV, 4.0);
  vec3 seaR = reflect(-viewDirectionW, seaN);
  vec3 seaSky = mix(oceanHorizon, oceanZenith, smoothstep(-0.05, 0.5, abs(seaR.y) + 0.1));
  float seaCrest = clamp(0.5 + (seaSlope.x + seaSlope.y) * 0.9, 0.0, 1.0);
  color.rgb = mix(seaBody * (0.78 + 0.44 * seaCrest), seaSky, seaFresnel);
  float seaGlint = pow(max(dot(seaR, -oceanSunDir), 0.0), 220.0);
  color.rgb += oceanGlitter * seaGlint;
  color.a = clamp(mix(vColor.a, 1.0, seaFresnel) + seaGlint, 0.0, 1.0);
  // Haze the far sea on a curve so blue water runs nearly to the horizon line
  seaFog = seaFog * seaFog;
} else {
  // Looking up through the surface: bright window overhead, mirror of the deep toward the rim
  float seaUp = max(-dot(viewDirectionW, seaN), 0.0);
  float seaWindow = smoothstep(0.52, 0.86, seaUp);
  float seaRipple = smoothstep(-0.4, 0.55, seaSlope.x - seaSlope.y);
  vec3 seaMirror = oceanHorizon * (0.85 + 0.6 * seaRipple);
  color.rgb = mix(seaMirror, oceanZenith * (0.5 + 0.85 * seaRipple * seaRipple), seaWindow);
  color.a = 1.0;
}
color.rgb = mix(color.rgb, oceanHorizon, seaFog);
color.a = mix(color.a, 1.0, seaFog);`,
    };
  }
}

/** Haze shared by landmarks that must stay visible beyond the range where ordinary scenery fades out. */
export class FarHazeState {
  readonly color = new Color3(0.77, 0.88, 0.95);
  start = 80;
  end = 460;

  set(color: Color3, start: number, end: number): void {
    this.color.copyFrom(color);
    this.start = start;
    this.end = Math.max(start + 1, end);
  }
}

/** Replaces scene fog on a PBR material with the same long-range haze the ocean uses. */
export class PrimalFarHazePlugin extends MaterialPluginBase {
  private readonly haze: FarHazeState;

  constructor(material: PBRMaterial, haze: FarHazeState) {
    super(material, "PrimalFarHaze", 210, undefined, true, true);
    this.haze = haze;
    this._bindsMaterialValuesOnly = true;
    material.fogEnabled = false;
  }

  public getHaze(): FarHazeState {
    return this.haze;
  }

  public override getClassName(): string {
    return "PrimalFarHazePlugin";
  }

  public override getUniforms(): {
    ubo: { name: string; size: number; type: string }[];
    fragment: string;
  } {
    return {
      ubo: [
        { name: "farHazeColor", size: 3, type: "vec3" },
        { name: "farHazeRange", size: 2, type: "vec2" },
      ],
      fragment: "uniform vec3 farHazeColor;\nuniform vec2 farHazeRange;",
    };
  }

  public override bindForSubMesh(uniformBuffer: UniformBuffer): void {
    uniformBuffer.updateColor3("farHazeColor", this.haze.color);
    uniformBuffer.updateFloat2("farHazeRange", this.haze.start, this.haze.end);
  }

  public override getCustomCode(shaderType: string): Record<string, string> | null {
    if (shaderType !== "fragment") {
      return null;
    }
    return {
      CUSTOM_FRAGMENT_BEFORE_FRAGCOLOR: `float farHazeT = clamp((length(vPositionW - vEyePosition.xyz) - farHazeRange.x) / (farHazeRange.y - farHazeRange.x), 0.0, 1.0);
finalColor.rgb = mix(finalColor.rgb, toLinearSpace(farHazeColor), farHazeT);`,
    };
  }
}

/** Recolours the baked green core of the alien-obelisk texture and lets it glow through haze. */
export class PrimalObeliskGlowPlugin extends MaterialPluginBase {
  private readonly glow: Color3;

  constructor(material: PBRMaterial, glow: Color3) {
    super(material, "PrimalObeliskGlow", 200, undefined, true, true);
    this.glow = glow.clone();
    this._bindsMaterialValuesOnly = true;
  }

  public getGlow(): Color3 {
    return this.glow;
  }

  public override getClassName(): string {
    return "PrimalObeliskGlowPlugin";
  }

  public override getUniforms(): {
    ubo: { name: string; size: number; type: string }[];
    fragment: string;
  } {
    return {
      ubo: [{ name: "obeliskGlow", size: 3, type: "vec3" }],
      fragment: "uniform vec3 obeliskGlow;",
    };
  }

  public override bindForSubMesh(uniformBuffer: UniformBuffer): void {
    uniformBuffer.updateColor3("obeliskGlow", this.glow);
  }

  public override getCustomCode(shaderType: string): Record<string, string> | null {
    if (shaderType !== "fragment") {
      return null;
    }
    return {
      CUSTOM_FRAGMENT_BEFORE_LIGHTS: `float obeliskCore = smoothstep(0.03, 0.2, surfaceAlbedo.g - surfaceAlbedo.r * 1.6);
float obeliskCoreLight = surfaceAlbedo.g;
surfaceAlbedo = mix(surfaceAlbedo * 1.8, vec3(0.0), obeliskCore);`,
      CUSTOM_FRAGMENT_BEFORE_FINALCOLORCOMPOSITION: `finalEmissive += (obeliskGlow * 2.6 + 0.12) * obeliskCore * (0.35 + obeliskCoreLight);`,
    };
  }
}

interface SurfaceMaterialOptions {
  readonly hex: string;
  readonly textures?: SurfaceTexturePair;
  readonly albedoTex?: BaseTexture;
  readonly roughness?: number;
  readonly metallic?: number;
  readonly specularIntensity?: number;
  readonly maxLights?: number;
  readonly freeze?: boolean;
}

interface BatchedMeshPart {
  readonly mesh: Mesh;
  readonly localMat: Matrix;
  readonly invLocalMat: Matrix;
  buffer: Float32Array;
}

interface PooledShakerVisual {
  readonly root: TransformNode;
  readonly instance: ModelInstance | null;
  readonly meshes: AbstractMesh[];
  inUseByNodeId: string | null;
}

interface ResourceNodeBatch {
  readonly key: ResourceBatchKey;
  readonly modelId: PrimalModelId | null;
  readonly usingCompiled: boolean;
  readonly templateInstance: ModelInstance | null;
  readonly shadowTemplateInstance: ModelInstance | null;
  readonly ownedMeshes: Mesh[];
  readonly parts: BatchedMeshPart[];
  readonly shadowParts: BatchedMeshPart[];
  readonly visuals: ResourceNodeVisual[];
  capacity: number;
  activeCount: number;
  shadowActiveCount: number;
  dirty: boolean;
  readonly shakers: PooledShakerVisual[];
}

interface FoliageLeafMaterial extends Material {
  albedoColor?: Color3;
  diffuseColor?: Color3;
  emissiveColor?: Color3;
}

interface ResourceNodeVisual {
  readonly id: string;
  readonly kind: ResourceNodeKind;
  readonly modelId: PrimalModelId | null;
  readonly batchKey: ResourceBatchKey;
  readonly baseX: number;
  readonly baseY: number;
  readonly baseZ: number;
  readonly baseYaw: number;
  readonly baseScale: number;
  lastDepleted: boolean;
  lastShakeZero: boolean;
  activeShaker: PooledShakerVisual | null;
}

interface StructureVisual {
  readonly id: string;
  readonly kind: StructureKind;
  readonly tier: StructureTier;
  readonly baseX: number;
  readonly baseY: number;
  readonly baseZ: number;
  readonly root: TransformNode;
  instance: ModelInstance | null;
  fallbackMeshes: Mesh[];
  flameMeshes: AbstractMesh[];
  firePoolMesh: Mesh | null;
  doorPivot: TransformNode | null;
  shadowMeshes: AbstractMesh[];
  usingCompiled: boolean;
  lastLit: boolean;
  lastDoorOpen: boolean;
}

interface FieldJournalVisual {
  readonly id: string;
  readonly baseX: number;
  readonly baseZ: number;
  readonly root: TransformNode;
  readonly auraMesh: Mesh;
  instance: ModelInstance | null;
  fallbackMeshes: Mesh[];
  glyphMeshes: AbstractMesh[];
  usingCompiled: boolean;
  lastDiscovered: boolean;
  lastInRange: boolean;
}

interface BeaconVisual {
  readonly id: string;
  tier: BeaconTier;
  readonly root: TransformNode;
  readonly podAnchor: TransformNode;
  readonly beamMesh: Mesh;
  readonly beamCoreMesh: Mesh;
  readonly ringMesh: Mesh;
  instance: ModelInstance | null;
  fallbackMeshes: Mesh[];
  usingCompiled: boolean;
  lastLooted: boolean;
}

interface GroundPropAnchor {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly rx: number;
  readonly ry: number;
  readonly rz: number;
  readonly sx: number;
  readonly sy: number;
  readonly sz: number;
}

interface PebbleAnchor extends GroundPropAnchor {
  readonly r: number;
  readonly g: number;
  readonly b: number;
}

interface SoaringPteranodon {
  readonly root: TransformNode;
  readonly body: InstancedMesh;
  readonly leftWing: InstancedMesh;
  readonly rightWing: InstancedMesh;
  readonly orbitRadius: number;
  readonly altitude: number;
  readonly angularSpeed: number;
  readonly phase: number;
  readonly centerX: number;
  readonly centerZ: number;
}

function clamp01(value: number): number {
  return Math.max(0, Math.min(1, value));
}

function clampByte(value: number): number {
  if (value <= 0) {
    return 0;
  }
  if (value >= 255) {
    return 255;
  }
  return (value + 0.5) | 0;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function smoothstep01(t: number): number {
  const c = clamp01(t);
  return c * c * (3 - 2 * c);
}

function createSeededRng(seed: number): () => number {
  let state = seed >>> 0;
  return (): number => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hashGrid2D(ix: number, iy: number, period: number, seed: number): number {
  const wx = ((ix % period) + period) % period;
  const wy = ((iy % period) + period) % period;
  let h = (Math.imul(wx, 374761393) + Math.imul(wy, 668265263) + Math.imul(seed, 1442695041)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h = h ^ (h >>> 16);
  return (h >>> 0) / 4294967296;
}

function periodicValueNoise(u: number, v: number, freq: number, seed: number): number {
  const fx = u * freq;
  const fy = v * freq;
  const ix = Math.floor(fx);
  const iy = Math.floor(fy);
  const tx = smoothstep01(fx - ix);
  const ty = smoothstep01(fy - iy);

  const a = hashGrid2D(ix, iy, freq, seed);
  const b = hashGrid2D(ix + 1, iy, freq, seed);
  const c = hashGrid2D(ix, iy + 1, freq, seed);
  const d = hashGrid2D(ix + 1, iy + 1, freq, seed);

  return lerp(lerp(a, b, tx), lerp(c, d, tx), ty);
}

function canUseWebGlEnvironment(scene: Scene): boolean {
  const engine = scene.getEngine();
  if (!engine.getRenderingCanvas()) {
    return false;
  }
  return Boolean(Reflect.get(engine, "_gl"));
}

function sampleCubeDirection(
  faceIndex: number,
  u: number,
  v: number,
  out: [number, number, number],
): void {
  let dx: number;
  let dy: number;
  let dz: number;
  switch (faceIndex) {
    case 0: // +X
      dx = 1;
      dy = -v;
      dz = -u;
      break;
    case 1: // -X
      dx = -1;
      dy = -v;
      dz = u;
      break;
    case 2: // +Y
      dx = u;
      dy = 1;
      dz = v;
      break;
    case 3: // -Y
      dx = u;
      dy = -1;
      dz = -v;
      break;
    case 4: // +Z
      dx = u;
      dy = -v;
      dz = 1;
      break;
    default: // -Z
      dx = -u;
      dy = -v;
      dz = -1;
      break;
  }
  const invLen = 1 / Math.hypot(dx, dy, dz);
  out[0] = dx * invLen;
  out[1] = dy * invLen;
  out[2] = dz * invLen;
}

function evaluateTropicalIblColor(
  nx: number,
  ny: number,
  nz: number,
  outRgb: [number, number, number],
): void {
  let r: number;
  let g: number;
  let b: number;

  if (ny >= 0) {
    const elev = Math.pow(ny, 0.58);
    // Warm tropical coastal horizon blending into crisp azure sky zenith
    r = lerp(202, 74, elev);
    g = lerp(230, 134, elev);
    b = lerp(248, 212, elev);

    const cloudLift =
      (0.5 + 0.5 * Math.sin(nx * 4.2 + nz * 3.1)) *
      smoothstep01(ny * 3.2) *
      (1 - smoothstep01((ny - 0.65) / 0.35));
    r += cloudLift * 24;
    g += cloudLift * 24;
    b += cloudLift * 22;
  } else {
    // Lower hemisphere: sunlit golden sand & tropical jungle bounce so overhangs never crush black
    const downT = smoothstep01(Math.pow(-ny, 0.55));
    r = lerp(188, 92, downT);
    g = lerp(176, 106, downT);
    b = lerp(142, 76, downT);
  }

  // Luminous atmospheric horizon rim so metallic Obelisk ribs & Beacons gleam cleanly
  const horizonGlow = Math.exp(-Math.pow((ny - 0.03) / 0.2, 2));
  r += horizonGlow * 28;
  g += horizonGlow * 34;
  b += horizonGlow * 36;

  // Tropical sun reflection lobe (upper south-west)
  const sunDot = Math.max(0, nx * -0.46 + ny * 0.72 + nz * -0.52);
  const sunHalo = Math.pow(sunDot, 5);
  const sunCore = Math.pow(sunDot, 24);
  r += sunHalo * 44 + sunCore * 140;
  g += sunHalo * 40 + sunCore * 130;
  b += sunHalo * 28 + sunCore * 96;

  outRgb[0] = clampByte(r);
  outRgb[1] = clampByte(g);
  outRgb[2] = clampByte(b);
}

function createIslandEnvironmentIbl(scene: Scene): BaseTexture {
  const rgb: [number, number, number] = [0, 0, 0];

  if (canUseWebGlEnvironment(scene)) {
    const faceSize = IBL_CUBE_SIZE;
    const byteLen = faceSize * faceSize * 4;
    const faces: [Uint8Array, Uint8Array, Uint8Array, Uint8Array, Uint8Array, Uint8Array] = [
      new Uint8Array(byteLen),
      new Uint8Array(byteLen),
      new Uint8Array(byteLen),
      new Uint8Array(byteLen),
      new Uint8Array(byteLen),
      new Uint8Array(byteLen),
    ];
    const dir: [number, number, number] = [0, 0, 0];

    for (let faceIdx = 0; faceIdx < 6; faceIdx += 1) {
      const buf = faces[faceIdx];
      if (!buf) continue;
      let offset = 0;
      for (let py = 0; py < faceSize; py += 1) {
        const v = ((py + 0.5) / faceSize) * 2 - 1;
        for (let px = 0; px < faceSize; px += 1) {
          const u = ((px + 0.5) / faceSize) * 2 - 1;
          sampleCubeDirection(faceIdx, u, v, dir);
          evaluateTropicalIblColor(dir[0], dir[1], dir[2], rgb);
          buf[offset] = rgb[0];
          buf[offset + 1] = rgb[1];
          buf[offset + 2] = rgb[2];
          buf[offset + 3] = 255;
          offset += 4;
        }
      }
    }

    const [right, left, up, down, front, back] = faces;
    const cubeTex = new RawCubeTexture(
      scene,
      [right, left, up, down, front, back],
      faceSize,
      Constants.TEXTUREFORMAT_RGBA,
      Constants.TEXTURETYPE_UNSIGNED_BYTE,
      true,
      false,
      Texture.TRILINEAR_SAMPLINGMODE,
    );
    cubeTex.name = "primal-island-ibl";
    cubeTex.gammaSpace = true;
    cubeTex.sphericalPolynomial =
      CubeMapToSphericalPolynomialTools.ConvertCubeMapToSphericalPolynomial({
        right,
        left,
        up,
        down,
        front,
        back,
        size: faceSize,
        format: Constants.TEXTUREFORMAT_RGBA,
        type: Constants.TEXTURETYPE_UNSIGNED_BYTE,
        gammaSpace: true,
      });
    return cubeTex;
  }

  // Headless NullEngine-safe equirectangular RawTexture fallback (zero _gl access)
  const width = 16;
  const height = 8;
  const data = new Uint8Array(width * height * 4);
  let offset = 0;
  for (let py = 0; py < height; py += 1) {
    const phi = ((py + 0.5) / height) * Math.PI; // 0 = zenith, PI = nadir
    const ny = Math.cos(phi);
    const sinPhi = Math.sin(phi);
    for (let px = 0; px < width; px += 1) {
      const theta = ((px + 0.5) / width) * Math.PI * 2;
      const nx = Math.cos(theta) * sinPhi;
      const nz = Math.sin(theta) * sinPhi;
      evaluateTropicalIblColor(nx, ny, nz, rgb);
      data[offset] = rgb[0];
      data[offset + 1] = rgb[1];
      data[offset + 2] = rgb[2];
      data[offset + 3] = 255;
      offset += 4;
    }
  }
  const eqTex = RawTexture.CreateRGBATexture(
    data,
    width,
    height,
    scene,
    false,
    false,
    Texture.BILINEAR_SAMPLINGMODE,
  );
  eqTex.name = "primal-island-ibl-headless";
  eqTex.coordinatesMode = Texture.FIXED_EQUIRECTANGULAR_MODE;
  return eqTex;
}

interface TerrainPbrTextures {
  readonly albedoTex: RawTexture;
  readonly normalTex: RawTexture;
}

interface SurfaceTexturePair {
  readonly albedoTex: BaseTexture;
  readonly normalTex: BaseTexture;
}

function createTiledUrlTexture(
  url: string,
  name: string,
  scene: Scene,
  uScale: number,
  vScale: number,
  invertY = true,
  level = 1,
): Texture {
  const tex = new Texture(url, scene, false, invertY, Texture.TRILINEAR_SAMPLINGMODE);
  tex.name = name;
  tex.wrapU = Texture.WRAP_ADDRESSMODE;
  tex.wrapV = Texture.WRAP_ADDRESSMODE;
  tex.uScale = uScale;
  tex.vScale = vScale;
  tex.level = level;
  return tex;
}

function remapSkyDomeUvs(sphere: Mesh): void {
  const positions = sphere.getVerticesData("position");
  const uvs = sphere.getVerticesData("uv");
  if (!positions || !uvs) {
    return;
  }
  const vertCount = positions.length / 3;
  for (let i = 0; i < vertCount; i += 1) {
    const px = positions[i * 3] ?? 0;
    const py = positions[i * 3 + 1] ?? 0;
    const pz = positions[i * 3 + 2] ?? 0;
    const r = Math.hypot(px, py, pz) || 1;
    const ny = Math.max(-1, Math.min(1, py / r));
    // Map upper hemisphere (+Y zenith -> v=0, Y=0 horizon -> v=0.85) with a gentle nonlinear
    // compression so vivid sky & dramatic clouds fill the 16:9 eye-level FOV cleanly.
    const elev = Math.asin(ny);
    const t =
      elev >= 0
        ? Math.pow(Math.max(0, 1 - elev / (Math.PI * 0.5)), 2.4)
        : 1 - elev / (Math.PI * 0.5);
    const v = clamp01(t * 0.85);
    uvs[i * 2 + 1] = Math.min(0.98, v);
  }
  sphere.setVerticesData("uv", uvs, false);
}

function buildNormalMapFromHeightfield(
  heights: Float32Array,
  size: number,
  strength: number,
  outRgba: Uint8Array,
): void {
  const mask = size - 1;
  let offset = 0;
  for (let py = 0; py < size; py += 1) {
    const yPrev = ((py - 1) & mask) * size;
    const yCurr = py * size;
    const yNext = ((py + 1) & mask) * size;
    for (let px = 0; px < size; px += 1) {
      const xPrev = (px - 1) & mask;
      const xNext = (px + 1) & mask;

      const tl = heights[yPrev + xPrev] ?? 0.5;
      const tc = heights[yPrev + px] ?? 0.5;
      const tr = heights[yPrev + xNext] ?? 0.5;
      const ml = heights[yCurr + xPrev] ?? 0.5;
      const mr = heights[yCurr + xNext] ?? 0.5;
      const bl = heights[yNext + xPrev] ?? 0.5;
      const bc = heights[yNext + px] ?? 0.5;
      const br = heights[yNext + xNext] ?? 0.5;

      // Wrap-around Sobel gradient for crisp, seamless tangent-space normal relief
      const dx = (tr + 2 * mr + br - (tl + 2 * ml + bl)) * 0.25;
      const dy = (bl + 2 * bc + br - (tl + 2 * tc + tr)) * 0.25;

      const nx = -dx * strength;
      const ny = -dy * strength;
      const nz = 1;
      const invLen = 1 / Math.hypot(nx, ny, nz);

      outRgba[offset] = clampByte((nx * invLen * 0.5 + 0.5) * 255);
      outRgba[offset + 1] = clampByte((ny * invLen * 0.5 + 0.5) * 255);
      outRgba[offset + 2] = clampByte((nz * invLen * 0.5 + 0.5) * 255);
      outRgba[offset + 3] = 255;
      offset += 4;
    }
  }
}

/** Procedural stand-in for the photographic splat textures on engines without WebGL (headless tests). */
function createTerrainPbrTextures(scene: Scene): TerrainPbrTextures {
  const size = 512;
  const totalPixels = size * size;
  const heightfield = new Float32Array(totalPixels);
  const albedoData = new Uint8Array(totalPixels * 4);
  const normalData = new Uint8Array(totalPixels * 4);

  let pIdx = 0;
  let offset = 0;
  for (let py = 0; py < size; py += 1) {
    const v = py / size;
    for (let px = 0; px < size; px += 1) {
      const u = px / size;

      // Multi-octave natural ground relief: wind-blown coastal sand ripples, mossy soil clods & stratified rock grain
      const macro = periodicValueNoise(u, v, 8, 11);
      const mid = periodicValueNoise(u, v, 16, 23);
      const pebbleField = periodicValueNoise(u, v, 48, 79);

      // Asymmetric wind-blown sand ripples & stratified micro-ridges
      const ripplePhase = (u * 10 + v * 3 + macro * 1.35 + mid * 0.35) * Math.PI * 2;
      const rippleWave = 0.5 + 0.5 * Math.sin(ripplePhase + Math.sin(ripplePhase) * 0.28);

      // Rounded coastal pebbles & quartz grains embedded in the surface
      const pebbleBump = smoothstep01((pebbleField - 0.66) / 0.26);
      const microGrain = hashGrid2D(px, py, size, 97);
      const detail = periodicValueNoise(u, v, 32, 37);
      const fine = periodicValueNoise(u, v, 64, 53);
      const strata = 0.5 + 0.5 * Math.sin((v * 18 - u * 4 + mid * 1.1) * Math.PI * 2);
      const h = clamp01(
        macro * 0.26 +
          mid * 0.2 +
          detail * 0.14 +
          fine * 0.08 +
          rippleWave * 0.14 +
          strata * 0.06 +
          pebbleBump * 0.1 +
          microGrain * 0.02,
      );
      heightfield[pIdx] = h;
      pIdx += 1;

      // Coherent micro-albedo with crevice AO in ripple troughs & sunlit pebble/quartz highlights
      const cavityAo = 172 + h * 74 + pebbleBump * 14;
      const grainSpeck = microGrain > 0.955 ? 16 : microGrain < 0.045 ? -22 : 0;
      const strataTint = (strata - 0.5) * 10;
      albedoData[offset] = clampByte(cavityAo + grainSpeck + strataTint + 3);
      albedoData[offset + 1] = clampByte(cavityAo + grainSpeck + strataTint * 0.6);
      albedoData[offset + 2] = clampByte(cavityAo + grainSpeck - 4);
      albedoData[offset + 3] = 255;
      offset += 4;
    }
  }

  buildNormalMapFromHeightfield(heightfield, size, 2.15, normalData);
  const albedoTex = createTiledRgbaTexture(
    scene,
    "primal-terrain-albedo-tex",
    albedoData,
    size,
    34,
  );
  const normalTex = createTiledRgbaTexture(
    scene,
    "primal-terrain-normal-tex",
    normalData,
    size,
    34,
  );
  normalTex.level = 0.62;
  return { albedoTex, normalTex };
}

function createTiledRgbaTexture(
  scene: Scene,
  name: string,
  data: Uint8Array,
  size: number,
  tiling: number,
): RawTexture {
  const tex = RawTexture.CreateRGBATexture(
    data,
    size,
    size,
    scene,
    true,
    false,
    Texture.TRILINEAR_SAMPLINGMODE,
  );
  tex.name = name;
  tex.wrapU = Texture.WRAP_ADDRESSMODE;
  tex.wrapV = Texture.WRAP_ADDRESSMODE;
  tex.uScale = tiling;
  tex.vScale = tiling;
  return tex;
}

/**
 * Seamless wind-sea normal map: a directional spectrum of many low-amplitude waves with integer wave
 * counts, so no single crest direction dominates. The ocean shader layers it at three unrelated scales
 * and rotations, which hides the tile completely.
 */
function createWaterWaveNormalTexture(scene: Scene): RawTexture {
  const size = 256;
  const heights = new Float32Array(size * size);
  const normalData = new Uint8Array(size * size * 4);
  const rng = createSeededRng(0x5ea5);
  const waveCount = 26;
  for (let w = 0; w < waveCount; w += 1) {
    const freq = 2 + Math.pow(w / (waveCount - 1), 1.35) * 24;
    const heading = 0.55 + (rng() - 0.5) * 2.5;
    const kx = Math.round(Math.cos(heading) * freq);
    const ky = Math.round(Math.sin(heading) * freq);
    const k = Math.hypot(kx, ky);
    if (k < 1) {
      continue;
    }
    const amp = 0.24 / Math.pow(k, 1.12);
    const phase = rng() * Math.PI * 2;
    let idx = 0;
    for (let py = 0; py < size; py += 1) {
      const rowPhase = (py / size) * ky * Math.PI * 2 + phase;
      for (let px = 0; px < size; px += 1) {
        const p = (px / size) * kx * Math.PI * 2 + rowPhase;
        // Slightly peaked crests, broad troughs
        heights[idx] = (heights[idx] ?? 0) + (Math.exp(Math.sin(p) - 1) - 0.47) * 2 * amp;
        idx += 1;
      }
    }
  }
  buildNormalMapFromHeightfield(heights, size, 9.5, normalData);
  return createTiledRgbaTexture(scene, "primal-water-normal-tex", normalData, size, 1);
}

function createShoreFoamTexture(scene: Scene): RawTexture {
  const width = 256;
  const height = 64;
  const data = new Uint8Array(width * height * 4);
  let offset = 0;
  for (let py = 0; py < height; py += 1) {
    const v = (py + 0.5) / height;
    for (let px = 0; px < width; px += 1) {
      const u = px / width;
      const waveShift =
        Math.sin(u * Math.PI * 4) * 0.085 +
        Math.cos(u * Math.PI * 10 + 0.7) * 0.05 +
        Math.sin(u * Math.PI * 18) * 0.018;

      // 1. Inner shoreline swash crest hugging wet beach sand (rShore + 1..2.5m)
      const innerCenter = 0.15 + waveShift * 0.65;
      const innerDist = Math.abs(v - innerCenter) / 0.13;
      const innerBand = Math.pow(clamp01(1 - innerDist), 1.15) * 0.92;

      // 2. Mid-shallows undulating lacy white surf crest (rShore + 5..6.5m)
      const midCenter = 0.44 + waveShift * 0.85;
      const midDist = Math.abs(v - midCenter) / 0.14;
      const midBand = Math.pow(clamp01(1 - midDist), 1.2) * 0.88;

      // 3. Outer breaking coastal surf wave visible over the South Beach lip (rShore + 7.5..12.5m)
      const outerCenter = 0.72 + waveShift;
      const outerDist = Math.abs(v - outerCenter) / 0.16;
      const outerBand = Math.pow(clamp01(1 - outerDist), 1.05);

      // Trailing lacy white sea-foam sheet fanning seaward behind the outer breaker
      const trailMask = smoothstep01((v - 0.54) / 0.16) * smoothstep01((0.94 - v) / 0.16);

      // Cellular sea-foam lace pattern so surf breaks organically instead of a uniform stripe
      const n1 = periodicValueNoise(u, v, 8, 29);
      const n2 = periodicValueNoise(u, v, 16, 43);
      const n3 = periodicValueNoise(u, v, 32, 71);
      const lace = smoothstep01((n1 * 0.5 + n2 * 0.34 + n3 * 0.16 - 0.18) / 0.56);
      const edgeFade = smoothstep01(v / 0.06) * smoothstep01((1 - v) / 0.09);

      // Each crest is torn into clumps and gaps so the surf never reads as parallel painted lines
      const tear = smoothstep01((n1 * 0.55 + n2 * 0.45 - 0.34) / 0.3);
      const foam =
        innerBand * (0.5 + 0.42 * lace) +
        midBand * tear * (0.4 + 0.5 * lace) +
        outerBand * (0.15 + 0.85 * tear) * (0.42 + 0.46 * lace) +
        trailMask * lace * 0.5;
      const alpha = clamp01(foam * edgeFade);
      data[offset] = 248;
      data[offset + 1] = 254;
      data[offset + 2] = 255;
      data[offset + 3] = clampByte(alpha * 255);
      offset += 4;
    }
  }

  const tex = RawTexture.CreateRGBATexture(
    data,
    width,
    height,
    scene,
    false,
    false,
    Texture.BILINEAR_SAMPLINGMODE,
  );
  tex.name = "primal-shore-foam-tex";
  tex.hasAlpha = true;
  tex.wrapU = Texture.WRAP_ADDRESSMODE;
  tex.wrapV = Texture.CLAMP_ADDRESSMODE;
  return tex;
}

function createWoodGrainTexture(scene: Scene): RawTexture {
  const size = 128;
  const data = new Uint8Array(size * size * 4);
  let offset = 0;
  for (let py = 0; py < size; py += 1) {
    const v = py / size;
    const plankMod = py % 32;
    const isSeam = plankMod <= 1 || plankMod === 31;
    const seamDarken = isSeam ? -48 : plankMod === 2 ? 12 : 0;
    for (let px = 0; px < size; px += 1) {
      const u = px / size;
      const grainLong = periodicValueNoise(u * 0.5, v * 4, 8, 61);
      const grainFine = periodicValueNoise(u, v * 8, 16, 73);
      const ring = 0.5 + 0.5 * Math.sin((v * 18 + grainLong * 2.2) * Math.PI * 2);
      const shade = 204 + grainLong * 26 + grainFine * 14 + ring * 12 + seamDarken;
      data[offset] = clampByte(shade + 4);
      data[offset + 1] = clampByte(shade);
      data[offset + 2] = clampByte(shade - 6);
      data[offset + 3] = 255;
      offset += 4;
    }
  }

  const tex = RawTexture.CreateRGBATexture(
    data,
    size,
    size,
    scene,
    true,
    false,
    Texture.TRILINEAR_SAMPLINGMODE,
  );
  tex.name = "primal-wood-grain-tex";
  tex.wrapU = Texture.WRAP_ADDRESSMODE;
  tex.wrapV = Texture.WRAP_ADDRESSMODE;
  tex.uScale = 2;
  tex.vScale = 2;
  return tex;
}

function createStratifiedStoneTextures(scene: Scene): SurfaceTexturePair {
  const size = 128;
  const totalPixels = size * size;
  const heights = new Float32Array(totalPixels);
  const albedoData = new Uint8Array(totalPixels * 4);
  const normalData = new Uint8Array(totalPixels * 4);

  let pIdx = 0;
  let offset = 0;
  for (let py = 0; py < size; py += 1) {
    const v = py / size;
    for (let px = 0; px < size; px += 1) {
      const u = px / size;
      const macro = periodicValueNoise(u, v, 6, 151);
      const mid = periodicValueNoise(u, v, 14, 163);
      const fine = periodicValueNoise(u, v, 32, 179);
      const strata = 0.5 + 0.5 * Math.sin((v * 9 + macro * 1.45 + mid * 0.4) * Math.PI * 2);
      const crackRaw = Math.abs(Math.sin((u * 5 - v * 3 + macro * 1.6) * Math.PI * 2));
      const crack = smoothstep01((crackRaw - 0.04) / 0.14);
      const speck = hashGrid2D(px, py, size, 191);

      const h = clamp01(
        (macro * 0.34 + mid * 0.24 + fine * 0.14 + strata * 0.22 + speck * 0.06) *
          (0.45 + 0.55 * crack),
      );
      heights[pIdx] = h;
      pIdx += 1;

      const base = 148 + h * 74 + (speck > 0.94 ? 14 : speck < 0.06 ? -18 : 0);
      const warmShift = (strata - 0.5) * 14;
      albedoData[offset] = clampByte(base + warmShift + 3);
      albedoData[offset + 1] = clampByte(base + warmShift * 0.7);
      albedoData[offset + 2] = clampByte(base - warmShift * 0.4 - 4);
      albedoData[offset + 3] = 255;
      offset += 4;
    }
  }

  buildNormalMapFromHeightfield(heights, size, 2.4, normalData);

  const albedoTex = RawTexture.CreateRGBATexture(
    albedoData,
    size,
    size,
    scene,
    true,
    false,
    Texture.TRILINEAR_SAMPLINGMODE,
  );
  albedoTex.name = "primal-stone-albedo-tex";
  albedoTex.wrapU = Texture.WRAP_ADDRESSMODE;
  albedoTex.wrapV = Texture.WRAP_ADDRESSMODE;
  albedoTex.uScale = 2;
  albedoTex.vScale = 2;

  const normalTex = RawTexture.CreateRGBATexture(
    normalData,
    size,
    size,
    scene,
    true,
    false,
    Texture.TRILINEAR_SAMPLINGMODE,
  );
  normalTex.name = "primal-stone-bump-tex";
  normalTex.wrapU = Texture.WRAP_ADDRESSMODE;
  normalTex.wrapV = Texture.WRAP_ADDRESSMODE;
  normalTex.uScale = 2;
  normalTex.vScale = 2;
  normalTex.level = 0.72;

  return { albedoTex, normalTex };
}

function createMetallicOreTextures(scene: Scene): SurfaceTexturePair {
  const size = 128;
  const totalPixels = size * size;
  const heights = new Float32Array(totalPixels);
  const albedoData = new Uint8Array(totalPixels * 4);
  const normalData = new Uint8Array(totalPixels * 4);

  let pIdx = 0;
  let offset = 0;
  for (let py = 0; py < size; py += 1) {
    const v = py / size;
    for (let px = 0; px < size; px += 1) {
      const u = px / size;
      const macro = periodicValueNoise(u, v, 8, 211);
      const mid = periodicValueNoise(u, v, 16, 223);
      const fine = periodicValueNoise(u, v, 32, 239);
      const veinWave = 0.5 + 0.5 * Math.sin((u * 7 + v * 5 + macro * 1.9) * Math.PI * 2);
      const glint = hashGrid2D(px, py, size, 251);
      const crystalRidge = Math.pow(veinWave, 1.35);

      const h = clamp01(macro * 0.25 + mid * 0.22 + fine * 0.16 + crystalRidge * 0.37);
      heights[pIdx] = h;
      pIdx += 1;

      // Rich bronze-gold iron ore veins with oxidized iron pockets & crystalline metal flecks
      const spark = glint > 0.93 ? 28 : 0;
      const r = lerp(118, 232, h) + spark;
      const g = lerp(104, 192, h) + spark * 0.85;
      const b = lerp(84, 108, h) + spark * 0.45;
      albedoData[offset] = clampByte(r);
      albedoData[offset + 1] = clampByte(g);
      albedoData[offset + 2] = clampByte(b);
      albedoData[offset + 3] = 255;
      offset += 4;
    }
  }

  buildNormalMapFromHeightfield(heights, size, 2.8, normalData);

  const albedoTex = RawTexture.CreateRGBATexture(
    albedoData,
    size,
    size,
    scene,
    true,
    false,
    Texture.TRILINEAR_SAMPLINGMODE,
  );
  albedoTex.name = "primal-metal-ore-albedo-tex";
  albedoTex.wrapU = Texture.WRAP_ADDRESSMODE;
  albedoTex.wrapV = Texture.WRAP_ADDRESSMODE;
  albedoTex.uScale = 2;
  albedoTex.vScale = 2;

  const normalTex = RawTexture.CreateRGBATexture(
    normalData,
    size,
    size,
    scene,
    true,
    false,
    Texture.TRILINEAR_SAMPLINGMODE,
  );
  normalTex.name = "primal-metal-ore-bump-tex";
  normalTex.wrapU = Texture.WRAP_ADDRESSMODE;
  normalTex.wrapV = Texture.WRAP_ADDRESSMODE;
  normalTex.uScale = 2;
  normalTex.vScale = 2;
  normalTex.level = 0.78;

  return { albedoTex, normalTex };
}

function createSunCoronaTexture(scene: Scene): RawTexture {
  const size = 128;
  const data = new Uint8Array(size * size * 4);
  let offset = 0;
  for (let py = 0; py < size; py += 1) {
    const dy = ((py + 0.5) / size) * 2 - 1;
    for (let px = 0; px < size; px += 1) {
      const dx = ((px + 0.5) / size) * 2 - 1;
      const dist = Math.hypot(dx, dy);
      const angle = Math.atan2(dy, dx);
      const edgeMask = smoothstep01((0.98 - dist) / 0.18);

      const core = Math.exp(-Math.pow(dist / 0.14, 2.2));
      const innerCorona = Math.exp(-Math.pow(dist / 0.34, 1.5)) * 0.68;
      const outerHalo = Math.pow(clamp01(1 - dist / 0.96), 2.5) * 0.38;
      const rays = (0.5 + 0.5 * Math.cos(angle * 6 + 0.35)) * Math.exp(-dist * 3.4) * 0.14;
      const glow = clamp01((core + innerCorona + outerHalo + rays) * edgeMask);

      const hotT = smoothstep01(core * 1.1 + innerCorona * 0.45);
      data[offset] = clampByte(lerp(255, 255, hotT));
      data[offset + 1] = clampByte(lerp(196, 254, hotT));
      data[offset + 2] = clampByte(lerp(126, 242, hotT));
      data[offset + 3] = clampByte(glow * 255);
      offset += 4;
    }
  }

  const tex = RawTexture.CreateRGBATexture(
    data,
    size,
    size,
    scene,
    false,
    false,
    Texture.BILINEAR_SAMPLINGMODE,
  );
  tex.name = "primal-sun-corona-tex";
  tex.hasAlpha = true;
  tex.wrapU = Texture.CLAMP_ADDRESSMODE;
  tex.wrapV = Texture.CLAMP_ADDRESSMODE;
  return tex;
}

function createMeadowGrassCutoutTexture(scene: Scene): RawTexture {
  const size = 256;
  const data = new Uint8Array(size * size * 4);
  const depthBuf = new Float32Array(size * size);

  // Prefill RGB with neutral meadow olive and alpha=0 so mipmaps never bleed black halos
  for (let i = 0; i < size * size; i += 1) {
    const o = i * 4;
    data[o] = 68;
    data[o + 1] = 92;
    data[o + 2] = 34;
    data[o + 3] = 0;
  }

  const paintPixel = (
    px: number,
    py: number,
    zOrder: number,
    r: number,
    g: number,
    b: number,
    a: number,
  ): void => {
    if (px < 0 || px >= size || py < 0 || py >= size) {
      return;
    }
    const idx = py * size + px;
    const prevA = data[idx * 4 + 3] ?? 0;
    const nextA = clampByte(a * 255);
    if (nextA < 12) {
      return;
    }
    if (zOrder >= (depthBuf[idx] ?? 0) || prevA < 110) {
      depthBuf[idx] = Math.max(depthBuf[idx] ?? 0, zOrder);
      const o = idx * 4;
      data[o] = clampByte(r);
      data[o + 1] = clampByte(g);
      data[o + 2] = clampByte(b);
      data[o + 3] = Math.max(prevA, nextA);
    }
  };

  // 1. 22 overlapping curving meadow grass blades (py=0 mossy root -> py=255 sunlit olive-gold tips)
  const rng = createSeededRng(0x47524153);
  const bladeCount = 22;
  for (let b = 0; b < bladeCount; b += 1) {
    const baseU = 0.08 + ((b + 0.15 + rng() * 0.7) / bladeCount) * 0.84;
    const height = 0.44 + rng() * 0.51;
    const baseHalfW = 0.017 + rng() * 0.016;
    const bend = (baseU - 0.5) * 0.28 + (rng() - 0.5) * 0.24;
    const shade = 0.82 + rng() * 0.34;
    const zOrder = 0.2 + b * 0.03;
    const maxPy = Math.min(size - 2, Math.floor(height * (size - 1)));

    for (let py = 0; py <= maxPy; py += 1) {
      const t = maxPy > 0 ? py / maxPy : 0;
      const uCenter = baseU + bend * t * t;
      const halfW = baseHalfW * Math.pow(Math.max(0.05, 1 - t), 0.78);
      const pxMin = Math.floor((uCenter - halfW) * size) - 1;
      const pxMax = Math.ceil((uCenter + halfW) * size) + 1;

      // Dark mossy base AO -> rich tropical meadow -> sunlit warm olive-gold tips
      const baseR = lerp(34, 154, Math.pow(t, 0.9)) * shade;
      const baseG = lerp(56, 178, Math.pow(t, 0.85)) * shade;
      const baseB = lerp(18, 66, Math.pow(t, 1.05)) * shade;

      for (let px = pxMin; px <= pxMax; px += 1) {
        const u = (px + 0.5) / size;
        const dNorm = Math.abs(u - uCenter) / Math.max(halfW, 1e-4);
        if (dNorm > 1.15) continue;
        const alpha = clamp01((1.12 - dNorm) * 4.5);
        const midrib = Math.exp(-dNorm * dNorm * 10) * 18;
        paintPixel(
          px,
          py,
          zOrder,
          baseR + midrib * 0.8,
          baseG + midrib,
          baseB + midrib * 0.3,
          alpha,
        );
      }
    }
  }

  // 2. Two lush arching serrated tropical fern fronds emerging from the cluster center
  const fernConfigs: readonly {
    readonly dir: number;
    readonly baseU: number;
    readonly h: number;
  }[] = [
    { dir: -1, baseU: 0.44, h: 0.82 },
    { dir: 1, baseU: 0.56, h: 0.78 },
  ];
  for (let fi = 0; fi < fernConfigs.length; fi += 1) {
    const fc = fernConfigs[fi];
    if (!fc) continue;
    const zBase = 0.95 + fi * 0.05;
    const stemSteps = 96;
    for (let s = 0; s <= stemSteps; s += 1) {
      const t = s / stemSteps;
      const su = fc.baseU + fc.dir * (0.04 * t + 0.25 * t * t);
      const sv = t * fc.h;
      const sx = Math.round(su * (size - 1));
      const sy = Math.round(sv * (size - 1));
      const stemR = lerp(36, 118, t);
      const stemG = lerp(58, 146, t);
      const stemB = lerp(20, 48, t);
      for (let ox = -1; ox <= 1; ox += 1) {
        paintPixel(sx + ox, sy, zBase, stemR, stemG, stemB, 1);
      }
    }
    // 8 pairs of angled fern leaflets
    for (let pair = 0; pair < 8; pair += 1) {
      const t = 0.2 + (pair / 7) * 0.72;
      const su = fc.baseU + fc.dir * (0.04 * t + 0.25 * t * t);
      const sv = t * fc.h;
      const leafletLen = (0.095 - t * 0.048) * (1 - 0.15 * (pair % 2));
      for (const side of [-1, 1]) {
        const ang = (side > 0 ? 0.52 : Math.PI - 0.52) - fc.dir * t * 0.38;
        const cosA = Math.cos(ang);
        const sinA = Math.sin(ang);
        for (let k = 0; k <= 18; k += 1) {
          const lt = k / 18;
          const lu = su + cosA * leafletLen * lt;
          const lv = sv + sinA * leafletLen * lt * 0.75;
          const halfThick = Math.sin(lt * Math.PI) * 0.015 + 0.003;
          const radPx = Math.max(1, Math.ceil(halfThick * size));
          const cx = Math.round(lu * (size - 1));
          const cy = Math.round(lv * (size - 1));
          const lr = lerp(42, 146, clamp01(t * 0.75 + lt * 0.35));
          const lg = lerp(74, 174, clamp01(t * 0.75 + lt * 0.35));
          const lb = lerp(22, 62, clamp01(t * 0.75 + lt * 0.35));
          for (let dy = -radPx; dy <= radPx; dy += 1) {
            for (let dx = -radPx; dx <= radPx; dx += 1) {
              if (dx * dx + dy * dy <= radPx * radPx) {
                paintPixel(cx + dx, cy + dy, zBase + 0.01, lr, lg, lb, 1);
              }
            }
          }
        }
      }
    }
  }

  const tex = RawTexture.CreateRGBATexture(
    data,
    size,
    size,
    scene,
    true,
    false,
    Texture.TRILINEAR_SAMPLINGMODE,
  );
  tex.name = "primal-grass-cutout-tex";
  tex.hasAlpha = true;
  tex.wrapU = Texture.CLAMP_ADDRESSMODE;
  tex.wrapV = Texture.CLAMP_ADDRESSMODE;
  return tex;
}

function createVolcanicBasaltTextures(scene: Scene): SurfaceTexturePair {
  const size = 256;
  const totalPixels = size * size;
  const heights = new Float32Array(totalPixels);
  const albedoData = new Uint8Array(totalPixels * 4);
  const normalData = new Uint8Array(totalPixels * 4);

  let pIdx = 0;
  let offset = 0;
  for (let py = 0; py < size; py += 1) {
    const v = py / size;
    for (let px = 0; px < size; px += 1) {
      const u = px / size;
      const macro = periodicValueNoise(u, v, 8, 307);
      const mid = periodicValueNoise(u, v, 16, 317);
      const detail = periodicValueNoise(u, v, 32, 331);
      const pore = periodicValueNoise(u, v, 64, 349);

      // Stratified volcanic lava ledges + sharp columnar basalt fracture crevices
      const strata = 0.5 + 0.5 * Math.sin((v * 14 + macro * 1.4 + mid * 0.45) * Math.PI * 2);
      const creviceA = smoothstep01(
        (Math.abs(Math.sin((u * 6 + v * 2 + macro * 1.35) * Math.PI * 2)) - 0.03) / 0.14,
      );
      const creviceB = smoothstep01(
        (Math.abs(Math.sin((u * 3 - v * 9 + mid * 1.15) * Math.PI * 2)) - 0.025) / 0.12,
      );
      const creviceMask = Math.min(creviceA, creviceB);
      const mineralSpeck = hashGrid2D(px, py, size, 367);

      const rawH = macro * 0.28 + mid * 0.22 + detail * 0.16 + pore * 0.1 + strata * 0.24;
      const h = clamp01(rawH * (0.28 + 0.72 * creviceMask));
      heights[pIdx] = h;
      pIdx += 1;

      // Dark volcanic charcoal-slate basalt with recessed crevices and subtle cool mineral glint
      const sheen = mineralSpeck > 0.965 ? 24 : mineralSpeck < 0.05 ? -16 : 0;
      const shade = 48 + h * 92 + sheen;
      albedoData[offset] = clampByte(shade - 4);
      albedoData[offset + 1] = clampByte(shade + 2);
      albedoData[offset + 2] = clampByte(shade + 10);
      albedoData[offset + 3] = 255;
      offset += 4;
    }
  }

  buildNormalMapFromHeightfield(heights, size, 3.0, normalData);

  const albedoTex = RawTexture.CreateRGBATexture(
    albedoData,
    size,
    size,
    scene,
    true,
    false,
    Texture.TRILINEAR_SAMPLINGMODE,
  );
  albedoTex.name = "primal-basalt-albedo-tex";
  albedoTex.wrapU = Texture.WRAP_ADDRESSMODE;
  albedoTex.wrapV = Texture.WRAP_ADDRESSMODE;
  albedoTex.uScale = 3;
  albedoTex.vScale = 3;

  const normalTex = RawTexture.CreateRGBATexture(
    normalData,
    size,
    size,
    scene,
    true,
    false,
    Texture.TRILINEAR_SAMPLINGMODE,
  );
  normalTex.name = "primal-basalt-normal-tex";
  normalTex.wrapU = Texture.WRAP_ADDRESSMODE;
  normalTex.wrapV = Texture.WRAP_ADDRESSMODE;
  normalTex.uScale = 3;
  normalTex.vScale = 3;
  normalTex.level = 0.85;

  return { albedoTex, normalTex };
}

function createWovenThatchTextures(scene: Scene): SurfaceTexturePair {
  const size = 128;
  const totalPixels = size * size;
  const heights = new Float32Array(totalPixels);
  const albedoData = new Uint8Array(totalPixels * 4);
  const normalData = new Uint8Array(totalPixels * 4);

  let pIdx = 0;
  let offset = 0;
  for (let py = 0; py < size; py += 1) {
    const v = py / size;
    const bandMod = py % 32;
    const isLash = bandMod >= 14 && bandMod <= 17;
    const lashShadow = bandMod === 13 || bandMod === 18 ? -32 : 0;
    for (let px = 0; px < size; px += 1) {
      const u = px / size;
      const sway = periodicValueNoise(u, v, 8, 401);
      const reed = 0.5 + 0.5 * Math.sin((u * 28 + sway * 1.15) * Math.PI * 2);
      const stalk = periodicValueNoise(u * 4, v, 16, 419);
      const fine = hashGrid2D(px, py, size, 433);

      const h = clamp01(
        isLash
          ? 0.78 + 0.14 * Math.sin(u * Math.PI * 16) + fine * 0.08
          : reed * 0.45 + stalk * 0.35 + sway * 0.12 + fine * 0.08,
      );
      heights[pIdx] = h;
      pIdx += 1;

      const base = isLash
        ? 162 + h * 36
        : 158 + h * 78 + lashShadow + (fine > 0.92 ? 14 : fine < 0.08 ? -16 : 0);
      albedoData[offset] = clampByte(base + 14);
      albedoData[offset + 1] = clampByte(base + 2);
      albedoData[offset + 2] = clampByte(base - 26);
      albedoData[offset + 3] = 255;
      offset += 4;
    }
  }

  buildNormalMapFromHeightfield(heights, size, 2.6, normalData);

  const albedoTex = RawTexture.CreateRGBATexture(
    albedoData,
    size,
    size,
    scene,
    true,
    false,
    Texture.TRILINEAR_SAMPLINGMODE,
  );
  albedoTex.name = "primal-thatch-albedo-tex";
  albedoTex.wrapU = Texture.WRAP_ADDRESSMODE;
  albedoTex.wrapV = Texture.WRAP_ADDRESSMODE;
  albedoTex.uScale = 2;
  albedoTex.vScale = 2;

  const normalTex = RawTexture.CreateRGBATexture(
    normalData,
    size,
    size,
    scene,
    true,
    false,
    Texture.TRILINEAR_SAMPLINGMODE,
  );
  normalTex.name = "primal-thatch-bump-tex";
  normalTex.wrapU = Texture.WRAP_ADDRESSMODE;
  normalTex.wrapV = Texture.WRAP_ADDRESSMODE;
  normalTex.uScale = 2;
  normalTex.vScale = 2;
  normalTex.level = 0.72;

  return { albedoTex, normalTex };
}

function createDressedStoneTextures(scene: Scene): SurfaceTexturePair {
  const size = 256;
  const totalPixels = size * size;
  const heights = new Float32Array(totalPixels);
  const albedoData = new Uint8Array(totalPixels * 4);
  const normalData = new Uint8Array(totalPixels * 4);

  const courseH = 64;
  const blockW = 128;
  let pIdx = 0;
  let offset = 0;
  for (let py = 0; py < size; py += 1) {
    const v = py / size;
    const course = Math.floor(py / courseH);
    const localY = py % courseH;
    const rowShift = (course % 2) * (blockW / 2);
    for (let px = 0; px < size; px += 1) {
      const u = px / size;
      const sx = (px + rowShift) % size;
      const col = Math.floor(sx / blockW);
      const localX = sx % blockW;

      const distEdgeX = Math.min(localX, blockW - 1 - localX);
      const distEdgeY = Math.min(localY, courseH - 1 - localY);
      const grain = periodicValueNoise(u, v, 16, 479);
      const chisel = periodicValueNoise(u, v, 64, 491);
      const stain = periodicValueNoise(u, v, 6, 517);
      // Hand-cut blocks: joints wander and chip instead of running ruler-straight
      const chip = (grain - 0.5) * 5 + (chisel - 0.5) * 3.2;
      const edgeDist = Math.min(distEdgeX, distEdgeY) + chip;
      const isMortar = edgeDist <= 1.6;
      const bevel = smoothstep01((edgeDist - 1.6) / 7);

      const blockTint = (hashGrid2D(col, course, 8, 461) - 0.5) * 44;
      const blockWarmth = (hashGrid2D(col, course, 8, 467) - 0.4) * 14;
      const speck = hashGrid2D(px, py, size, 503);

      const h = isMortar
        ? 0.14 + grain * 0.08
        : clamp01(0.32 + bevel * 0.44 + grain * 0.14 + chisel * 0.08 + speck * 0.04);
      heights[pIdx] = h;
      pIdx += 1;

      const base = isMortar
        ? 112 + grain * 30
        : 132 +
          h * 62 +
          blockTint +
          (stain - 0.5) * 46 +
          (speck > 0.94 ? 12 : speck < 0.06 ? -14 : 0);
      const warmth = isMortar ? 6 : blockWarmth;
      albedoData[offset] = clampByte(base + warmth);
      albedoData[offset + 1] = clampByte(base + warmth * 0.55);
      albedoData[offset + 2] = clampByte(base - warmth * 0.3);
      albedoData[offset + 3] = 255;
      offset += 4;
    }
  }

  buildNormalMapFromHeightfield(heights, size, 4.4, normalData);

  const albedoTex = RawTexture.CreateRGBATexture(
    albedoData,
    size,
    size,
    scene,
    true,
    false,
    Texture.TRILINEAR_SAMPLINGMODE,
  );
  albedoTex.name = "primal-dressed-stone-albedo-tex";
  albedoTex.wrapU = Texture.WRAP_ADDRESSMODE;
  albedoTex.wrapV = Texture.WRAP_ADDRESSMODE;
  albedoTex.uScale = 2;
  albedoTex.vScale = 2;

  const normalTex = RawTexture.CreateRGBATexture(
    normalData,
    size,
    size,
    scene,
    true,
    false,
    Texture.TRILINEAR_SAMPLINGMODE,
  );
  normalTex.name = "primal-dressed-stone-bump-tex";
  normalTex.wrapU = Texture.WRAP_ADDRESSMODE;
  normalTex.wrapV = Texture.WRAP_ADDRESSMODE;
  normalTex.uScale = 2;
  normalTex.vScale = 2;
  normalTex.level = 0.78;

  return { albedoTex, normalTex };
}

function sculptOrganicRockMesh(
  mesh: Mesh,
  seed: number,
  ampX: number,
  ampY: number,
  ampZ: number,
  cragAmp: number,
  flattenBottom = 0.25,
): void {
  const positions = mesh.getVerticesData("position");
  const indices = mesh.getIndices();
  if (!positions || !indices) {
    return;
  }
  const s1 = seed * 0.73 + 1.1;
  const s2 = seed * 1.37 + 2.4;
  const s3 = seed * 2.11 + 0.6;
  for (let i = 0; i < positions.length; i += 3) {
    const x = positions[i] ?? 0;
    const y = positions[i + 1] ?? 0;
    const z = positions[i + 2] ?? 0;
    const r = Math.hypot(x, y, z) || 1;
    const nx = x / r;
    const ny = y / r;
    const nz = z / r;

    const lobeA = Math.sin(nx * 2.7 + s1) * Math.cos(nz * 2.5 - s2);
    const lobeB = Math.sin(ny * 3.1 + nx * 1.9 + s2) * Math.cos(nz * 2.2 + s3);
    const crag =
      (Math.sin(nx * 5.4 + ny * 4.2 + s3) * 0.55 + Math.cos(nz * 5.8 - ny * 4.6 + s1) * 0.45) *
      cragAmp;

    const sx = 1 + lobeA * ampX + crag;
    let sy = 1 + lobeB * ampY + crag * 0.8;
    const sz = 1 + (lobeA * 0.5 - lobeB * 0.5) * ampZ + crag;
    if (y < 0 && flattenBottom > 0) {
      sy *= 1 - clamp01(-ny) * flattenBottom;
    }

    positions[i] = x * sx;
    positions[i + 1] = y * sy;
    positions[i + 2] = z * sz;
  }

  const normals = new Float32Array(positions.length);
  VertexData.ComputeNormals(positions, indices, normals);
  mesh.setVerticesData("position", positions, false);
  mesh.setVerticesData("normal", normals, false);
}

function sculptCaveColumnMesh(mesh: Mesh, seed: number, cragAmp = 0.14): void {
  const positions = mesh.getVerticesData("position");
  const indices = mesh.getIndices();
  if (!positions || !indices) {
    return;
  }
  const s1 = seed * 1.19 + 0.7;
  const s2 = seed * 2.03 + 1.9;
  for (let i = 0; i < positions.length; i += 3) {
    const x = positions[i] ?? 0;
    const y = positions[i + 1] ?? 0;
    const z = positions[i + 2] ?? 0;
    const radial = Math.hypot(x, z);
    if (radial < 1e-4) {
      continue;
    }
    const angle = Math.atan2(z, x);
    const flute = Math.sin(angle * 5 + s1) * 0.55 + Math.cos(angle * 3 - y * 0.8 + s2) * 0.45;
    const ledge = Math.sin(y * 1.9 + s2) * 0.35;
    const factor = 1 + (flute * 0.7 + ledge * 0.3) * cragAmp;
    positions[i] = x * factor;
    positions[i + 2] = z * factor;
  }

  const normals = new Float32Array(positions.length);
  VertexData.ComputeNormals(positions, indices, normals);
  mesh.setVerticesData("position", positions, false);
  mesh.setVerticesData("normal", normals, false);
}

function sculptJaggedVolcanoMesh(
  mesh: Mesh,
  seed: number,
  cragAmp: number,
  rimJaggedAmp: number,
): void {
  const positions = mesh.getVerticesData("position");
  const indices = mesh.getIndices();
  if (!positions || !indices) {
    return;
  }
  let minY = Number.POSITIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  for (let i = 1; i < positions.length; i += 3) {
    const y = positions[i] ?? 0;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  const heightSpan = Math.max(0.1, maxY - minY);
  const s1 = seed * 1.31 + 0.4;
  const s2 = seed * 2.17 + 1.6;
  const s3 = seed * 0.87 + 2.9;

  for (let i = 0; i < positions.length; i += 3) {
    const x = positions[i] ?? 0;
    const y = positions[i + 1] ?? 0;
    const z = positions[i + 2] ?? 0;
    const hT = clamp01((y - minY) / heightSpan);
    const radial = Math.hypot(x, z);
    const angle = Math.atan2(z, x);

    // Sharp volcanic spine buttresses + eroded radial lava gullies
    const primarySpines = Math.pow(Math.abs(Math.cos(angle * 2.5 + s1)), 1.6) * 0.65;
    const secondaryRidges = Math.sin(angle * 6 - hT * 2.4 + s2) * 0.4;
    const cragChisel = Math.cos(angle * 11 + hT * 5.2 + s3) * 0.22;
    const asymShear = Math.sin(angle + s1) * 0.14 * hT;
    const radialScale = Math.max(
      0.52,
      1 + (primarySpines + secondaryRidges + cragChisel - 0.28) * cragAmp,
    );

    if (radial >= 1e-4) {
      positions[i] = x * radialScale + Math.cos(s2) * asymShear * radial;
      positions[i + 2] = z * radialScale + Math.sin(s2) * asymShear * radial;
    }

    // Broken jagged volcanic caldera rim & uneven crag spires near the summit
    const rimMask = smoothstep01((hT - 0.55) / 0.45);
    const rimTooth =
      Math.sin(angle * 3 + s1) * 0.5 +
      Math.cos(angle * 5 - s2) * 0.35 +
      Math.sin(angle * 9 + s3) * 0.2;
    const craterDip = radial < 2.2 && hT > 0.92 ? -rimJaggedAmp * 0.55 : 0;
    positions[i + 1] = y + rimMask * rimTooth * rimJaggedAmp + craterDip;
  }

  const normals = new Float32Array(positions.length);
  VertexData.ComputeNormals(positions, indices, normals);
  mesh.setVerticesData("position", positions, false);
  mesh.setVerticesData("normal", normals, false);
}

interface MeshBuffers {
  readonly positions: number[];
  readonly uvs: number[];
  readonly colors: number[];
  readonly indices: number[];
}

function createMeshBuffers(): MeshBuffers {
  return { positions: [], uvs: [], colors: [], indices: [] };
}

function buildSmoothMesh(name: string, buffers: MeshBuffers, scene: Scene): Mesh {
  const normals: number[] = [];
  VertexData.ComputeNormals(buffers.positions, buffers.indices, normals);
  const data = new VertexData();
  data.positions = buffers.positions;
  data.normals = normals;
  data.uvs = buffers.uvs;
  if (buffers.colors.length > 0) {
    data.colors = buffers.colors;
  }
  data.indices = buffers.indices;
  const mesh = new Mesh(name, scene);
  data.applyToMesh(mesh, false);
  return mesh;
}

type LimbPoint = readonly [x: number, y: number, z: number, radius: number];

/** Appends a knotted, tapering limb that follows `path`, closed to a rounded point at both ends. */
function appendDriftwoodLimb(
  buffers: MeshBuffers,
  path: readonly LimbPoint[],
  sides: number,
  seed: number,
): void {
  const base = buffers.positions.length / 3;
  const rings = path.length;
  for (let i = 0; i < rings; i += 1) {
    const curr = path[i];
    const prev = path[Math.max(0, i - 1)];
    const next = path[Math.min(rings - 1, i + 1)];
    if (!curr || !prev || !next) continue;
    const dir = new Vector3(next[0] - prev[0], next[1] - prev[1], next[2] - prev[2]).normalize();
    const side = Vector3.Cross(Math.abs(dir.y) > 0.9 ? Vector3.Right() : Vector3.Up(), dir);
    side.normalize();
    const up = Vector3.Cross(dir, side);
    for (let j = 0; j <= sides; j += 1) {
      const a = (j / sides) * Math.PI * 2;
      const knot = 1 + Math.sin(a * 3 + i * 0.9 + seed) * 0.12 + Math.sin(a * 2 - i * 1.7) * 0.08;
      const r = curr[3] * knot;
      const c = Math.cos(a) * r;
      const u = Math.sin(a) * r;
      buffers.positions.push(
        curr[0] + side.x * c + up.x * u,
        curr[1] + side.y * c + up.y * u,
        curr[2] + side.z * c + up.z * u,
      );
      // Wood grain runs along the limb
      buffers.uvs.push(i * 0.21, (j / sides) * 0.5 + seed);
    }
  }
  const stride = sides + 1;
  for (let i = 0; i < rings - 1; i += 1) {
    for (let j = 0; j < sides; j += 1) {
      const a = base + i * stride + j;
      const b = a + stride;
      buffers.indices.push(a, b, a + 1, a + 1, b, b + 1);
    }
  }
}

/** One bleached, gently bowed log with a broken root flare and two snapped branches (~2.6 m). */
function createDriftwoodMesh(name: string, scene: Scene): Mesh {
  const buffers = createMeshBuffers();
  appendDriftwoodLimb(
    buffers,
    [
      [1.24, 0.17, 0.1, 0.01],
      [1.2, 0.17, 0.09, 0.17],
      [1.02, 0.15, 0.05, 0.21],
      [0.66, 0.12, -0.02, 0.17],
      [0.2, 0.12, -0.05, 0.155],
      [-0.28, 0.13, -0.01, 0.145],
      [-0.74, 0.15, 0.09, 0.12],
      [-1.14, 0.2, 0.22, 0.09],
      [-1.44, 0.27, 0.38, 0.055],
      [-1.62, 0.33, 0.47, 0.004],
    ],
    9,
    0.4,
  );
  appendDriftwoodLimb(
    buffers,
    [
      [0.3, 0.14, 0, 0.09],
      [0.4, 0.3, 0.12, 0.066],
      [0.46, 0.45, 0.28, 0.045],
      [0.55, 0.52, 0.42, 0.003],
    ],
    6,
    1.9,
  );
  appendDriftwoodLimb(
    buffers,
    [
      [-0.5, 0.14, 0.02, 0.07],
      [-0.6, 0.2, -0.18, 0.05],
      [-0.78, 0.23, -0.36, 0.034],
      [-0.9, 0.29, -0.45, 0.003],
    ],
    6,
    3.1,
  );
  return buildSmoothMesh(name, buffers, scene);
}

/** Half-open giant clam: two ribbed, scalloped valves joined at a hinge behind the pearl. */
function createClamShellMesh(name: string, scene: Scene): Mesh {
  const buffers = createMeshBuffers();
  const ribs = 9;
  const segments = 72;
  const rings = 7;
  const appendValve = (open: number, liftY: number, dome: number): void => {
    const base = buffers.positions.length / 3;
    const cosO = Math.cos(open);
    const sinO = Math.sin(open);
    for (let ring = 0; ring <= rings; ring += 1) {
      const t = ring / rings;
      for (let j = 0; j <= segments; j += 1) {
        const a = (j / segments) * Math.PI * 2;
        // Ribs fan out from the hinge (-Z) and fade there
        const front = 0.5 + 0.5 * Math.sin(a);
        const rib = Math.cos(a * ribs) * front;
        const r = 0.6 * t * (1 + rib * 0.07 * t);
        const x = Math.cos(a) * r * 1.18;
        const zFlat = Math.sin(a) * r * 0.92 + 0.5;
        const h = dome * Math.pow(Math.max(0, 1 - t * t), 0.62) + rib * 0.035 * t * Math.sign(dome);
        buffers.positions.push(x, liftY + h * cosO + zFlat * sinO, zFlat * cosO - h * sinO - 0.42);
        buffers.uvs.push(j / segments, t);
        const shade = 0.72 + 0.28 * (0.5 + 0.5 * rib) - 0.16 * (Math.sin(t * 21) > 0.4 ? 1 : 0);
        buffers.colors.push(shade, shade * 0.97, shade * 0.94, 1);
      }
    }
    const stride = segments + 1;
    for (let ring = 0; ring < rings; ring += 1) {
      for (let j = 0; j < segments; j += 1) {
        const p = base + ring * stride + j;
        const q = p + stride;
        if (dome > 0) {
          buffers.indices.push(p, p + 1, q, p + 1, q + 1, q);
        } else {
          buffers.indices.push(p, q, p + 1, p + 1, q, q + 1);
        }
      }
    }
  };
  appendValve(0.04, 0.2, -0.2);
  appendValve(0.78, 0.24, 0.24);
  return buildSmoothMesh(name, buffers, scene);
}

/**
 * Weathered sea-stack base for a distant obelisk: a craggy islet with stepped shoulders, ringed by
 * leaning standing stones that point in toward the floating monolith.
 */
function createObeliskIsletMesh(name: string, seed: number, topY: number, scene: Scene): Mesh {
  const buffers = createMeshBuffers();
  const segments = 56;
  const rings = 16;
  const footY = SEABED_Y - 0.5;
  const s1 = seed * 1.7;
  const s2 = seed * 0.9 + 2.2;
  for (let ring = 0; ring <= rings; ring += 1) {
    const t = ring / rings;
    for (let j = 0; j <= segments; j += 1) {
      const a = (j / segments) * Math.PI * 2;
      const lobe = Math.sin(a * 2 + s1) * 0.16 + Math.sin(a * 5 - s2) * 0.08;
      const crag = Math.sin(a * 11 + t * 7 + s2) * 0.045 + Math.sin(a * 17 - t * 11 + s1) * 0.03;
      const r = 34 * t * (1 + lobe * t + crag);
      // Flat crown, then two broken cliff steps down to the sea floor
      const step = smoothstep01((t - 0.36) / 0.2) * 0.42 + smoothstep01((t - 0.66) / 0.3) * 0.58;
      const roughness = (Math.sin(a * 7 + t * 9 + s1) + Math.sin(a * 13 - t * 15 + s2)) * 0.55;
      const y = lerp(topY, footY, step) + roughness * Math.min(1, t * 2.4) * (1 - step * 0.4);
      buffers.positions.push(Math.cos(a) * r, y, Math.sin(a) * r);
      buffers.uvs.push(Math.cos(a) * r * 0.035 + y * 0.03, Math.sin(a) * r * 0.035 + y * 0.055);
    }
  }
  const stride = segments + 1;
  for (let ring = 0; ring < rings; ring += 1) {
    for (let j = 0; j < segments; j += 1) {
      const p = ring * stride + j;
      const q = p + stride;
      buffers.indices.push(p, q, p + 1, p + 1, q, q + 1);
    }
  }
  const islet = buildSmoothMesh(name, buffers, scene);
  const parts: Mesh[] = [islet];
  const stoneCount = 7;
  for (let i = 0; i < stoneCount; i += 1) {
    const a = (i / stoneCount) * Math.PI * 2 + seed * 0.37 + Math.sin(i * 2.3 + seed) * 0.16;
    const height = 9.5 + Math.sin(i * 1.9 + seed) * 2.6;
    const stone = CreateIcoSphere(
      `${name}-stone-${String(i)}`,
      { radius: 1, subdivisions: 3, flat: false },
      scene,
    );
    sculptOrganicRockMesh(stone, seed + i * 17, 0.2, 0.12, 0.2, 0.16, 0);
    stone.scaling.set(1.9, height * 0.5, 1.25);
    const lean = 0.34 + (i % 3) * 0.1;
    stone.rotationQuaternion = Quaternion.RotationAxis(Vector3.Up(), -a + Math.PI * 0.5).multiply(
      Quaternion.RotationAxis(Vector3.Right(), -lean),
    );
    const ringR = 11.5 + (i % 2) * 1.8;
    stone.position.set(Math.cos(a) * ringR, topY + height * 0.3, Math.sin(a) * ringR);
    stone.computeWorldMatrix(true);
    parts.push(stone);
  }
  const merged = Mesh.MergeMeshes(parts, true, true, undefined, false, false) ?? islet;
  merged.name = name;
  return merged;
}

function flipTriangles(indices: IndicesArray): void {
  for (let i = 0; i + 2 < indices.length; i += 3) {
    const b = indices[i + 1] ?? 0;
    indices[i + 1] = indices[i + 2] ?? 0;
    indices[i + 2] = b;
  }
}

/** Uniformly scales vertices to `width` across their widest horizontal side, resting at `bottomY`. */
function fitVerticesToBox(positions: FloatArray, width: number, bottomY: number): void {
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < positions.length; i += 1) {
    const axis = i % 3;
    const p = positions[i] ?? 0;
    min[axis] = Math.min(min[axis] ?? p, p);
    max[axis] = Math.max(max[axis] ?? p, p);
  }
  const [minX = 0, minY = 0, minZ = 0] = min;
  const [maxX = 1, , maxZ = 1] = max;
  const k = width / Math.max(0.01, maxX - minX, maxZ - minZ);
  for (let i = 0; i < positions.length; i += 3) {
    positions[i] = ((positions[i] ?? 0) - (minX + maxX) * 0.5) * k;
    positions[i + 1] = ((positions[i + 1] ?? 0) - minY) * k + bottomY;
    positions[i + 2] = ((positions[i + 2] ?? 0) - (minZ + maxZ) * 0.5) * k;
  }
}

/** Seats ore nuggets on well-spread, outward and upward facing points of a rock surface. */
function buildOreNuggets(
  positions: FloatArray,
  normals: FloatArray,
  scene: Scene,
): { positions: FloatArray; normals: FloatArray; uvs: FloatArray | null; indices: IndicesArray } {
  const chosen: number[] = [];
  const nuggetCount = 9;
  while (chosen.length < nuggetCount) {
    let best = -1;
    let bestScore = 0;
    for (let i = 0; i < positions.length; i += 3) {
      if ((normals[i + 1] ?? 0) < -0.15 || (positions[i + 1] ?? 0) < 0.2) {
        continue;
      }
      let nearest = 4;
      for (const c of chosen) {
        nearest = Math.min(
          nearest,
          Math.hypot(
            (positions[i] ?? 0) - (positions[c] ?? 0),
            (positions[i + 1] ?? 0) - (positions[c + 1] ?? 0),
            (positions[i + 2] ?? 0) - (positions[c + 2] ?? 0),
          ),
        );
      }
      if (nearest > bestScore) {
        bestScore = nearest;
        best = i;
      }
    }
    if (best < 0) {
      break;
    }
    chosen.push(best);
  }
  const nuggets: Mesh[] = [];
  for (let n = 0; n < chosen.length; n += 1) {
    const i = chosen[n] ?? 0;
    const nugget = CreateIcoSphere(
      `primal-ore-nugget-${String(n)}`,
      { radius: 1, subdivisions: 2, flat: false },
      scene,
    );
    sculptOrganicRockMesh(nugget, 433 + n * 31, 0.26, 0.2, 0.26, 0.24, 0);
    const size = 0.13 + ((n * 7) % 5) * 0.022;
    nugget.scaling.set(size * 1.5, size * 0.62, size);
    nugget.position.set(positions[i] ?? 0, positions[i + 1] ?? 0, positions[i + 2] ?? 0);
    nugget.rotationQuaternion = new Quaternion();
    const normal = new Vector3(normals[i], normals[i + 1], normals[i + 2]).normalize();
    Quaternion.FromUnitVectorsToRef(Vector3.Up(), normal, nugget.rotationQuaternion);
    nugget.computeWorldMatrix(true);
    nuggets.push(nugget);
  }
  const merged = Mesh.MergeMeshes(nuggets, true, true, undefined, false, false);
  const result = {
    positions: merged?.getVerticesData("position") ?? [],
    normals: merged?.getVerticesData("normal") ?? [],
    uvs: merged?.getVerticesData("uv") ?? null,
    indices: merged?.getIndices() ?? [],
  };
  merged?.dispose();
  return result;
}

function scaleMeshUvs(mesh: Mesh, uMul: number, vMul: number): void {
  const uvs = mesh.getVerticesData("uv");
  if (!uvs) {
    return;
  }
  for (let i = 0; i < uvs.length; i += 2) {
    uvs[i] = (uvs[i] ?? 0) * uMul;
    uvs[i + 1] = (uvs[i + 1] ?? 0) * vMul;
  }
  mesh.setVerticesData("uv", uvs, false);
}

/**
 * Seamless sun-caustic web: bright thin lines along the borders of wrapped, noise-warped cells
 * (distance to 2nd-nearest minus nearest point), the same shape sunlight forms on a shallow sea floor.
 */
function createSunCausticTexture(scene: Scene): RawTexture {
  const size = 256;
  const cells = 6;
  const rng = createSeededRng(0xca57);
  const points = new Float32Array(cells * cells * 2);
  for (let i = 0; i < points.length; i += 1) {
    points[i] = 0.12 + rng() * 0.76;
  }
  const data = new Uint8Array(size * size * 4);
  let offset = 0;
  for (let py = 0; py < size; py += 1) {
    for (let px = 0; px < size; px += 1) {
      const u = px / size;
      const v = py / size;
      const gx = (u + (periodicValueNoise(u, v, 8, 31) - 0.5) * 0.07) * cells;
      const gy = (v + (periodicValueNoise(u, v, 8, 47) - 0.5) * 0.07) * cells;
      const cx = Math.floor(gx);
      const cy = Math.floor(gy);
      let near = 9;
      let second = 9;
      for (let oy = -1; oy <= 1; oy += 1) {
        for (let ox = -1; ox <= 1; ox += 1) {
          const wx = (cx + ox + cells) % cells;
          const wy = (cy + oy + cells) % cells;
          const pIdx = (wy * cells + wx) * 2;
          const dx = cx + ox + (points[pIdx] ?? 0.5) - gx;
          const dy = cy + oy + (points[pIdx + 1] ?? 0.5) - gy;
          const d = Math.hypot(dx, dy);
          if (d < near) {
            second = near;
            near = d;
          } else if (d < second) {
            second = d;
          }
        }
      }
      const line = Math.pow(1 - smoothstep01((second - near) / 0.42), 1.6);
      const byte = clampByte((line * 0.86 + 0.1) * 255);
      data[offset] = byte;
      data[offset + 1] = byte;
      data[offset + 2] = byte;
      data[offset + 3] = 255;
      offset += 4;
    }
  }
  return createTiledRgbaTexture(scene, "primal-underwater-caustic-tex", data, size, 1);
}

function createRadialSoftTexture(
  scene: Scene,
  name: string,
  rByte: number,
  gByte: number,
  bByte: number,
  peakAlpha: number,
  falloffPower: number,
): RawTexture {
  const size = 32;
  const data = new Uint8Array(size * size * 4);
  let offset = 0;
  for (let py = 0; py < size; py += 1) {
    const dy = ((py + 0.5) / size) * 2 - 1;
    for (let px = 0; px < size; px += 1) {
      const dx = ((px + 0.5) / size) * 2 - 1;
      const dist = Math.hypot(dx, dy);
      const alpha = dist >= 1 ? 0 : Math.pow(1 - dist, falloffPower) * peakAlpha;
      data[offset] = rByte;
      data[offset + 1] = gByte;
      data[offset + 2] = bByte;
      data[offset + 3] = clampByte(alpha * 255);
      offset += 4;
    }
  }
  const tex = RawTexture.CreateRGBATexture(
    data,
    size,
    size,
    scene,
    false,
    false,
    Texture.BILINEAR_SAMPLINGMODE,
  );
  tex.name = name;
  tex.hasAlpha = true;
  tex.wrapU = Texture.CLAMP_ADDRESSMODE;
  tex.wrapV = Texture.CLAMP_ADDRESSMODE;
  return tex;
}

function createAdditiveRadialGlowTexture(
  scene: Scene,
  name: string,
  rByte: number,
  gByte: number,
  bByte: number,
  falloffPower: number,
  level = 1,
): RawTexture {
  const size = 32;
  const data = new Uint8Array(size * size * 4);
  let offset = 0;
  for (let py = 0; py < size; py += 1) {
    const dy = ((py + 0.5) / size) * 2 - 1;
    for (let px = 0; px < size; px += 1) {
      const dx = ((px + 0.5) / size) * 2 - 1;
      const dist = Math.hypot(dx, dy);
      const glow = dist >= 1 ? 0 : Math.pow(1 - dist, falloffPower);
      data[offset] = clampByte(rByte * glow);
      data[offset + 1] = clampByte(gByte * glow);
      data[offset + 2] = clampByte(bByte * glow);
      data[offset + 3] = 255;
      offset += 4;
    }
  }
  const tex = RawTexture.CreateRGBATexture(
    data,
    size,
    size,
    scene,
    false,
    false,
    Texture.BILINEAR_SAMPLINGMODE,
  );
  tex.name = name;
  tex.wrapU = Texture.CLAMP_ADDRESSMODE;
  tex.wrapV = Texture.CLAMP_ADDRESSMODE;
  tex.level = level;
  return tex;
}

function createSkyBeamFallbackTexture(scene: Scene, level: number): RawTexture {
  const width = 32;
  const height = 32;
  const data = new Uint8Array(width * height * 4);
  let offset = 0;
  for (let py = 0; py < height; py += 1) {
    const v = py / height;
    const ripple = 0.84 + 0.16 * Math.sin(v * Math.PI * 4);
    for (let px = 0; px < width; px += 1) {
      const dx = Math.abs(((px + 0.5) / width) * 2 - 1);
      const core = Math.pow(Math.max(0, 1 - dx), 3.0) * ripple;
      const halo = Math.pow(Math.max(0, 1 - dx), 1.4) * 0.45 * ripple;
      const r = clampByte((core * 245 + halo * 95) * 1);
      const g = clampByte((core * 255 + halo * 225) * 1);
      const b = clampByte((core * 255 + halo * 245) * 1);
      data[offset] = r;
      data[offset + 1] = g;
      data[offset + 2] = b;
      data[offset + 3] = 255;
      offset += 4;
    }
  }
  const tex = RawTexture.CreateRGBATexture(
    data,
    width,
    height,
    scene,
    false,
    false,
    Texture.BILINEAR_SAMPLINGMODE,
  );
  tex.name = "primal-vfx-sky-beam-tex";
  tex.wrapU = Texture.CLAMP_ADDRESSMODE;
  tex.wrapV = Texture.WRAP_ADDRESSMODE;
  tex.vScale = 2.5;
  tex.level = level;
  return tex;
}

function createSolidWhiteHdrTexture(scene: Scene, name: string, level: number): RawTexture {
  const data = new Uint8Array([
    255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255,
  ]);
  const tex = RawTexture.CreateRGBATexture(
    data,
    2,
    2,
    scene,
    false,
    false,
    Texture.NEAREST_SAMPLINGMODE,
  );
  tex.name = name;
  tex.level = level;
  return tex;
}

function createCrossedSparkMesh(name: string, size: number, scene: Scene): Mesh {
  const h = size * 0.5;
  const positions = new Float32Array([
    // Quad 1 (XY plane)
    -h,
    -h,
    0,
    h,
    -h,
    0,
    h,
    h,
    0,
    -h,
    h,
    0,
    // Quad 2 (ZY plane, rotated 90 deg)
    0,
    -h,
    -h,
    0,
    -h,
    h,
    0,
    h,
    h,
    0,
    h,
    -h,
  ]);
  const normals = new Float32Array([
    0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0,
  ]);
  const uvs = new Float32Array([0, 0, 1, 0, 1, 1, 0, 1, 0, 0, 1, 0, 1, 1, 0, 1]);
  const indices = new Uint16Array([0, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7]);
  const mesh = new Mesh(name, scene);
  const vData = new VertexData();
  vData.positions = positions;
  vData.normals = normals;
  vData.uvs = uvs;
  vData.indices = indices;
  vData.applyToMesh(mesh, false);
  return mesh;
}

interface CrossedQuadSpec {
  readonly width: number;
  readonly height: number;
  readonly yOffset: number;
  readonly yaw: number;
}

function createCrossedQuadMeshFromSpecs(
  name: string,
  specs: readonly CrossedQuadSpec[],
  scene: Scene,
): Mesh {
  const count = specs.length;
  const positions = new Float32Array(count * 12);
  const normals = new Float32Array(count * 12);
  const uvs = new Float32Array(count * 8);
  const indices = new Uint16Array(count * 6);

  for (let i = 0; i < count; i += 1) {
    const spec = specs[i];
    if (!spec) continue;
    const hw = spec.width * 0.5;
    const hh = spec.height * 0.5;
    const y0 = spec.yOffset - hh;
    const y1 = spec.yOffset + hh;
    const cy = Math.cos(spec.yaw);
    const sy = Math.sin(spec.yaw);

    const pOff = i * 12;
    positions[pOff] = -hw * cy;
    positions[pOff + 1] = y0;
    positions[pOff + 2] = hw * sy;
    positions[pOff + 3] = hw * cy;
    positions[pOff + 4] = y0;
    positions[pOff + 5] = -hw * sy;
    positions[pOff + 6] = hw * cy;
    positions[pOff + 7] = y1;
    positions[pOff + 8] = -hw * sy;
    positions[pOff + 9] = -hw * cy;
    positions[pOff + 10] = y1;
    positions[pOff + 11] = hw * sy;

    for (let v = 0; v < 4; v += 1) {
      normals[pOff + v * 3] = sy;
      normals[pOff + v * 3 + 1] = 0;
      normals[pOff + v * 3 + 2] = cy;
    }

    const uOff = i * 8;
    uvs[uOff] = 0;
    uvs[uOff + 1] = 0;
    uvs[uOff + 2] = 1;
    uvs[uOff + 3] = 0;
    uvs[uOff + 4] = 1;
    uvs[uOff + 5] = 1;
    uvs[uOff + 6] = 0;
    uvs[uOff + 7] = 1;

    const base = i * 4;
    const iOff = i * 6;
    indices[iOff] = base;
    indices[iOff + 1] = base + 1;
    indices[iOff + 2] = base + 2;
    indices[iOff + 3] = base;
    indices[iOff + 4] = base + 2;
    indices[iOff + 5] = base + 3;
  }

  const mesh = new Mesh(name, scene);
  const vData = new VertexData();
  vData.positions = positions;
  vData.normals = normals;
  vData.uvs = uvs;
  vData.indices = indices;
  vData.applyToMesh(mesh, false);
  return mesh;
}

function createCrossedQuadMesh(
  name: string,
  width: number,
  height: number,
  planeCount: number,
  scene: Scene,
  yawOffset = 0,
): Mesh {
  const count = Math.max(1, planeCount);
  const specs: CrossedQuadSpec[] = [];
  for (let i = 0; i < count; i += 1) {
    specs.push({
      width,
      height,
      yOffset: 0,
      yaw: yawOffset + (i * Math.PI) / count,
    });
  }
  return createCrossedQuadMeshFromSpecs(name, specs, scene);
}

const CAMPFIRE_CROSSED_FLAME_SPECS: readonly CrossedQuadSpec[] = [
  { width: 1.08, height: 1.28, yOffset: 0.04, yaw: 0 },
  { width: 0.98, height: 1.16, yOffset: 0, yaw: Math.PI / 3 },
  { width: 0.88, height: 1.02, yOffset: -0.06, yaw: (Math.PI * 2) / 3 },
];

function sampleTerrainVertexColor(
  vx: number,
  vz: number,
  vy: number,
  ny: number,
  outRgb: [number, number, number],
): void {
  const biome = sampleBiome(vx, vz);
  const riverDist = Math.abs(vz - sampleRiverCenterZ(vx));
  const obeliskDist = Math.hypot(vx - OBELISK_POS.x, vz - OBELISK_POS.z);

  let r: number;
  let g: number;
  let b: number;

  if (vy < -0.55) {
    // Deep turquoise coastal seabed
    r = 0.14;
    g = 0.44;
    b = 0.5;
  } else if (vy < 0.48) {
    // Wet darkened shoreline sand (#8B7456) with glistening shore band or smooth river stones
    if (biome === "emerald-jungle" && riverDist < 12) {
      r = 0.4;
      g = 0.48;
      b = 0.38;
    } else {
      const wetT = smoothstep01((vy + 0.55) / 1.03);
      r = lerp(0.39, 0.63, wetT);
      g = lerp(0.41, 0.53, wetT);
      b = lerp(0.37, 0.39, wetT);
    }
  } else if (obeliskDist < 15.5 || (biome === "obelisk-plateau" && vy > 13.4)) {
    // Ancient basalt Obelisk terrace with subtle ceremonial teal-stone inner ring
    const onRing = obeliskDist > 6.2 && obeliskDist < 8.4;
    r = onRing ? 0.25 : 0.31;
    g = onRing ? 0.4 : 0.34;
    b = onRing ? 0.45 : 0.34;
  } else if (ny < 0.9 && vy > 3.0) {
    // Stratified volcanic/highland weathered slate cliff rock (#555B5E)
    const strataBand = Math.sin(vy * 2.2 + vx * 0.12) * 0.032;
    r = 0.33 + strataBand;
    g = 0.36 + strataBand;
    b = 0.37 + strataBand * 0.9;
  } else if (biome === "south-beach" || vy < 1.95) {
    // Warm sunlit pebbled golden South Beach sand (#C9AE86 -> #E3D0AE)
    const dryT = smoothstep01((vy - 0.48) / 1.15);
    r = lerp(0.68, 0.88, dryT);
    g = lerp(0.57, 0.77, dryT);
    b = lerp(0.41, 0.54, dryT);
  } else if (biome === "emerald-jungle") {
    // Rich mossy tropical jungle soil & deep emerald undergrowth turf
    const nearRiver = riverDist < 14;
    r = nearRiver ? 0.23 : 0.27;
    g = nearRiver ? 0.46 : 0.49;
    b = nearRiver ? 0.24 : 0.2;
  } else {
    // Sunlit warm olive-gold Highland Meadow (#6C7E32)
    r = 0.44;
    g = 0.52;
    b = 0.22;
  }

  // Paint Artifact Cave basalt corridor & interior chamber floor with craggy basalt micro-contrast (#1c2228 - #38424d)
  const caveEx = ARTIFACT_CAVE_SPEC.entranceX;
  const caveEz = ARTIFACT_CAVE_SPEC.entranceZ;
  const caveDx = ARTIFACT_CAVE_SPEC.pedestalX - caveEx;
  const caveDz = ARTIFACT_CAVE_SPEC.pedestalZ - caveEz;
  const caveLenSq = caveDx * caveDx + caveDz * caveDz || 1;
  const caveT = clamp01(((vx - caveEx) * caveDx + (vz - caveEz) * caveDz) / caveLenSq);
  const caveSegDist = Math.hypot(vx - (caveEx + caveDx * caveT), vz - (caveEz + caveDz * caveT));
  if (caveSegDist < 8.5) {
    const caveBlend = 1 - smoothstep01((caveSegDist - 5.6) / 2.9);
    const basaltCrag =
      Math.sin(vx * 0.95 + vz * 0.72) * 0.45 +
      Math.cos(vx * 1.65 - vz * 1.25) * 0.35 +
      Math.sin((vx - vz) * 2.4) * 0.2;
    const basaltRidge = clamp01(0.5 + basaltCrag * 0.5);
    const caveR = lerp(0.115, 0.205, basaltRidge);
    const caveG = lerp(0.135, 0.23, basaltRidge);
    const caveB = lerp(0.16, 0.265, basaltRidge);
    r = lerp(r, caveR, caveBlend);
    g = lerp(g, caveG, caveBlend);
    b = lerp(b, caveB, caveBlend);
  }

  const macroVar =
    (Math.sin(vx * 0.09 + vz * 0.07) * 0.5 + Math.cos(vx * 0.14 - vz * 0.11) * 0.5) * 0.032;
  outRgb[0] = clamp01(r + macroVar);
  outRgb[1] = clamp01(g + macroVar * 0.95);
  outRgb[2] = clamp01(b + macroVar * 0.8);
}

/**
 * Computes normalized 3-biome terrain splat weights packed into `uv2`:
 * `outWeights[0] = sandWeight`, `outWeights[1] = cliffWeight` (with `grassWeight = 1 - sand - cliff`).
 */
function sampleTerrainSplatWeights(
  vx: number,
  vz: number,
  vy: number,
  ny: number,
  outWeights: [number, number],
): void {
  const biome = sampleBiome(vx, vz);
  const riverDist = Math.abs(vz - sampleRiverCenterZ(vx));
  const obeliskDist = Math.hypot(vx - OBELISK_POS.x, vz - OBELISK_POS.z);

  const caveEx = ARTIFACT_CAVE_SPEC.entranceX;
  const caveEz = ARTIFACT_CAVE_SPEC.entranceZ;
  const caveDx = ARTIFACT_CAVE_SPEC.pedestalX - caveEx;
  const caveDz = ARTIFACT_CAVE_SPEC.pedestalZ - caveEz;
  const caveLenSq = caveDx * caveDx + caveDz * caveDz || 1;
  const caveT = clamp01(((vx - caveEx) * caveDx + (vz - caveEz) * caveDz) / caveLenSq);
  const caveSegDist = Math.hypot(vx - (caveEx + caveDx * caveT), vz - (caveEz + caveDz * caveT));

  // 1. Coastal cliff / basalt rock weight (steep highland slopes, Obelisk terrace, Artifact Cave)
  let cliffW = smoothstep01((0.91 - ny) / 0.14) * smoothstep01((vy - 2.1) / 1.4);
  if (obeliskDist < 17.5 || (biome === "obelisk-plateau" && vy > 12.8)) {
    const obeliskW = Math.max(
      1 - smoothstep01((obeliskDist - 13.5) / 4.0),
      biome === "obelisk-plateau" ? smoothstep01((vy - 12.8) / 1.2) : 0,
    );
    cliffW = Math.max(cliffW, obeliskW);
  }
  if (caveSegDist < 9.2) {
    const caveW = 1 - smoothstep01((caveSegDist - 6.0) / 3.2);
    cliffW = Math.max(cliffW, caveW);
  }
  cliffW = clamp01(cliffW);

  // 2. Golden beach sand weight (coastal shelf, South Beach dunes & shallow sandy riverbanks)
  let sandW = 0;
  if (vy < 1.1) {
    sandW = 1;
  } else if (biome === "south-beach") {
    sandW = 1 - smoothstep01((vy - 1.65) / 1.45);
  } else if (vy < 2.25) {
    sandW = 1 - smoothstep01((vy - 0.9) / 1.35);
  }
  if (biome === "emerald-jungle" && riverDist < 8.5 && vy < 0.85) {
    sandW = Math.max(sandW, (1 - smoothstep01((riverDist - 4.0) / 4.5)) * 0.55);
  }
  sandW = clamp01(sandW) * (1 - cliffW);

  outWeights[0] = sandW;
  outWeights[1] = cliffW;
}

function getResourceBatchKey(kind: ResourceNodeKind, x: number, z: number): ResourceBatchKey {
  switch (kind) {
    case "palm-tree":
      return sampleBiome(x, z) === "south-beach" ? "palm-tree" : "jungle-tree";
    case "boulder":
      return "island-boulder";
    case "berry-bush":
      return "berry-bush";
    case "beach-stone":
      return "beach-stone";
    case "metal-node":
      return "metal-node";
    case "silica-pearl":
      return "silica-pearl";
  }
}

function getResourceModelId(kind: ResourceNodeKind, x: number, z: number): PrimalModelId | null {
  switch (kind) {
    case "palm-tree":
      return sampleBiome(x, z) === "south-beach" ? "palm-tree" : "jungle-tree";
    case "boulder":
      return "island-boulder";
    case "berry-bush":
      return "berry-bush";
    case "beach-stone":
    case "metal-node":
    case "silica-pearl":
      return null;
  }
}

function getStructureModelId(kind: StructureKind): PrimalModelId | null {
  switch (kind) {
    case "campfire":
      return "campfire";
    case "thatch-hut":
      return "thatch-hut";
    case "wood-shelter":
      return "wood-shelter";
    case "storage-box":
      return "storage-box";
    case "mortar-pestle":
      return "mortar-pestle";
    case "refining-forge":
      return "refining-forge";
    case "smithy":
      return "smithy";
    case "foundation":
    case "wall":
    case "doorframe":
    case "roof":
      return null;
  }
}

function getResourceShadowRadius(kind: ResourceNodeKind): number {
  switch (kind) {
    case "palm-tree":
      return 3.8;
    case "boulder":
      return 3.0;
    case "metal-node":
      return 3.2;
    case "berry-bush":
      return 1.85;
    case "beach-stone":
    case "silica-pearl":
      return 0;
  }
}

function getStructureShadowRadius(kind: StructureKind): number {
  switch (kind) {
    case "campfire":
      return 1.6;
    case "mortar-pestle":
      return 0.9;
    case "storage-box":
      return 1.85;
    case "smithy":
      return 2.1;
    case "refining-forge":
      return 2.35;
    case "thatch-hut":
      return 4.9;
    case "wood-shelter":
      return 5.4;
    case "foundation":
      return 4.2;
    case "wall":
    case "doorframe":
    case "roof":
      return 0;
  }
}

function getCompiledTreeBoost(batch: ResourceNodeBatch): number {
  if (!batch.usingCompiled) {
    return 1;
  }
  if (batch.modelId === "jungle-tree") {
    return 1.26;
  }
  if (batch.modelId === "palm-tree") {
    return 1.16;
  }
  return 1;
}

function sampleShorelineRadiusAtAngle(angle: number): number {
  const cosA = Math.cos(angle);
  const sinA = Math.sin(angle);
  const nominal = sampleCoastRadius(cosA, sinA);
  let lo = Math.max(40, nominal - 18);
  let hi = nominal + 8;
  // Refine exact WATER_Y zero-crossing along radial ray
  for (let iter = 0; iter < 6; iter += 1) {
    const mid = (lo + hi) * 0.5;
    if (sampleTerrainHeight(cosA * mid, sinA * mid) > WATER_Y) {
      lo = mid;
    } else {
      hi = mid;
    }
  }
  return (lo + hi) * 0.5;
}

function writeTrsToBuffer(
  buf: Float32Array,
  index: number,
  x: number,
  y: number,
  z: number,
  rx: number,
  ry: number,
  rz: number,
  sx: number,
  sy: number,
  sz: number,
): void {
  SCRATCH_SCALE.set(sx, sy, sz);
  Quaternion.FromEulerAnglesToRef(rx, ry, rz, SCRATCH_QUAT);
  SCRATCH_POS.set(x, y, z);
  Matrix.ComposeToRef(SCRATCH_SCALE, SCRATCH_QUAT, SCRATCH_POS, SCRATCH_MATRIX);
  SCRATCH_MATRIX.copyToArray(buf, index * 16);
}

interface MaterialShadowInspect {
  readonly alpha?: number;
  readonly disableLighting?: boolean;
  readonly unlit?: boolean;
  needAlphaBlending?: () => boolean;
}

function isEligibleStructureShadowMesh(mesh: AbstractMesh): boolean {
  if (mesh.getTotalVertices() <= 0) {
    return false;
  }
  if (STRUCTURE_SHADOW_SKIP_PATTERN.test(mesh.name)) {
    return false;
  }
  const mat = mesh.material as MaterialShadowInspect | null;
  if (mat) {
    if (mat.disableLighting === true || mat.unlit === true) {
      return false;
    }
    if (typeof mat.alpha === "number" && mat.alpha < 0.99) {
      return false;
    }
    if (typeof mat.needAlphaBlending === "function" && mat.needAlphaBlending()) {
      return false;
    }
  }
  return true;
}

function computeMeshShadowHullScore(mesh: AbstractMesh): number {
  const ext = mesh.getBoundingInfo().boundingBox.extendSize;
  const vol = ext.x * ext.y * ext.z * 8;
  const diag = Math.hypot(ext.x, ext.y, ext.z) * 2;
  // Prefer physically large walls/roofs/bodies over tiny high-poly rivets or fittings
  return vol * 10 + diag + mesh.getTotalVertices() * 1e-4;
}

export interface PrimalWorldBuilderOptions {
  /** Default `false` (synchronous constructor). Pass `true` for staged progressive startup. */
  readonly deferBuild?: boolean;
}

interface EnvironmentRig {
  readonly environmentTex: BaseTexture;
  readonly hemiLight: HemisphericLight;
  readonly sunLight: DirectionalLight;
  readonly campfireLight: PointLight;
  readonly torchLight: PointLight;
  readonly skyDomeBaseMesh: Mesh;
  readonly skyDomeBaseMat: StandardMaterial;
  readonly skyDomeBlendMesh: Mesh;
  readonly skyDomeBlendMat: StandardMaterial;
  readonly skyDomeTextures: Readonly<Record<SkyDomePhase, Texture>> | null;
  readonly skyHaze: SkyHazeState;
  readonly starfieldMat: StandardMaterial;
  readonly starfieldMesh: Mesh;
  readonly sunDiscMesh: Mesh;
  readonly sunCoronaMat: StandardMaterial;
  readonly moonDiscMesh: Mesh;
}

interface ProceduralTexturePack {
  readonly woodGrainTex: RawTexture;
  readonly stoneTex: SurfaceTexturePair;
  readonly metalOreTex: SurfaceTexturePair;
  readonly grassCutoutTex: BaseTexture;
  readonly cliffRockTex: SurfaceTexturePair;
  readonly thatchTex: SurfaceTexturePair;
  readonly dressedStoneTex: SurfaceTexturePair;
  readonly terrainPbrTex: TerrainPbrTextures | null;
  readonly waterNormalTex: RawTexture;
  readonly shoreFoamTex: RawTexture;
  readonly firePoolTex: RawTexture;
}

interface TerrainStageRig {
  readonly terrainMat: PBRMaterial;
  readonly waterMat: StandardMaterial;
  readonly oceanPlugin: PrimalOceanPlugin;
  readonly shoreFoamMat: StandardMaterial;
  readonly shoreFoamTex: RawTexture;
  readonly shoreFoamMesh: Mesh;
  readonly obeliskRingMat: StandardMaterial;
  readonly obeliskTerminalRing: Mesh;
  readonly obeliskMotesMesh: Mesh;
  readonly obeliskMoteMatrices: Float32Array;
  readonly underwaterBubblesRoot: TransformNode;
  readonly underwaterBubblesMesh: Mesh;
  readonly underwaterBubbleMatrices: Float32Array;
  readonly artifactCaveRoot: TransformNode;
  readonly artifactCaveCrystal: Mesh;
  readonly rainRoot: TransformNode;
  readonly rainLayerA: Mesh;
  readonly rainLayerB: AbstractMesh;
  readonly firePoolMat: StandardMaterial;
  readonly campfireParticlesRoot: TransformNode;
  readonly campfireEmbersMesh: Mesh;
  readonly campfireEmberMatrices: Float32Array;
  readonly propShadowsMesh: Mesh;
  readonly propShadowMatrices: Float32Array;
  readonly pebbleMesh: Mesh;
  readonly pebbleMatrices: Float32Array;
  readonly pebbleColors: Float32Array;
  readonly pebbleAnchors: readonly PebbleAnchor[];
  readonly grassTuftsMesh: Mesh;
  readonly grassMat: StandardMaterial;
  readonly grassTuftMatrices: Float32Array;
  readonly grassTuftAnchors: readonly GroundPropAnchor[];
  readonly driftwoodMesh: Mesh;
  readonly driftwoodMatrices: Float32Array;
  readonly driftwoodAnchors: readonly GroundPropAnchor[];
  readonly obeliskRoot: TransformNode;
  readonly beachStoneProto: Mesh;
  readonly metalRockProto: Mesh;
  readonly metalRockMat: PBRMaterial;
  readonly metalVeinProto: Mesh;
  readonly pearlShellProto: Mesh;
  readonly pearlCoreProto: Mesh;
  readonly modularTierMats: Readonly<Record<StructureTier, PBRMaterial>>;
  readonly modularTrimMat: PBRMaterial;
  readonly modularDoorMat: PBRMaterial;
  readonly fieldJournalAuraMat: StandardMaterial;
  readonly beaconTierMats: Readonly<Record<BeaconTier, StandardMaterial>>;
  readonly beaconCoreMat: StandardMaterial;
  readonly campfireVolumetricFlameMat: StandardMaterial;
  readonly deathBeaconRoot: TransformNode;
  readonly deathBeaconDiamond: Mesh;
  readonly placementRoot: TransformNode;
  readonly placementGhostMat: StandardMaterial;
  readonly placementGhosts: Readonly<Record<StructureKind, Mesh>>;
}

/**
 * Builds and synchronizes the 3D Island world, procedural IBL, 24-hour Day–Night + Weather lighting rig,
 * 3-Obelisk skyline, animated ocean & organic shore foam, ThinInstance foliage & shadows,
 * compiled `.glb` resource nodes, placed structures, and beacons.
 */
export class PrimalWorldBuilder {
  private readonly scene: Scene;
  private readonly catalog: PrimalModelCatalog;
  private readonly isWebGl: boolean;
  private readonly worldRoot: TransformNode;

  // Staged progressive startup rigs (null until their build stage runs)
  private env: EnvironmentRig | null = null;
  private procTextures: ProceduralTexturePack | null = null;
  private terrainSplatTextures: TerrainSplatTextures | null = null;
  private world: TerrainStageRig | null = null;
  private campfireFlameTex: Texture | null = null;
  private skyBeamTex: Texture | null = null;
  private environmentBuilt = false;
  private texturesBuilt = false;
  private terrainBuilt = false;
  private shaderWarmupActive = false;

  // 4-Light steady Babylon budget tracking
  private campfireLightActive = false;
  private torchLightActive = false;
  private pointLightToggleGeneration = 0;

  // Player-centered 2048x2048 directional ShadowGenerator (null safely in headless NullEngine)
  // Reserved strictly for hero dinos, placed camp structures/stations, and the 3P survivor.
  private shadowGenerator: ShadowGenerator | null = null;
  // WebGL2 Half-Res SSAO2 Ambient Occlusion pipeline (null safely in headless NullEngine or unsupported WebGL contexts)
  private ssaoPipeline: SSAO2RenderingPipeline | null = null;
  // WebGL2 DefaultRenderingPipeline (ACES Filmic + Half-Res HDR Bloom + Vignette + FXAA; null in headless NullEngine)
  private renderPipeline: DefaultRenderingPipeline | null = null;
  private terrainSplatPlugin: PrimalTerrainSplatPlugin | null = null;
  private readonly shadowCasters = new Set<AbstractMesh>();
  private readonly structureShadowCasters = new Set<AbstractMesh>();
  private readonly activeDynamicShadowCasters = new Set<AbstractMesh>();
  private readonly canopyShadowCasters = new Set<AbstractMesh>();
  private readonly shadowCandidateIndices: number[] = [];
  private readonly shadowCandidateDistSq: number[] = [];
  private readonly selectedShadowIndexSet = new Set<number>();
  private shadowCastersDirty = false;
  private lastShadowFilterX = Number.NaN;
  private lastShadowFilterZ = Number.NaN;
  private lastShadowFilterTime = Number.NEGATIVE_INFINITY;
  private lastShadowSnapX = Number.NaN;
  private lastShadowSnapY = Number.NaN;
  private lastShadowSnapZ = Number.NaN;

  // Tracked disposables
  private readonly textures: BaseTexture[] = [];
  private readonly materials: (StandardMaterial | PBRMaterial)[] = [];
  private readonly frozenPbrMats = new Set<Material>();
  private lastFrozenEnvIntensity = -1;
  private readonly staticMeshes: Mesh[] = [];
  private readonly fallbackMaterials: StandardMaterial[] = [];

  // Shared environment & landmark runtime state
  private skyDomeState: SkyDomeBlendState = { base: "day", blend: "day", blendAlpha: 0 };
  private readonly obeliskRingMeshes: Mesh[] = [];
  private readonly volcanoSmokePuffs: InstancedMesh[] = [];
  private readonly pteranodons: SoaringPteranodon[] = [];

  // Underwater immersion state
  private underwaterVisualActive = false;

  // Highland Artifact Cave cull state
  private lastArtifactCaveReady = true;
  private lastArtifactCaveVisible = true;

  // Weather Rain VFX & lightning/wet-terrain state
  private lastTerrainWet = false;
  private lastLightningActive = false;

  // Campfire particle runtime state
  private lastCampfireEmberUploadSec = Number.NEGATIVE_INFINITY;
  private readonly campfireSmokes: InstancedMesh[] = [];

  // Grounded ThinInstance contact shadow & ground cover dirty state
  private propShadowsDirty = false;
  private readonly foliageLeafMats = new Set<FoliageLeafMaterial>();
  private lastFoliageTranslucencyScale = 1;
  private grassTuftsDirty = false;
  private groundClutterDirty = false;
  private lastPropFilterX = Number.NaN;
  private lastPropFilterZ = Number.NaN;

  // Alien Obelisk compiled state
  private obeliskInstance: ModelInstance | null = null;
  private obeliskFallbacks: Mesh[] = [];
  private obeliskUsingCompiled = false;
  // Red & Blue obelisks: procedural stand-ins until the shared alien-obelisk model loads, then tinted copies
  private readonly distantObeliskFallbacks: Mesh[] = [];
  private readonly distantObeliskFallbackMats: (StandardMaterial | PBRMaterial)[] = [];
  private readonly distantObeliskInstances: ModelInstance[] = [];
  private readonly farHaze = new FarHazeState();
  private metalNodeUsingBoulder = false;
  // Unfogged additive light shafts, hidden while the camera is under water
  private readonly skyBeamMeshes: Mesh[] = [];

  // Prototype meshes & disposable fallback materials (purged once .glb models load)
  private boulderProto: Mesh | null = null;
  private bushFoliageProto: Mesh | null = null;
  private bushBerryProto: Mesh | null = null;
  private boulderFallbackMat: StandardMaterial | null = null;
  private bushFallbackMat: StandardMaterial | null = null;
  private berryFallbackMat: StandardMaterial | null = null;
  private palmFallbackTrunkMat: StandardMaterial | null = null;
  private palmFallbackCrownMat: StandardMaterial | null = null;
  private jungleFallbackTrunkMat: StandardMaterial | null = null;
  private jungleFallbackCrownMat: StandardMaterial | null = null;
  private campfireFallbackStoneMat: StandardMaterial | null = null;
  private campfireFallbackWoodMat: StandardMaterial | null = null;
  private hutFallbackTimberMat: StandardMaterial | null = null;
  private hutFallbackThatchMat: StandardMaterial | null = null;
  private storageBoxWoodMat: StandardMaterial | null = null;
  private storageBoxIronMat: StandardMaterial | null = null;
  private beaconFallbackHullMat: StandardMaterial | null = null;
  private stationFallbackStoneMat: StandardMaterial | null = null;
  private stationFallbackMetalMat: StandardMaterial | null = null;
  private stationFallbackEmberMat: StandardMaterial | null = null;
  private fieldJournalFallbackStoneMat: StandardMaterial | null = null;

  // Dynamic world collections reconciled with PrimalSnapshot
  private readonly resourceBatches = new Map<ResourceBatchKey, ResourceNodeBatch>();
  private readonly nodeVisuals = new Map<string, ResourceNodeVisual>();
  private readonly structureVisuals = new Map<string, StructureVisual>();
  private readonly beaconVisuals = new Map<string, BeaconVisual>();
  private readonly fieldJournalVisuals = new Map<string, FieldJournalVisual>();
  private readonly seenStructureIds = new Set<string>();
  private lastNodesRef: readonly ResourceNodeSnapshot[] | null = null;
  private activeShakingCount = 0;

  private lastWorldRevision = -1;
  private lastLightingMinute = -1;
  private lastWeather: WeatherKind = "clear";
  private lastSunVisible = 1;
  private lastMoonVisible = 0;
  private lastSunEnabled: boolean | null = null;
  private lastMoonEnabled: boolean | null = null;
  private lastStarsEnabled: boolean | null = null;
  private lastRainEnabled = false;
  private lastCampfireParticlesEnabled = false;
  private lastDeathBeaconActive = false;
  private lastPlacementKind: StructureKind | null = null;
  private lastPlacementColorMode: "invalid" | "valid" | "snapped" | null = null;
  private lastPlacementYawInputX = Number.NaN;
  private lastPlacementYawInputZ = Number.NaN;
  private lastPlacementYawRaw = Number.NaN;
  private lastPlacementStructuresRef: readonly StructureSnapshot[] | null = null;
  private lastPlacementResolvedYaw = 0;
  private modelsUpgraded = false;
  private disposed = false;

  constructor(scene: Scene, catalog: PrimalModelCatalog, options?: PrimalWorldBuilderOptions) {
    this.scene = scene;
    this.catalog = catalog;
    this.isWebGl = canUseWebGlEnvironment(scene);
    this.worldRoot = new TransformNode("primal-world-root", scene);

    scene.skipPointerMovePicking = true;
    scene.skipPointerDownPicking = true;
    scene.skipPointerUpPicking = true;
    scene.constantlyUpdateMeshUnderPointer = false;

    if (options?.deferBuild !== true) {
      this.buildEnvironmentAndPipelines();
      this.buildProceduralTextures();
      this.buildTerrainAndOcean();
    }
  }

  /**
   * Stage 1a: Builds procedural IBL, ACES Filmic tone mapping, fog, steady 4-light rig,
   * WebGL2 ShadowGenerator / SSAO2 / HDR pipelines, and dual-layer crossfading sky domes.
   */
  buildEnvironmentAndPipelines(): void {
    if (this.disposed || this.environmentBuilt) {
      return;
    }
    this.environmentBuilt = true;

    const scene = this.scene;
    const isWebGl = this.isWebGl;

    // Procedural IBL environment texture so PBR metals & structures never render pitch-black
    const environmentTex = createIslandEnvironmentIbl(scene);
    scene.environmentTexture = environmentTex;
    scene.environmentIntensity = 0.82;

    // ACES Filmic tone mapping + cinematic vignette for rich highlights, deep shadows & atmospheric depth
    const ip = scene.imageProcessingConfiguration;
    ip.toneMappingEnabled = true;
    ip.toneMappingType = ImageProcessingConfiguration.TONEMAPPING_ACES;
    ip.contrast = HDR_CONTRAST;
    ip.exposure = HDR_EXPOSURE;
    ip.vignetteEnabled = true;
    ip.vignetteWeight = HDR_VIGNETTE_WEIGHT;
    ip.vignetteStretch = HDR_VIGNETTE_STRETCH;
    ip.vignetteColor = HDR_VIGNETTE_COLOR.clone();

    // Fog & clear color initialized to tropical morning (warm-azure coastal aerial perspective)
    scene.fogMode = Scene.FOGMODE_LINEAR;
    scene.fogStart = 56;
    scene.fogEnd = 245;
    scene.fogColor = Color3.FromHexString("#c4e0f2");
    scene.clearColor = new Color4(0.122, 0.345, 0.69, 1);

    // 1. Hemispheric Sky/Ground Light (permanently enabled)
    const hemiLight = new HemisphericLight("primal-hemi", new Vector3(0.1, 1, 0.1), scene);
    hemiLight.intensity = 0.48;

    // 2. Directional Sun / Moon Light (permanently enabled, with tight player-centered shadow frustum)
    const sunLight = new DirectionalLight(
      "primal-sun",
      new Vector3(-0.54, -0.72, -0.44).normalize(),
      scene,
    );
    sunLight.intensity = 1.96;
    sunLight.shadowMinZ = 1;
    sunLight.shadowMaxZ = 120;
    sunLight.autoCalcShadowZBounds = false;
    sunLight.autoUpdateExtends = false;
    sunLight.shadowOrthoScale = SHADOW_ORTHO_SCALE;
    sunLight.orthoLeft = -SHADOW_ORTHO_HALF;
    sunLight.orthoRight = SHADOW_ORTHO_HALF;
    sunLight.orthoTop = SHADOW_ORTHO_HALF;
    sunLight.orthoBottom = -SHADOW_ORTHO_HALF;
    sunLight.position.set(30, 56, -40);

    // Create 2048x2048 fast hardware PCF directional ShadowGenerator, Half-Res SSAO2 & HDR Bloom/Vignette/FXAA pipeline only on WebGL2 (skipped safely in NullEngine)
    if (isWebGl) {
      const sg = new ShadowGenerator(SHADOW_MAP_SIZE, sunLight);
      sg.usePercentageCloserFiltering = true;
      sg.filteringQuality = SHADOW_FILTERING_QUALITY;
      sg.frustumEdgeFalloff = SHADOW_FRUSTUM_EDGE_FALLOFF;
      sg.bias = 0.0008;
      sg.normalBias = 0.025;
      sg.darkness = 0.22;
      this.shadowGenerator = sg;

      const pipelineCameras = scene.activeCamera ? [scene.activeCamera] : scene.cameras;
      if (pipelineCameras.length > 0) {
        try {
          if (SSAO2RenderingPipeline.IsSupported) {
            const ssao = new SSAO2RenderingPipeline(
              "primal-ssao2-pipeline",
              scene,
              { ssaoRatio: 0.5, blurRatio: 0.5 },
              pipelineCameras,
              false,
            );
            ssao.radius = 1.9;
            ssao.totalStrength = SSAO_TOTAL_STRENGTH;
            ssao.samples = 8;
            ssao.maxZ = SSAO_MAX_DISTANCE;
            ssao.minZAspect = 0.2;
            ssao.expensiveBlur = false;
            this.ssaoPipeline = ssao;
          }
        } catch {
          this.ssaoPipeline = null;
        }

        const pipeline = new DefaultRenderingPipeline(
          "primal-hdr-pipeline",
          true,
          scene,
          pipelineCameras,
        );
        pipeline.imageProcessingEnabled = true;
        pipeline.imageProcessing.toneMappingEnabled = true;
        pipeline.imageProcessing.toneMappingType = ImageProcessingConfiguration.TONEMAPPING_ACES;
        pipeline.imageProcessing.contrast = HDR_CONTRAST;
        pipeline.imageProcessing.exposure = HDR_EXPOSURE;
        pipeline.imageProcessing.vignetteEnabled = true;
        pipeline.imageProcessing.vignetteWeight = HDR_VIGNETTE_WEIGHT;
        pipeline.imageProcessing.vignetteStretch = HDR_VIGNETTE_STRETCH;
        pipeline.imageProcessing.vignetteColor = HDR_VIGNETTE_COLOR.clone();
        pipeline.bloomEnabled = true;
        pipeline.bloomThreshold = HDR_BLOOM_THRESHOLD;
        pipeline.bloomWeight = HDR_BLOOM_WEIGHT;
        pipeline.bloomKernel = HDR_BLOOM_KERNEL;
        pipeline.bloomScale = HDR_BLOOM_SCALE;
        pipeline.fxaaEnabled = true;
        this.renderPipeline = pipeline;
      }
    }

    // 3. Steady-State Campfire / Forge PointLight (permanently enabled at intensity=0 when off -> zero shader recompile!)
    const campfireLight = new PointLight("primal-campfire-light", new Vector3(0, -100, 0), scene);
    campfireLight.diffuse = COLOR_CAMPFIRE_LIGHT.clone();
    campfireLight.specular = COLOR_CAMPFIRE_SPEC.clone();
    campfireLight.range = CAMPFIRE_LIGHT_RANGE;
    campfireLight.intensity = 0;

    // 4. Steady-State Held Torch PointLight (permanently enabled at intensity=0 when off -> zero shader recompile!)
    const torchLight = new PointLight("primal-torch-light", new Vector3(0, -100, 0), scene);
    torchLight.diffuse = COLOR_TORCH_LIGHT.clone();
    torchLight.specular = COLOR_TORCH_SPEC.clone();
    torchLight.range = TORCH_LIGHT_RANGE;
    torchLight.intensity = 0;

    // Dual-layer crossfading photorealistic 360° volumetric cloud sky domes, soft horizon haze, starfield, sun corona & moon disc
    const sky = this.buildSkyAndClouds(isWebGl);
    this.env = {
      environmentTex,
      hemiLight,
      sunLight,
      campfireLight,
      torchLight,
      skyDomeBaseMesh: sky.skyDomeBaseMesh,
      skyDomeBaseMat: sky.skyDomeBaseMat,
      skyDomeBlendMesh: sky.skyDomeBlendMesh,
      skyDomeBlendMat: sky.skyDomeBlendMat,
      skyDomeTextures: sky.skyDomeTextures,
      skyHaze: sky.skyHaze,
      starfieldMat: sky.starfieldMat,
      starfieldMesh: sky.starfieldMesh,
      sunDiscMesh: sky.sunDisc,
      sunCoronaMat: sky.sunCoronaMat,
      moonDiscMesh: sky.moonDisc,
    };
  }

  /**
   * Stage 1b: Synthesizes shared procedural textures and initiates deduplicated WebP/PNG URL loads.
   * On WebGL2, skips unused basalt textures and redundant 512x512 procedural terrain diffuse/bump maps
   * while reusing a single URL load for coastal cliff rock (shared with terrain splat) and VFX sprites.
   */
  buildProceduralTextures(): void {
    if (this.disposed || this.texturesBuilt) {
      return;
    }
    if (!this.environmentBuilt) {
      this.buildEnvironmentAndPipelines();
    }
    this.texturesBuilt = true;

    const scene = this.scene;
    const isWebGl = this.isWebGl;

    const woodGrainTex = createWoodGrainTexture(scene);
    const stoneTex = createStratifiedStoneTextures(scene);
    const metalOreTex = createMetallicOreTextures(scene);
    const thatchTex = createWovenThatchTextures(scene);
    const dressedStoneTex = createDressedStoneTextures(scene);
    const terrainPbrTex = isWebGl ? null : createTerrainPbrTextures(scene);
    const waterNormalTex = createWaterWaveNormalTexture(scene);
    const shoreFoamTex = createShoreFoamTexture(scene);
    const firePoolTex = createAdditiveRadialGlowTexture(
      scene,
      "primal-fire-pool-tex",
      255,
      142,
      46,
      1.9,
      1.45,
    );

    const grassCutoutTex: BaseTexture = isWebGl
      ? (() => {
          const tex = new Texture(
            FOLIAGE_GRASS_CARD_ASSET.url,
            scene,
            false,
            true,
            Texture.TRILINEAR_SAMPLINGMODE,
          );
          tex.name = "primal-grass-photo-cutout-tex";
          tex.hasAlpha = true;
          tex.wrapU = Texture.CLAMP_ADDRESSMODE;
          tex.wrapV = Texture.CLAMP_ADDRESSMODE;
          return tex;
        })()
      : createMeadowGrassCutoutTexture(scene);

    // Skip unused volcanic basalt procedural textures on WebGL (keep on NullEngine for headless fallback & tests)
    const cliffRockTex: SurfaceTexturePair = isWebGl
      ? {
          albedoTex: createTiledUrlTexture(
            COASTAL_CLIFF_ALBEDO_ASSET.url,
            "primal-coastal-cliff-rock-albedo-tex",
            scene,
            3,
            3,
            true,
            1,
          ),
          normalTex: createTiledUrlTexture(
            COASTAL_CLIFF_NORMAL_ASSET.url,
            "primal-coastal-cliff-rock-normal-tex",
            scene,
            3,
            3,
            true,
            0.78,
          ),
        }
      : createVolcanicBasaltTextures(scene);

    this.textures.push(
      woodGrainTex,
      cliffRockTex.albedoTex,
      cliffRockTex.normalTex,
      stoneTex.albedoTex,
      stoneTex.normalTex,
      metalOreTex.albedoTex,
      metalOreTex.normalTex,
      grassCutoutTex,
      thatchTex.albedoTex,
      thatchTex.normalTex,
      dressedStoneTex.albedoTex,
      dressedStoneTex.normalTex,
      waterNormalTex,
      shoreFoamTex,
      firePoolTex,
    );
    if (terrainPbrTex) {
      this.textures.push(terrainPbrTex.albedoTex, terrainPbrTex.normalTex);
    }

    // 3-biome AI PBR terrain splat textures on WebGL2: reuse cliffRockTex URLs so coastal cliff loads ONCE
    if (isWebGl) {
      const sandAlbedo = createTiledUrlTexture(
        BEACH_SAND_ALBEDO_ASSET.url,
        "primal-splat-sand-albedo",
        scene,
        1,
        1,
      );
      const sandNormal = createTiledUrlTexture(
        BEACH_SAND_NORMAL_ASSET.url,
        "primal-splat-sand-normal",
        scene,
        1,
        1,
      );
      const grassAlbedo = createTiledUrlTexture(
        MEADOW_GRASS_ALBEDO_ASSET.url,
        "primal-splat-grass-albedo",
        scene,
        1,
        1,
      );
      const grassNormal = createTiledUrlTexture(
        MEADOW_GRASS_NORMAL_ASSET.url,
        "primal-splat-grass-normal",
        scene,
        1,
        1,
      );
      const caustic = createSunCausticTexture(scene);
      this.textures.push(sandAlbedo, sandNormal, grassAlbedo, grassNormal, caustic);
      this.terrainSplatTextures = {
        sandAlbedo,
        grassAlbedo,
        cliffAlbedo: cliffRockTex.albedoTex,
        sandNormal,
        grassNormal,
        cliffNormal: cliffRockTex.normalTex,
        caustic,
      };
    } else {
      this.terrainSplatTextures = null;
    }

    // Photorealistic additive VFX textures (shared with PrimalEntities3D to avoid duplicate URL loads)
    if (isWebGl) {
      const flameTex = new Texture(
        VFX_CAMPFIRE_FLAME_ASSET.url,
        scene,
        false,
        true,
        Texture.TRILINEAR_SAMPLINGMODE,
      );
      flameTex.name = "primal-vfx-campfire-flame-tex";
      flameTex.wrapU = Texture.CLAMP_ADDRESSMODE;
      flameTex.wrapV = Texture.CLAMP_ADDRESSMODE;
      flameTex.level = 1.95;
      this.campfireFlameTex = flameTex;

      const beamTex = new Texture(
        VFX_SKY_BEAM_ASSET.url,
        scene,
        false,
        true,
        Texture.TRILINEAR_SAMPLINGMODE,
      );
      beamTex.name = "primal-vfx-sky-beam-tex";
      beamTex.wrapU = Texture.CLAMP_ADDRESSMODE;
      beamTex.wrapV = Texture.WRAP_ADDRESSMODE;
      beamTex.vScale = 2.5;
      beamTex.level = 2.15;
      this.skyBeamTex = beamTex;
    } else {
      this.campfireFlameTex = createAdditiveRadialGlowTexture(
        scene,
        "primal-vfx-campfire-flame-tex",
        255,
        152,
        48,
        1.5,
        1.95,
      );
      this.skyBeamTex = createSkyBeamFallbackTexture(scene, 2.15);
    }
    this.textures.push(this.campfireFlameTex, this.skyBeamTex);

    this.procTextures = {
      woodGrainTex,
      stoneTex,
      metalOreTex,
      grassCutoutTex,
      cliffRockTex,
      thatchTex,
      dressedStoneTex,
      terrainPbrTex,
      waterNormalTex,
      shoreFoamTex,
      firePoolTex,
    };
  }

  /**
   * Stage 1c: Awaits readiness on the 6 WebP terrain splat textures and day sky dome texture on WebGL2
   * with bounded timeout and cancellation safety. Instant no-op on NullEngine.
   */
  async waitForCriticalTexturesReady(
    timeoutMs = 3500,
    yieldFrame?: () => Promise<void>,
    isCancelled?: () => boolean,
  ): Promise<void> {
    if (this.disposed || this.scene.isDisposed || !this.isWebGl) {
      return;
    }
    const criticalTextures: BaseTexture[] = [];
    if (this.env?.skyDomeTextures) {
      criticalTextures.push(this.env.skyDomeTextures.day);
    }
    if (this.terrainSplatTextures) {
      criticalTextures.push(
        this.terrainSplatTextures.sandAlbedo,
        this.terrainSplatTextures.sandNormal,
        this.terrainSplatTextures.grassAlbedo,
        this.terrainSplatTextures.grassNormal,
        this.terrainSplatTextures.cliffAlbedo,
        this.terrainSplatTextures.cliffNormal,
      );
    }
    if (criticalTextures.length === 0) {
      return;
    }

    const areAllReady = (): boolean => {
      for (let i = 0; i < criticalTextures.length; i += 1) {
        const tex = criticalTextures[i];
        if (tex && !tex.isReady()) {
          return false;
        }
      }
      return true;
    };

    if (areAllReady()) {
      return;
    }

    const startMs = typeof performance !== "undefined" ? performance.now() : Date.now();
    const maxWaitMs = Math.max(0, timeoutMs);
    const stepYield =
      yieldFrame ??
      (() =>
        new Promise<void>((resolve) => {
          setTimeout(resolve, 16);
        }));

    const isAborted = (): boolean =>
      this.disposed || this.scene.isDisposed || Boolean(isCancelled?.());

    while (!isAborted()) {
      if (areAllReady()) {
        return;
      }
      const nowMs = typeof performance !== "undefined" ? performance.now() : Date.now();
      if (nowMs - startMs >= maxWaitMs) {
        return;
      }
      await stepYield();
    }
  }

  getSharedCampfireFlameTexture(): Texture | null {
    return this.disposed ? null : this.campfireFlameTex;
  }

  getSharedSkyBeamTexture(): Texture | null {
    return this.disposed ? null : this.skyBeamTex;
  }

  /**
   * Stage 2: Builds the island heightfield terrain + splat plugin, ocean/seabed/foam/caustics,
   * horizon landmarks, Artifact Cave, ThinInstance ground clutter, resource prototypes,
   * Alien Obelisk, death beacon, and structure placement ghosts.
   */
  buildTerrainAndOcean(): void {
    if (this.disposed || this.terrainBuilt) {
      return;
    }
    if (!this.environmentBuilt) {
      this.buildEnvironmentAndPipelines();
    }
    if (!this.texturesBuilt) {
      this.buildProceduralTextures();
    }
    const env = this.env;
    const proc = this.procTextures;
    const campfireFlameTex = this.campfireFlameTex;
    const skyBeamTex = this.skyBeamTex;
    if (!env || !proc || !campfireFlameTex || !skyBeamTex) {
      return;
    }
    this.terrainBuilt = true;

    const scene = this.scene;
    const isWebGl = this.isWebGl;

    // Static indexed smooth Island terrain (3-biome AI PBR splatting + directional shadows) + reflective Fresnel ocean + organic shore foam
    const terrainMat = this.buildIslandTerrain(isWebGl, proc.terrainPbrTex);
    const ocean = this.buildOceanAndSeabed(terrainMat, proc.waterNormalTex, proc.shoreFoamTex);

    // Forward rising breath bubbles
    const underwater = this.buildUnderwaterVisuals();

    // Horizon landmarks: softened coastal cliff volcanic peak + distant Red & Blue Obelisks + soaring Pteranodons + Artifact Cave
    this.buildDistantVolcanicPeak(proc.cliffRockTex);
    this.buildDistantObelisks(skyBeamTex, proc.cliffRockTex);
    this.buildSoaringPteranodons();
    const artifactCave = this.buildArtifactCave(proc.cliffRockTex);

    // Deterministic single-mesh distance-filtered ThinInstance ground clutter (coastal pebbles/shells, alpha-cutout meadow grass & driftwood)
    const groundCover = this.buildThinInstanceGroundCover(
      proc.woodGrainTex,
      proc.stoneTex,
      proc.grassCutoutTex,
    );

    // Shared grounded contact shadow ThinInstance mesh
    const shadows = this.buildPropShadowBatch();

    // Rain weather streak volume & campfire ember/smoke pool
    const rain = this.buildRainVolume();

    const firePoolMat = new StandardMaterial("primal-fire-pool-mat", scene);
    firePoolMat.disableLighting = true;
    firePoolMat.diffuseColor = COLOR_BLACK.clone();
    firePoolMat.specularColor = COLOR_BLACK.clone();
    firePoolMat.diffuseTexture = proc.firePoolTex;
    firePoolMat.emissiveColor = Color3.FromHexString("#ff9432");
    firePoolMat.transparencyMode = Material.MATERIAL_ALPHABLEND;
    firePoolMat.alpha = 0.78;
    firePoolMat.alphaMode = Constants.ALPHA_ADD;
    firePoolMat.disableDepthWrite = true;
    firePoolMat.needDepthPrePass = false;
    firePoolMat.backFaceCulling = false;
    firePoolMat.zOffset = -1;
    this.materials.push(firePoolMat);

    const campfireParticles = this.buildCampfireParticlePool();

    // Disposable fallback materials (purged once compiled .glb models load)
    this.palmFallbackTrunkMat = this.createFallbackLitMat("primal-palm-fb-trunk", "#6e5840", 4);
    this.palmFallbackCrownMat = this.createFallbackLitMat("primal-palm-fb-crown", "#4d7c2b", 4);
    this.jungleFallbackTrunkMat = this.createFallbackLitMat("primal-jungle-fb-trunk", "#4d3d2c", 4);
    this.jungleFallbackCrownMat = this.createFallbackLitMat("primal-jungle-fb-crown", "#2b4d1d", 4);
    this.campfireFallbackStoneMat = this.createFallbackLitMat("primal-camp-fb-stone", "#5b6268", 4);
    this.campfireFallbackWoodMat = this.createFallbackLitMat("primal-camp-fb-wood", "#4a3322", 4);
    this.hutFallbackTimberMat = this.createFallbackLitMat("primal-hut-fb-timber", "#6e4b2f", 4);
    this.hutFallbackThatchMat = this.createFallbackLitMat("primal-hut-fb-thatch", "#b8985a", 4);
    this.storageBoxWoodMat = this.createFallbackLitMat("primal-storage-box-wood", "#825b38", 4);
    this.storageBoxIronMat = this.createFallbackLitMat("primal-storage-box-iron", "#353c42", 4);
    this.beaconFallbackHullMat = this.createFallbackLitMat("primal-beacon-fb-hull", "#25313d", 4);
    this.stationFallbackStoneMat = this.createFallbackLitMat(
      "primal-station-fb-stone",
      "#636c74",
      4,
    );
    this.stationFallbackMetalMat = this.createFallbackLitMat(
      "primal-station-fb-metal",
      "#4b5561",
      4,
    );
    this.stationFallbackEmberMat = this.createFallbackEmissiveMat(
      "primal-station-fb-ember",
      "#ff781c",
      false,
    );
    this.fieldJournalFallbackStoneMat = this.createFallbackLitMat(
      "primal-note-fb-stone",
      "#747b80",
      4,
    );

    // Permanent modular base building materials (unfrozen 4-light so campfire & torch illuminate walls)
    const thatchTierMat = this.createSurfaceMat("primal-modular-thatch-mat", {
      hex: "#e0bd96",
      textures: proc.thatchTex,
      roughness: 0.95,
    });
    const woodTierMat = this.createSurfaceMat("primal-modular-wood-mat", {
      hex: "#b4885f",
      albedoTex: proc.woodGrainTex,
      roughness: 0.85,
    });
    const stoneTierMat = this.createSurfaceMat("primal-modular-stone-mat", {
      hex: "#d6d2cb",
      textures: proc.dressedStoneTex,
      roughness: 0.88,
    });
    const modularTierMats: Readonly<Record<StructureTier, PBRMaterial>> = {
      thatch: thatchTierMat,
      wood: woodTierMat,
      stone: stoneTierMat,
    };
    const modularTrimMat = this.createSurfaceMat("primal-modular-trim-mat", {
      hex: "#7f6248",
      albedoTex: proc.woodGrainTex,
      roughness: 0.85,
    });
    const modularDoorMat = this.createSurfaceMat("primal-modular-door-mat", {
      hex: "#96745a",
      albedoTex: proc.woodGrainTex,
      roughness: 0.82,
    });

    const fieldJournalAuraMat = this.createEmissiveMat(
      "primal-note-aura-mat",
      "#4fe8ff",
      true,
      0.24,
    );

    const createAdditivePlasmaBeamMat = (
      name: string,
      hex: string,
      alpha: number,
      fogEnabled: boolean,
      scale = SKY_BEAM_HDR_EMISSIVE_SCALE,
    ): StandardMaterial => {
      const mat = new StandardMaterial(name, scene);
      mat.disableLighting = true;
      mat.diffuseColor = COLOR_BLACK.clone();
      mat.specularColor = COLOR_BLACK.clone();
      mat.diffuseTexture = skyBeamTex;
      mat.emissiveColor = Color3.FromHexString(hex).scale(scale);
      mat.transparencyMode = Material.MATERIAL_ALPHABLEND;
      mat.alpha = alpha;
      mat.alphaMode = Constants.ALPHA_ADD;
      mat.needDepthPrePass = false;
      mat.disableDepthWrite = true;
      mat.backFaceCulling = false;
      mat.fogEnabled = fogEnabled;
      mat.freeze();
      this.materials.push(mat);
      return mat;
    };

    const beaconTierMats: Readonly<Record<BeaconTier, StandardMaterial>> = {
      white: createAdditivePlasmaBeamMat(
        "primal-beacon-white",
        SUPPLY_BEACON_COLORS.white,
        0.9,
        true,
      ),
      green: createAdditivePlasmaBeamMat(
        "primal-beacon-green",
        SUPPLY_BEACON_COLORS.green,
        0.92,
        true,
      ),
      blue: createAdditivePlasmaBeamMat(
        "primal-beacon-blue",
        SUPPLY_BEACON_COLORS.blue,
        0.92,
        true,
      ),
      gold: createAdditivePlasmaBeamMat(
        "primal-beacon-gold",
        SUPPLY_BEACON_COLORS.gold,
        0.94,
        true,
      ),
    };
    const beaconCoreMat = createAdditivePlasmaBeamMat(
      "primal-beacon-core-mat",
      "#e8ffff",
      0.95,
      true,
      1.8,
    );

    // Permanent additive volumetric flame billboard material for roaring campfires (true HDR via diffuseTexture.level)
    const volumetricFlameMat = new StandardMaterial("primal-camp-flame-volumetric-mat", scene);
    volumetricFlameMat.disableLighting = true;
    volumetricFlameMat.diffuseColor = COLOR_BLACK.clone();
    volumetricFlameMat.specularColor = COLOR_BLACK.clone();
    volumetricFlameMat.diffuseTexture = campfireFlameTex;
    volumetricFlameMat.emissiveColor = new Color3(1.85, 1.3, 0.85);
    volumetricFlameMat.transparencyMode = Material.MATERIAL_ALPHABLEND;
    volumetricFlameMat.alpha = 0.96;
    volumetricFlameMat.alphaMode = Constants.ALPHA_ADD;
    volumetricFlameMat.needDepthPrePass = false;
    volumetricFlameMat.disableDepthWrite = true;
    volumetricFlameMat.backFaceCulling = false;
    volumetricFlameMat.freeze();
    this.materials.push(volumetricFlameMat);

    // Instanced resource prototypes (including smooth textured beach-stone, metal-node & seabed silica-pearl)
    const protos = this.buildResourcePrototypes(proc.stoneTex, proc.metalOreTex);
    this.boulderProto = protos.boulderProto;
    this.bushFoliageProto = protos.bushFoliageProto;
    this.bushBerryProto = protos.bushBerryProto;

    // Towering Alien Obelisk landmark on northern plateau
    const obelisk = this.buildObeliskLandmark(skyBeamTex);

    // Reusable Death Beacon shaft + grounded leather survivor backpack
    const death = this.buildDeathBeacon();

    // Reusable Structure Placement Ghost (all 11 structure kinds)
    const ghost = this.buildPlacementGhost();

    this.world = {
      terrainMat,
      waterMat: ocean.waterMat,
      oceanPlugin: ocean.oceanPlugin,
      shoreFoamMat: ocean.shoreFoamMat,
      shoreFoamTex: ocean.shoreFoamTex,
      shoreFoamMesh: ocean.shoreFoamMesh,
      obeliskRingMat: obelisk.ringMat,
      obeliskTerminalRing: obelisk.terminalRing,
      obeliskMotesMesh: obelisk.motesMesh,
      obeliskMoteMatrices: obelisk.moteMatrices,
      underwaterBubblesRoot: underwater.bubblesRoot,
      underwaterBubblesMesh: underwater.bubblesMesh,
      underwaterBubbleMatrices: underwater.bubbleMatrices,
      artifactCaveRoot: artifactCave.root,
      artifactCaveCrystal: artifactCave.crystal,
      rainRoot: rain.root,
      rainLayerA: rain.layerA,
      rainLayerB: rain.layerB,
      firePoolMat,
      campfireParticlesRoot: campfireParticles.root,
      campfireEmbersMesh: campfireParticles.embersMesh,
      campfireEmberMatrices: campfireParticles.emberMatrices,
      propShadowsMesh: shadows.mesh,
      propShadowMatrices: shadows.matrices,
      pebbleMesh: groundCover.pebbleMesh,
      pebbleMatrices: groundCover.pebbleMatrices,
      pebbleColors: groundCover.pebbleColors,
      pebbleAnchors: groundCover.pebbleAnchors,
      grassTuftsMesh: groundCover.grassTuftsMesh,
      grassMat: groundCover.grassMat,
      grassTuftMatrices: groundCover.grassTuftMatrices,
      grassTuftAnchors: groundCover.grassTuftAnchors,
      driftwoodMesh: groundCover.driftwoodMesh,
      driftwoodMatrices: groundCover.driftwoodMatrices,
      driftwoodAnchors: groundCover.driftwoodAnchors,
      obeliskRoot: obelisk.root,
      beachStoneProto: protos.beachStoneProto,
      metalRockProto: protos.metalRockProto,
      metalRockMat: protos.metalRockMat,
      metalVeinProto: protos.metalVeinProto,
      pearlShellProto: protos.pearlShellProto,
      pearlCoreProto: protos.pearlCoreProto,
      modularTierMats,
      modularTrimMat,
      modularDoorMat,
      fieldJournalAuraMat,
      beaconTierMats,
      beaconCoreMat,
      campfireVolumetricFlameMat: volumetricFlameMat,
      deathBeaconRoot: death.root,
      deathBeaconDiamond: death.diamond,
      placementRoot: ghost.root,
      placementGhostMat: ghost.mat,
      placementGhosts: ghost.ghosts,
    };
    this.procTextures = null;

    this.rebuildGroundClutterMatrices(PLAYER_SPAWN.x, PLAYER_SPAWN.z);
    this.rebuildGrassTuftMatrices(PLAYER_SPAWN.x, PLAYER_SPAWN.z);

    // Apply default morning lighting
    this.applyDayNightLighting(510, "clear", 0);
  }

  private isDynamicCasterWithinRange(mesh: AbstractMesh, refX: number, refZ: number): boolean {
    if (mesh.isDisposed() || !mesh.isEnabled(true)) {
      return false;
    }
    if (!mesh.isWorldMatrixFrozen) {
      const p1 = mesh.parent;
      const p2 = p1?.parent ?? null;
      const p3 = p2?.parent ?? null;
      if (p3 && (!(p3 instanceof TransformNode) || !p3.isWorldMatrixFrozen)) {
        p3.computeWorldMatrix(true);
      }
      if (p2 && (!(p2 instanceof TransformNode) || !p2.isWorldMatrixFrozen)) {
        p2.computeWorldMatrix(true);
      }
      if (p1 && (!(p1 instanceof TransformNode) || !p1.isWorldMatrixFrozen)) {
        p1.computeWorldMatrix(true);
      }
      mesh.computeWorldMatrix(true);
    }
    const absPos = mesh.getAbsolutePosition();
    const dx = absPos.x - refX;
    const dz = absPos.z - refZ;
    const maxDistSq = this.structureShadowCasters.has(mesh)
      ? STRUCTURE_SHADOW_CASTER_MAX_DIST_SQ
      : SHADOW_CASTER_MAX_DIST_SQ;
    return dx * dx + dz * dz <= maxDistSq;
  }

  private activateDynamicShadowCaster(mesh: AbstractMesh): void {
    if (this.activeDynamicShadowCasters.has(mesh)) {
      return;
    }
    this.activeDynamicShadowCasters.add(mesh);
    if (this.shadowGenerator) {
      this.shadowGenerator.addShadowCaster(mesh, mesh.getTotalVertices() === 0);
    }
  }

  private deactivateDynamicShadowCaster(mesh: AbstractMesh): void {
    if (!this.activeDynamicShadowCasters.delete(mesh)) {
      return;
    }
    if (this.shadowGenerator) {
      this.shadowGenerator.removeShadowCaster(mesh, true);
    }
  }

  private syncShadowCasterProximity(
    playerX: number,
    playerZ: number,
    elapsedSeconds: number,
  ): void {
    const dxAnchor = playerX - this.lastShadowFilterX;
    const dzAnchor = playerZ - this.lastShadowFilterZ;
    const movedEnough =
      Number.isNaN(this.lastShadowFilterX) ||
      Number.isNaN(this.lastShadowFilterZ) ||
      dxAnchor * dxAnchor + dzAnchor * dzAnchor >= 4;
    const elapsedEnough = elapsedSeconds - this.lastShadowFilterTime >= SHADOW_FILTER_INTERVAL_SEC;

    if (!this.shadowCastersDirty && !movedEnough && !elapsedEnough) {
      return;
    }
    this.shadowCastersDirty = false;
    this.lastShadowFilterX = playerX;
    this.lastShadowFilterZ = playerZ;
    this.lastShadowFilterTime = elapsedSeconds;

    // Pass 1: prune disposed casters and deactivate casters beyond range (32m structures / 50m dynamic) or disabled
    for (const mesh of this.shadowCasters) {
      if (mesh.isDisposed()) {
        this.shadowCasters.delete(mesh);
        this.structureShadowCasters.delete(mesh);
        this.deactivateDynamicShadowCaster(mesh);
        continue;
      }
      if (
        this.activeDynamicShadowCasters.has(mesh) &&
        !this.isDynamicCasterWithinRange(mesh, playerX, playerZ)
      ) {
        this.deactivateDynamicShadowCaster(mesh);
      }
    }

    // Pass 2: activate in-range casters up to MAX_SHADOW_CASTERS cap
    for (const mesh of this.shadowCasters) {
      if (this.activeDynamicShadowCasters.size >= MAX_SHADOW_CASTERS) {
        break;
      }
      if (this.activeDynamicShadowCasters.has(mesh)) {
        continue;
      }
      if (this.isDynamicCasterWithinRange(mesh, playerX, playerZ)) {
        this.activateDynamicShadowCaster(mesh);
      }
    }
  }

  addShadowCaster(mesh: AbstractMesh): void {
    if (this.disposed || mesh.isDisposed() || this.shadowCasters.has(mesh)) {
      return;
    }
    this.shadowCasters.add(mesh);
    this.shadowCastersDirty = true;
    if (
      !Number.isNaN(this.lastShadowFilterX) &&
      !Number.isNaN(this.lastShadowFilterZ) &&
      this.activeDynamicShadowCasters.size < MAX_SHADOW_CASTERS &&
      this.isDynamicCasterWithinRange(mesh, this.lastShadowFilterX, this.lastShadowFilterZ)
    ) {
      this.activateDynamicShadowCaster(mesh);
    }
  }

  private addStructureShadowCaster(mesh: AbstractMesh): void {
    if (this.disposed || mesh.isDisposed()) {
      return;
    }
    this.structureShadowCasters.add(mesh);
    this.addShadowCaster(mesh);
  }

  private removeStructureShadowCaster(mesh: AbstractMesh): void {
    this.structureShadowCasters.delete(mesh);
    this.removeShadowCaster(mesh);
  }

  removeShadowCaster(mesh: AbstractMesh): void {
    this.structureShadowCasters.delete(mesh);
    if (!this.shadowCasters.delete(mesh)) {
      return;
    }
    this.deactivateDynamicShadowCaster(mesh);
    this.shadowCastersDirty = true;
  }

  getShadowConfig(): {
    readonly mapSize: number;
    readonly filteringQuality: number;
    readonly frustumEdgeFalloff: number;
    readonly orthoScale: number;
    readonly dynamicMaxDist: number;
    readonly structureMaxDist: number;
  } {
    return {
      mapSize: SHADOW_MAP_SIZE,
      filteringQuality: this.shadowGenerator?.filteringQuality ?? SHADOW_FILTERING_QUALITY,
      frustumEdgeFalloff: this.shadowGenerator?.frustumEdgeFalloff ?? SHADOW_FRUSTUM_EDGE_FALLOFF,
      orthoScale: this.env?.sunLight.shadowOrthoScale ?? SHADOW_ORTHO_SCALE,
      dynamicMaxDist: SHADOW_CASTER_MAX_DIST,
      structureMaxDist: STRUCTURE_SHADOW_CASTER_MAX_DIST,
    };
  }

  hasSsaoPipeline(): boolean {
    return this.ssaoPipeline !== null;
  }

  hasRenderingPipeline(): boolean {
    return this.renderPipeline !== null;
  }

  getRenderingPipelineConfig(): {
    readonly contrast: number;
    readonly exposure: number;
    readonly bloomThreshold: number;
    readonly bloomWeight: number;
    readonly bloomKernel: number;
    readonly bloomScale: number;
    readonly fxaaEnabled: boolean;
    readonly vignetteEnabled: boolean;
    readonly vignetteWeight: number;
    readonly vignetteStretch: number;
  } {
    return {
      contrast: this.renderPipeline?.imageProcessing.contrast ?? HDR_CONTRAST,
      exposure: this.renderPipeline?.imageProcessing.exposure ?? HDR_EXPOSURE,
      bloomThreshold: this.renderPipeline?.bloomThreshold ?? HDR_BLOOM_THRESHOLD,
      bloomWeight: this.renderPipeline?.bloomWeight ?? HDR_BLOOM_WEIGHT,
      bloomKernel: this.renderPipeline?.bloomKernel ?? HDR_BLOOM_KERNEL,
      bloomScale: this.renderPipeline?.bloomScale ?? HDR_BLOOM_SCALE,
      fxaaEnabled: this.renderPipeline?.fxaaEnabled ?? true,
      vignetteEnabled: this.renderPipeline?.imageProcessing.vignetteEnabled ?? true,
      vignetteWeight: this.renderPipeline?.imageProcessing.vignetteWeight ?? HDR_VIGNETTE_WEIGHT,
      vignetteStretch: this.renderPipeline?.imageProcessing.vignetteStretch ?? HDR_VIGNETTE_STRETCH,
    };
  }

  hasTerrainSplatPlugin(): boolean {
    return this.terrainSplatPlugin !== null && this.terrainSplatPlugin.getIsEnabled();
  }

  getSkyDomeState(): SkyDomeBlendState {
    return this.skyDomeState;
  }

  getTotalGrassTuftAnchorCount(): number {
    return this.world?.grassTuftAnchors.length ?? 0;
  }

  getActiveShadowCasterCount(): number {
    return this.canopyShadowCasters.size + this.activeDynamicShadowCasters.size;
  }

  getActiveDynamicShadowCasterCount(): number {
    return this.activeDynamicShadowCasters.size;
  }

  getStaticShadowCasterCount(): number {
    return this.canopyShadowCasters.size;
  }

  getCanopyShadowTreeCount(): number {
    let total = 0;
    for (const batch of this.resourceBatches.values()) {
      total += batch.shadowActiveCount;
    }
    return total;
  }

  isShadowCasterActive(mesh: AbstractMesh): boolean {
    return this.activeDynamicShadowCasters.has(mesh) || this.canopyShadowCasters.has(mesh);
  }

  private registerFoliageLeafMaterials(meshes: readonly AbstractMesh[]): void {
    const inspectMat = (rawMat: Material | null): void => {
      if (!rawMat || !FOLIAGE_LEAF_MAT_PATTERN.test(rawMat.name)) {
        return;
      }
      const leafMat = rawMat as FoliageLeafMaterial;
      if (this.foliageLeafMats.has(leafMat)) {
        return;
      }
      if (leafMat.isFrozen) {
        leafMat.unfreeze();
      }
      if (leafMat.albedoColor) {
        leafMat.albedoColor.set(
          leafMat.albedoColor.r * 1.12,
          leafMat.albedoColor.g * 1.16,
          leafMat.albedoColor.b * 1.04,
        );
      } else if (leafMat.diffuseColor) {
        leafMat.diffuseColor.set(
          leafMat.diffuseColor.r * 1.12,
          leafMat.diffuseColor.g * 1.16,
          leafMat.diffuseColor.b * 1.04,
        );
      }
      const s = this.lastFoliageTranslucencyScale;
      const r = LEAF_TRANSLUCENCY_DAY.r * s;
      const g = LEAF_TRANSLUCENCY_DAY.g * s;
      const b = LEAF_TRANSLUCENCY_DAY.b * s;
      if (leafMat.emissiveColor) {
        leafMat.emissiveColor.set(r, g, b);
      } else {
        leafMat.emissiveColor = new Color3(r, g, b);
      }
      // Keep the 3 SpeedTree leaf materials unfrozen so instant day<->night translucency updates bind immediately on frame 1
      this.foliageLeafMats.add(leafMat);
    };

    for (let i = 0; i < meshes.length; i += 1) {
      const m = meshes[i];
      if (!m) continue;
      inspectMat(m.material);
    }
  }

  private applyFoliageTranslucency(sunVis: number, weather: WeatherKind): void {
    const weatherScale = weather === "rain" ? 0.35 : weather === "fog" ? 0.55 : 1;
    const scale = Math.round(clamp01(sunVis) * weatherScale * 4) / 4;
    if (scale === this.lastFoliageTranslucencyScale) {
      return;
    }
    this.lastFoliageTranslucencyScale = scale;
    if (this.world) {
      FOLIAGE_TRANSLUCENCY_DAY.scaleToRef(scale, this.world.grassMat.emissiveColor);
    }
    const r = LEAF_TRANSLUCENCY_DAY.r * scale;
    const g = LEAF_TRANSLUCENCY_DAY.g * scale;
    const b = LEAF_TRANSLUCENCY_DAY.b * scale;
    for (const mat of this.foliageLeafMats) {
      if (mat.isFrozen) {
        mat.unfreeze();
      }
      if (mat.emissiveColor) {
        mat.emissiveColor.set(r, g, b);
      } else {
        mat.emissiveColor = new Color3(r, g, b);
      }
    }
  }

  hasShadowGenerator(): boolean {
    return this.shadowGenerator !== null;
  }

  isUnderwaterVisualActive(): boolean {
    return this.underwaterVisualActive;
  }

  getPointLightToggleGeneration(): number {
    return this.pointLightToggleGeneration;
  }

  getSteadyPointLight(): PointLight {
    if (!this.env) {
      this.buildEnvironmentAndPipelines();
    }
    if (!this.env) {
      throw new Error("PrimalWorldBuilder campfire light unavailable after disposal");
    }
    return this.env.campfireLight;
  }

  getActiveLightCount(): number {
    const env = this.env;
    if (!env) {
      return 0;
    }
    let count = 0;
    if (env.hemiLight.isEnabled()) count += 1;
    if (env.sunLight.isEnabled()) count += 1;
    if (env.campfireLight.isEnabled()) count += 1;
    if (env.torchLight.isEnabled()) count += 1;
    return count;
  }

  isCampfireLightEnabled(): boolean {
    return this.campfireLightActive;
  }

  isTorchLightEnabled(): boolean {
    return this.torchLightActive;
  }

  getResourceNodeCount(): number {
    return this.nodeVisuals.size;
  }

  getStructureCount(): number {
    return this.structureVisuals.size;
  }

  getBeaconCount(): number {
    return this.beaconVisuals.size;
  }

  /**
   * Stage 4a: Upgrades the Alien Obelisk, Supply Beacons, and Field Journal ruin chests to compiled `.glb` models.
   */
  rebuildLandmarksFromModels(): void {
    const world = this.world;
    if (this.disposed || !world) {
      return;
    }

    // 1. Upgrade Alien Obelisk
    if (!this.obeliskUsingCompiled && this.catalog.isLoaded("alien-obelisk")) {
      const inst = this.catalog.instantiate("alien-obelisk", {
        namePrefix: "primal-obelisk-glb",
        freezeWorldMatrix: false,
      });
      if (inst) {
        inst.root.parent = world.obeliskRoot;
        inst.root.position.set(0, 0, 0);
        inst.freeze();
        for (const m of inst.root.getChildMeshes(false)) {
          m.doNotSyncBoundingInfo = true;
        }
        this.obeliskInstance = inst;
        this.obeliskUsingCompiled = true;
        for (const fb of this.obeliskFallbacks) {
          fb.dispose();
        }
        this.obeliskFallbacks = [];
        for (const mat of this.fallbackMaterials) {
          mat.dispose();
        }
        this.fallbackMaterials.length = 0;
      }
    }

    // 1b. Red & Blue obelisks reuse the same loaded geometry and textures with their own glow
    if (this.distantObeliskInstances.length === 0 && this.catalog.isLoaded("alien-obelisk")) {
      this.upgradeDistantObelisks();
    }

    // 2. Upgrade existing Supply Beacons
    if (this.catalog.isLoaded("supply-beacon")) {
      for (const beacon of this.beaconVisuals.values()) {
        if (beacon.usingCompiled) {
          continue;
        }
        const inst = this.catalog.instantiate("supply-beacon", {
          namePrefix: `primal-${beacon.id}`,
        });
        if (!inst) {
          continue;
        }
        for (const fb of beacon.fallbackMeshes) {
          fb.dispose();
        }
        beacon.fallbackMeshes = [];
        inst.root.parent = beacon.podAnchor;
        inst.root.position.set(0, 0, 0);
        beacon.instance = inst;
        beacon.usingCompiled = true;
      }
    }

    // 3. Upgrade existing Field Journal ruin chests
    if (this.catalog.isLoaded("field-journal")) {
      for (const note of this.fieldJournalVisuals.values()) {
        if (!note.usingCompiled) {
          this.upgradeFieldJournalVisual(note);
        }
      }
    }
  }

  private upgradeDistantObelisks(): void {
    for (const ob of DISTANT_OBELISKS) {
      const inst = this.catalog.instantiate("alien-obelisk", {
        namePrefix: `primal-distant-obelisk-glb-${ob.id}`,
        freezeWorldMatrix: false,
        doNotInstantiate: true,
      });
      if (!inst) {
        return;
      }
      inst.root.parent = this.worldRoot;
      inst.root.position.set(ob.x, ob.y + DISTANT_OBELISK_HOVER_Y, ob.z);
      inst.root.scaling.scaleInPlace(DISTANT_OBELISK_SCALE);
      // The model's open glowing core is on its -Z face: turn it toward the island's shore camps
      const viewX = PLAYER_SPAWN.x - ob.x;
      const viewZ = (ob.z < 0 ? PLAYER_SPAWN.z : OBELISK_POS.z * 0.5) - ob.z;
      inst.root.rotation.y = Math.atan2(viewX, viewZ) + Math.PI;
      const glow = Color3.FromHexString(DISTANT_OBELISK_GLOW_HEX[ob.id]).toLinearSpace();
      for (const mesh of inst.root.getChildMeshes(false)) {
        const source = mesh.material;
        if (source instanceof PBRMaterial) {
          mesh.material = this.createObeliskGlowMat(
            `primal-distant-obelisk-mat-${ob.id}`,
            source,
            glow,
          );
        }
        mesh.isPickable = false;
        mesh.receiveShadows = false;
      }
      inst.freeze();
      for (const mesh of inst.root.getChildMeshes(false)) {
        mesh.doNotSyncBoundingInfo = true;
      }
      this.distantObeliskInstances.push(inst);
    }
    this.disposeDistantObeliskFallbacks();
  }

  /** Same textures as the loaded obelisk model, with its green core recoloured and made to glow. */
  private createObeliskGlowMat(name: string, source: PBRMaterial, glow: Color3): PBRMaterial {
    const mat = new PBRMaterial(name, this.scene);
    mat.albedoColor.copyFrom(source.albedoColor);
    mat.albedoTexture = source.albedoTexture;
    mat.bumpTexture = source.bumpTexture;
    mat.metallicTexture = source.metallicTexture;
    mat.useRoughnessFromMetallicTextureAlpha = source.useRoughnessFromMetallicTextureAlpha;
    mat.useRoughnessFromMetallicTextureGreen = source.useRoughnessFromMetallicTextureGreen;
    mat.useMetallnessFromMetallicTextureBlue = source.useMetallnessFromMetallicTextureBlue;
    mat.useAmbientOcclusionFromMetallicTextureRed =
      source.useAmbientOcclusionFromMetallicTextureRed;
    mat.metallic = source.metallic;
    mat.roughness = source.roughness;
    mat.environmentIntensity = source.environmentIntensity;
    mat.backFaceCulling = source.backFaceCulling;
    mat.sideOrientation = source.sideOrientation;
    mat.maxSimultaneousLights = 2;
    new PrimalObeliskGlowPlugin(mat, glow);
    new PrimalFarHazePlugin(mat, this.farHaze);
    this.materials.push(mat);
    return mat;
  }

  private disposeDistantObeliskFallbacks(): void {
    for (const mesh of this.distantObeliskFallbacks) {
      mesh.dispose();
    }
    this.distantObeliskFallbacks.length = 0;
    for (const mat of this.distantObeliskFallbackMats) {
      const idx = this.materials.indexOf(mat);
      if (idx >= 0) {
        this.materials.splice(idx, 1);
      }
      mat.dispose();
    }
    this.distantObeliskFallbackMats.length = 0;
  }

  /**
   * Stage 4b: Upgrades all solid harvestable resource ThinInstance batches (`palm-tree`, `jungle-tree`,
   * `island-boulder`, `berry-bush`) to compiled `.glb` models.
   */
  rebuildResourceBatchesFromModels(): void {
    if (this.disposed || !this.world) {
      return;
    }

    const upgradeKeys = [
      "palm-tree",
      "jungle-tree",
      "island-boulder",
      "berry-bush",
    ] as const satisfies readonly (ResourceBatchKey & PrimalModelId)[];
    for (const key of upgradeKeys) {
      if (!this.catalog.isLoaded(key)) {
        continue;
      }
      const existing = this.resourceBatches.get(key);
      if (existing && existing.usingCompiled) {
        continue;
      }
      this.upgradeResourceBatch(key, key);
    }
    if (!this.metalNodeUsingBoulder && this.catalog.isLoaded("island-boulder")) {
      this.upgradeMetalNodeGeometry();
    }
    this.lastNodesRef = null;
  }

  /**
   * Reshapes the metal-node prototypes from the already loaded island boulder: the same weathered rock,
   * darkened, with ore nuggets seated on its surface. Existing ThinInstance batches keep working because
   * only the vertex data of the prototype meshes changes.
   */
  private upgradeMetalNodeGeometry(): void {
    const world = this.world;
    if (!world) {
      return;
    }
    const inst = this.catalog.instantiate("island-boulder", {
      namePrefix: "primal-metal-node-source",
      freezeWorldMatrix: false,
      doNotInstantiate: true,
    });
    if (!inst) {
      return;
    }
    const source = inst.root
      .getChildMeshes(false)
      .find((m): m is Mesh => m instanceof Mesh && m.getTotalVertices() >= 24);
    if (source) {
      source.makeGeometryUnique();
      source.bakeTransformIntoVertices(source.computeWorldMatrix(true).clone());
      const positions = source.getVerticesData("position");
      const normals = source.getVerticesData("normal");
      const uvs = source.getVerticesData("uv");
      const indices = source.getIndices(true);
      if (positions && normals && indices) {
        // glTF meshes wind the other way round from Babylon's own builders, whose material these use
        flipTriangles(indices);
        fitVerticesToBox(positions, METAL_NODE_WIDTH, METAL_NODE_SINK_Y);
        const nuggets = buildOreNuggets(positions, normals, this.scene);
        for (const [proto, data] of [
          [world.metalRockProto, { positions, normals, uvs, indices }],
          [world.metalVeinProto, nuggets],
        ] as const) {
          // Both prototypes render through a baked local offset/scale, so undo it in the vertex data
          const { position, scaling } = proto;
          const local = new Float32Array(data.positions.length);
          for (let i = 0; i < local.length; i += 3) {
            local[i] = ((data.positions[i] ?? 0) - position.x) / scaling.x;
            local[i + 1] = ((data.positions[i + 1] ?? 0) - position.y) / scaling.y;
            local[i + 2] = ((data.positions[i + 2] ?? 0) - position.z) / scaling.z;
          }
          proto.setVerticesData("position", local, false);
          proto.setVerticesData("normal", data.normals, false);
          if (data.uvs) {
            proto.setVerticesData("uv", data.uvs, false);
          }
          proto.setIndices(data.indices, local.length / 3);
        }
        const rockMat = source.material;
        if (rockMat instanceof PBRMaterial) {
          world.metalRockMat.albedoTexture = rockMat.albedoTexture;
          world.metalRockMat.bumpTexture = rockMat.bumpTexture;
        }
        this.metalNodeUsingBoulder = true;
      }
    }
    inst.dispose();
  }

  /**
   * Stage 4c: Upgrades placed structures, purges obsolete fallback materials/prototypes,
   * and resyncs active lights across all loaded `AssetContainer`s.
   */
  rebuildStructuresAndFinalizeModels(): void {
    if (this.disposed || !this.world) {
      return;
    }

    for (const st of this.structureVisuals.values()) {
      const modelId = getStructureModelId(st.kind);
      if (st.usingCompiled || !modelId || !this.catalog.isLoaded(modelId)) {
        continue;
      }
      this.upgradeStructureVisual(st);
    }

    this.disposeUpgradedFallbackResources();
    this.catalog.resyncContainerLights();

    if (this.catalog.areModelsReady() && this.catalog.getLoadedCount() > 0) {
      this.modelsUpgraded = true;
    }
  }

  /**
   * Upgrades procedural fallback meshes (Obelisk, Palm/Jungle Trees, Boulders, Berry Bushes,
   * Campfires, Thatch Huts, Storage Boxes, Supply Beacons, Field Journals) to compiled `.glb`
   * instances once `PrimalModelCatalog` finishes loading.
   */
  rebuildFromModels(): void {
    if (this.disposed || !this.world) {
      return;
    }
    this.rebuildLandmarksFromModels();
    this.rebuildResourceBatchesFromModels();
    this.rebuildStructuresAndFinalizeModels();
  }

  /**
   * Incrementally upgrades only the world visuals matching a single newly loaded Tier-2 model ID.
   * Returns `true` if any live scene mesh was upgraded.
   */
  upgradeLoadedModel(id: PrimalModelId): boolean {
    if (this.disposed || !this.world || !this.catalog.isLoaded(id)) {
      return false;
    }
    if (id === "alien-obelisk" || id === "supply-beacon" || id === "field-journal") {
      this.rebuildLandmarksFromModels();
      return true;
    }
    if (
      id === "palm-tree" ||
      id === "jungle-tree" ||
      id === "island-boulder" ||
      id === "berry-bush"
    ) {
      this.rebuildResourceBatchesFromModels();
      return true;
    }
    let upgraded = false;
    for (const st of this.structureVisuals.values()) {
      if (!st.usingCompiled && getStructureModelId(st.kind) === id) {
        this.upgradeStructureVisual(st);
        upgraded = true;
      }
    }
    return upgraded;
  }

  /**
   * Toggles Stage 5 shader warmup mode: while active, disables resource distance culling
   * so all compiled foliage, boulder, and ore ThinInstance shaders compile behind the loading screen.
   */
  setShaderWarmupActive(active: boolean): void {
    if (this.disposed || this.shaderWarmupActive === active) {
      return;
    }
    this.shaderWarmupActive = active;
    if (!this.world) {
      return;
    }
    const refX = Number.isNaN(this.lastPropFilterX) ? PLAYER_SPAWN.x : this.lastPropFilterX;
    const refZ = Number.isNaN(this.lastPropFilterZ) ? PLAYER_SPAWN.z : this.lastPropFilterZ;
    for (const batch of this.resourceBatches.values()) {
      batch.dirty = true;
      this.rebuildResourceBatch(batch, refX, refZ);
    }
    this.propShadowsDirty = true;
    this.grassTuftsDirty = true;
    this.groundClutterDirty = true;
    this.rebuildPropShadowMatrices(refX, refZ);
    this.rebuildGrassTuftMatrices(refX, refZ);
    this.rebuildGroundClutterMatrices(refX, refZ);
  }

  private disposeUpgradedFallbackResources(): void {
    const palmLoaded = this.catalog.isLoaded("palm-tree");
    const jungleLoaded = this.catalog.isLoaded("jungle-tree");
    const boulderLoaded = this.catalog.isLoaded("island-boulder");
    const bushLoaded = this.catalog.isLoaded("berry-bush");
    const campfireLoaded = this.catalog.isLoaded("campfire");
    const hutLoaded = this.catalog.isLoaded("thatch-hut");
    const woodShelterLoaded = this.catalog.isLoaded("wood-shelter");
    const boxLoaded = this.catalog.isLoaded("storage-box");
    const beaconLoaded = this.catalog.isLoaded("supply-beacon");
    const stationsLoaded =
      this.catalog.isLoaded("mortar-pestle") &&
      this.catalog.isLoaded("refining-forge") &&
      this.catalog.isLoaded("smithy");
    const noteLoaded = this.catalog.isLoaded("field-journal");

    if (palmLoaded && this.palmFallbackTrunkMat) {
      this.palmFallbackTrunkMat.dispose();
      this.palmFallbackTrunkMat = null;
    }
    if (palmLoaded && jungleLoaded && this.palmFallbackCrownMat) {
      this.palmFallbackCrownMat.dispose();
      this.palmFallbackCrownMat = null;
    }
    if (jungleLoaded && this.jungleFallbackTrunkMat) {
      this.jungleFallbackTrunkMat.dispose();
      this.jungleFallbackTrunkMat = null;
    }
    if (jungleLoaded && this.jungleFallbackCrownMat) {
      this.jungleFallbackCrownMat.dispose();
      this.jungleFallbackCrownMat = null;
    }
    if (boulderLoaded) {
      if (this.boulderProto) {
        this.boulderProto.dispose();
        this.boulderProto = null;
      }
      if (this.boulderFallbackMat) {
        this.boulderFallbackMat.dispose();
        this.boulderFallbackMat = null;
      }
    }
    if (bushLoaded) {
      if (this.bushFoliageProto) {
        this.bushFoliageProto.dispose();
        this.bushFoliageProto = null;
      }
      if (this.bushBerryProto) {
        this.bushBerryProto.dispose();
        this.bushBerryProto = null;
      }
      if (this.bushFallbackMat) {
        this.bushFallbackMat.dispose();
        this.bushFallbackMat = null;
      }
      if (this.berryFallbackMat) {
        this.berryFallbackMat.dispose();
        this.berryFallbackMat = null;
      }
    }
    if (campfireLoaded) {
      if (this.campfireFallbackStoneMat) {
        this.campfireFallbackStoneMat.dispose();
        this.campfireFallbackStoneMat = null;
      }
      if (this.campfireFallbackWoodMat) {
        this.campfireFallbackWoodMat.dispose();
        this.campfireFallbackWoodMat = null;
      }
    }
    if (hutLoaded && woodShelterLoaded) {
      if (this.hutFallbackTimberMat) {
        this.hutFallbackTimberMat.dispose();
        this.hutFallbackTimberMat = null;
      }
      if (this.hutFallbackThatchMat) {
        this.hutFallbackThatchMat.dispose();
        this.hutFallbackThatchMat = null;
      }
    }
    if (boxLoaded) {
      if (this.storageBoxWoodMat) {
        this.storageBoxWoodMat.dispose();
        this.storageBoxWoodMat = null;
      }
      if (this.storageBoxIronMat) {
        this.storageBoxIronMat.dispose();
        this.storageBoxIronMat = null;
      }
    }
    if (beaconLoaded && this.beaconFallbackHullMat) {
      this.beaconFallbackHullMat.dispose();
      this.beaconFallbackHullMat = null;
    }
    if (stationsLoaded) {
      if (this.stationFallbackStoneMat) {
        this.stationFallbackStoneMat.dispose();
        this.stationFallbackStoneMat = null;
      }
      if (this.stationFallbackMetalMat) {
        this.stationFallbackMetalMat.dispose();
        this.stationFallbackMetalMat = null;
      }
      if (this.stationFallbackEmberMat) {
        this.stationFallbackEmberMat.dispose();
        this.stationFallbackEmberMat = null;
      }
    }
    if (noteLoaded && this.fieldJournalFallbackStoneMat) {
      this.fieldJournalFallbackStoneMat.dispose();
      this.fieldJournalFallbackStoneMat = null;
    }
  }

  /**
   * Synchronizes the 3D Island with the current simulation snapshot using zero per-frame allocations.
   */
  sync(snapshot: PrimalSnapshot, elapsedSeconds: number): void {
    const env = this.env;
    const world = this.world;
    if (this.disposed || !env || !world) {
      return;
    }

    if (snapshot.worldRevision !== this.lastWorldRevision) {
      this.resetDynamicWorld(snapshot.worldRevision);
    }

    if (
      !this.modelsUpgraded &&
      this.catalog.areModelsReady() &&
      this.catalog.getLoadedCount() > 0
    ) {
      this.rebuildFromModels();
    }

    // 1. Atmosphere: Underwater teal immersion OR 24-hour Day–Night + Weather + Storm Lightning
    this.syncAtmosphereAndUnderwater(snapshot, elapsedSeconds);

    // 1b. Update player-centered snapped directional shadow frustum
    this.updateSunShadowFrustum(snapshot.player);

    // 2. Animate sky elements: subtle cloud-dome drift, twinkling stars, ocean ripples, shore foam, volcano smoke, Pteranodons
    const skyDriftYaw = elapsedSeconds * 0.0022;
    env.skyDomeBaseMesh.rotation.y = skyDriftYaw;
    env.skyDomeBlendMesh.rotation.y = skyDriftYaw;
    if (this.lastStarsEnabled && !this.underwaterVisualActive) {
      const baseStarAlpha = clamp01((this.lastMoonVisible - 0.12) * 1.15);
      const starScale = env.skyDomeTextures ? 0.5 : 1.0;
      env.starfieldMat.alpha =
        baseStarAlpha * starScale * (0.82 + Math.sin(elapsedSeconds * 2.1) * 0.18);
    }

    world.oceanPlugin.setTime(elapsedSeconds);
    if (!this.underwaterVisualActive) {
      this.terrainSplatPlugin?.setCaustics(
        elapsedSeconds,
        SURFACE_CAUSTIC_STRENGTH * this.lastSunVisible * (snapshot.weather === "clear" ? 1 : 0.2),
      );
    }
    world.shoreFoamTex.uOffset = (elapsedSeconds * 0.014) % 1;
    world.shoreFoamTex.vOffset = Math.sin(elapsedSeconds * 1.1) * 0.035;
    const foamNightScale = 1 - this.lastMoonVisible * 0.42;
    world.shoreFoamMat.alpha = (0.6 + Math.sin(elapsedSeconds * 1.45) * 0.05) * foamNightScale;

    this.animateVolcanoAndPteranodons(elapsedSeconds);
    this.syncWeatherVfx(snapshot, elapsedSeconds);

    // 3. Scroll volumetric plasma sky beams & animate Obelisk rings, terminal pulse & 16 rising cyan plasma motes
    if (this.skyBeamTex) {
      this.skyBeamTex.vOffset = (((-elapsedSeconds * 0.24) % 1) + 1) % 1;
    }
    for (let i = 0; i < this.obeliskRingMeshes.length; i += 1) {
      const ring = this.obeliskRingMeshes[i];
      if (!ring) {
        continue;
      }
      const dir = i % 2 === 0 ? 1 : -1;
      ring.rotation.y = elapsedSeconds * (0.45 + i * 0.18) * dir;
      ring.rotation.x = Math.sin(elapsedSeconds * 0.65 + i * 1.4) * 0.16;
    }
    const pulseScale = 1 + Math.sin(elapsedSeconds * 2.6) * 0.08;
    world.obeliskTerminalRing.scaling.set(pulseScale, pulseScale, pulseScale);
    const obDx = snapshot.player.x - OBELISK_POS.x;
    const obDz = snapshot.player.z - OBELISK_POS.z;
    const obeliskMotesNear = obDx * obDx + obDz * obDz <= 85 * 85;
    if (obeliskMotesNear) {
      for (let i = 0; i < OBELISK_MOTE_COUNT; i += 1) {
        const life = (elapsedSeconds * 0.14 + i / OBELISK_MOTE_COUNT) % 1;
        const angle = i * 2.15 + elapsedSeconds * (0.55 + (i % 3) * 0.15);
        const rad = 1.05 + (i % 4) * 0.58 + Math.sin(elapsedSeconds * 0.8 + i) * 0.28;
        const y = 7.5 + life * 54;
        const fadeEnv = Math.sin(life * Math.PI);
        const s = (0.65 + (i % 3) * 0.28) * (0.35 + 0.65 * fadeEnv);
        writeTrsToBuffer(
          world.obeliskMoteMatrices,
          i,
          Math.cos(angle) * rad,
          y,
          Math.sin(angle) * rad,
          0,
          angle,
          0,
          s,
          s,
          s,
        );
      }
      world.obeliskMotesMesh.thinInstanceBufferUpdated("matrix");
    }

    // 4. Reconcile & update resource nodes (frozen when idle, unfrozen only while shaking)
    this.syncResourceNodes(snapshot.nodes, elapsedSeconds);

    // 5. Reconcile & update placed structures + nearest campfire/forge point light & rising embers/smoke
    this.syncStructuresAndCampfireLight(snapshot.structures, snapshot.player, elapsedSeconds);

    // 5b. Filter dynamic shadow casters to <= 50m around player (saving out-of-frustum shadow draw calls)
    this.syncShadowCasterProximity(snapshot.player.x, snapshot.player.z, elapsedSeconds);

    // 6. Refresh distance-filtered ThinInstance resource props, contact shadows, grass & ground clutter (only on >12m move or mutation)
    this.rebuildNearbyPropThinInstances(snapshot.player.x, snapshot.player.z);

    // 7. Update held Torch point light (only enabled when holding Torch on foot & above water)
    this.syncTorchLight(snapshot, elapsedSeconds);

    // 8. Reconcile & animate descending Supply Beacons, Field Journals & Artifact Cave pedestal
    this.syncBeacons(snapshot.beacons, elapsedSeconds);
    this.syncFieldJournals(snapshot.fieldJournals, snapshot.player, elapsedSeconds);
    this.syncArtifactCave(snapshot.artifactCave, snapshot.player, elapsedSeconds);

    // 9. Update Death Beacon + dropped backpack
    const deathActive = snapshot.deathBeacon.active;
    if (deathActive !== this.lastDeathBeaconActive) {
      world.deathBeaconRoot.setEnabled(deathActive);
      this.lastDeathBeaconActive = deathActive;
    }
    if (deathActive) {
      world.deathBeaconRoot.position.set(
        snapshot.deathBeacon.x,
        snapshot.deathBeacon.y,
        snapshot.deathBeacon.z,
      );
      world.deathBeaconDiamond.rotation.y = elapsedSeconds * 2.2;
      world.deathBeaconDiamond.position.y = 2.4 + Math.sin(elapsedSeconds * 3.1) * 0.35;
    }

    // 10. Update rotatable & snapped Structure Placement Ghost
    this.syncPlacementGhost(snapshot);
  }

  private createLitMat(
    name: string,
    hex: string,
    maxLights: number,
    freeze = maxLights <= 2,
  ): StandardMaterial {
    const mat = new StandardMaterial(name, this.scene);
    mat.diffuseColor = Color3.FromHexString(hex);
    mat.specularColor = COLOR_LOW_SPEC.clone();
    mat.specularPower = 18;
    mat.maxSimultaneousLights = maxLights;
    // Never freeze 4-light materials while dynamic PointLights (campfire/torch) are initially disabled,
    // otherwise Babylon permanently compiles their shaders without point-light uniforms.
    if (freeze && maxLights <= 2) {
      mat.freeze();
    }
    this.materials.push(mat);
    return mat;
  }

  /**
   * Physically based matte surface for terrain, player-built structures and natural props. Unlike
   * StandardMaterial (which clamps light to 1 in display space, crushing shade and flattening sunlit
   * texture), light accumulates in linear HDR so both sides of a wall keep their texture.
   */
  private createSurfaceMat(name: string, options: SurfaceMaterialOptions): PBRMaterial {
    const mat = new PBRMaterial(name, this.scene);
    Color3.FromHexString(options.hex).toLinearSpaceToRef(mat.albedoColor);
    mat.metallic = options.metallic ?? 0;
    mat.roughness = options.roughness ?? 0.92;
    mat.specularIntensity = options.specularIntensity ?? 0.6;
    if (options.textures) {
      mat.albedoTexture = options.textures.albedoTex;
      mat.bumpTexture = options.textures.normalTex;
    } else if (options.albedoTex) {
      mat.albedoTexture = options.albedoTex;
    }
    // Same linear range falloff as every other torch-lit surface in the scene
    mat.usePhysicalLightFalloff = false;
    mat.maxSimultaneousLights = options.maxLights ?? 4;
    if (options.freeze === true) {
      mat.freeze();
      this.frozenPbrMats.add(mat);
    }
    this.materials.push(mat);
    return mat;
  }

  /**
   * Frozen PBR materials cache `scene.environmentIntensity` in their uniform buffer, so they would keep
   * glowing with daylight ambience at night. Rebind them only when the ambience visibly moves.
   */
  private refreshFrozenAmbience(envIntensity: number): void {
    if (Math.abs(envIntensity - this.lastFrozenEnvIntensity) < FROZEN_AMBIENCE_STEP) {
      return;
    }
    this.lastFrozenEnvIntensity = envIntensity;
    for (const mat of this.frozenPbrMats) {
      mat.markDirty(true);
    }
  }

  private createFallbackLitMat(name: string, hex: string, maxLights: number): StandardMaterial {
    const mat = new StandardMaterial(name, this.scene);
    mat.diffuseColor = Color3.FromHexString(hex);
    mat.specularColor = COLOR_LOW_SPEC.clone();
    mat.specularPower = 18;
    mat.maxSimultaneousLights = maxLights;
    if (maxLights <= 2) {
      mat.freeze();
    }
    return mat;
  }

  private createFallbackEmissiveMat(name: string, hex: string, freeze = true): StandardMaterial {
    const mat = new StandardMaterial(name, this.scene);
    mat.disableLighting = true;
    mat.diffuseColor = COLOR_BLACK.clone();
    mat.specularColor = COLOR_BLACK.clone();
    mat.emissiveColor = Color3.FromHexString(hex);
    if (freeze) {
      mat.freeze();
    }
    return mat;
  }

  private createEmissiveMat(
    name: string,
    hex: string,
    freeze = true,
    alpha = 1,
    fogEnabled = true,
    emissiveScale = 1,
  ): StandardMaterial {
    const mat = new StandardMaterial(name, this.scene);
    mat.disableLighting = true;
    mat.diffuseColor = COLOR_BLACK.clone();
    mat.specularColor = COLOR_BLACK.clone();
    mat.emissiveColor = Color3.FromHexString(hex);
    if (emissiveScale !== 1) {
      mat.emissiveColor.scaleInPlace(emissiveScale);
    }
    mat.fogEnabled = fogEnabled;
    if (alpha < 1) {
      mat.alpha = alpha;
      mat.backFaceCulling = false;
    }
    if (freeze) {
      mat.freeze();
    }
    this.materials.push(mat);
    return mat;
  }

  private buildSkyAndClouds(isWebGl: boolean): {
    readonly skyDomeBaseMesh: Mesh;
    readonly skyDomeBaseMat: StandardMaterial;
    readonly skyDomeBlendMesh: Mesh;
    readonly skyDomeBlendMat: StandardMaterial;
    readonly skyDomeTextures: Readonly<Record<SkyDomePhase, Texture>> | null;
    readonly skyHaze: SkyHazeState;
    readonly starfieldMat: StandardMaterial;
    readonly starfieldMesh: Mesh;
    readonly sunDisc: Mesh;
    readonly sunCoronaMat: StandardMaterial;
    readonly moonDisc: Mesh;
  } {
    let skyDomeTextures: Readonly<Record<SkyDomePhase, Texture>> | null = null;
    if (isWebGl) {
      const loadSkyTex = (url: string, name: string): Texture => {
        // invertY = false maps image row 0 (zenith) to v = 0 and bottom horizon to v = 1 on our remapped sphere
        const tex = new Texture(url, this.scene, false, false, Texture.TRILINEAR_SAMPLINGMODE);
        tex.name = name;
        tex.wrapU = Texture.WRAP_ADDRESSMODE;
        tex.wrapV = Texture.CLAMP_ADDRESSMODE;
        return tex;
      };
      const dayTex = loadSkyTex(SKY_DAY_DOME_ASSET.url, "primal-sky-day-dome-tex");
      // Crop lower blank mist floor (v > 0.72) on daylight panorama so vivid azure sky & sunlit cumulus fill eye-level FOV
      dayTex.vScale = 0.72;
      const duskTex = loadSkyTex(SKY_DUSK_DOME_ASSET.url, "primal-sky-dusk-dome-tex");
      const nightTex = loadSkyTex(SKY_NIGHT_DOME_ASSET.url, "primal-sky-night-dome-tex");
      this.textures.push(dayTex, duskTex, nightTex);
      skyDomeTextures = { day: dayTex, dusk: duskTex, night: nightTex };
    }

    // Dual-layer crossfading 360° volumetric cloud sky domes (ZERO flat cutout cloud cards!)
    const skyDomeBaseMat = new StandardMaterial("primal-sky-dome-base-mat", this.scene);
    skyDomeBaseMat.disableLighting = true;
    skyDomeBaseMat.diffuseColor = COLOR_BLACK.clone();
    skyDomeBaseMat.specularColor = COLOR_BLACK.clone();
    skyDomeBaseMat.emissiveColor = skyDomeTextures
      ? COLOR_WHITE.clone()
      : Color3.FromHexString("#1f58b0");
    if (skyDomeTextures) {
      skyDomeBaseMat.diffuseTexture = skyDomeTextures.day;
    }
    skyDomeBaseMat.fogEnabled = false;
    skyDomeBaseMat.disableDepthWrite = true;
    this.materials.push(skyDomeBaseMat);

    const skyDomeBaseMesh = CreateSphere(
      "primal-sky-dome-base",
      { diameter: SKY_DOME_RADIUS * 2, segments: 24, sideOrientation: Mesh.BACKSIDE },
      this.scene,
    );
    remapSkyDomeUvs(skyDomeBaseMesh);
    skyDomeBaseMesh.rotation.y = Math.PI * 0.72;
    skyDomeBaseMesh.material = skyDomeBaseMat;
    skyDomeBaseMesh.isPickable = false;
    skyDomeBaseMesh.infiniteDistance = true;
    skyDomeBaseMesh.doNotSyncBoundingInfo = true;
    skyDomeBaseMesh.alwaysSelectAsActiveMesh = true;
    skyDomeBaseMesh.alphaIndex = -10;
    skyDomeBaseMesh.parent = this.worldRoot;
    this.staticMeshes.push(skyDomeBaseMesh);

    const skyDomeBlendMat = new StandardMaterial("primal-sky-dome-blend-mat", this.scene);
    skyDomeBlendMat.disableLighting = true;
    skyDomeBlendMat.diffuseColor = COLOR_BLACK.clone();
    skyDomeBlendMat.specularColor = COLOR_BLACK.clone();
    skyDomeBlendMat.emissiveColor = COLOR_WHITE.clone();
    if (skyDomeTextures) {
      skyDomeBlendMat.diffuseTexture = skyDomeTextures.dusk;
    }
    skyDomeBlendMat.alpha = 0;
    skyDomeBlendMat.fogEnabled = false;
    skyDomeBlendMat.disableDepthWrite = true;
    this.materials.push(skyDomeBlendMat);

    const skyDomeBlendMesh = CreateSphere(
      "primal-sky-dome-blend",
      { diameter: SKY_DOME_RADIUS * 2 - 4, segments: 24, sideOrientation: Mesh.BACKSIDE },
      this.scene,
    );
    remapSkyDomeUvs(skyDomeBlendMesh);
    skyDomeBlendMesh.rotation.y = Math.PI * 0.72;
    skyDomeBlendMesh.material = skyDomeBlendMat;
    skyDomeBlendMesh.isPickable = false;
    skyDomeBlendMesh.infiniteDistance = true;
    skyDomeBlendMesh.alphaIndex = -9;
    skyDomeBlendMesh.setEnabled(false);
    skyDomeBlendMesh.parent = this.worldRoot;
    this.staticMeshes.push(skyDomeBlendMesh);

    // Horizon haze and weather overcast are shaded into both domes, so sky meets fog without a visible band
    const skyHaze = new SkyHazeState();
    new PrimalSkyHazePlugin(skyDomeBaseMat, skyHaze);
    new PrimalSkyHazePlugin(skyDomeBlendMat, skyHaze);

    // Subtle twinkling night starfield accent (160 ThinInstance stars in 1 draw call, disabled during daytime)
    const starfieldMat = this.createEmissiveMat(
      "primal-starfield-mat",
      "#e2f0ff",
      false,
      0.85,
      false,
    );
    const starfieldMesh = CreateCylinder(
      "primal-starfield",
      { height: 0.72, diameterTop: 0, diameterBottom: 0.72, tessellation: 3 },
      this.scene,
    );
    starfieldMesh.material = starfieldMat;
    starfieldMesh.isPickable = false;
    starfieldMesh.parent = this.worldRoot;

    const starCount = 160;
    const starBuf = new Float32Array(starCount * 16);
    const starRng = createSeededRng(0x53544152);
    for (let i = 0; i < starCount; i += 1) {
      const azimuth = starRng() * Math.PI * 2;
      const elev = 0.16 + starRng() * 1.25; // upper dome well above horizon
      const dist = 166 + starRng() * 8;
      const cosE = Math.cos(elev);
      const sx = Math.cos(azimuth) * cosE * dist;
      const sy = Math.sin(elev) * dist;
      const sz = Math.sin(azimuth) * cosE * dist;
      const size = 0.55 + starRng() * 1.25;
      writeTrsToBuffer(starBuf, i, sx, sy, sz, 0, azimuth, 0, size, size, size);
    }
    starfieldMesh.thinInstanceSetBuffer("matrix", starBuf, 16, true);
    starfieldMesh.thinInstanceRefreshBoundingInfo(false);
    starfieldMesh.computeWorldMatrix(true);
    starfieldMesh.freezeWorldMatrix();
    starfieldMesh.setEnabled(false);
    this.staticMeshes.push(starfieldMesh);

    // Sun disc + additive HDR atmospheric glare corona (fog disabled BEFORE freezing; true HDR > 2.0 via texture level)
    const sunDiscHdrTex = createSolidWhiteHdrTexture(
      this.scene,
      "primal-sun-disc-hdr-tex",
      SUN_DISC_HDR_SCALE,
    );
    this.textures.push(sunDiscHdrTex);
    const sunMat = new StandardMaterial("primal-sun-disc-mat", this.scene);
    sunMat.disableLighting = true;
    sunMat.diffuseColor = COLOR_BLACK.clone();
    sunMat.specularColor = COLOR_BLACK.clone();
    sunMat.diffuseTexture = sunDiscHdrTex;
    sunMat.emissiveColor = Color3.FromHexString("#fff8dc").scale(SUN_DISC_HDR_SCALE);
    sunMat.fogEnabled = false;
    sunMat.freeze();
    this.materials.push(sunMat);

    const sunDisc = CreateSphere("primal-sun-disc", { diameter: 15.5, segments: 10 }, this.scene);
    sunDisc.material = sunMat;
    sunDisc.isPickable = false;
    sunDisc.alphaIndex = -4;
    sunDisc.parent = this.worldRoot;
    this.staticMeshes.push(sunDisc);

    const sunCoronaTex = createSunCoronaTexture(this.scene);
    sunCoronaTex.level = SUN_CORONA_HDR_SCALE;
    this.textures.push(sunCoronaTex);
    const sunCoronaMat = new StandardMaterial("primal-sun-corona-mat", this.scene);
    sunCoronaMat.disableLighting = true;
    sunCoronaMat.diffuseColor = COLOR_BLACK.clone();
    sunCoronaMat.specularColor = COLOR_BLACK.clone();
    sunCoronaMat.diffuseTexture = sunCoronaTex;
    sunCoronaMat.useAlphaFromDiffuseTexture = true;
    sunCoronaMat.emissiveColor = Color3.FromHexString("#fff0cc").scale(SUN_CORONA_HDR_SCALE);
    sunCoronaMat.transparencyMode = Material.MATERIAL_ALPHABLEND;
    sunCoronaMat.alpha = 0.94;
    sunCoronaMat.alphaMode = Constants.ALPHA_ADD;
    sunCoronaMat.disableDepthWrite = true;
    sunCoronaMat.needDepthPrePass = false;
    sunCoronaMat.backFaceCulling = false;
    sunCoronaMat.fogEnabled = false;
    this.materials.push(sunCoronaMat);

    const sunCorona = CreatePlane("primal-sun-corona", { size: 92 }, this.scene);
    sunCorona.material = sunCoronaMat;
    sunCorona.billboardMode = Mesh.BILLBOARDMODE_ALL;
    sunCorona.isPickable = false;
    sunCorona.alphaIndex = -3;
    sunCorona.parent = sunDisc;
    this.staticMeshes.push(sunCorona);

    const moonMat = this.createEmissiveMat("primal-moon-disc-mat", "#d8e9ff", true, 1, false);
    const moonDisc = CreateSphere("primal-moon-disc", { diameter: 11, segments: 10 }, this.scene);
    moonDisc.material = moonMat;
    moonDisc.isPickable = false;
    moonDisc.parent = this.worldRoot;
    this.staticMeshes.push(moonDisc);

    return {
      skyDomeBaseMesh,
      skyDomeBaseMat,
      skyDomeBlendMesh,
      skyDomeBlendMat,
      skyDomeTextures,
      skyHaze,
      starfieldMat,
      starfieldMesh,
      sunDisc,
      sunCoronaMat,
      moonDisc,
    };
  }

  private buildIslandTerrain(
    isWebGl: boolean,
    terrainPbrTex: TerrainPbrTextures | null,
  ): PBRMaterial {
    const subs = TERRAIN_SUBDIVISIONS;
    const size = ISLAND_HALF_SIZE * 2;
    const step = size / subs;
    const gridVerts = subs + 1;

    // Pre-sample heightfield grid once and derive smooth per-grid-vertex normals (zero flat triangle facets)
    const heights = new Float32Array(gridVerts * gridVerts);
    for (let iz = 0; iz <= subs; iz += 1) {
      const z = -ISLAND_HALF_SIZE + iz * step;
      for (let ix = 0; ix <= subs; ix += 1) {
        const x = -ISLAND_HALF_SIZE + ix * step;
        heights[iz * gridVerts + ix] = sampleTerrainHeight(x, z);
      }
    }

    const gridNormals = new Float32Array(gridVerts * gridVerts * 3);
    for (let iz = 0; iz <= subs; iz += 1) {
      const izPrev = iz > 0 ? iz - 1 : 0;
      const izNext = iz < subs ? iz + 1 : subs;
      const dzSpan = (izNext - izPrev) * step;
      for (let ix = 0; ix <= subs; ix += 1) {
        const ixPrev = ix > 0 ? ix - 1 : 0;
        const ixNext = ix < subs ? ix + 1 : subs;
        const dxSpan = (ixNext - ixPrev) * step;

        const hL = heights[iz * gridVerts + ixPrev] ?? 0;
        const hR = heights[iz * gridVerts + ixNext] ?? 0;
        const hD = heights[izPrev * gridVerts + ix] ?? 0;
        const hU = heights[izNext * gridVerts + ix] ?? 0;

        const dhdx = (hR - hL) / dxSpan;
        const dhdz = (hU - hD) / dzSpan;
        const invLen = 1 / Math.hypot(-dhdx, 1, -dhdz);
        const nIdx = (iz * gridVerts + ix) * 3;
        gridNormals[nIdx] = -dhdx * invLen;
        gridNormals[nIdx + 1] = invLen;
        gridNormals[nIdx + 2] = -dhdz * invLen;
      }
    }

    // Indexed 97×97 = 9,409-vertex smooth terrain buffer with uv2 3-biome splat weights
    const vertCount = gridVerts * gridVerts;
    const positions = new Float32Array(vertCount * 3);
    const uvs = new Float32Array(vertCount * 2);
    const uvs2 = new Float32Array(vertCount * 2);
    const colors = new Float32Array(vertCount * 4);
    const indices = new Uint16Array(subs * subs * 6);
    const rgb: [number, number, number] = [0, 0, 0];
    const splatW: [number, number] = [0, 0];

    let vIdx = 0;
    for (let iz = 0; iz <= subs; iz += 1) {
      const z = -ISLAND_HALF_SIZE + iz * step;
      const vCoord = iz / subs;
      for (let ix = 0; ix <= subs; ix += 1) {
        const x = -ISLAND_HALF_SIZE + ix * step;
        const y = heights[vIdx] ?? 0;
        const p3 = vIdx * 3;
        const ny = gridNormals[p3 + 1] ?? 1;

        sampleTerrainVertexColor(x, z, y, ny, rgb);
        sampleTerrainSplatWeights(x, z, y, ny, splatW);

        positions[p3] = x;
        positions[p3 + 1] = y;
        positions[p3 + 2] = z;

        const p2 = vIdx * 2;
        uvs[p2] = ix / subs;
        uvs[p2 + 1] = vCoord;
        uvs2[p2] = splatW[0];
        uvs2[p2 + 1] = splatW[1];

        const p4 = vIdx * 4;
        colors[p4] = rgb[0];
        colors[p4 + 1] = rgb[1];
        colors[p4 + 2] = rgb[2];
        colors[p4 + 3] = 1;
        vIdx += 1;
      }
    }

    let iIdx = 0;
    for (let iz = 0; iz < subs; iz += 1) {
      const row0 = iz * gridVerts;
      const row1 = (iz + 1) * gridVerts;
      for (let ix = 0; ix < subs; ix += 1) {
        const i00 = row0 + ix;
        const i10 = row0 + ix + 1;
        const i01 = row1 + ix;
        const i11 = row1 + ix + 1;
        indices[iIdx] = i00;
        indices[iIdx + 1] = i10;
        indices[iIdx + 2] = i01;
        indices[iIdx + 3] = i10;
        indices[iIdx + 4] = i11;
        indices[iIdx + 5] = i01;
        iIdx += 6;
      }
    }

    const terrain = new Mesh("primal-island-terrain", this.scene);
    const vertexData = new VertexData();
    vertexData.positions = positions;
    vertexData.normals = gridNormals;
    vertexData.uvs = uvs;
    vertexData.uvs2 = uvs2;
    vertexData.colors = colors;
    vertexData.indices = indices;
    vertexData.applyToMesh(terrain, false);

    // Unfrozen so campfireLight & torchLight shader defines bind at night
    const terrainMat = this.createSurfaceMat("primal-terrain-mat", {
      hex: "#ffffff",
      roughness: TERRAIN_DRY_ROUGHNESS,
      specularIntensity: 0.5,
    });
    if (terrainPbrTex) {
      terrainMat.albedoTexture = terrainPbrTex.albedoTex;
      terrainMat.bumpTexture = terrainPbrTex.normalTex;
    }

    // Attach 3-biome AI PBR terrain splatting plugin on WebGL2 using pre-built deduplicated splat textures
    if (isWebGl && this.terrainSplatTextures) {
      this.terrainSplatPlugin = new PrimalTerrainSplatPlugin(
        terrainMat,
        this.terrainSplatTextures,
        TERRAIN_SPLAT_TILE_SCALE,
        true,
      );
    }

    terrain.material = terrainMat;
    terrain.receiveShadows = true;
    terrain.isPickable = false;
    terrain.parent = this.worldRoot;
    terrain.computeWorldMatrix(true);
    terrain.freezeWorldMatrix();
    this.staticMeshes.push(terrain);
    return terrainMat;
  }

  private buildUnderwaterVisuals(): {
    readonly bubblesRoot: TransformNode;
    readonly bubblesMesh: Mesh;
    readonly bubbleMatrices: Float32Array;
  } {
    const bubblesRoot = new TransformNode("primal-underwater-bubbles-root", this.scene);
    bubblesRoot.parent = this.worldRoot;
    const bubbleRim = new FresnelParameters();
    bubbleRim.bias = 0.08;
    bubbleRim.power = 2.6;
    bubbleRim.leftColor = Color3.FromHexString("#ecffff");
    bubbleRim.rightColor = Color3.FromHexString("#1b5b70");

    const bubbleMat = new StandardMaterial("primal-underwater-bubble-mat", this.scene);
    bubbleMat.diffuseColor = Color3.FromHexString("#9ce8ff");
    bubbleMat.emissiveColor = Color3.FromHexString("#c8faff");
    bubbleMat.emissiveFresnelParameters = bubbleRim;
    bubbleMat.specularColor = Color3.FromHexString("#ffffff");
    bubbleMat.specularPower = 96;
    bubbleMat.alpha = 0.34;
    bubbleMat.maxSimultaneousLights = 2;
    bubbleMat.disableDepthWrite = true;
    bubbleMat.freeze();
    this.materials.push(bubbleMat);
    const bubblesMesh = CreateSphere(
      "primal-underwater-bubbles",
      { diameter: UNDERWATER_BUBBLE_BASE_RADIUS * 2, segments: 8 },
      this.scene,
    );
    bubblesMesh.material = bubbleMat;
    bubblesMesh.isPickable = false;
    bubblesMesh.alwaysSelectAsActiveMesh = true;
    bubblesMesh.parent = bubblesRoot;

    const bubbleMatrices = new Float32Array(UNDERWATER_BUBBLE_COUNT * 16);
    for (let i = 0; i < UNDERWATER_BUBBLE_COUNT; i += 1) {
      writeTrsToBuffer(bubbleMatrices, i, 0, 0, 0, 0, 0, 0, 1, 1, 1);
    }
    bubblesMesh.thinInstanceSetBuffer("matrix", bubbleMatrices, 16, false);
    bubblesMesh.thinInstanceCount = UNDERWATER_BUBBLE_COUNT;
    this.staticMeshes.push(bubblesMesh);
    bubblesRoot.setEnabled(false);

    return {
      bubblesRoot,
      bubblesMesh,
      bubbleMatrices,
    };
  }

  private buildOceanAndSeabed(
    terrainMat: PBRMaterial,
    waterNormalTex: RawTexture,
    shoreFoamTex: RawTexture,
  ): {
    readonly waterMat: StandardMaterial;
    readonly oceanPlugin: PrimalOceanPlugin;
    readonly shoreFoamMat: StandardMaterial;
    readonly shoreFoamTex: RawTexture;
    readonly shoreFoamMesh: Mesh;
  } {
    // Open-sea floor just below the island's outer shelf, in the same sand as the terrain so no edge shows
    const seabed = CreateGround(
      "primal-seabed",
      { width: OCEAN_SIZE, height: OCEAN_SIZE, subdivisions: 1, updatable: false },
      this.scene,
    );
    const seabedVerts = seabed.getTotalVertices();
    const seabedSplat = new Float32Array(seabedVerts * 2);
    const seabedColors = new Float32Array(seabedVerts * 4);
    for (let i = 0; i < seabedVerts; i += 1) {
      seabedSplat[i * 2] = 1;
      seabedColors[i * 4] = SEABED_VERTEX_COLOR.r;
      seabedColors[i * 4 + 1] = SEABED_VERTEX_COLOR.g;
      seabedColors[i * 4 + 2] = SEABED_VERTEX_COLOR.b;
      seabedColors[i * 4 + 3] = 1;
    }
    seabed.setVerticesData("uv2", seabedSplat, false);
    seabed.setVerticesData("color", seabedColors, false);
    seabed.position.y = SEABED_Y;
    seabed.material = terrainMat;
    seabed.isPickable = false;
    seabed.parent = this.worldRoot;
    seabed.computeWorldMatrix(true);
    seabed.freezeWorldMatrix();
    this.staticMeshes.push(seabed);

    // All shading (waves, sky reflection, depth tint, sun glitter, haze) happens in the ocean plugin
    const waterMat = new StandardMaterial("primal-water-mat", this.scene);
    waterMat.disableLighting = true;
    waterMat.diffuseColor = WATER_NOON_TINT.clone();
    waterMat.specularColor = COLOR_BLACK.clone();
    waterMat.transparencyMode = Material.MATERIAL_ALPHABLEND;
    waterMat.fogEnabled = false;
    const oceanPlugin = new PrimalOceanPlugin(waterMat, waterNormalTex);
    this.materials.push(waterMat);

    // Fine cells around the coast (depth tint follows the shoreline), widening rings out to the horizon
    const axis = createOceanAxis();
    const gridVerts = axis.length;
    const subs = gridVerts - 1;
    const vertCount = gridVerts * gridVerts;
    const positions = new Float32Array(vertCount * 3);
    const normals = new Float32Array(vertCount * 3);
    const colors = new Float32Array(vertCount * 4);
    const indices = new Uint32Array(subs * subs * 6);

    let vIdx = 0;
    for (let iz = 0; iz <= subs; iz += 1) {
      const z = axis[iz] ?? 0;
      for (let ix = 0; ix <= subs; ix += 1) {
        const x = axis[ix] ?? 0;
        const depth = Math.max(0, WATER_Y - sampleTerrainHeight(x, z));
        const coastR = sampleCoastRadius(x, z);
        const inlandT = 1 - smoothstep01((Math.hypot(x, z) - (coastR - 16)) / 14);

        // Clear turquoise shallows -> deep ocean cobalt; rivers stay a darker jade
        const deepT = smoothstep01(depth / 5.2);
        const r = lerp(lerp(0.2, 0.1, inlandT), 0.05, deepT);
        const g = lerp(lerp(0.62, 0.34, inlandT), 0.34, deepT);
        const b = lerp(lerp(0.64, 0.32, inlandT), 0.52, deepT);

        const p3 = vIdx * 3;
        positions[p3] = x;
        positions[p3 + 1] = WATER_Y;
        positions[p3 + 2] = z;
        normals[p3 + 1] = 1;

        const p4 = vIdx * 4;
        colors[p4] = r;
        colors[p4 + 1] = g;
        colors[p4 + 2] = b;
        // Opacity: glassy at the lip, solid once the bottom is out of sight
        colors[p4 + 3] = lerp(0.3, 0.97, smoothstep01(depth / 3.4));
        vIdx += 1;
      }
    }

    let iIdx = 0;
    for (let iz = 0; iz < subs; iz += 1) {
      const row0 = iz * gridVerts;
      const row1 = (iz + 1) * gridVerts;
      for (let ix = 0; ix < subs; ix += 1) {
        const a = row0 + ix;
        const b = row0 + ix + 1;
        const c = row1 + ix;
        const d = row1 + ix + 1;
        indices[iIdx] = a;
        indices[iIdx + 1] = b;
        indices[iIdx + 2] = c;
        indices[iIdx + 3] = b;
        indices[iIdx + 4] = d;
        indices[iIdx + 5] = c;
        iIdx += 6;
      }
    }

    const water = new Mesh("primal-ocean-water", this.scene);
    const waterData = new VertexData();
    waterData.positions = positions;
    waterData.normals = normals;
    waterData.colors = colors;
    waterData.indices = indices;
    waterData.applyToMesh(water, false);
    water.material = waterMat;
    water.isPickable = false;
    water.alphaIndex = 1;
    water.parent = this.worldRoot;
    water.computeWorldMatrix(true);
    water.freezeWorldMatrix();
    this.staticMeshes.push(water);

    // Organic coastline foam ribbon tracing sampleCoastRadius & exact WATER_Y shoreline
    const shoreFoamMat = this.createEmissiveMat("primal-shore-foam-mat", "#f6feff", false, 0.6);
    shoreFoamMat.opacityTexture = shoreFoamTex;
    shoreFoamMat.zOffset = -3;

    const segs = 128;
    const foamVerts = (segs + 1) * 2;
    const fPos = new Float32Array(foamVerts * 3);
    const fNorm = new Float32Array(foamVerts * 3);
    const fUvs = new Float32Array(foamVerts * 2);
    const fIndices = new Uint32Array(segs * 6);

    for (let s = 0; s <= segs; s += 1) {
      const frac = s / segs;
      const angle = frac * Math.PI * 2;
      const cosA = Math.cos(angle);
      const sinA = Math.sin(angle);
      const rShore = sampleShorelineRadiusAtAngle(angle);
      // Crisp realistic coastal surf band from wet beach lip (rShore - 0.5) to shallow wave break (rShore + 4.8)
      const rInner = rShore - 0.5;
      const rOuter = rShore + 4.8;
      const innerTerrainY = sampleTerrainHeight(cosA * rInner, sinA * rInner);
      const innerY = Math.max(WATER_Y + 0.095, innerTerrainY + 0.095);

      const i0 = s * 2;
      const i1 = i0 + 1;

      fPos[i0 * 3] = cosA * rInner;
      fPos[i0 * 3 + 1] = innerY;
      fPos[i0 * 3 + 2] = sinA * rInner;
      fNorm[i0 * 3] = 0;
      fNorm[i0 * 3 + 1] = 1;
      fNorm[i0 * 3 + 2] = 0;
      fUvs[i0 * 2] = frac * SHORE_FOAM_REPEATS;
      fUvs[i0 * 2 + 1] = 0;

      fPos[i1 * 3] = cosA * rOuter;
      fPos[i1 * 3 + 1] = WATER_Y + 0.085;
      fPos[i1 * 3 + 2] = sinA * rOuter;
      fNorm[i1 * 3] = 0;
      fNorm[i1 * 3 + 1] = 1;
      fNorm[i1 * 3 + 2] = 0;
      fUvs[i1 * 2] = frac * SHORE_FOAM_REPEATS;
      fUvs[i1 * 2 + 1] = 1;
    }

    let fi = 0;
    for (let s = 0; s < segs; s += 1) {
      const a = s * 2;
      const b = a + 1;
      const c = a + 2;
      const d = a + 3;
      fIndices[fi] = a;
      fIndices[fi + 1] = b;
      fIndices[fi + 2] = c;
      fIndices[fi + 3] = b;
      fIndices[fi + 4] = d;
      fIndices[fi + 5] = c;
      fi += 6;
    }

    const foamRibbon = new Mesh("primal-shore-foam", this.scene);
    const foamData = new VertexData();
    foamData.positions = fPos;
    foamData.normals = fNorm;
    foamData.uvs = fUvs;
    foamData.indices = fIndices;
    foamData.applyToMesh(foamRibbon, false);
    foamRibbon.material = shoreFoamMat;
    foamRibbon.isPickable = false;
    foamRibbon.alphaIndex = 2;
    foamRibbon.parent = this.worldRoot;
    foamRibbon.computeWorldMatrix(true);
    foamRibbon.freezeWorldMatrix();
    this.staticMeshes.push(foamRibbon);

    return {
      waterMat,
      oceanPlugin,
      shoreFoamMat,
      shoreFoamTex,
      shoreFoamMesh: foamRibbon,
    };
  }

  private buildDistantVolcanicPeak(basaltTex: SurfaceTexturePair): void {
    const peakMat = this.createSurfaceMat("primal-volcano-mat", {
      hex: "#c2bdb6",
      textures: basaltTex,
      roughness: 0.96,
      maxLights: 2,
      freeze: true,
    });
    const darkCragMat = this.createSurfaceMat("primal-volcano-crag-mat", {
      hex: "#a8a39d",
      textures: basaltTex,
      roughness: 0.96,
      maxLights: 2,
      freeze: true,
    });

    // Rugged craggy multi-ridge volcanic massif with jagged caldera rim (no smooth truncated cone)
    const peak = CreateCylinder(
      "primal-distant-volcano",
      { height: 44, diameterTop: 7, diameterBottom: 68, tessellation: 28, subdivisions: 8 },
      this.scene,
    );
    sculptJaggedVolcanoMesh(peak, 801, 0.28, 3.2);
    scaleMeshUvs(peak, 3.2, 2.4);
    peak.position.set(84, 19.5, 108);
    peak.material = peakMat;
    peak.isPickable = false;
    peak.parent = this.worldRoot;
    peak.computeWorldMatrix(true);
    peak.freezeWorldMatrix();
    this.staticMeshes.push(peak);

    // 3 overlapping heavily sculpted asymmetric crags + sharp ridge shoulders + western mountain massif
    const darkCragParts: Mesh[] = [];
    const cragSpecs: readonly {
      readonly name: string;
      readonly x: number;
      readonly y: number;
      readonly z: number;
      readonly h: number;
      readonly db: number;
      readonly dt: number;
      readonly rx: number;
      readonly rz: number;
      readonly cragAmp: number;
      readonly rimAmp: number;
    }[] = [
      {
        name: "primal-volcano-crag-1",
        x: 68,
        y: 14.5,
        z: 105,
        h: 32,
        db: 44,
        dt: 6.5,
        rx: 0.06,
        rz: 0.14,
        cragAmp: 0.3,
        rimAmp: 2.6,
      },
      {
        name: "primal-volcano-crag-2",
        x: 99,
        y: 13.0,
        z: 101,
        h: 28,
        db: 40,
        dt: 6.0,
        rx: -0.05,
        rz: -0.15,
        cragAmp: 0.28,
        rimAmp: 2.3,
      },
      {
        name: "primal-volcano-crag-3",
        x: 77,
        y: 10.8,
        z: 92,
        h: 24,
        db: 36,
        dt: 7.0,
        rx: -0.12,
        rz: 0.08,
        cragAmp: 0.26,
        rimAmp: 2.0,
      },
      {
        name: "primal-distant-ridge",
        x: -92,
        y: 11.5,
        z: 106,
        h: 25,
        db: 60,
        dt: 9.0,
        rx: 0,
        rz: -0.06,
        cragAmp: 0.24,
        rimAmp: 2.4,
      },
    ];
    for (let ci = 0; ci < cragSpecs.length; ci += 1) {
      const crag = cragSpecs[ci];
      if (!crag) continue;
      const m = CreateCylinder(
        crag.name,
        {
          height: crag.h,
          diameterTop: crag.dt,
          diameterBottom: crag.db,
          tessellation: 20,
          subdivisions: 6,
        },
        this.scene,
      );
      sculptJaggedVolcanoMesh(m, 811 + ci * 19, crag.cragAmp, crag.rimAmp);
      scaleMeshUvs(m, 2.2, 1.6);
      m.position.set(crag.x, crag.y, crag.z);
      m.rotation.set(crag.rx, ci * 1.15, crag.rz);
      if (crag.name === "primal-distant-ridge") {
        m.material = peakMat;
        m.isPickable = false;
        m.parent = this.worldRoot;
        m.computeWorldMatrix(true);
        m.freezeWorldMatrix();
        this.staticMeshes.push(m);
      } else {
        m.computeWorldMatrix(true);
        darkCragParts.push(m);
      }
    }
    const mergedDarkCrags = Mesh.MergeMeshes(darkCragParts, true, true, undefined, false, false);
    if (mergedDarkCrags) {
      mergedDarkCrags.name = "primal-volcano-crags";
      mergedDarkCrags.material = darkCragMat;
      mergedDarkCrags.isPickable = false;
      mergedDarkCrags.parent = this.worldRoot;
      mergedDarkCrags.computeWorldMatrix(true);
      mergedDarkCrags.freezeWorldMatrix();
      this.staticMeshes.push(mergedDarkCrags);
    }

    // Subtle crimson volcanic caldera rim glow nestled inside the jagged summit crater
    const calderaMat = this.createEmissiveMat(
      "primal-volcano-caldera-mat",
      "#ff5428",
      true,
      0.72,
      true,
      1.35,
    );
    const caldera = CreateTorus(
      "primal-volcano-caldera",
      { diameter: 5.8, thickness: 0.9, tessellation: 20 },
      this.scene,
    );
    caldera.position.set(84, 39.2, 108);
    caldera.material = calderaMat;
    caldera.isPickable = false;
    caldera.parent = this.worldRoot;
    caldera.computeWorldMatrix(true);
    caldera.freezeWorldMatrix();
    this.staticMeshes.push(caldera);

    // Disabled zero-alpha volcanic smoke placeholders (eliminates floating pale geometric ellipses in the sky)
    const smokeMat = new StandardMaterial("primal-volcano-smoke-mat", this.scene);
    smokeMat.disableLighting = false;
    smokeMat.maxSimultaneousLights = 2;
    smokeMat.diffuseColor = Color3.FromHexString("#b8c2cc");
    smokeMat.emissiveColor = Color3.FromHexString("#7b8896");
    smokeMat.specularColor = COLOR_BLACK.clone();
    smokeMat.alpha = 0;
    smokeMat.disableDepthWrite = true;
    smokeMat.freeze();
    this.materials.push(smokeMat);

    const smokeProto = CreateIcoSphere(
      "primal-volcano-smoke-proto",
      { radius: 4.2, subdivisions: 3, flat: false },
      this.scene,
    );
    sculptOrganicRockMesh(smokeProto, 851, 0.14, 0.1, 0.14, 0.07, 0);
    smokeProto.material = smokeMat;
    smokeProto.isPickable = false;
    smokeProto.setEnabled(false);
    smokeProto.parent = this.worldRoot;
    this.staticMeshes.push(smokeProto);

    for (let i = 0; i < 3; i += 1) {
      const puff = smokeProto.createInstance(`primal-volcano-smoke-${String(i)}`);
      puff.position.set(84, 41 + i * 7, 108);
      puff.rotation.y = i * 2.1;
      puff.isPickable = false;
      puff.setEnabled(false);
      puff.parent = this.worldRoot;
      this.volcanoSmokePuffs.push(puff);
    }
  }

  private buildArtifactCave(basaltTex: SurfaceTexturePair): {
    readonly root: TransformNode;
    readonly crystal: Mesh;
  } {
    const caveRoot = new TransformNode("primal-artifact-cave-root", this.scene);
    caveRoot.parent = this.worldRoot;
    caveRoot.computeWorldMatrix(true);

    const caveRockMat = this.createSurfaceMat("primal-artifact-cave-rock-mat", {
      hex: "#b4b3b0",
      textures: basaltTex,
      roughness: 0.9,
    });
    const cavePedestalMat = this.createSurfaceMat("primal-artifact-cave-pedestal-mat", {
      hex: "#c8ccd0",
      textures: basaltTex,
      roughness: 0.72,
    });

    const crystalGlowMat = this.createEmissiveMat(
      "primal-artifact-cave-crystal-mat",
      "#45f2d8",
      true,
    );
    const artifactMat = this.createEmissiveMat("primal-artifact-orb-mat", "#6bf7ff", true);

    const ex = ARTIFACT_CAVE_SPEC.entranceX;
    const ez = ARTIFACT_CAVE_SPEC.entranceZ;
    const px = ARTIFACT_CAVE_SPEC.pedestalX;
    const pz = ARTIFACT_CAVE_SPEC.pedestalZ;
    const py = sampleTerrainHeight(px, pz);

    // Compute axis from entrance toward interior pedestal
    const dx = px - ex;
    const dz = pz - ez;
    const len = Math.hypot(dx, dz) || 1;
    const fx = dx / len;
    const fz = dz / len;
    const rx = -fz;
    const rz = fx;
    const yaw = Math.atan2(fx, fz);

    // 1. Massive sculpted volcanic basalt entrance archway + subterranean vaulted cavern walls & roof (1 merged mesh)
    const rockParts: Mesh[] = [];
    const pillarOffsets: readonly {
      readonly along: number;
      readonly side: number;
      readonly h: number;
      readonly rad: number;
    }[] = [
      { along: 0, side: -3.2, h: 6.2, rad: 1.9 },
      { along: 0, side: 3.2, h: 6.2, rad: 1.9 },
      { along: 4.0, side: -4.4, h: 6.6, rad: 2.2 },
      { along: 4.0, side: 4.4, h: 6.6, rad: 2.2 },
      { along: 8.6, side: -5.0, h: 6.8, rad: 2.4 },
      { along: 8.6, side: 5.0, h: 6.8, rad: 2.4 },
      { along: 13.0, side: -3.4, h: 6.4, rad: 2.4 },
      { along: 13.0, side: 3.4, h: 6.4, rad: 2.4 },
      { along: 14.6, side: 0, h: 6.8, rad: 3.1 },
    ];
    for (let i = 0; i < pillarOffsets.length; i += 1) {
      const p = pillarOffsets[i];
      if (!p) continue;
      const wx = ex + fx * p.along + rx * p.side;
      const wz = ez + fz * p.along + rz * p.side;
      const wy = sampleTerrainHeight(wx, wz);
      const col = CreateCylinder(
        `primal-cave-pillar-${String(i)}`,
        {
          height: p.h,
          diameterTop: p.rad * 1.45,
          diameterBottom: p.rad * 2.0,
          tessellation: 12,
          subdivisions: 4,
        },
        this.scene,
      );
      sculptCaveColumnMesh(col, 601 + i * 23, 0.14);
      col.position.set(wx, wy + p.h * 0.44, wz);
      col.computeWorldMatrix(true);
      rockParts.push(col);
    }

    // Sculpted overhanging rocky arch keystone & vaulted ceiling domes
    const archLintels: readonly {
      readonly along: number;
      readonly lift: number;
      readonly w: number;
      readonly h: number;
      readonly d: number;
    }[] = [
      { along: 0.4, lift: 5.6, w: 8.2, h: 2.2, d: 3.2 },
      { along: 4.8, lift: 6.1, w: 10.6, h: 2.6, d: 5.6 },
      { along: 9.8, lift: 6.4, w: 11.4, h: 2.8, d: 6.2 },
    ];
    for (let i = 0; i < archLintels.length; i += 1) {
      const l = archLintels[i];
      if (!l) continue;
      const wx = ex + fx * l.along;
      const wz = ez + fz * l.along;
      const wy = sampleTerrainHeight(wx, wz);
      const slab = CreateIcoSphere(
        `primal-cave-vault-${String(i)}`,
        { radius: 1, subdivisions: 2, flat: false },
        this.scene,
      );
      sculptOrganicRockMesh(slab, 701 + i * 31, 0.14, 0.16, 0.14, 0.12, 0.12);
      slab.scaling.set(l.w * 0.55, l.h * 0.55, l.d * 0.55);
      slab.rotation.y = yaw;
      slab.position.set(wx, wy + l.lift, wz);
      slab.computeWorldMatrix(true);
      rockParts.push(slab);
    }

    const mergedCave = Mesh.MergeMeshes(rockParts, true, true, undefined, false, false);
    if (mergedCave) {
      mergedCave.name = "primal-artifact-cave-shell";
      mergedCave.material = caveRockMat;
      mergedCave.receiveShadows = true;
      mergedCave.isPickable = false;
      mergedCave.parent = caveRoot;
      mergedCave.computeWorldMatrix(true);
      mergedCave.freezeWorldMatrix();
      this.staticMeshes.push(mergedCave);
    }

    // 2. Glowing interior teal crystal clusters lining the entrance & cavern chamber (1 merged mesh)
    const crystalParts: Mesh[] = [];
    const crystalSpots: readonly {
      readonly along: number;
      readonly side: number;
      readonly h: number;
      readonly tilt: number;
    }[] = [
      { along: -0.6, side: -2.5, h: 1.9, tilt: 0.25 },
      { along: -0.4, side: 2.5, h: 1.7, tilt: -0.22 },
      { along: 4.2, side: -3.4, h: 2.1, tilt: 0.3 },
      { along: 4.5, side: 3.4, h: 1.9, tilt: -0.28 },
      { along: 9.2, side: -3.8, h: 2.3, tilt: 0.24 },
      { along: 9.4, side: 3.8, h: 2.2, tilt: -0.24 },
      { along: 12.2, side: -1.8, h: 2.0, tilt: 0.18 },
      { along: 12.2, side: 1.8, h: 2.0, tilt: -0.18 },
    ];
    for (let i = 0; i < crystalSpots.length; i += 1) {
      const sp = crystalSpots[i];
      if (!sp) continue;
      const wx = ex + fx * sp.along + rx * sp.side;
      const wz = ez + fz * sp.along + rz * sp.side;
      const wy = sampleTerrainHeight(wx, wz);
      const shard = CreateCylinder(
        `primal-cave-crystal-shard-${String(i)}`,
        { height: sp.h, diameterTop: 0.06, diameterBottom: 0.42, tessellation: 5 },
        this.scene,
      );
      shard.position.set(wx, wy + sp.h * 0.42, wz);
      shard.rotation.z = sp.tilt;
      shard.rotation.y = yaw + i * 0.7;
      shard.computeWorldMatrix(true);
      crystalParts.push(shard);
    }
    const mergedCrystals = Mesh.MergeMeshes(crystalParts, true, true, undefined, false, false);
    if (mergedCrystals) {
      mergedCrystals.name = "primal-artifact-cave-crystals";
      mergedCrystals.material = crystalGlowMat;
      mergedCrystals.isPickable = false;
      mergedCrystals.parent = caveRoot;
      mergedCrystals.computeWorldMatrix(true);
      mergedCrystals.freezeWorldMatrix();
      this.staticMeshes.push(mergedCrystals);
    }

    // 3. Stepped ancient Artifact Pedestal inside the chamber
    const pedestalParts: Mesh[] = [];
    const baseStep = CreateCylinder(
      "primal-cave-pedestal-base",
      { height: 0.42, diameterTop: 1.8, diameterBottom: 2.2, tessellation: 6 },
      this.scene,
    );
    baseStep.position.set(px, py + 0.21, pz);
    baseStep.computeWorldMatrix(true);
    pedestalParts.push(baseStep);

    const altarPillar = CreateCylinder(
      "primal-cave-pedestal-pillar",
      { height: 0.72, diameterTop: 1.05, diameterBottom: 1.35, tessellation: 6 },
      this.scene,
    );
    altarPillar.position.set(px, py + 0.74, pz);
    altarPillar.computeWorldMatrix(true);
    pedestalParts.push(altarPillar);

    const mergedPedestal = Mesh.MergeMeshes(pedestalParts, true, true, undefined, false, false);
    if (mergedPedestal) {
      mergedPedestal.name = "primal-artifact-cave-pedestal";
      mergedPedestal.material = cavePedestalMat;
      mergedPedestal.receiveShadows = true;
      mergedPedestal.isPickable = false;
      mergedPedestal.parent = caveRoot;
      mergedPedestal.computeWorldMatrix(true);
      mergedPedestal.freezeWorldMatrix();
      this.staticMeshes.push(mergedPedestal);
    }

    // 4. Floating rotating Artifact Crystal hovering cleanly over the Pedestal
    const artifactCrystal = CreateIcoSphere(
      "primal-artifact-cave-crystal",
      { radius: 0.44, subdivisions: 1, flat: true },
      this.scene,
    );
    artifactCrystal.scaling.set(0.85, 1.38, 0.85);
    artifactCrystal.position.set(px, py + 1.68, pz);
    artifactCrystal.material = artifactMat;
    artifactCrystal.isPickable = false;
    artifactCrystal.parent = caveRoot;
    this.staticMeshes.push(artifactCrystal);

    return { root: caveRoot, crystal: artifactCrystal };
  }

  private buildDistantObelisks(skyBeamTex: Texture, cliffTex: SurfaceTexturePair): void {
    skyBeamTex.getAlphaFromRGB = true;
    const isletMat = this.createSurfaceMat("primal-distant-obelisk-islet-mat", {
      hex: "#b9b2a6",
      textures: cliffTex,
      roughness: 0.95,
      maxLights: 2,
    });
    const hullMat = this.createSurfaceMat("primal-distant-obelisk-hull", {
      hex: "#7d8892",
      roughness: 0.6,
      maxLights: 2,
    });
    // Unfrozen: their haze uniforms follow the time of day and weather
    new PrimalFarHazePlugin(isletMat, this.farHaze);
    new PrimalFarHazePlugin(hullMat, this.farHaze);
    this.distantObeliskFallbackMats.push(hullMat);

    for (const ob of DISTANT_OBELISKS) {
      const glowHex = DISTANT_OBELISK_GLOW_HEX[ob.id];
      const coreMat = this.createEmissiveMat(`primal-distant-obelisk-core-${ob.id}`, glowHex, true);
      this.distantObeliskFallbackMats.push(coreMat);
      const beamInnerMat = new StandardMaterial(
        `primal-distant-obelisk-beam-inner-${ob.id}`,
        this.scene,
      );
      beamInnerMat.disableLighting = true;
      beamInnerMat.diffuseColor = COLOR_BLACK.clone();
      beamInnerMat.specularColor = COLOR_BLACK.clone();
      // The beam strip is painted cyan, so only its brightness is used: as opacity over a flat tint
      beamInnerMat.opacityTexture = skyBeamTex;
      // The blue beam stands in front of a blue sky, so it needs a whiter core to show
      beamInnerMat.emissiveColor = Color3.Lerp(
        Color3.FromHexString(glowHex),
        COLOR_WHITE,
        ob.id === "blue" ? 0.65 : 0.3,
      );
      beamInnerMat.transparencyMode = Material.MATERIAL_ALPHABLEND;
      beamInnerMat.alpha = 0.4;
      beamInnerMat.alphaMode = Constants.ALPHA_ADD;
      beamInnerMat.needDepthPrePass = false;
      beamInnerMat.disableDepthWrite = true;
      beamInnerMat.backFaceCulling = false;
      beamInnerMat.fogEnabled = false;
      beamInnerMat.freeze();
      this.materials.push(beamInnerMat);

      const beamOuterMat = new StandardMaterial(`primal-distant-obelisk-beam-${ob.id}`, this.scene);
      beamOuterMat.disableLighting = true;
      beamOuterMat.diffuseColor = COLOR_BLACK.clone();
      beamOuterMat.specularColor = COLOR_BLACK.clone();
      beamOuterMat.opacityTexture = skyBeamTex;
      beamOuterMat.emissiveColor = Color3.FromHexString(glowHex);
      beamOuterMat.transparencyMode = Material.MATERIAL_ALPHABLEND;
      // Blended rather than added: red light added to a bright blue sky would wash out to white
      beamOuterMat.alpha = 0.46;
      beamOuterMat.alphaMode = Constants.ALPHA_COMBINE;
      beamOuterMat.needDepthPrePass = false;
      beamOuterMat.disableDepthWrite = true;
      beamOuterMat.backFaceCulling = false;
      beamOuterMat.fogEnabled = false;
      beamOuterMat.freeze();
      this.materials.push(beamOuterMat);

      // 1. Craggy sea-stack islet with leaning standing stones
      const islet = createObeliskIsletMesh(
        `primal-distant-obelisk-islet-${ob.id}`,
        ob.id === "red" ? 5 : 9,
        ob.y,
        this.scene,
      );
      islet.position.set(ob.x, 0, ob.z);
      islet.material = isletMat;
      islet.isPickable = false;
      islet.doNotSyncBoundingInfo = true;
      islet.parent = this.worldRoot;
      islet.computeWorldMatrix(true);
      islet.freezeWorldMatrix();
      this.staticMeshes.push(islet);

      // 2. Stand-in monolith shown only until the compiled obelisk model has loaded
      const hullParts: Mesh[] = [];
      const lowerKeel = CreateCylinder(
        `primal-distant-obelisk-keel-${ob.id}`,
        { height: 11, diameterTop: 5.8, diameterBottom: 1.4, tessellation: 4 },
        this.scene,
      );
      lowerKeel.position.set(ob.x, ob.y + 13.5, ob.z);
      lowerKeel.computeWorldMatrix(true);
      hullParts.push(lowerKeel);

      const upperCrown = CreateCylinder(
        `primal-distant-obelisk-crown-${ob.id}`,
        { height: 15, diameterTop: 0.75, diameterBottom: 4.8, tessellation: 4 },
        this.scene,
      );
      upperCrown.position.set(ob.x, ob.y + 39.5, ob.z);
      upperCrown.computeWorldMatrix(true);
      hullParts.push(upperCrown);

      // 4 separated vertical monolith armor ribs leaving wide sightlines straight into the plasma core
      for (let i = 0; i < 4; i += 1) {
        const ang = (i / 4) * Math.PI * 2 + Math.PI * 0.25;
        const ca = Math.cos(ang);
        const sa = Math.sin(ang);
        const rib = CreateCylinder(
          `primal-distant-obelisk-rib-${ob.id}-${String(i)}`,
          { height: 28, diameterTop: 1.05, diameterBottom: 1.85, tessellation: 4 },
          this.scene,
        );
        rib.position.set(ob.x + ca * 4.4, ob.y + 26.5, ob.z + sa * 4.4);
        rib.rotation.z = ca * 0.08;
        rib.rotation.x = -sa * 0.08;
        rib.computeWorldMatrix(true);
        hullParts.push(rib);
      }

      const spire = Mesh.MergeMeshes(hullParts, true, true, undefined, false, false);
      if (spire) {
        spire.name = `primal-distant-obelisk-${ob.id}`;
        spire.material = hullMat;
        spire.isPickable = false;
        spire.doNotSyncBoundingInfo = true;
        spire.parent = this.worldRoot;
        spire.computeWorldMatrix(true);
        spire.freezeWorldMatrix();
        this.distantObeliskFallbacks.push(spire);
      }

      // 3. Exposed glowing Red/Blue diamond plasma crystal core + glowing halo ring
      const coreParts: Mesh[] = [];
      const coreTop = CreateCylinder(
        `primal-distant-obelisk-core-top-${ob.id}`,
        { height: 11.5, diameterTop: 0.35, diameterBottom: 5.2, tessellation: 4 },
        this.scene,
      );
      coreTop.position.set(ob.x, ob.y + 30.2, ob.z);
      coreTop.computeWorldMatrix(true);
      coreParts.push(coreTop);

      const coreBot = CreateCylinder(
        `primal-distant-obelisk-core-bot-${ob.id}`,
        { height: 10.5, diameterTop: 5.2, diameterBottom: 0.4, tessellation: 4 },
        this.scene,
      );
      coreBot.position.set(ob.x, ob.y + 19.2, ob.z);
      coreBot.computeWorldMatrix(true);
      coreParts.push(coreBot);

      const waistHalo = CreateTorus(
        `primal-distant-obelisk-halo-${ob.id}`,
        { diameter: 13.5, thickness: 0.65, tessellation: 12 },
        this.scene,
      );
      waistHalo.position.set(ob.x, ob.y + 25.0, ob.z);
      waistHalo.rotation.x = 0.24;
      waistHalo.computeWorldMatrix(true);
      coreParts.push(waistHalo);

      const core = Mesh.MergeMeshes(coreParts, true, true, undefined, false, false);
      if (core) {
        core.name = `primal-distant-obelisk-core-mesh-${ob.id}`;
        core.material = coreMat;
        core.isPickable = false;
        core.doNotSyncBoundingInfo = true;
        core.parent = this.worldRoot;
        core.computeWorldMatrix(true);
        core.freezeWorldMatrix();
        this.distantObeliskFallbacks.push(core);
      }

      // 4. Additive crossed volumetric plasma skybeam ribbons (merged 2-quad mesh) + inner hot core (fog disabled)
      const innerBeam = CreatePlane(
        `primal-distant-obelisk-beam-inner-mesh-${ob.id}`,
        { width: 3.6, height: 185 },
        this.scene,
      );
      innerBeam.position.set(ob.x, ob.y + DISTANT_OBELISK_BEAM_CENTER_Y, ob.z);
      innerBeam.rotation.y = Math.PI * 0.25;
      innerBeam.material = beamInnerMat;
      innerBeam.isPickable = false;
      innerBeam.doNotSyncBoundingInfo = true;
      innerBeam.parent = this.worldRoot;
      innerBeam.computeWorldMatrix(true);
      innerBeam.freezeWorldMatrix();
      this.staticMeshes.push(innerBeam);
      this.skyBeamMeshes.push(innerBeam);

      const beam = createCrossedQuadMesh(
        `primal-distant-obelisk-beam-mesh-${ob.id}`,
        11.5,
        185,
        2,
        this.scene,
      );
      beam.position.set(ob.x, ob.y + DISTANT_OBELISK_BEAM_CENTER_Y, ob.z);
      beam.material = beamOuterMat;
      beam.isPickable = false;
      beam.doNotSyncBoundingInfo = true;
      beam.parent = this.worldRoot;
      beam.computeWorldMatrix(true);
      beam.freezeWorldMatrix();
      this.staticMeshes.push(beam);
      this.skyBeamMeshes.push(beam);
    }
  }

  private buildSoaringPteranodons(): void {
    const bodyMat = this.createSurfaceMat("primal-pteranodon-mat", {
      hex: "#5a5148",
      maxLights: 2,
      freeze: true,
    });

    // 2 hidden instanced prototypes batch all 4 Pteranodons (12 meshes -> 2 GPU draw calls)
    const bodyProto = CreateCylinder(
      "primal-ptera-body-proto",
      { height: 2.2, diameterTop: 0.12, diameterBottom: 0.44, tessellation: 5 },
      this.scene,
    );
    bodyProto.material = bodyMat;
    bodyProto.isPickable = false;
    bodyProto.setEnabled(false);
    bodyProto.parent = this.worldRoot;
    this.staticMeshes.push(bodyProto);

    const wingProto = CreateBox(
      "primal-ptera-wing-proto",
      { width: 2.8, height: 0.08, depth: 0.9 },
      this.scene,
    );
    // Bake +1.4 X offset so origin sits at the shoulder hinge for symmetric left/right instancing
    wingProto.bakeTransformIntoVertices(Matrix.Translation(1.4, 0, 0));
    wingProto.material = bodyMat;
    wingProto.isPickable = false;
    wingProto.setEnabled(false);
    wingProto.parent = this.worldRoot;
    this.staticMeshes.push(wingProto);

    const configs: readonly {
      readonly radius: number;
      readonly altitude: number;
      readonly speed: number;
      readonly phase: number;
      readonly cx: number;
      readonly cz: number;
    }[] = [
      { radius: 52, altitude: 34, speed: 0.095, phase: 0.2, cx: -6, cz: -14 },
      { radius: 66, altitude: 41, speed: -0.078, phase: 1.9, cx: 10, cz: 8 },
      { radius: 44, altitude: 37, speed: 0.11, phase: 3.6, cx: 4, cz: -28 },
      { radius: 74, altitude: 46, speed: -0.068, phase: 5.1, cx: -12, cz: 22 },
    ];

    for (let i = 0; i < configs.length; i += 1) {
      const cfg = configs[i];
      if (!cfg) continue;
      const root = new TransformNode(`primal-pteranodon-${String(i)}`, this.scene);
      root.parent = this.worldRoot;

      const body = bodyProto.createInstance(`primal-ptera-body-${String(i)}`);
      body.rotation.x = Math.PI * 0.5;
      body.isPickable = false;
      body.parent = root;

      const leftWing = wingProto.createInstance(`primal-ptera-lwing-${String(i)}`);
      leftWing.position.set(0, 0.04, -0.1);
      leftWing.rotation.y = Math.PI + 0.2;
      leftWing.isPickable = false;
      leftWing.parent = root;

      const rightWing = wingProto.createInstance(`primal-ptera-rwing-${String(i)}`);
      rightWing.position.set(0, 0.04, -0.1);
      rightWing.rotation.y = -0.2;
      rightWing.isPickable = false;
      rightWing.parent = root;

      this.pteranodons.push({
        root,
        body,
        leftWing,
        rightWing,
        orbitRadius: cfg.radius,
        altitude: cfg.altitude,
        angularSpeed: cfg.speed,
        phase: cfg.phase,
        centerX: cfg.cx,
        centerZ: cfg.cz,
      });
    }
  }

  private buildThinInstanceGroundCover(
    woodGrainTex: RawTexture,
    stoneTex: SurfaceTexturePair,
    grassCutoutTex: BaseTexture,
  ): {
    readonly pebbleMesh: Mesh;
    readonly pebbleMatrices: Float32Array;
    readonly pebbleColors: Float32Array;
    readonly pebbleAnchors: readonly PebbleAnchor[];
    readonly grassTuftsMesh: Mesh;
    readonly grassMat: StandardMaterial;
    readonly grassTuftMatrices: Float32Array;
    readonly grassTuftAnchors: readonly GroundPropAnchor[];
    readonly driftwoodMesh: Mesh;
    readonly driftwoodMatrices: Float32Array;
    readonly driftwoodAnchors: readonly GroundPropAnchor[];
  } {
    const rng = createSeededRng(0x41524b47);

    // 1. ~360 smooth water-worn 80-tri beach pebbles & shells (1 single ThinInstance mesh, distance-filtered <= 85m)
    const pebbleMat = this.createSurfaceMat("primal-beach-pebbles-mat", {
      hex: "#d8cfbd",
      textures: stoneTex,
      roughness: 0.82,
      freeze: true,
    });

    const pebbleMesh = CreateIcoSphere(
      "primal-beach-pebbles",
      { radius: 0.125, subdivisions: 2, flat: false },
      this.scene,
    );
    sculptOrganicRockMesh(pebbleMesh, 131, 0.16, 0.1, 0.14, 0.05, 0.3);
    pebbleMesh.bakeTransformIntoVertices(Matrix.Translation(0, 0.045, 0));
    pebbleMesh.material = pebbleMat;
    pebbleMesh.isPickable = false;
    pebbleMesh.alwaysSelectAsActiveMesh = false;
    pebbleMesh.doNotSyncBoundingInfo = true;
    pebbleMesh.receiveShadows = false;
    pebbleMesh.parent = this.worldRoot;

    const pebblePalette: readonly (readonly [number, number, number])[] = [
      [1.04, 1.0, 0.92], // Warm sun-bleached limestone
      [0.95, 0.86, 0.72], // Golden ochre river stone
      [1.08, 1.03, 0.97], // Pale pearl/coral sea shell
      [0.72, 0.74, 0.76], // Weathered coastal slate pebble
      [0.94, 0.79, 0.66], // Warm terracotta-sandstone pebble
    ];
    const targetPebbles = 360;
    const foregroundTargetPebbles = 150;
    const pebbleAnchors: PebbleAnchor[] = [];
    let attempts = 0;
    while (pebbleAnchors.length < targetPebbles && attempts < targetPebbles * 16) {
      attempts += 1;
      const focusSouthBeach = pebbleAnchors.length < foregroundTargetPebbles;
      const x = focusSouthBeach ? (rng() * 2 - 1) * 34 : (rng() * 2 - 1) * 78;
      const z = focusSouthBeach ? -82 + rng() * 32 : -86 + rng() * 56;
      if (Math.hypot(x, z) > 86) continue;
      const y = sampleTerrainHeight(x, z);
      if (y < 0.08 || y > 2.65) continue;
      const isShell = pebbleAnchors.length % 3 === 0;
      const scaleBoost = focusSouthBeach ? 1.46 : 1.38;
      const sx = (isShell ? 0.55 + rng() * 0.75 : 0.7 + rng() * 1.15) * scaleBoost;
      const sy = (isShell ? 0.24 + rng() * 0.18 : 0.36 + rng() * 0.32) * (scaleBoost * 1.02);
      const sz = (isShell ? 0.65 + rng() * 0.8 : 0.65 + rng() * 1.05) * scaleBoost;
      const swatch = isShell
        ? pebblePalette[2]
        : pebblePalette[Math.floor(rng() * pebblePalette.length)];
      const shadeJitter = 0.93 + rng() * 0.14;
      pebbleAnchors.push({
        x,
        y: y + sy * 0.03,
        z,
        rx: (rng() - 0.5) * 0.18,
        ry: rng() * Math.PI * 2,
        rz: (rng() - 0.5) * 0.18,
        sx,
        sy,
        sz,
        r: (swatch?.[0] ?? 1) * shadeJitter,
        g: (swatch?.[1] ?? 0.96) * shadeJitter,
        b: (swatch?.[2] ?? 0.9) * shadeJitter,
      });
    }
    const pebbleMatrices = new Float32Array(Math.max(1, pebbleAnchors.length) * 16);
    const pebbleColors = new Float32Array(Math.max(1, pebbleAnchors.length) * 4);
    for (let i = 0; i < pebbleAnchors.length; i += 1) {
      const a = pebbleAnchors[i];
      const o = i * 4;
      pebbleColors[o] = a?.r ?? 1;
      pebbleColors[o + 1] = a?.g ?? 1;
      pebbleColors[o + 2] = a?.b ?? 1;
      pebbleColors[o + 3] = 1;
    }
    pebbleMesh.thinInstanceCount = 0;
    pebbleMesh.thinInstanceSetBuffer("matrix", pebbleMatrices, 16, false);
    pebbleMesh.thinInstanceSetBuffer("color", pebbleColors, 4, false);
    pebbleMesh.thinInstanceCount = 0;
    pebbleMesh.isVisible = false;
    pebbleMesh.setEnabled(false);
    pebbleMesh.computeWorldMatrix(true);
    pebbleMesh.freezeWorldMatrix();
    this.staticMeshes.push(pebbleMesh);

    // 2. ~2,200 layered photorealistic alpha-cutout tropical meadow grass & twin-fern clumps on 1 single ThinInstance mesh
    // (distance-filtered <= 95m around player, 2.6m cleared around placed structures, 9m Artifact Cave corridor excluded)
    const grassMat = this.createLitMat("primal-grass-tufts-mat", "#ffffff", 4, false);
    grassMat.diffuseColor = new Color3(1.12, 1.16, 1.04);
    grassMat.diffuseTexture = grassCutoutTex;
    grassMat.useAlphaFromDiffuseTexture = true;
    grassMat.transparencyMode = Material.MATERIAL_ALPHATEST;
    grassMat.alphaCutOff = 0.42;
    grassMat.specularColor = new Color3(0.025, 0.03, 0.018);
    grassMat.specularPower = 10;
    grassMat.backFaceCulling = false;

    const tuftData = new VertexData();
    // 4 intersecting flared meadow cards at 0°, 45°, 90°, 135° (16 verts, 8 tris per clump)
    const tPos: number[] = [];
    const tNorm: number[] = [];
    const tUv: number[] = [];
    const tCol: number[] = [];
    const tIdx: number[] = [];
    const cardCount = 4;
    const cardAngles: readonly number[] = [0, Math.PI * 0.25, Math.PI * 0.5, Math.PI * 0.75];
    for (let c = 0; c < cardCount; c += 1) {
      const angle = cardAngles[c] ?? 0;
      const cosA = Math.cos(angle);
      const sinA = Math.sin(angle);
      const perpX = -sinA;
      const perpZ = cosA;
      const hw = c % 2 === 0 ? 0.84 : 0.74;
      const h = c % 2 === 0 ? 0.86 : 0.76;
      const flare = c % 2 === 0 ? 0.12 : -0.12;
      const shade = c % 2 === 0 ? 1.0 : 0.93;
      const base = c * 4;

      // Bottom-left (v=0 root AO)
      tPos.push(-cosA * hw, 0, -sinA * hw);
      tNorm.push(-cosA * 0.25, 0.94, -sinA * 0.25);
      tUv.push(0, 0);
      tCol.push(0.8 * shade, 0.84 * shade, 0.76 * shade, 1);

      // Bottom-right (v=0 root AO)
      tPos.push(cosA * hw, 0, sinA * hw);
      tNorm.push(cosA * 0.25, 0.94, sinA * 0.25);
      tUv.push(1, 0);
      tCol.push(0.8 * shade, 0.84 * shade, 0.76 * shade, 1);

      // Top-right (v=1 sunlit tips, gently flared outward so aerial/mounted views see lush volume)
      tPos.push(cosA * (hw * 1.12) + perpX * flare, h, sinA * (hw * 1.12) + perpZ * flare);
      tNorm.push(cosA * 0.28 + perpX * 0.14, 0.92, sinA * 0.28 + perpZ * 0.14);
      tUv.push(1, 1);
      tCol.push(1.0 * shade, 1.0 * shade, 0.96 * shade, 1);

      // Top-left (v=1 sunlit tips)
      tPos.push(-cosA * (hw * 1.12) + perpX * flare, h, -sinA * (hw * 1.12) + perpZ * flare);
      tNorm.push(-cosA * 0.28 + perpX * 0.14, 0.92, -sinA * 0.28 + perpZ * 0.14);
      tUv.push(0, 1);
      tCol.push(1.0 * shade, 1.0 * shade, 0.96 * shade, 1);

      tIdx.push(base, base + 1, base + 2, base, base + 2, base + 3);
    }
    tuftData.positions = tPos;
    tuftData.normals = tNorm;
    tuftData.uvs = tUv;
    tuftData.colors = tCol;
    tuftData.indices = tIdx;

    const targetTufts = 6400;
    const grassTuftAnchors: GroundPropAnchor[] = [];
    attempts = 0;
    const caveEx = ARTIFACT_CAVE_SPEC.entranceX;
    const caveEz = ARTIFACT_CAVE_SPEC.entranceZ;
    const cavePx = ARTIFACT_CAVE_SPEC.pedestalX;
    const cavePz = ARTIFACT_CAVE_SPEC.pedestalZ;
    const caveDx = cavePx - caveEx;
    const caveDz = cavePz - caveEz;
    const caveLenSq = caveDx * caveDx + caveDz * caveDz || 1;
    const caveClearanceSq = 9.0 * 9.0;
    while (grassTuftAnchors.length < targetTufts && attempts < targetTufts * 12) {
      attempts += 1;
      const x = (rng() * 2 - 1) * 88;
      const z = -66 + rng() * 130;
      if (Math.hypot(x, z) > 88) continue;
      if (Math.hypot(x - OBELISK_POS.x, z - OBELISK_POS.z) < 16.5) continue;
      // Keep the flat South Beach starter camp clearing tidy around PLAYER_SPAWN
      if (Math.hypot(x - PLAYER_SPAWN.x, z - PLAYER_SPAWN.z) < 7.5) continue;
      // Exclude Artifact Cave entrance-to-pedestal basalt corridor (9m clearance)
      const tSeg = clamp01(((x - caveEx) * caveDx + (z - caveEz) * caveDz) / caveLenSq);
      const caveDistX = x - (caveEx + caveDx * tSeg);
      const caveDistZ = z - (caveEz + caveDz * tSeg);
      if (caveDistX * caveDistX + caveDistZ * caveDistZ < caveClearanceSq) continue;
      const y = sampleTerrainHeight(x, z);
      if (y < 0.85) continue;
      // Keep flat open beach sand clean warm sand (like reference South Beach); pack lush overlapping meadow & ferns inland
      const isSouthBeachFlat = z < -45 && y < 1.85;
      if (isSouthBeachFlat) continue;
      const isDuneEdge = z < -40;
      const s = isDuneEdge ? 0.86 + rng() * 0.54 : 1.15 + rng() * 1.15;
      const sy = s * (isDuneEdge ? 0.72 + rng() * 0.32 : 0.85 + rng() * 0.55);
      const rx = (rng() - 0.5) * 0.14;
      const ry = rng() * Math.PI * 2;
      const rz = (rng() - 0.5) * 0.14;
      const yPos = y - 0.05;
      grassTuftAnchors.push({ x, y: yPos, z, rx, ry, rz, sx: s, sy, sz: s });
    }

    const grassTuftsMesh = new Mesh("primal-grass-tufts", this.scene);
    tuftData.applyToMesh(grassTuftsMesh, false);
    grassTuftsMesh.material = grassMat;
    grassTuftsMesh.parent = this.worldRoot;
    grassTuftsMesh.isPickable = false;
    grassTuftsMesh.alwaysSelectAsActiveMesh = false;
    grassTuftsMesh.doNotSyncBoundingInfo = true;
    const grassTuftMatrices = new Float32Array(Math.max(1, grassTuftAnchors.length) * 16);
    grassTuftsMesh.thinInstanceCount = 0;
    grassTuftsMesh.thinInstanceSetBuffer("matrix", grassTuftMatrices, 16, false);
    grassTuftsMesh.thinInstanceCount = 0;
    grassTuftsMesh.isVisible = false;
    grassTuftsMesh.setEnabled(false);
    grassTuftsMesh.computeWorldMatrix(true);
    grassTuftsMesh.freezeWorldMatrix();
    this.staticMeshes.push(grassTuftsMesh);

    // 3. ~28 weathered coastal driftwood logs along the beach shelf (1 single ThinInstance mesh, distance-filtered <= 80m)
    const driftwoodMat = this.createSurfaceMat("primal-beach-driftwood-mat", {
      hex: "#c2ae90",
      albedoTex: woodGrainTex,
      roughness: 0.94,
      freeze: true,
    });
    const driftwoodMesh = createDriftwoodMesh("primal-beach-driftwood", this.scene);
    driftwoodMesh.material = driftwoodMat;
    driftwoodMesh.isPickable = false;
    driftwoodMesh.alwaysSelectAsActiveMesh = false;
    driftwoodMesh.receiveShadows = true;
    driftwoodMesh.parent = this.worldRoot;

    const targetDriftwood = 28;
    const driftwoodAnchors: GroundPropAnchor[] = [];
    attempts = 0;
    while (driftwoodAnchors.length < targetDriftwood && attempts < targetDriftwood * 32) {
      attempts += 1;
      const x = (rng() * 2 - 1) * 76;
      const z = -88 + rng() * 54;
      if (Math.hypot(x, z) > 85) continue;
      if (Math.hypot(x - PLAYER_SPAWN.x, z - PLAYER_SPAWN.z) < 5.5) continue;
      // Keep South Beach foreground panorama (-18..-8, -72..-58) completely clean of dark driftwood bars
      if (x >= -20 && x <= -6 && z >= -74 && z <= -56) continue;
      if (Math.hypot(x - OBELISK_POS.x, z - OBELISK_POS.z) < 16.5) continue;
      const tSeg = clamp01(((x - caveEx) * caveDx + (z - caveEz) * caveDz) / caveLenSq);
      const caveDistX = x - (caveEx + caveDx * tSeg);
      const caveDistZ = z - (caveEz + caveDz * tSeg);
      if (caveDistX * caveDistX + caveDistZ * caveDistZ < caveClearanceSq) continue;
      const y = sampleTerrainHeight(x, z);
      if (y < 0.24 || y > 2.25) continue;
      const lenScale = 0.46 + rng() * 0.42;
      const thickScale = 0.55 + rng() * 0.35;
      driftwoodAnchors.push({
        x,
        y: y - 0.07,
        z,
        rx: (rng() - 0.5) * 0.08,
        ry: rng() * Math.PI * 2,
        rz: (rng() - 0.5) * 0.06,
        sx: lenScale,
        sy: thickScale,
        sz: thickScale,
      });
    }
    const driftwoodMatrices = new Float32Array(Math.max(1, driftwoodAnchors.length) * 16);
    driftwoodMesh.thinInstanceCount = 0;
    driftwoodMesh.thinInstanceSetBuffer("matrix", driftwoodMatrices, 16, false);
    driftwoodMesh.thinInstanceCount = 0;
    driftwoodMesh.isVisible = false;
    driftwoodMesh.setEnabled(false);
    driftwoodMesh.computeWorldMatrix(true);
    driftwoodMesh.freezeWorldMatrix();
    this.staticMeshes.push(driftwoodMesh);

    return {
      pebbleMesh,
      pebbleMatrices,
      pebbleColors,
      pebbleAnchors,
      grassTuftsMesh,
      grassMat,
      grassTuftMatrices,
      grassTuftAnchors,
      driftwoodMesh,
      driftwoodMatrices,
      driftwoodAnchors,
    };
  }

  private commitDynamicThinInstanceMesh(mesh: Mesh, activeCount: number): void {
    if (activeCount <= 0) {
      mesh.thinInstanceCount = 0;
      mesh.isVisible = false;
      mesh.setEnabled(false);
      return;
    }
    mesh.thinInstanceCount = activeCount;
    mesh.isVisible = true;
    mesh.setEnabled(true);
    mesh.thinInstanceBufferUpdated("matrix");
    mesh.thinInstanceRefreshBoundingInfo(true);
  }

  private rebuildFilteredAnchorBatch(
    mesh: Mesh,
    matrices: Float32Array,
    anchors: readonly GroundPropAnchor[],
    playerX: number,
    playerZ: number,
    maxDistSq: number,
  ): void {
    let activeCount = 0;
    for (let i = 0; i < anchors.length; i += 1) {
      const a = anchors[i];
      if (!a) continue;
      const dx = a.x - playerX;
      const dz = a.z - playerZ;
      if (dx * dx + dz * dz > maxDistSq) {
        continue;
      }
      writeTrsToBuffer(matrices, activeCount, a.x, a.y, a.z, a.rx, a.ry, a.rz, a.sx, a.sy, a.sz);
      activeCount += 1;
    }
    this.commitDynamicThinInstanceMesh(mesh, activeCount);
  }

  private rebuildGroundClutterMatrices(playerX: number, playerZ: number): void {
    const world = this.world;
    if (!world) {
      return;
    }
    this.groundClutterDirty = false;
    let pebbleActiveCount = 0;
    for (let i = 0; i < world.pebbleAnchors.length; i += 1) {
      const a = world.pebbleAnchors[i];
      if (!a) continue;
      const dx = a.x - playerX;
      const dz = a.z - playerZ;
      if (dx * dx + dz * dz > GROUND_CLUTTER_CULL_RADIUS_SQ) {
        continue;
      }
      writeTrsToBuffer(
        world.pebbleMatrices,
        pebbleActiveCount,
        a.x,
        a.y,
        a.z,
        a.rx,
        a.ry,
        a.rz,
        a.sx,
        a.sy,
        a.sz,
      );
      const colOff = pebbleActiveCount * 4;
      world.pebbleColors[colOff] = a.r;
      world.pebbleColors[colOff + 1] = a.g;
      world.pebbleColors[colOff + 2] = a.b;
      world.pebbleColors[colOff + 3] = 1;
      pebbleActiveCount += 1;
    }
    this.commitDynamicThinInstanceMesh(world.pebbleMesh, pebbleActiveCount);
    if (pebbleActiveCount > 0) {
      world.pebbleMesh.thinInstanceBufferUpdated("color");
    }
    this.rebuildFilteredAnchorBatch(
      world.driftwoodMesh,
      world.driftwoodMatrices,
      world.driftwoodAnchors,
      playerX,
      playerZ,
      GROUND_CLUTTER_CULL_RADIUS_SQ,
    );
  }

  private rebuildGrassTuftMatrices(playerX: number, playerZ: number): void {
    const world = this.world;
    if (!world) {
      return;
    }
    this.grassTuftsDirty = false;
    const clearRadiusSq = 2.6 * 2.6;
    const anchors = world.grassTuftAnchors;
    let activeCount = 0;

    for (let i = 0; i < anchors.length; i += 1) {
      const a = anchors[i];
      if (!a) continue;
      const pdx = a.x - playerX;
      const pdz = a.z - playerZ;
      if (pdx * pdx + pdz * pdz > GRASS_TUFT_CULL_RADIUS_SQ) {
        continue;
      }
      let blocked = false;
      for (const st of this.structureVisuals.values()) {
        const dx = a.x - st.baseX;
        const dz = a.z - st.baseZ;
        if (dx * dx + dz * dz < clearRadiusSq) {
          blocked = true;
          break;
        }
      }
      if (blocked) {
        continue;
      }
      writeTrsToBuffer(
        world.grassTuftMatrices,
        activeCount,
        a.x,
        a.y,
        a.z,
        a.rx,
        a.ry,
        a.rz,
        a.sx,
        a.sy,
        a.sz,
      );
      activeCount += 1;
    }

    this.commitDynamicThinInstanceMesh(world.grassTuftsMesh, activeCount);
  }

  private buildPropShadowBatch(): { readonly mesh: Mesh; readonly matrices: Float32Array } {
    const shadowTex = createRadialSoftTexture(
      this.scene,
      "primal-contact-shadow-tex",
      0,
      0,
      0,
      0.48,
      1.7,
    );
    this.textures.push(shadowTex);

    const shadowMat = this.createEmissiveMat("primal-contact-shadow-mat", "#000000", false, 0.92);
    shadowMat.opacityTexture = shadowTex;
    shadowMat.zOffset = -1;
    shadowMat.freeze();

    const mesh = CreateGround(
      "primal-prop-shadows",
      { width: 1, height: 1, subdivisions: 1, updatable: false },
      this.scene,
    );
    mesh.material = shadowMat;
    mesh.isPickable = false;
    mesh.parent = this.worldRoot;
    mesh.alwaysSelectAsActiveMesh = false;

    const matrices = new Float32Array(MAX_PROP_SHADOWS * 16);
    mesh.thinInstanceCount = 0;
    mesh.thinInstanceSetBuffer("matrix", matrices, 16, false);
    mesh.thinInstanceCount = 0;
    mesh.isVisible = false;
    mesh.setEnabled(false);
    mesh.computeWorldMatrix(true);
    mesh.freezeWorldMatrix();
    this.staticMeshes.push(mesh);
    return { mesh, matrices };
  }

  private rebuildPropShadowMatrices(playerX: number, playerZ: number): void {
    const world = this.world;
    if (!world) {
      return;
    }
    this.propShadowsDirty = false;
    let count = 0;

    for (const node of this.nodeVisuals.values()) {
      if (node.lastDepleted || count >= MAX_PROP_SHADOWS) continue;
      const baseDiam = getResourceShadowRadius(node.kind);
      if (baseDiam <= 0) continue;
      const dx = node.baseX - playerX;
      const dz = node.baseZ - playerZ;
      const propCullRadius = RESOURCE_PROP_CULL_RADIUS_BY_KEY[node.batchKey];
      const maxShadowDistSq = Math.min(PROP_SHADOW_CULL_RADIUS_SQ, propCullRadius * propCullRadius);
      if (dx * dx + dz * dz > maxShadowDistSq) continue;
      const diam = baseDiam * node.baseScale;
      writeTrsToBuffer(
        world.propShadowMatrices,
        count,
        node.baseX,
        node.baseY + 0.04,
        node.baseZ,
        0,
        0,
        0,
        diam,
        1,
        diam,
      );
      count += 1;
    }

    for (const st of this.structureVisuals.values()) {
      if (count >= MAX_PROP_SHADOWS) break;
      const diam = getStructureShadowRadius(st.kind);
      if (diam <= 0) continue;
      const dx = st.baseX - playerX;
      const dz = st.baseZ - playerZ;
      if (dx * dx + dz * dz > PROP_SHADOW_CULL_RADIUS_SQ) continue;
      writeTrsToBuffer(
        world.propShadowMatrices,
        count,
        st.baseX,
        st.baseY + 0.04,
        st.baseZ,
        0,
        0,
        0,
        diam,
        1,
        diam,
      );
      count += 1;
    }

    this.commitDynamicThinInstanceMesh(world.propShadowsMesh, count);
  }

  private rebuildNearbyPropThinInstances(playerX: number, playerZ: number): void {
    const dxMove = playerX - this.lastPropFilterX;
    const dzMove = playerZ - this.lastPropFilterZ;
    const playerMovedFar =
      Number.isNaN(this.lastPropFilterX) ||
      Number.isNaN(this.lastPropFilterZ) ||
      dxMove * dxMove + dzMove * dzMove > PROP_REBUILD_MOVE_DIST_SQ;

    if (playerMovedFar) {
      this.lastPropFilterX = playerX;
      this.lastPropFilterZ = playerZ;
      this.grassTuftsDirty = true;
      this.propShadowsDirty = true;
      this.groundClutterDirty = true;
      for (const batch of this.resourceBatches.values()) {
        batch.dirty = true;
      }
    }

    const refX = this.lastPropFilterX;
    const refZ = this.lastPropFilterZ;

    for (const batch of this.resourceBatches.values()) {
      if (batch.dirty) {
        this.rebuildResourceBatch(batch, refX, refZ);
      }
    }
    if (this.propShadowsDirty) {
      this.rebuildPropShadowMatrices(refX, refZ);
    }
    if (this.grassTuftsDirty) {
      this.rebuildGrassTuftMatrices(refX, refZ);
    }
    if (this.groundClutterDirty) {
      this.rebuildGroundClutterMatrices(refX, refZ);
    }
  }

  private buildRainVolume(): {
    readonly root: TransformNode;
    readonly layerA: Mesh;
    readonly layerB: AbstractMesh;
  } {
    const root = new TransformNode("primal-rain-root", this.scene);
    root.parent = this.worldRoot;

    const rainMat = this.createEmissiveMat("primal-rain-mat", "#bfd8ee", true, 0.34, false);
    const rng = createSeededRng(0x5241494e);
    const dropCount = 84;
    const pos = new Float32Array(dropCount * 4 * 3);
    const norm = new Float32Array(dropCount * 4 * 3);
    const indices = new Uint32Array(dropCount * 6);

    for (let i = 0; i < dropCount; i += 1) {
      const angle = rng() * Math.PI * 2;
      const radius = 2.6 + rng() * 17.5;
      const cx = Math.cos(angle) * radius;
      const cz = Math.sin(angle) * radius;
      const cy = rng() * RAIN_FALL_HEIGHT;
      const len = 1.15 + rng() * 0.7;
      const w = 0.018;
      const slantX = 0.22;
      // Orient quad perpendicular to radial direction so streaks read from all camera angles
      const tx = -Math.sin(angle) * w;
      const tz = Math.cos(angle) * w;

      const vBase = i * 4;
      const p = vBase * 3;
      // Bottom-left, bottom-right, top-right, top-left
      pos[p] = cx - tx;
      pos[p + 1] = cy;
      pos[p + 2] = cz - tz;
      pos[p + 3] = cx + tx;
      pos[p + 4] = cy;
      pos[p + 5] = cz + tz;
      pos[p + 6] = cx + slantX + tx;
      pos[p + 7] = cy + len;
      pos[p + 8] = cz + tz;
      pos[p + 9] = cx + slantX - tx;
      pos[p + 10] = cy + len;
      pos[p + 11] = cz - tz;

      for (let k = 0; k < 12; k += 3) {
        norm[p + k] = 0;
        norm[p + k + 1] = 1;
        norm[p + k + 2] = 0;
      }

      const idx = i * 6;
      indices[idx] = vBase;
      indices[idx + 1] = vBase + 1;
      indices[idx + 2] = vBase + 2;
      indices[idx + 3] = vBase;
      indices[idx + 4] = vBase + 2;
      indices[idx + 5] = vBase + 3;
    }

    const layerA = new Mesh("primal-rain-streaks", this.scene);
    const vData = new VertexData();
    vData.positions = pos;
    vData.normals = norm;
    vData.indices = indices;
    vData.applyToMesh(layerA, false);
    layerA.material = rainMat;
    layerA.isPickable = false;
    layerA.parent = root;
    this.staticMeshes.push(layerA);

    const layerB = layerA.createInstance("primal-rain-streaks-2");
    layerB.rotation.y = 1.9;
    layerB.isPickable = false;
    layerB.parent = root;

    root.setEnabled(false);
    return { root, layerA, layerB };
  }

  private buildCampfireParticlePool(): {
    readonly root: TransformNode;
    readonly embersMesh: Mesh;
    readonly emberMatrices: Float32Array;
  } {
    const root = new TransformNode("primal-campfire-particles-root", this.scene);
    root.parent = this.worldRoot;

    const emberSparkTex = createAdditiveRadialGlowTexture(
      this.scene,
      "primal-campfire-ember-spark-tex",
      255,
      196,
      82,
      2.2,
      2.4,
    );
    this.textures.push(emberSparkTex);
    const emberMat = new StandardMaterial("primal-campfire-ember-mat", this.scene);
    emberMat.disableLighting = true;
    emberMat.diffuseColor = COLOR_BLACK.clone();
    emberMat.specularColor = COLOR_BLACK.clone();
    emberMat.diffuseTexture = emberSparkTex;
    emberMat.emissiveColor = new Color3(2.0, 1.35, 0.55);
    emberMat.transparencyMode = Material.MATERIAL_ALPHABLEND;
    emberMat.alpha = 0.96;
    emberMat.alphaMode = Constants.ALPHA_ADD;
    emberMat.needDepthPrePass = false;
    emberMat.disableDepthWrite = true;
    emberMat.backFaceCulling = false;
    emberMat.freeze();
    this.materials.push(emberMat);

    const smokeTex = createRadialSoftTexture(
      this.scene,
      "primal-campfire-smoke-tex",
      222,
      228,
      238,
      0.55,
      2.1,
    );
    this.textures.push(smokeTex);
    const smokeMat = this.createEmissiveMat("primal-campfire-smoke-mat", "#d6e0ea", false, 0.3);
    smokeMat.opacityTexture = smokeTex;
    smokeMat.disableDepthWrite = true;
    smokeMat.freeze();

    // ThinInstance-batched HDR rising ember spark crossed-billboards (14 sparks in 1 draw call, zero per-frame allocations)
    const embersMesh = createCrossedSparkMesh("primal-campfire-embers", 0.088, this.scene);
    embersMesh.material = emberMat;
    embersMesh.isPickable = false;
    embersMesh.alwaysSelectAsActiveMesh = true;
    embersMesh.parent = root;
    const emberMatrices = new Float32Array(CAMPFIRE_EMBER_COUNT * 16);
    for (let i = 0; i < CAMPFIRE_EMBER_COUNT; i += 1) {
      writeTrsToBuffer(emberMatrices, i, 0, 0.4, 0, 0, 0, 0, 1, 1, 1);
    }
    embersMesh.thinInstanceSetBuffer("matrix", emberMatrices, 16, false);
    embersMesh.thinInstanceCount = CAMPFIRE_EMBER_COUNT;
    this.staticMeshes.push(embersMesh);

    // Instanced billboarded smoke wisps (5 puffs in 1 GPU draw call)
    const smokeProto = CreatePlane("primal-campfire-smoke-proto", { size: 0.46 }, this.scene);
    smokeProto.material = smokeMat;
    smokeProto.isPickable = false;
    smokeProto.setEnabled(false);
    smokeProto.parent = root;
    this.staticMeshes.push(smokeProto);

    for (let i = 0; i < CAMPFIRE_SMOKE_COUNT; i += 1) {
      const smoke = smokeProto.createInstance(`primal-campfire-smoke-${String(i)}`);
      smoke.billboardMode = Mesh.BILLBOARDMODE_ALL;
      smoke.isPickable = false;
      smoke.parent = root;
      this.campfireSmokes.push(smoke);
    }

    root.setEnabled(false);
    return { root, embersMesh, emberMatrices };
  }

  private buildResourcePrototypes(
    stoneTex: SurfaceTexturePair,
    metalOreTex: SurfaceTexturePair,
  ): {
    readonly boulderProto: Mesh;
    readonly bushFoliageProto: Mesh;
    readonly bushBerryProto: Mesh;
    readonly beachStoneProto: Mesh;
    readonly metalRockProto: Mesh;
    readonly metalRockMat: PBRMaterial;
    readonly metalVeinProto: Mesh;
    readonly pearlShellProto: Mesh;
    readonly pearlCoreProto: Mesh;
  } {
    const boulderMat = this.createFallbackLitMat("primal-boulder-mat", "#596066", 4);
    this.boulderFallbackMat = boulderMat;
    const boulderProto = CreateIcoSphere(
      "primal-boulder-proto",
      { radius: 1.05, subdivisions: 1, flat: true },
      this.scene,
    );
    boulderProto.scaling.set(1.18, 0.86, 1.04);
    boulderProto.material = boulderMat;
    boulderProto.isPickable = false;
    boulderProto.setEnabled(false);
    boulderProto.parent = this.worldRoot;

    const bushMat = this.createFallbackLitMat("primal-bush-mat", "#2f7832", 4);
    this.bushFallbackMat = bushMat;
    const bushFoliageProto = CreateIcoSphere(
      "primal-bush-foliage-proto",
      { radius: 0.72, subdivisions: 1, flat: true },
      this.scene,
    );
    bushFoliageProto.scaling.set(1.24, 0.78, 1.18);
    bushFoliageProto.material = bushMat;
    bushFoliageProto.isPickable = false;
    bushFoliageProto.setEnabled(false);
    bushFoliageProto.parent = this.worldRoot;

    const berryMat = this.createFallbackEmissiveMat("primal-bush-berry-mat", "#c95eff", true);
    this.berryFallbackMat = berryMat;
    const bushBerryProto = CreateIcoSphere(
      "primal-bush-berry-proto",
      { radius: 0.14, subdivisions: 1, flat: true },
      this.scene,
    );
    bushBerryProto.material = berryMat;
    bushBerryProto.isPickable = false;
    bushBerryProto.setEnabled(false);
    bushBerryProto.parent = this.worldRoot;

    // Smooth sculpted coastal limestone pickup stone (stratified stone albedo + bump, matte limestone spec)
    const stoneMat = this.createSurfaceMat("primal-beach-stone-mat", {
      hex: "#c4bfb5",
      textures: stoneTex,
      roughness: 0.9,
    });
    const beachStoneProto = CreateIcoSphere(
      "primal-beach-stone-proto",
      { radius: 0.36, subdivisions: 4, flat: false },
      this.scene,
    );
    sculptOrganicRockMesh(beachStoneProto, 207, 0.18, 0.14, 0.16, 0.12, 0.32);
    beachStoneProto.scaling.set(1.3, 0.56, 1.05);
    beachStoneProto.material = stoneMat;
    beachStoneProto.isPickable = false;
    beachStoneProto.setEnabled(false);
    beachStoneProto.parent = this.worldRoot;
    this.staticMeshes.push(beachStoneProto);

    // Highland metal-node boulder: sculpted dark iron-stone rock + gleaming textured bronze-gold ore veins
    const metalRockMat = this.createSurfaceMat("primal-metal-node-rock-mat", {
      hex: "#b3aca4",
      textures: stoneTex,
      roughness: 0.8,
    });
    const metalRockProto = CreateIcoSphere(
      "primal-metal-node-rock-proto",
      { radius: 1.08, subdivisions: 4, flat: false },
      this.scene,
    );
    sculptOrganicRockMesh(metalRockProto, 319, 0.2, 0.16, 0.18, 0.16, 0.28);
    metalRockProto.position.set(0, 0.62, 0);
    metalRockProto.scaling.set(1.22, 0.92, 1.08);
    metalRockProto.material = metalRockMat;
    metalRockProto.isPickable = false;
    metalRockProto.setEnabled(false);
    metalRockProto.parent = this.worldRoot;
    this.staticMeshes.push(metalRockProto);

    const metalVeinMat = this.createSurfaceMat("primal-metal-node-vein-mat", {
      hex: "#f0cf86",
      textures: metalOreTex,
      roughness: 0.38,
      metallic: 0.75,
      specularIntensity: 1,
    });
    const veinParts: Mesh[] = [];
    const veinOffsets: readonly [number, number, number, number, number, number][] = [
      [0.48, 0.42, 0.36, 0.44, 0.24, 0.34],
      [-0.52, 0.34, 0.28, 0.38, 0.22, 0.42],
      [0.14, 0.72, -0.34, 0.42, 0.2, 0.36],
      [-0.18, 0.22, -0.58, 0.36, 0.24, 0.32],
    ];
    for (let i = 0; i < veinOffsets.length; i += 1) {
      const vo = veinOffsets[i];
      if (!vo) continue;
      const chunk = CreateIcoSphere(
        `primal-metal-vein-part-${String(i)}`,
        { radius: 1, subdivisions: 2, flat: false },
        this.scene,
      );
      sculptOrganicRockMesh(chunk, 401 + i * 29, 0.22, 0.18, 0.22, 0.18, 0.1);
      chunk.position.set(vo[0], vo[1], vo[2]);
      chunk.scaling.set(vo[3], vo[4], vo[5]);
      chunk.computeWorldMatrix(true);
      veinParts.push(chunk);
    }
    const mergedVein = Mesh.MergeMeshes(veinParts, true, true, undefined, false, false);
    const metalVeinProto =
      mergedVein ??
      CreateIcoSphere(
        "primal-metal-node-vein-proto",
        { radius: 0.42, subdivisions: 2, flat: false },
        this.scene,
      );
    metalVeinProto.name = "primal-metal-node-vein-proto";
    metalVeinProto.position.set(0, 0.62, 0);
    metalVeinProto.material = metalVeinMat;
    metalVeinProto.isPickable = false;
    metalVeinProto.setEnabled(false);
    metalVeinProto.parent = this.worldRoot;
    this.staticMeshes.push(metalVeinProto);

    // Seabed silica-pearl giant clam: fluted pale-teal bivalve shell + luminous emissive pearl core
    const pearlShellMat = this.createSurfaceMat("primal-silica-pearl-shell-mat", {
      hex: "#c4ad98",
      roughness: 0.55,
      specularIntensity: 1,
    });
    pearlShellMat.backFaceCulling = false;
    pearlShellMat.twoSidedLighting = true;
    const pearlShellProto = createClamShellMesh("primal-silica-pearl-shell-proto", this.scene);
    pearlShellProto.material = pearlShellMat;
    pearlShellProto.isPickable = false;
    pearlShellProto.setEnabled(false);
    pearlShellProto.parent = this.worldRoot;
    this.staticMeshes.push(pearlShellProto);

    const pearlCoreMat = this.createEmissiveMat("primal-silica-pearl-core-mat", "#dff7ff", true);
    const pearlCoreProto = CreateSphere(
      "primal-silica-pearl-core-proto",
      { diameter: 0.34, segments: 8 },
      this.scene,
    );
    pearlCoreProto.material = pearlCoreMat;
    pearlCoreProto.isPickable = false;
    pearlCoreProto.setEnabled(false);
    pearlCoreProto.parent = this.worldRoot;
    this.staticMeshes.push(pearlCoreProto);

    return {
      boulderProto,
      bushFoliageProto,
      bushBerryProto,
      beachStoneProto,
      metalRockProto,
      metalRockMat,
      metalVeinProto,
      pearlShellProto,
      pearlCoreProto,
    };
  }

  private buildObeliskLandmark(skyBeamTex: Texture): {
    readonly root: TransformNode;
    readonly ringMat: StandardMaterial;
    readonly terminalRing: Mesh;
    readonly motesMesh: Mesh;
    readonly moteMatrices: Float32Array;
  } {
    const root = new TransformNode("primal-obelisk-root", this.scene);
    root.position.set(OBELISK_POS.x, OBELISK_PLATEAU_Y, OBELISK_POS.z);
    root.parent = this.worldRoot;
    root.computeWorldMatrix(true);

    // Towering volumetric additive emerald-cyan plasma sky beam (2 crossed vertical ribbons + inner hot core, scrolling upward)
    const beamMat = new StandardMaterial("primal-obelisk-beam-mat", this.scene);
    beamMat.disableLighting = true;
    beamMat.diffuseColor = COLOR_BLACK.clone();
    beamMat.specularColor = COLOR_BLACK.clone();
    beamMat.diffuseTexture = skyBeamTex;
    beamMat.emissiveColor = Color3.FromHexString("#4ef2bc").scale(SKY_BEAM_HDR_EMISSIVE_SCALE);
    beamMat.transparencyMode = Material.MATERIAL_ALPHABLEND;
    beamMat.alpha = 0.94;
    beamMat.alphaMode = Constants.ALPHA_ADD;
    beamMat.needDepthPrePass = false;
    beamMat.disableDepthWrite = true;
    beamMat.backFaceCulling = false;
    beamMat.fogEnabled = false;
    beamMat.freeze();
    this.materials.push(beamMat);

    const beamCoreMat = new StandardMaterial("primal-obelisk-beam-core-mat", this.scene);
    beamCoreMat.disableLighting = true;
    beamCoreMat.diffuseColor = COLOR_BLACK.clone();
    beamCoreMat.specularColor = COLOR_BLACK.clone();
    beamCoreMat.diffuseTexture = skyBeamTex;
    beamCoreMat.emissiveColor = new Color3(0.88, 1.0, 0.96).scale(1.85);
    beamCoreMat.transparencyMode = Material.MATERIAL_ALPHABLEND;
    beamCoreMat.alpha = 0.96;
    beamCoreMat.alphaMode = Constants.ALPHA_ADD;
    beamCoreMat.needDepthPrePass = false;
    beamCoreMat.disableDepthWrite = true;
    beamCoreMat.backFaceCulling = false;
    beamCoreMat.fogEnabled = false;
    beamCoreMat.freeze();
    this.materials.push(beamCoreMat);

    const beam = createCrossedQuadMesh("primal-obelisk-sky-beam", 6.2, 140, 2, this.scene);
    beam.position.y = 78;
    beam.material = beamMat;
    beam.isPickable = false;
    beam.doNotSyncBoundingInfo = true;
    beam.parent = root;
    beam.computeWorldMatrix(true);
    beam.freezeWorldMatrix();
    this.staticMeshes.push(beam);
    this.skyBeamMeshes.push(beam);

    const beamCore = createCrossedQuadMesh(
      "primal-obelisk-sky-beam-core",
      1.85,
      140,
      2,
      this.scene,
      Math.PI * 0.25,
    );
    beamCore.position.y = 78;
    beamCore.material = beamCoreMat;
    beamCore.isPickable = false;
    beamCore.doNotSyncBoundingInfo = true;
    beamCore.parent = root;
    beamCore.computeWorldMatrix(true);
    beamCore.freezeWorldMatrix();
    this.staticMeshes.push(beamCore);
    this.skyBeamMeshes.push(beamCore);

    // 16 slowly rising glowing cyan plasma motes spiraling up the Obelisk beam (1 ThinInstance draw call)
    const moteTex = createAdditiveRadialGlowTexture(
      this.scene,
      "primal-obelisk-mote-tex",
      128,
      255,
      238,
      2.1,
      2.3,
    );
    this.textures.push(moteTex);
    const moteMat = new StandardMaterial("primal-obelisk-mote-mat", this.scene);
    moteMat.disableLighting = true;
    moteMat.diffuseColor = COLOR_BLACK.clone();
    moteMat.specularColor = COLOR_BLACK.clone();
    moteMat.diffuseTexture = moteTex;
    moteMat.emissiveColor = new Color3(0.55, 1.0, 0.92).scale(1.85);
    moteMat.transparencyMode = Material.MATERIAL_ALPHABLEND;
    moteMat.alpha = 0.94;
    moteMat.alphaMode = Constants.ALPHA_ADD;
    moteMat.needDepthPrePass = false;
    moteMat.disableDepthWrite = true;
    moteMat.backFaceCulling = false;
    moteMat.fogEnabled = false;
    moteMat.freeze();
    this.materials.push(moteMat);

    const motesMesh = createCrossedSparkMesh("primal-obelisk-plasma-motes", 0.42, this.scene);
    motesMesh.material = moteMat;
    motesMesh.isPickable = false;
    motesMesh.doNotSyncBoundingInfo = true;
    motesMesh.alwaysSelectAsActiveMesh = true;
    motesMesh.parent = root;
    motesMesh.computeWorldMatrix(true);
    motesMesh.freezeWorldMatrix();
    const moteMatrices = new Float32Array(OBELISK_MOTE_COUNT * 16);
    for (let i = 0; i < OBELISK_MOTE_COUNT; i += 1) {
      const a = i * 2.15;
      writeTrsToBuffer(
        moteMatrices,
        i,
        Math.cos(a) * 1.8,
        8 + i * 3.2,
        Math.sin(a) * 1.8,
        0,
        a,
        0,
        1,
        1,
        1,
      );
    }
    motesMesh.thinInstanceSetBuffer("matrix", moteMatrices, 16, false);
    motesMesh.thinInstanceCount = OBELISK_MOTE_COUNT;
    this.staticMeshes.push(motesMesh);

    // 3 ultra-subtle dark-emerald translucent plasma halos (alpha 0.18 <= 0.22 so dark-metal Obelisk silhouette shines cleanly!)
    const ringMat = new StandardMaterial("primal-obelisk-ring-mat", this.scene);
    ringMat.disableLighting = true;
    ringMat.diffuseColor = COLOR_BLACK.clone();
    ringMat.specularColor = COLOR_BLACK.clone();
    ringMat.emissiveColor = Color3.FromHexString("#146b4c");
    ringMat.transparencyMode = Material.MATERIAL_ALPHABLEND;
    ringMat.alpha = 0.18;
    ringMat.alphaMode = Constants.ALPHA_ADD;
    ringMat.needDepthPrePass = false;
    ringMat.disableDepthWrite = true;
    ringMat.backFaceCulling = false;
    ringMat.freeze();
    this.materials.push(ringMat);

    const ringConfigs: readonly {
      readonly y: number;
      readonly diameter: number;
      readonly thickness: number;
    }[] = [
      { y: 12.5, diameter: 8.6, thickness: 0.08 },
      { y: 16.5, diameter: 6.6, thickness: 0.07 },
      { y: 20.5, diameter: 4.8, thickness: 0.06 },
    ];
    for (let i = 0; i < ringConfigs.length; i += 1) {
      const cfg = ringConfigs[i];
      if (!cfg) continue;
      const ring = CreateTorus(
        `primal-obelisk-halo-${String(i)}`,
        { diameter: cfg.diameter, thickness: cfg.thickness, tessellation: 32 },
        this.scene,
      );
      ring.position.y = cfg.y;
      ring.material = ringMat;
      ring.isPickable = false;
      ring.doNotSyncBoundingInfo = true;
      ring.parent = root;
      this.obeliskRingMeshes.push(ring);
      this.staticMeshes.push(ring);
    }

    // Smooth glowing Tribute Terminal console ring on south front of pedestal
    const terminalRing = CreateTorus(
      "primal-obelisk-terminal-ring",
      { diameter: 2.2, thickness: 0.1, tessellation: 32 },
      this.scene,
    );
    terminalRing.position.set(0, 1.3, -4.4);
    terminalRing.rotation.x = Math.PI * 0.25;
    terminalRing.material = ringMat;
    terminalRing.isPickable = false;
    terminalRing.doNotSyncBoundingInfo = true;
    terminalRing.parent = root;
    this.staticMeshes.push(terminalRing);

    const compiled = this.catalog.instantiate("alien-obelisk", {
      namePrefix: "primal-obelisk-glb",
    });
    if (compiled) {
      compiled.root.parent = root;
      compiled.freeze();
      for (const m of compiled.root.getChildMeshes(false)) {
        m.doNotSyncBoundingInfo = true;
      }
      this.obeliskInstance = compiled;
      this.obeliskUsingCompiled = true;
    } else {
      const obsidianMat = new StandardMaterial("primal-obelisk-fb-obsidian", this.scene);
      obsidianMat.diffuseColor = Color3.FromHexString("#384754");
      obsidianMat.specularColor = Color3.FromHexString("#6aa8c4");
      obsidianMat.specularPower = 36;
      obsidianMat.maxSimultaneousLights = 4;
      this.fallbackMaterials.push(obsidianMat);

      const pedestal = CreateCylinder(
        "primal-obelisk-fb-pedestal",
        { height: 2.4, diameterTop: 7.4, diameterBottom: 9.2, tessellation: 6 },
        this.scene,
      );
      pedestal.position.y = 1.2;
      pedestal.material = obsidianMat;
      pedestal.isPickable = false;
      pedestal.doNotSyncBoundingInfo = true;
      pedestal.parent = root;
      pedestal.computeWorldMatrix(true);
      pedestal.freezeWorldMatrix();

      const spire = CreateCylinder(
        "primal-obelisk-fb-spire",
        { height: 21, diameterTop: 0.35, diameterBottom: 4.8, tessellation: 6 },
        this.scene,
      );
      spire.position.y = 13.5;
      spire.material = obsidianMat;
      spire.isPickable = false;
      spire.doNotSyncBoundingInfo = true;
      spire.parent = root;
      spire.computeWorldMatrix(true);
      spire.freezeWorldMatrix();

      this.obeliskFallbacks.push(pedestal, spire);
    }

    return { root, ringMat, terminalRing, motesMesh, moteMatrices };
  }

  private buildDeathBeacon(): { readonly root: TransformNode; readonly diamond: Mesh } {
    const root = new TransformNode("primal-death-beacon-root", this.scene);
    root.parent = this.worldRoot;

    const beamMat = this.createEmissiveMat("primal-death-beam-mat", "#38f28b", true, 0.34);
    const beam = CreateCylinder(
      "primal-death-beam",
      { height: 90, diameterTop: 0.45, diameterBottom: 0.9, tessellation: 8 },
      this.scene,
    );
    beam.position.y = 45;
    beam.material = beamMat;
    beam.isPickable = false;
    beam.parent = root;
    this.staticMeshes.push(beam);

    const diamondMat = this.createEmissiveMat("primal-death-diamond-mat", "#80ffba", true);
    const diamond = CreateIcoSphere(
      "primal-death-diamond",
      { radius: 0.48, subdivisions: 1, flat: true },
      this.scene,
    );
    diamond.scaling.set(0.75, 1.35, 0.75);
    diamond.position.y = 2.4;
    diamond.material = diamondMat;
    diamond.isPickable = false;
    diamond.parent = root;
    this.staticMeshes.push(diamond);

    // Grounded leather survivor backpack / death cache bag resting cleanly beneath the beam
    const leatherMat = this.createLitMat("primal-death-backpack-leather-mat", "#6b472c", 4, false);
    const buckleMat = this.createLitMat("primal-death-backpack-buckle-mat", "#c9a452", 4, false);
    const packParts: Mesh[] = [];

    const mainBag = CreateBox(
      "primal-death-pack-body",
      { width: 0.62, height: 0.44, depth: 0.42 },
      this.scene,
    );
    mainBag.position.set(0, 0.22, 0);
    mainBag.rotation.z = 0.08;
    mainBag.computeWorldMatrix(true);
    packParts.push(mainBag);

    const topFlap = CreateBox(
      "primal-death-pack-flap",
      { width: 0.64, height: 0.14, depth: 0.44 },
      this.scene,
    );
    topFlap.position.set(0.02, 0.45, 0.03);
    topFlap.rotation.x = 0.14;
    topFlap.computeWorldMatrix(true);
    packParts.push(topFlap);

    const bedroll = CreateCylinder(
      "primal-death-pack-bedroll",
      { height: 0.68, diameter: 0.2, tessellation: 8 },
      this.scene,
    );
    bedroll.rotation.z = Math.PI * 0.5;
    bedroll.position.set(0, 0.54, -0.14);
    bedroll.computeWorldMatrix(true);
    packParts.push(bedroll);

    const mergedPack = Mesh.MergeMeshes(packParts, true, true, undefined, false, false);
    if (mergedPack) {
      mergedPack.name = "primal-death-backpack";
      mergedPack.material = leatherMat;
      mergedPack.isPickable = false;
      mergedPack.parent = root;
      this.staticMeshes.push(mergedPack);
    }

    const buckleParts: Mesh[] = [];
    for (const bx of [-0.16, 0.16]) {
      const buckle = CreateBox(
        `primal-death-pack-buckle-${String(bx)}`,
        { width: 0.08, height: 0.1, depth: 0.04 },
        this.scene,
      );
      buckle.position.set(bx, 0.34, 0.23);
      buckle.computeWorldMatrix(true);
      buckleParts.push(buckle);
    }
    const mergedBuckles = Mesh.MergeMeshes(buckleParts, true, true, undefined, false, false);
    if (mergedBuckles) {
      mergedBuckles.name = "primal-death-backpack-buckles";
      mergedBuckles.material = buckleMat;
      mergedBuckles.isPickable = false;
      mergedBuckles.parent = root;
      this.staticMeshes.push(mergedBuckles);
    }

    root.setEnabled(false);
    return { root, diamond };
  }

  private buildPlacementGhost(): {
    readonly root: TransformNode;
    readonly mat: StandardMaterial;
    readonly ghosts: Readonly<Record<StructureKind, Mesh>>;
  } {
    const root = new TransformNode("primal-placement-ghost-root", this.scene);
    root.parent = this.worldRoot;

    const mat = this.createEmissiveMat("primal-placement-ghost-mat", "#3be87a", false, 0.42);
    const registerGhost = (mesh: Mesh, yPos: number): Mesh => {
      mesh.position.y = yPos;
      mesh.material = mat;
      mesh.isPickable = false;
      mesh.setEnabled(false);
      mesh.parent = root;
      this.staticMeshes.push(mesh);
      return mesh;
    };

    const campfire = registerGhost(
      CreateCylinder(
        "primal-placement-ghost-campfire",
        { height: 0.7, diameterTop: 0.85, diameterBottom: 1.1, tessellation: 10 },
        this.scene,
      ),
      0.35,
    );
    const thatchHut = registerGhost(
      CreateBox("primal-placement-ghost-hut", { width: 3.5, height: 3.1, depth: 3.6 }, this.scene),
      1.55,
    );
    const storageBox = registerGhost(
      CreateBox(
        "primal-placement-ghost-storage-box",
        { width: 1.32, height: 0.85, depth: 0.86 },
        this.scene,
      ),
      0.425,
    );
    const woodShelter = registerGhost(
      CreateBox(
        "primal-placement-ghost-wood-shelter",
        { width: 3.9, height: 3.45, depth: 4.3 },
        this.scene,
      ),
      1.725,
    );
    const mortarPestle = registerGhost(
      CreateCylinder(
        "primal-placement-ghost-mortar-pestle",
        { height: 0.56, diameterTop: 0.64, diameterBottom: 0.54, tessellation: 10 },
        this.scene,
      ),
      0.28,
    );
    const refiningForge = registerGhost(
      CreateCylinder(
        "primal-placement-ghost-refining-forge",
        { height: 2.15, diameterTop: 0.75, diameterBottom: 1.8, tessellation: 10 },
        this.scene,
      ),
      1.075,
    );
    const smithy = registerGhost(
      CreateBox(
        "primal-placement-ghost-smithy",
        { width: 1.68, height: 1.45, depth: 0.96 },
        this.scene,
      ),
      0.725,
    );
    const foundation = registerGhost(
      CreateBox(
        "primal-placement-ghost-foundation",
        { width: SNAP_GRID_SIZE, height: 0.36, depth: SNAP_GRID_SIZE },
        this.scene,
      ),
      0.18,
    );
    const wall = registerGhost(
      CreateBox(
        "primal-placement-ghost-wall",
        { width: SNAP_GRID_SIZE, height: 2.86, depth: 0.24 },
        this.scene,
      ),
      1.43,
    );
    const doorframe = registerGhost(
      CreateBox(
        "primal-placement-ghost-doorframe",
        { width: SNAP_GRID_SIZE, height: 2.86, depth: 0.28 },
        this.scene,
      ),
      1.43,
    );
    const roof = registerGhost(
      CreateBox(
        "primal-placement-ghost-roof",
        { width: SNAP_GRID_SIZE + 0.1, height: 0.24, depth: SNAP_GRID_SIZE + 0.1 },
        this.scene,
      ),
      0.12,
    );

    const ghosts: Readonly<Record<StructureKind, Mesh>> = {
      campfire,
      "thatch-hut": thatchHut,
      "storage-box": storageBox,
      "wood-shelter": woodShelter,
      "mortar-pestle": mortarPestle,
      "refining-forge": refiningForge,
      smithy,
      foundation,
      wall,
      doorframe,
      roof,
    };

    root.setEnabled(false);
    return { root, mat, ghosts };
  }

  private updateSunShadowFrustum(player: PrimalSnapshot["player"]): void {
    const env = this.env;
    if (!env) {
      return;
    }
    const snapX = Math.round(player.x / SHADOW_SNAP_GRID) * SHADOW_SNAP_GRID;
    const snapY = Math.round(player.y / SHADOW_SNAP_GRID) * SHADOW_SNAP_GRID;
    const snapZ = Math.round(player.z / SHADOW_SNAP_GRID) * SHADOW_SNAP_GRID;
    if (
      snapX === this.lastShadowSnapX &&
      snapY === this.lastShadowSnapY &&
      snapZ === this.lastShadowSnapZ
    ) {
      return;
    }
    this.lastShadowSnapX = snapX;
    this.lastShadowSnapY = snapY;
    this.lastShadowSnapZ = snapZ;

    const dir = env.sunLight.direction;
    env.sunLight.position.set(snapX - dir.x * 58, snapY - dir.y * 58, snapZ - dir.z * 58);
  }

  private syncAtmosphereAndUnderwater(snapshot: PrimalSnapshot, elapsedSeconds: number): void {
    const env = this.env;
    const world = this.world;
    if (!env || !world) {
      return;
    }
    const underwater = snapshot.player.underwater;

    if (underwater !== this.underwaterVisualActive) {
      this.underwaterVisualActive = underwater;
      world.underwaterBubblesRoot.setEnabled(underwater);
      world.waterMat.backFaceCulling = !underwater;
      // Unfogged light shafts and the surf ribbon would show through the water from below
      world.shoreFoamMesh.setEnabled(!underwater);
      for (const beam of this.skyBeamMeshes) {
        beam.setEnabled(!underwater);
      }
      if (underwater) {
        if (this.lastSunEnabled !== false) {
          env.sunDiscMesh.setEnabled(false);
          this.lastSunEnabled = false;
        }
        if (this.lastMoonEnabled !== false) {
          env.moonDiscMesh.setEnabled(false);
          this.lastMoonEnabled = false;
        }
        if (this.lastStarsEnabled !== false) {
          env.starfieldMesh.setEnabled(false);
          this.lastStarsEnabled = false;
        }
        if (this.shadowGenerator) {
          this.shadowGenerator.darkness = 0.85;
        }
        this.applyFoliageTranslucency(0, "clear");
      } else {
        // Force immediate surface sky/fog/light re-application on surfacing
        this.lastLightingMinute = -1;
      }
    }

    if (underwater) {
      const depthT = clamp01((WATER_Y - snapshot.player.y) / 4.5);
      Color3.LerpToRef(COLOR_UNDERWATER_SHALLOW, COLOR_UNDERWATER_DEEP, depthT, SCRATCH_UW_FOG);
      this.scene.fogStart = 3;
      this.scene.fogEnd = 44;
      this.syncAmbientOcclusionRange(3, 44);
      this.scene.fogColor.copyFrom(SCRATCH_UW_FOG);
      this.scene.clearColor.set(SCRATCH_UW_FOG.r, SCRATCH_UW_FOG.g, SCRATCH_UW_FOG.b, 1);
      env.skyDomeBaseMat.emissiveColor.copyFrom(SCRATCH_UW_FOG);
      env.skyDomeBlendMesh.setEnabled(false);
      this.scene.environmentIntensity = UNDERWATER_ENV_INTENSITY;

      env.hemiLight.diffuse.copyFrom(COLOR_UNDERWATER_LIGHT);
      env.hemiLight.groundColor.copyFrom(COLOR_UNDERWATER_GND);
      env.hemiLight.intensity = lerp(0.95, 0.7, depthT);

      env.sunLight.diffuse.copyFrom(COLOR_UNDERWATER_LIGHT);
      env.sunLight.specular.copyFrom(COLOR_UNDERWATER_LIGHT);
      env.sunLight.intensity = lerp(4, 2.9, depthT);

      this.terrainSplatPlugin?.setCaustics(
        elapsedSeconds,
        lerp(UNDERWATER_CAUSTIC_STRENGTH, UNDERWATER_CAUSTIC_STRENGTH * 0.5, depthT),
      );
      env.skyHaze.set(SCRATCH_UW_FOG, 1, 0);
      world.oceanPlugin.setUnderwater(SCRATCH_UW_FOG, COLOR_UNDERWATER_SURFACE_GLOW);
      world.oceanPlugin.setFogRange(this.scene.fogStart, this.scene.fogEnd);
      this.farHaze.set(SCRATCH_UW_FOG, this.scene.fogStart, this.scene.fogEnd);

      const sinYaw = Math.sin(snapshot.player.yaw);
      const cosYaw = Math.cos(snapshot.player.yaw);
      // Rising pearlescent breath bubbles forward of camera eye (1.65–4.5m ahead, zero allocations)
      const eyeY = Math.max(
        sampleTerrainHeight(snapshot.player.x, snapshot.player.z) + 0.35,
        snapshot.player.y + PLAYER_EYE_HEIGHT,
      );
      world.underwaterBubblesRoot.position.set(snapshot.player.x, eyeY, snapshot.player.z);

      const cosPitch = Math.cos(snapshot.player.pitch);
      const fwdX = sinYaw * cosPitch;
      const fwdY = Math.sin(snapshot.player.pitch);
      const fwdZ = cosYaw * cosPitch;
      const rightX = cosYaw;
      const rightZ = -sinYaw;
      const surfaceCeiling = WATER_Y - 0.08 - eyeY;

      for (let i = 0; i < UNDERWATER_BUBBLE_COUNT; i += 1) {
        const life = (elapsedSeconds * 0.38 + i / UNDERWATER_BUBBLE_COUNT) % 1;
        const distT = ((i * 7) % UNDERWATER_BUBBLE_COUNT) / (UNDERWATER_BUBBLE_COUNT - 1);
        const ahead = 1.85 + distT * 2.6;
        const sideRatio = ((i % 6) - 2.5) / 2.5;
        const side =
          sideRatio * (0.45 + ahead * 0.3) + Math.sin(elapsedSeconds * 2.3 + i * 1.7) * 0.09;
        const bx = fwdX * ahead + rightX * side;
        const bz = fwdZ * ahead + rightZ * side;

        const startBy = fwdY * ahead - 0.72;
        const riseSpan = Math.min(1.85, Math.max(0.55, surfaceCeiling - startBy));
        const floorLocal =
          sampleTerrainHeight(snapshot.player.x + bx, snapshot.player.z + bz) + 0.15 - eyeY;
        const by = Math.min(surfaceCeiling, Math.max(floorLocal, startBy + life * riseSpan));

        const fade = life > 0.85 ? 1 - (life - 0.85) * 2.5 : 1;
        const s = (0.58 + (i % 4) * 0.11) * fade;
        writeTrsToBuffer(world.underwaterBubbleMatrices, i, bx, by, bz, 0, 0, 0, s, s, s);
      }
      world.underwaterBubblesMesh.thinInstanceBufferUpdated("matrix");
      return;
    }

    this.applyDayNightLighting(snapshot.timeMinutes, snapshot.weather, elapsedSeconds);
  }

  private applyDayNightLighting(
    timeMinutes: number,
    weather: WeatherKind,
    elapsedSeconds: number,
  ): void {
    const env = this.env;
    const world = this.world;
    if (!env || !world) {
      return;
    }
    const wrapped = ((timeMinutes % DAY_MINUTES) + DAY_MINUTES) % DAY_MINUTES;
    const wetNow = weather === "rain";
    if (wetNow !== this.lastTerrainWet) {
      this.lastTerrainWet = wetNow;
      if (wetNow) {
        world.terrainMat.albedoColor.copyFrom(COLOR_TERRAIN_WET);
        world.terrainMat.roughness = TERRAIN_WET_ROUGHNESS;
      } else {
        world.terrainMat.albedoColor.copyFrom(COLOR_TERRAIN_DRY);
        world.terrainMat.roughness = TERRAIN_DRY_ROUGHNESS;
      }
    }

    const stormCycle = ((elapsedSeconds % 11.5) + 11.5) % 11.5;
    const lightningFlash =
      weather === "rain"
        ? stormCycle < 0.12
          ? Math.sin((stormCycle / 0.12) * Math.PI)
          : stormCycle > 0.18 && stormCycle < 0.34
            ? Math.sin(((stormCycle - 0.18) / 0.16) * Math.PI) * 0.72
            : 0
        : 0;
    const lightningNow = lightningFlash > 0.01;

    if (
      weather === this.lastWeather &&
      Math.abs(wrapped - this.lastLightingMinute) < 0.05 &&
      !lightningNow &&
      !this.lastLightningActive
    ) {
      return;
    }
    this.lastLightingMinute = wrapped;
    this.lastWeather = weather;
    this.lastLightningActive = lightningNow;

    const frames = LIGHTING_KEYFRAMES;
    const count = frames.length;
    const firstFrame = frames[0];
    if (!firstFrame) {
      return;
    }
    let idxA = count - 1;
    let idxB = 0;

    for (let i = 0; i < count; i += 1) {
      const curr = frames[i];
      const next = frames[(i + 1) % count];
      if (!curr || !next) continue;
      const nextMin = i === count - 1 ? next.minute + DAY_MINUTES : next.minute;
      const sampleMin =
        i === count - 1 && wrapped < firstFrame.minute ? wrapped + DAY_MINUTES : wrapped;
      if (sampleMin >= curr.minute && sampleMin <= nextMin) {
        idxA = i;
        idxB = (i + 1) % count;
        break;
      }
    }

    const a = frames[idxA];
    const b = frames[idxB];
    if (!a || !b) {
      return;
    }
    const span = idxB === 0 ? b.minute + DAY_MINUTES - a.minute : b.minute - a.minute;
    const rawDelta =
      idxB === 0 && wrapped < a.minute ? wrapped + DAY_MINUTES - a.minute : wrapped - a.minute;
    const t = span > 0 ? clamp01(rawDelta / span) : 0;

    Color3.LerpToRef(a.skyZenith, b.skyZenith, t, SCRATCH_ZENITH);
    Color3.LerpToRef(a.skyHorizon, b.skyHorizon, t, SCRATCH_HORIZON);
    Color3.LerpToRef(a.fog, b.fog, t, SCRATCH_FOG);
    Color3.LerpToRef(a.hemiDiffuse, b.hemiDiffuse, t, SCRATCH_HEMI_DIFF);
    Color3.LerpToRef(a.hemiGround, b.hemiGround, t, SCRATCH_HEMI_GND);
    Color3.LerpToRef(a.sunColor, b.sunColor, t, SCRATCH_SUN_COL);
    Color3.LerpToRef(a.waterTint, b.waterTint, t, SCRATCH_WATER);
    Vector3.LerpToRef(a.sunDir, b.sunDir, t, SCRATCH_SUN_DIR);
    SCRATCH_SUN_DIR.normalize();

    let fogStart = lerp(a.fogStart, b.fogStart, t);
    let fogEnd = lerp(a.fogEnd, b.fogEnd, t);
    let hemiIntensity = lerp(a.hemiIntensity, b.hemiIntensity, t);
    let sunIntensity = lerp(a.sunIntensity, b.sunIntensity, t);
    let envIntensity = lerp(a.envIntensity, b.envIntensity, t);
    const sunVis = lerp(a.sunVisible, b.sunVisible, t);
    const moonVis = lerp(a.moonVisible, b.moonVisible, t);
    this.lastSunVisible = sunVis;
    this.lastMoonVisible = moonVis;

    SCRATCH_SKY_TINT.copyFrom(COLOR_WHITE);
    let overcast = 0;

    if (weather === "rain") {
      const stormMix = 0.58 * (1 - moonVis * 0.45);
      Color3.LerpToRef(SCRATCH_ZENITH, COLOR_RAIN_SKY, stormMix, SCRATCH_ZENITH);
      Color3.LerpToRef(SCRATCH_HORIZON, COLOR_RAIN_HORIZON, stormMix, SCRATCH_HORIZON);
      Color3.LerpToRef(SCRATCH_FOG, COLOR_RAIN_HORIZON, stormMix, SCRATCH_FOG);
      Color3.LerpToRef(SCRATCH_SUN_COL, COLOR_RAIN_SUN, 0.5, SCRATCH_SUN_COL);
      Color3.LerpToRef(SCRATCH_SKY_TINT, COLOR_SKY_RAIN_TINT, 0.65, SCRATCH_SKY_TINT);
      overcast = OVERCAST_RAIN;
      fogStart *= 0.58;
      fogEnd *= 0.68;
      sunIntensity *= 0.54;
      hemiIntensity *= 0.85;
      envIntensity *= 0.78;
    } else if (weather === "fog") {
      const mistTarget = moonVis > 0.5 ? COLOR_FOG_NIGHT : COLOR_FOG_MIST;
      const skyFogTint = moonVis > 0.5 ? COLOR_SKY_FOG_NIGHT_TINT : COLOR_SKY_FOG_DAY_TINT;
      Color3.LerpToRef(SCRATCH_HORIZON, mistTarget, 0.65, SCRATCH_HORIZON);
      Color3.LerpToRef(SCRATCH_FOG, mistTarget, 0.72, SCRATCH_FOG);
      Color3.LerpToRef(SCRATCH_SKY_TINT, skyFogTint, 0.55, SCRATCH_SKY_TINT);
      overcast = OVERCAST_FOG;
      fogStart = 12;
      fogEnd = 74;
      sunIntensity *= 0.72;
      envIntensity *= 0.86;
    }

    // Crossfade dual-layer photorealistic 360° volumetric cloud sky domes (day <-> dusk <-> night)
    const skyBlend = computeSkyDomeBlend(wrapped);
    this.skyDomeState = skyBlend;
    if (env.skyDomeTextures) {
      env.skyDomeBaseMat.diffuseTexture = env.skyDomeTextures[skyBlend.base];
      if (skyBlend.blendAlpha > 0.005 && skyBlend.blend !== skyBlend.base) {
        env.skyDomeBlendMat.diffuseTexture = env.skyDomeTextures[skyBlend.blend];
        env.skyDomeBlendMat.alpha = skyBlend.blendAlpha;
        env.skyDomeBlendMesh.setEnabled(true);
      } else {
        env.skyDomeBlendMat.alpha = 0;
        env.skyDomeBlendMesh.setEnabled(false);
      }
    } else {
      env.skyDomeBlendMat.alpha = skyBlend.blendAlpha;
      env.skyDomeBlendMesh.setEnabled(
        skyBlend.blendAlpha > 0.005 && skyBlend.blend !== skyBlend.base,
      );
    }

    if (lightningNow) {
      const skyFlash = lightningFlash * 0.65;
      Color3.LerpToRef(SCRATCH_ZENITH, COLOR_LIGHTNING_FLASH, skyFlash, SCRATCH_FLASH_ZENITH);
      Color3.LerpToRef(
        SCRATCH_HORIZON,
        COLOR_LIGHTNING_FLASH,
        lightningFlash * 0.55,
        SCRATCH_FLASH_HORIZON,
      );
      this.scene.clearColor.set(
        SCRATCH_FLASH_ZENITH.r,
        SCRATCH_FLASH_ZENITH.g,
        SCRATCH_FLASH_ZENITH.b,
        1,
      );
      if (env.skyDomeTextures) {
        Color3.LerpToRef(
          SCRATCH_SKY_TINT,
          COLOR_LIGHTNING_FLASH,
          lightningFlash * 0.7,
          env.skyDomeBaseMat.emissiveColor,
        );
        env.skyDomeBlendMat.emissiveColor.copyFrom(env.skyDomeBaseMat.emissiveColor);
      } else {
        env.skyDomeBaseMat.emissiveColor.copyFrom(SCRATCH_FLASH_ZENITH);
        env.skyDomeBlendMat.emissiveColor.copyFrom(SCRATCH_FLASH_ZENITH);
      }
      SCRATCH_HAZE.copyFrom(SCRATCH_FLASH_HORIZON);
      hemiIntensity += lightningFlash * 0.52;
      sunIntensity += lightningFlash * 0.7;
    } else {
      this.scene.clearColor.set(SCRATCH_ZENITH.r, SCRATCH_ZENITH.g, SCRATCH_ZENITH.b, 1);
      if (env.skyDomeTextures) {
        env.skyDomeBaseMat.emissiveColor.copyFrom(SCRATCH_SKY_TINT);
        env.skyDomeBlendMat.emissiveColor.copyFrom(SCRATCH_SKY_TINT);
      } else {
        env.skyDomeBaseMat.emissiveColor.copyFrom(SCRATCH_ZENITH);
        env.skyDomeBlendMat.emissiveColor.copyFrom(SCRATCH_ZENITH);
      }
      SCRATCH_HAZE.copyFrom(SCRATCH_FOG);
    }

    // One haze colour everywhere: distant terrain, far ocean and the sky at eye level all dissolve into it
    this.scene.fogColor.copyFrom(SCRATCH_HAZE);
    this.scene.fogStart = fogStart;
    this.scene.fogEnd = fogEnd;
    env.skyHaze.set(SCRATCH_HAZE, overcast, SKY_HAZE_ELEVATION);
    this.syncAmbientOcclusionRange(fogStart, fogEnd);
    this.scene.environmentIntensity = envIntensity;
    this.refreshFrozenAmbience(envIntensity);

    SCRATCH_SUN_COL.scaleToRef(SUN_CORONA_HDR_SCALE, env.sunCoronaMat.emissiveColor);
    env.sunCoronaMat.alpha = clamp01(sunVis) * (weather === "fog" ? 0.35 : 0.94);
    this.applyFoliageTranslucency(sunVis, weather);
    const weatherWaterDim = weather === "rain" ? 0.62 : weather === "fog" ? 0.78 : 1;
    SCRATCH_WATER.scaleToRef(weatherWaterDim, world.waterMat.diffuseColor);
    // Glitter only while the sun or moon can reach the water
    SCRATCH_SUN_COL.scaleToRef(
      lerp(2.4, 0.5, clamp01(moonVis)) * (weather === "clear" ? 1 : 0.08),
      SCRATCH_GLITTER,
    );
    Color3.LerpToRef(SCRATCH_ZENITH, SCRATCH_HAZE, overcast, SCRATCH_ZENITH);
    world.oceanPlugin.setSurface(
      SCRATCH_HAZE,
      SCRATCH_ZENITH,
      SCRATCH_SUN_DIR,
      SCRATCH_GLITTER,
      weather === "rain" ? 1.35 : 1,
    );
    if (weather === "clear") {
      // From height the sea must keep its own blue well past the point where land has faded
      world.oceanPlugin.setFogRange(fogStart * 1.2, CLEAR_FAR_HAZE_END);
      this.farHaze.set(SCRATCH_HAZE, fogStart, CLEAR_FAR_HAZE_END);
    } else {
      world.oceanPlugin.setFogRange(fogStart, fogEnd);
      this.farHaze.set(SCRATCH_HAZE, fogStart, fogEnd);
    }

    env.hemiLight.diffuse.copyFrom(SCRATCH_HEMI_DIFF);
    env.hemiLight.groundColor.copyFrom(SCRATCH_HEMI_GND);
    env.hemiLight.intensity = hemiIntensity;

    env.sunLight.direction.copyFrom(SCRATCH_SUN_DIR);
    env.sunLight.diffuse.copyFrom(SCRATCH_SUN_COL);
    env.sunLight.specular.copyFrom(SCRATCH_SUN_COL);
    env.sunLight.intensity = sunIntensity;
    this.lastShadowSnapX = Number.NaN;
    if (this.shadowGenerator) {
      this.shadowGenerator.darkness = lerp(0.22, 0.56, clamp01(1 - sunVis));
    }

    // Position sun & moon opposite directional light vector
    const sunEnabled = sunVis > 0.05 && weather !== "rain";
    if (sunEnabled !== this.lastSunEnabled) {
      env.sunDiscMesh.setEnabled(sunEnabled);
      this.lastSunEnabled = sunEnabled;
    }
    if (sunEnabled) {
      env.sunDiscMesh.position.set(
        -SCRATCH_SUN_DIR.x * 162,
        Math.max(12, -SCRATCH_SUN_DIR.y * 162),
        -SCRATCH_SUN_DIR.z * 162,
      );
    }

    const moonEnabled = moonVis > 0.05;
    if (moonEnabled !== this.lastMoonEnabled) {
      env.moonDiscMesh.setEnabled(moonEnabled);
      this.lastMoonEnabled = moonEnabled;
    }
    if (moonEnabled) {
      env.moonDiscMesh.position.set(
        -SCRATCH_SUN_DIR.x * 160,
        Math.max(24, -SCRATCH_SUN_DIR.y * 160),
        -SCRATCH_SUN_DIR.z * 160,
      );
    }

    const starsEnabled = moonVis > 0.12 && weather === "clear";
    if (starsEnabled !== this.lastStarsEnabled) {
      env.starfieldMesh.setEnabled(starsEnabled);
      this.lastStarsEnabled = starsEnabled;
    }
  }

  /**
   * Ambient occlusion is a screen pass that runs after fog, so it must fade out where fog fades in;
   * otherwise it draws dark outlines of trees that the fog has already hidden. The pass itself fades
   * linearly from 75% to 100% of `maxZ`.
   */
  private syncAmbientOcclusionRange(fogStart: number, fogEnd: number): void {
    if (this.ssaoPipeline) {
      this.ssaoPipeline.maxZ = computeAmbientOcclusionRange(fogStart, fogEnd);
    }
  }

  private animateVolcanoAndPteranodons(elapsedSeconds: number): void {
    // Volcano smoke puffs remain disabled to keep sky silhouettes crisp and artifact-free
    for (let i = 0; i < this.volcanoSmokePuffs.length; i += 1) {
      const puff = this.volcanoSmokePuffs[i];
      if (!puff || !puff.isEnabled()) continue;
      const cycle = (((elapsedSeconds * 0.055 + i / this.volcanoSmokePuffs.length) % 1) + 1) % 1;
      puff.position.set(84 + cycle * 11, 40 + cycle * 22, 108 + cycle * 6);
      const scale = 0.8 + cycle * 1.45;
      puff.scaling.set(scale, scale * 0.72, scale);
    }

    // 4 soaring distant Pteranodon silhouettes circling high above the coast
    for (let i = 0; i < this.pteranodons.length; i += 1) {
      const p = this.pteranodons[i];
      if (!p) continue;
      const theta = p.phase + elapsedSeconds * p.angularSpeed;
      const x = p.centerX + Math.cos(theta) * p.orbitRadius;
      const z = p.centerZ + Math.sin(theta) * p.orbitRadius;
      const y = p.altitude + Math.sin(elapsedSeconds * 0.65 + p.phase) * 2.2;
      p.root.position.set(x, y, z);

      // Face tangent to circular orbit (+Z forward in local space)
      const dirSign = p.angularSpeed >= 0 ? 1 : -1;
      const vx = -Math.sin(theta) * dirSign;
      const vz = Math.cos(theta) * dirSign;
      p.root.rotation.y = Math.atan2(vx, vz);
      p.root.rotation.z = -dirSign * 0.16;

      // Natural soaring rhythm: brief 2-flap pulse followed by long serene glide
      const flapCycle = (elapsedSeconds * 0.38 + p.phase) % 1;
      const flapEnv = flapCycle < 0.3 ? Math.sin((flapCycle / 0.3) * Math.PI) : 0;
      const flapAngle = Math.sin(elapsedSeconds * 7.2 + p.phase) * 0.38 * flapEnv;
      p.leftWing.rotation.z = -flapAngle;
      p.rightWing.rotation.z = -flapAngle;
    }
  }

  private syncWeatherVfx(snapshot: PrimalSnapshot, elapsedSeconds: number): void {
    const world = this.world;
    if (!world) {
      return;
    }
    const raining = snapshot.weather === "rain" && !snapshot.player.underwater;
    if (raining !== this.lastRainEnabled) {
      world.rainRoot.setEnabled(raining);
      this.lastRainEnabled = raining;
    }
    if (raining) {
      world.rainRoot.position.set(snapshot.player.x, snapshot.player.y - 2, snapshot.player.z);
      const fallA = (elapsedSeconds * 24) % RAIN_FALL_HEIGHT;
      const fallB = (elapsedSeconds * 24 + RAIN_FALL_HEIGHT * 0.5) % RAIN_FALL_HEIGHT;
      world.rainLayerA.position.y = RAIN_FALL_HEIGHT * 0.5 - fallA;
      world.rainLayerB.position.y = RAIN_FALL_HEIGHT * 0.5 - fallB;
    }
  }

  private disposeStructureVisual(visual: StructureVisual): void {
    for (const sm of visual.shadowMeshes) {
      this.removeStructureShadowCaster(sm);
    }
    visual.shadowMeshes.length = 0;
    visual.instance?.dispose();
    for (const m of visual.fallbackMeshes) {
      m.dispose();
    }
    visual.doorPivot?.dispose();
    visual.firePoolMesh?.dispose();
    visual.root.dispose();
  }

  private resetDynamicWorld(worldRevision: number): void {
    this.lastWorldRevision = worldRevision;
    this.lastNodesRef = null;
    this.activeShakingCount = 0;

    for (const batch of this.resourceBatches.values()) {
      this.disposeResourceBatch(batch);
    }
    this.resourceBatches.clear();
    this.nodeVisuals.clear();

    for (const st of this.structureVisuals.values()) {
      this.disposeStructureVisual(st);
    }
    this.structureVisuals.clear();
    this.seenStructureIds.clear();

    for (const beacon of this.beaconVisuals.values()) {
      beacon.instance?.dispose();
      for (const m of beacon.fallbackMeshes) {
        m.dispose();
      }
      beacon.beamMesh.dispose();
      beacon.beamCoreMesh.dispose();
      beacon.ringMesh.dispose();
      beacon.podAnchor.dispose();
      beacon.root.dispose();
    }
    this.beaconVisuals.clear();

    for (const note of this.fieldJournalVisuals.values()) {
      note.instance?.dispose();
      for (const m of note.fallbackMeshes) {
        m.dispose();
      }
      note.auraMesh.dispose();
      note.root.dispose();
    }
    this.fieldJournalVisuals.clear();

    if (this.world) {
      this.commitDynamicThinInstanceMesh(this.world.propShadowsMesh, 0);
    }
    this.propShadowsDirty = true;
    this.grassTuftsDirty = true;
    this.groundClutterDirty = true;
    this.lastPropFilterX = Number.NaN;
    this.lastPropFilterZ = Number.NaN;
    this.shadowCastersDirty = true;
    this.lastShadowFilterX = Number.NaN;
    this.lastShadowFilterZ = Number.NaN;
    this.lastShadowFilterTime = Number.NEGATIVE_INFINITY;
    this.lastPlacementYawInputX = Number.NaN;
    this.lastPlacementYawInputZ = Number.NaN;
    this.lastPlacementYawRaw = Number.NaN;
    this.lastPlacementStructuresRef = null;
  }

  private getInitialBatchCapacity(key: ResourceBatchKey): number {
    switch (key) {
      case "palm-tree":
        return 72;
      case "jungle-tree":
        return 120;
      case "island-boulder":
        return 64;
      case "berry-bush":
        return 48;
      case "beach-stone":
        return 24;
      case "metal-node":
        return 16;
      case "silica-pearl":
        return 16;
    }
  }

  private disposeResourceBatch(batch: ResourceNodeBatch): void {
    for (const shaker of batch.shakers) {
      shaker.instance?.dispose();
      for (const m of shaker.meshes) {
        m.dispose();
      }
      shaker.root.dispose();
    }
    batch.shakers.length = 0;

    // Dispose owned procedural fallback meshes before templateInstance
    for (const m of batch.ownedMeshes) {
      if (!m.isDisposed()) {
        m.dispose();
      }
    }
    batch.ownedMeshes.length = 0;

    if (batch.templateInstance) {
      batch.templateInstance.dispose();
    }
    for (const sp of batch.shadowParts) {
      this.canopyShadowCasters.delete(sp.mesh);
      if (this.shadowGenerator) {
        this.shadowGenerator.removeShadowCaster(sp.mesh, true);
      }
      if (!sp.mesh.isDisposed()) {
        sp.mesh.thinInstanceCount = 0;
        sp.mesh.isVisible = false;
        sp.mesh.setEnabled(false);
      }
    }
    batch.shadowParts.length = 0;
    if (batch.shadowTemplateInstance) {
      batch.shadowTemplateInstance.dispose();
    }

    // Prototype meshes not owned by the batch (e.g. beachStoneProto) are reset & hidden cleanly
    for (const part of batch.parts) {
      if (!part.mesh.isDisposed()) {
        part.mesh.thinInstanceCount = 0;
        part.mesh.isVisible = false;
        part.mesh.setEnabled(false);
      }
    }
    batch.parts.length = 0;
    batch.visuals.length = 0;
    batch.activeCount = 0;
    batch.shadowActiveCount = 0;
  }

  private createBatchedPart(
    mesh: Mesh,
    capacity: number,
    makeUniqueGeometry: boolean,
  ): BatchedMeshPart {
    if (makeUniqueGeometry) {
      // Detach ThinInstance world0..3 vertex buffers from AssetContainer's shared Geometry
      mesh.makeGeometryUnique();
    }
    mesh.isPickable = false;
    mesh.alwaysSelectAsActiveMesh = false;
    mesh.doNotSyncBoundingInfo = true;
    mesh.computeWorldMatrix(true);
    const localMat = mesh.getWorldMatrix().clone();
    const invLocalMat =
      Math.abs(localMat.determinant()) > 1e-8 ? localMat.clone().invert() : Matrix.Identity();
    mesh.freezeWorldMatrix();

    const safeCap = Math.max(1, capacity);
    const buffer = new Float32Array(safeCap * 16);
    mesh.thinInstanceCount = 0;
    mesh.thinInstanceSetBuffer("matrix", buffer, 16, false);
    mesh.thinInstanceCount = 0;
    mesh.isVisible = false;
    mesh.setEnabled(false);
    return {
      mesh,
      localMat,
      invLocalMat,
      buffer,
    };
  }

  private createResourceBatch(key: ResourceBatchKey): ResourceNodeBatch {
    const modelId: PrimalModelId | null =
      key === "beach-stone" || key === "metal-node" || key === "silica-pearl" ? null : key;
    const capacity = this.getInitialBatchCapacity(key);

    // Prefer compiled .glb single-mesh ThinInstance batch when loaded (zero quadrant clones)
    if (modelId && this.catalog.isLoaded(modelId)) {
      const templateInstance = this.catalog.instantiate(modelId, {
        namePrefix: `primal-batch-${key}`,
        doNotInstantiate: true,
      });
      if (templateInstance) {
        templateInstance.root.parent = this.worldRoot;
        templateInstance.root.position.set(0, 0, 0);
        templateInstance.root.rotation.set(0, 0, 0);
        templateInstance.root.scaling.set(1, 1, 1);
        templateInstance.root.computeWorldMatrix(true);
        for (const tn of templateInstance.root.getChildTransformNodes(false)) {
          tn.computeWorldMatrix(true);
        }

        const allChildMeshes = templateInstance.root
          .getChildMeshes(false)
          .filter((m): m is Mesh => m instanceof Mesh);
        const withVerts = allChildMeshes.filter((m) => m.getTotalVertices() > 0);
        const renderMeshes =
          withVerts.length > 0
            ? withVerts
            : allChildMeshes.filter((m) => !m.name.endsWith("__root__"));

        const parts: BatchedMeshPart[] = [];
        for (const m of renderMeshes) {
          parts.push(this.createBatchedPart(m, capacity, true));
        }
        if (key === "palm-tree" || key === "jungle-tree" || key === "berry-bush") {
          this.registerFoliageLeafMaterials(renderMeshes);
        }
        for (const m of renderMeshes) {
          const mat = m.material;
          if (mat && !mat.isFrozen && !FOLIAGE_LEAF_MAT_PATTERN.test(mat.name)) {
            mat.freeze();
            this.frozenPbrMats.add(mat);
          }
        }
        templateInstance.freeze();

        // Curated nearby SpeedTree canopy shadow caster split-batch (<= 10 palms + <= 6 jungle trees within <= 36m; ZERO duplicate main-pass/PrePass tris!)
        let shadowTemplateInstance: ModelInstance | null = null;
        const shadowParts: BatchedMeshPart[] = [];
        const maxShadowTrees =
          key === "palm-tree"
            ? MAX_CANOPY_SHADOW_PALMS
            : key === "jungle-tree"
              ? MAX_CANOPY_SHADOW_JUNGLE
              : 0;
        if (maxShadowTrees > 0) {
          const shadowInst = this.catalog.instantiate(modelId, {
            namePrefix: `primal-batch-shadow-${key}`,
            doNotInstantiate: true,
          });
          if (shadowInst) {
            shadowInst.root.parent = this.worldRoot;
            shadowInst.root.position.set(0, 0, 0);
            shadowInst.root.rotation.set(0, 0, 0);
            shadowInst.root.scaling.set(1, 1, 1);
            shadowInst.root.computeWorldMatrix(true);
            for (const tn of shadowInst.root.getChildTransformNodes(false)) {
              tn.computeWorldMatrix(true);
            }
            const sAll = shadowInst.root
              .getChildMeshes(false)
              .filter((m): m is Mesh => m instanceof Mesh);
            const sWithVerts = sAll.filter((m) => m.getTotalVertices() > 0);
            const sRenderMeshes =
              sWithVerts.length > 0 ? sWithVerts : sAll.filter((m) => !m.name.endsWith("__root__"));
            let addedTrunkShadow = false;
            for (const sm of sRenderMeshes) {
              const part = this.createBatchedPart(sm, maxShadowTrees, true);
              shadowParts.push(part);
              // Cast shadows from opaque trunks only (skipping alpha-tested leaf cards avoids 2048px PCF alpha-test stalls!)
              const isLeafCard = FOLIAGE_LEAF_MAT_PATTERN.test(sm.material?.name ?? "");
              if (!isLeafCard) {
                addedTrunkShadow = true;
                this.canopyShadowCasters.add(part.mesh);
                if (this.shadowGenerator) {
                  this.shadowGenerator.addShadowCaster(part.mesh, false);
                }
              }
            }
            if (!addedTrunkShadow && shadowParts[0]) {
              this.canopyShadowCasters.add(shadowParts[0].mesh);
              if (this.shadowGenerator) {
                this.shadowGenerator.addShadowCaster(shadowParts[0].mesh, false);
              }
            }
            this.registerFoliageLeafMaterials(sRenderMeshes);
            shadowInst.freeze();
            shadowTemplateInstance = shadowInst;
          }
        }

        return {
          key,
          modelId,
          usingCompiled: true,
          templateInstance,
          shadowTemplateInstance,
          ownedMeshes: [],
          parts,
          shadowParts,
          visuals: [],
          capacity,
          activeCount: 0,
          shadowActiveCount: 0,
          dirty: false,
          shakers: [],
        };
      }
    }

    // Procedural fallback single-mesh ThinInstance batch (used for beach-stone/metal/pearl always, or before .glb loads)
    const ownedMeshes: Mesh[] = [];
    const parts: BatchedMeshPart[] = [];
    const world = this.world;

    if (key === "beach-stone" && world) {
      world.beachStoneProto.position.set(0, 0.16, 0);
      world.beachStoneProto.scaling.set(1.3, 0.56, 1.05);
      parts.push(this.createBatchedPart(world.beachStoneProto, capacity, false));
    } else if (key === "metal-node" && world) {
      world.metalRockProto.position.set(0, 0.62, 0);
      world.metalRockProto.scaling.set(1.22, 0.92, 1.08);
      parts.push(this.createBatchedPart(world.metalRockProto, capacity, false));

      world.metalVeinProto.position.set(0, 0.62, 0);
      world.metalVeinProto.scaling.set(1, 1, 1);
      parts.push(this.createBatchedPart(world.metalVeinProto, capacity, false));
    } else if (key === "silica-pearl" && world) {
      world.pearlShellProto.position.set(0, 0, 0);
      world.pearlShellProto.scaling.set(1, 1, 1);
      parts.push(this.createBatchedPart(world.pearlShellProto, capacity, false));

      world.pearlCoreProto.position.set(0, 0.28, 0.04);
      world.pearlCoreProto.scaling.set(1, 1, 1);
      parts.push(this.createBatchedPart(world.pearlCoreProto, capacity, false));
    } else if (key === "island-boulder" && this.boulderProto) {
      this.boulderProto.position.set(0, 0.58, 0);
      this.boulderProto.scaling.set(1.18, 0.86, 1.04);
      parts.push(this.createBatchedPart(this.boulderProto, capacity, false));
    } else if (key === "berry-bush" && this.bushFoliageProto && this.bushBerryProto) {
      this.bushFoliageProto.position.set(0, 0.44, 0);
      this.bushFoliageProto.scaling.set(1.24, 0.78, 1.18);
      parts.push(this.createBatchedPart(this.bushFoliageProto, capacity, false));

      this.bushBerryProto.position.set(0.32, 0.72, 0.24);
      parts.push(this.createBatchedPart(this.bushBerryProto, capacity, false));
    } else if (key === "jungle-tree") {
      const trunk = CreateCylinder(
        "primal-batch-fb-jungle-trunk",
        { height: 6.4, diameterTop: 0.44, diameterBottom: 0.78, tessellation: 6 },
        this.scene,
      );
      trunk.position.y = 3.2;
      trunk.material = this.jungleFallbackTrunkMat;
      trunk.parent = this.worldRoot;

      const lowerCanopy = CreateIcoSphere(
        "primal-batch-fb-jungle-canopy-a",
        { radius: 2.45, subdivisions: 1, flat: true },
        this.scene,
      );
      lowerCanopy.position.set(0.25, 6.2, 0.1);
      lowerCanopy.scaling.set(1.25, 0.68, 1.2);
      lowerCanopy.material = this.jungleFallbackCrownMat;
      lowerCanopy.parent = this.worldRoot;

      const upperCanopy = CreateIcoSphere(
        "primal-batch-fb-jungle-canopy-b",
        { radius: 1.85, subdivisions: 1, flat: true },
        this.scene,
      );
      upperCanopy.position.set(-0.35, 7.6, -0.2);
      upperCanopy.scaling.set(1.15, 0.72, 1.15);
      upperCanopy.material = this.palmFallbackCrownMat;
      upperCanopy.parent = this.worldRoot;

      ownedMeshes.push(trunk, lowerCanopy, upperCanopy);
      parts.push(
        this.createBatchedPart(trunk, capacity, false),
        this.createBatchedPart(lowerCanopy, capacity, false),
        this.createBatchedPart(upperCanopy, capacity, false),
      );
    } else {
      const trunk = CreateCylinder(
        "primal-batch-fb-palm-trunk",
        { height: 5.8, diameterTop: 0.34, diameterBottom: 0.56, tessellation: 6 },
        this.scene,
      );
      trunk.position.y = 2.9;
      trunk.rotation.z = 0.08;
      trunk.material = this.palmFallbackTrunkMat;
      trunk.parent = this.worldRoot;

      const crown = CreateIcoSphere(
        "primal-batch-fb-palm-crown",
        { radius: 1.85, subdivisions: 1, flat: true },
        this.scene,
      );
      crown.position.set(-0.22, 6.0, 0);
      crown.scaling.set(1.25, 0.55, 1.25);
      crown.material = this.palmFallbackCrownMat;
      crown.parent = this.worldRoot;

      ownedMeshes.push(trunk, crown);
      parts.push(
        this.createBatchedPart(trunk, capacity, false),
        this.createBatchedPart(crown, capacity, false),
      );
    }

    return {
      key,
      modelId,
      usingCompiled: false,
      templateInstance: null,
      shadowTemplateInstance: null,
      ownedMeshes,
      parts,
      shadowParts: [],
      visuals: [],
      capacity,
      activeCount: 0,
      shadowActiveCount: 0,
      dirty: false,
      shakers: [],
    };
  }

  private getOrCreateResourceBatch(key: ResourceBatchKey): ResourceNodeBatch {
    let batch = this.resourceBatches.get(key);
    if (!batch) {
      batch = this.createResourceBatch(key);
      this.resourceBatches.set(key, batch);
    }
    return batch;
  }

  private ensureBatchCapacity(batch: ResourceNodeBatch, neededCount: number): void {
    if (neededCount <= batch.capacity) {
      return;
    }
    let nextCap = Math.max(1, batch.capacity);
    while (nextCap < neededCount) {
      nextCap *= 2;
    }
    for (const part of batch.parts) {
      part.mesh.thinInstanceCount = 0;
      part.mesh.isVisible = false;
      part.mesh.setEnabled(false);
      const nextBuf = new Float32Array(nextCap * 16);
      part.buffer = nextBuf;
      part.mesh.thinInstanceSetBuffer("matrix", nextBuf, 16, false);
      part.mesh.thinInstanceCount = 0;
    }
    batch.capacity = nextCap;
  }

  private rebuildResourceBatch(batch: ResourceNodeBatch, playerX: number, playerZ: number): void {
    batch.dirty = false;
    const visuals = batch.visuals;
    const totalVisuals = visuals.length;
    if (totalVisuals === 0 || batch.parts.length === 0) {
      batch.activeCount = 0;
      batch.shadowActiveCount = 0;
      for (const part of batch.parts) {
        this.commitDynamicThinInstanceMesh(part.mesh, 0);
      }
      for (const sp of batch.shadowParts) {
        this.commitDynamicThinInstanceMesh(sp.mesh, 0);
      }
      return;
    }

    this.ensureBatchCapacity(batch, totalVisuals);
    const cullRadius = this.shaderWarmupActive
      ? Number.POSITIVE_INFINITY
      : RESOURCE_PROP_CULL_RADIUS_BY_KEY[batch.key];
    const cullRadiusSq = cullRadius * cullRadius;

    // Curated closest <= 10 palms / <= 6 jungle trees within <= 36m cast crisp dappled canopy shadows (zero duplicate main-pass tris!)
    const maxShadowTrees =
      batch.shadowParts.length > 0
        ? batch.key === "palm-tree"
          ? MAX_CANOPY_SHADOW_PALMS
          : batch.key === "jungle-tree"
            ? MAX_CANOPY_SHADOW_JUNGLE
            : 0
        : 0;
    this.selectedShadowIndexSet.clear();
    if (maxShadowTrees > 0) {
      this.shadowCandidateIndices.length = 0;
      this.shadowCandidateDistSq.length = 0;
      for (let i = 0; i < totalVisuals; i += 1) {
        const visual = visuals[i];
        if (!visual || visual.lastDepleted || !visual.lastShakeZero) {
          continue;
        }
        const dx = visual.baseX - playerX;
        const dz = visual.baseZ - playerZ;
        const distSq = dx * dx + dz * dz;
        if (distSq <= CANOPY_SHADOW_RADIUS_SQ) {
          this.shadowCandidateIndices.push(i);
          this.shadowCandidateDistSq.push(distSq);
        }
      }
      const candCount = this.shadowCandidateIndices.length;
      const pickCount = Math.min(maxShadowTrees, candCount);
      for (let k = 0; k < pickCount; k += 1) {
        let bestPos = k;
        let bestDist = this.shadowCandidateDistSq[k] ?? Number.POSITIVE_INFINITY;
        for (let j = k + 1; j < candCount; j += 1) {
          const d = this.shadowCandidateDistSq[j] ?? Number.POSITIVE_INFINITY;
          if (d < bestDist) {
            bestDist = d;
            bestPos = j;
          }
        }
        if (bestPos !== k) {
          const tmpIdx = this.shadowCandidateIndices[k] ?? 0;
          const tmpDist = this.shadowCandidateDistSq[k] ?? 0;
          this.shadowCandidateIndices[k] = this.shadowCandidateIndices[bestPos] ?? 0;
          this.shadowCandidateDistSq[k] = this.shadowCandidateDistSq[bestPos] ?? 0;
          this.shadowCandidateIndices[bestPos] = tmpIdx;
          this.shadowCandidateDistSq[bestPos] = tmpDist;
        }
        const chosenIdx = this.shadowCandidateIndices[k];
        if (chosenIdx !== undefined) {
          this.selectedShadowIndexSet.add(chosenIdx);
        }
      }
    }

    let activeCount = 0;
    let shadowActiveCount = 0;

    for (let i = 0; i < totalVisuals; i += 1) {
      const visual = visuals[i];
      if (!visual || visual.lastDepleted || !visual.lastShakeZero) {
        continue;
      }
      const dx = visual.baseX - playerX;
      const dz = visual.baseZ - playerZ;
      if (dx * dx + dz * dz > cullRadiusSq) {
        continue;
      }

      const yOffset =
        batch.usingCompiled && batch.modelId === "island-boulder" ? -0.08 * visual.baseScale : 0;
      const compiledTreeBoost = getCompiledTreeBoost(batch);
      const finalScale = visual.baseScale * compiledTreeBoost;
      SCRATCH_SCALE.set(finalScale, finalScale, finalScale);
      Quaternion.FromEulerAnglesToRef(0, visual.baseYaw, 0, SCRATCH_QUAT);
      SCRATCH_POS.set(visual.baseX, visual.baseY + yOffset, visual.baseZ);
      Matrix.ComposeToRef(SCRATCH_SCALE, SCRATCH_QUAT, SCRATCH_POS, SCRATCH_NODE_MATRIX);

      if (this.selectedShadowIndexSet.has(i)) {
        const offset = shadowActiveCount * 16;
        for (let p = 0; p < batch.shadowParts.length; p += 1) {
          const part = batch.shadowParts[p];
          if (!part) continue;
          part.localMat.multiplyToRef(SCRATCH_NODE_MATRIX, SCRATCH_TEMP_MATRIX);
          SCRATCH_TEMP_MATRIX.multiplyToRef(part.invLocalMat, SCRATCH_MATRIX);
          SCRATCH_MATRIX.copyToArray(part.buffer, offset);
        }
        shadowActiveCount += 1;
      } else {
        const offset = activeCount * 16;
        for (let p = 0; p < batch.parts.length; p += 1) {
          const part = batch.parts[p];
          if (!part) continue;
          // M_thin = M_local * M_node * inv(M_local) preserves glTF handedness & local offsets identically
          part.localMat.multiplyToRef(SCRATCH_NODE_MATRIX, SCRATCH_TEMP_MATRIX);
          SCRATCH_TEMP_MATRIX.multiplyToRef(part.invLocalMat, SCRATCH_MATRIX);
          SCRATCH_MATRIX.copyToArray(part.buffer, offset);
        }
        activeCount += 1;
      }
    }

    batch.activeCount = activeCount;
    for (let p = 0; p < batch.parts.length; p += 1) {
      const part = batch.parts[p];
      if (!part) continue;
      this.commitDynamicThinInstanceMesh(part.mesh, activeCount);
    }
    batch.shadowActiveCount = shadowActiveCount;
    for (let p = 0; p < batch.shadowParts.length; p += 1) {
      const part = batch.shadowParts[p];
      if (!part) continue;
      this.commitDynamicThinInstanceMesh(part.mesh, shadowActiveCount);
    }
  }

  private upgradeResourceBatch(key: ResourceBatchKey, modelId: PrimalModelId): void {
    const oldBatch = this.resourceBatches.get(key);
    // Clear active shaker references for nodes belonging to this batch before disposing old batch
    for (const visual of this.nodeVisuals.values()) {
      if (visual.batchKey === key) {
        visual.activeShaker = null;
      }
    }
    if (oldBatch) {
      this.disposeResourceBatch(oldBatch);
      this.resourceBatches.delete(key);
    }

    if (!this.catalog.isLoaded(modelId)) {
      return;
    }

    const nextBatch = this.createResourceBatch(key);
    this.resourceBatches.set(key, nextBatch);

    // Repopulate every existing node of this batchKey into the single distance-filtered batch
    for (const visual of this.nodeVisuals.values()) {
      if (visual.batchKey !== key) {
        continue;
      }
      nextBatch.visuals.push(visual);
      if (!visual.lastDepleted && !visual.lastShakeZero) {
        visual.activeShaker = this.acquireShaker(nextBatch, visual);
      }
    }
    const refX = Number.isNaN(this.lastPropFilterX) ? PLAYER_SPAWN.x : this.lastPropFilterX;
    const refZ = Number.isNaN(this.lastPropFilterZ) ? PLAYER_SPAWN.z : this.lastPropFilterZ;
    this.rebuildResourceBatch(nextBatch, refX, refZ);
  }

  private createStandaloneShakerMesh(proto: Mesh, name: string, parent: TransformNode): Mesh {
    // Clone a standalone Mesh decoupled from proto's ThinInstance-backed Geometry:
    // Babylon early-returns in _processRendering when sourceMesh.hasThinInstances === true,
    // which would otherwise drop InstancedMesh shakers completely while sibling nodes exist.
    const clone = proto.clone(name, parent, true);
    clone.makeGeometryUnique();
    for (const attr of ["world0", "world1", "world2", "world3"]) {
      clone.removeVerticesData(attr);
    }
    clone.unfreezeWorldMatrix();
    clone.isVisible = true;
    clone.setEnabled(true);
    clone.isPickable = false;
    clone.doNotSyncBoundingInfo = false;
    clone.refreshBoundingInfo(false);
    return clone;
  }

  private createPooledShaker(batch: ResourceNodeBatch, poolIndex: number): PooledShakerVisual {
    const root = new TransformNode(`primal-shaker-${batch.key}-${String(poolIndex)}`, this.scene);
    root.parent = this.worldRoot;

    let instance: ModelInstance | null = null;
    const meshes: AbstractMesh[] = [];

    if (batch.usingCompiled && batch.modelId && this.catalog.isLoaded(batch.modelId)) {
      const compiled = this.catalog.instantiate(batch.modelId, {
        namePrefix: `primal-shake-${batch.key}-${String(poolIndex)}`,
      });
      if (compiled) {
        compiled.root.parent = root;
        compiled.root.position.set(0, batch.modelId === "island-boulder" ? -0.08 : 0, 0);
        if (
          batch.key === "palm-tree" ||
          batch.key === "jungle-tree" ||
          batch.key === "berry-bush"
        ) {
          this.registerFoliageLeafMaterials(compiled.root.getChildMeshes(false));
        }
        instance = compiled;
      }
    }

    if (!instance) {
      const world = this.world;
      if (batch.key === "beach-stone" && world) {
        const stone = this.createStandaloneShakerMesh(
          world.beachStoneProto,
          `primal-shake-stone-${String(poolIndex)}`,
          root,
        );
        meshes.push(stone);
      } else if (batch.key === "metal-node" && world) {
        const rock = this.createStandaloneShakerMesh(
          world.metalRockProto,
          `primal-shake-metal-${String(poolIndex)}`,
          root,
        );
        const vein = this.createStandaloneShakerMesh(
          world.metalVeinProto,
          `primal-shake-vein-${String(poolIndex)}`,
          root,
        );
        meshes.push(rock, vein);
      } else if (batch.key === "silica-pearl" && world) {
        const shell = this.createStandaloneShakerMesh(
          world.pearlShellProto,
          `primal-shake-pearl-${String(poolIndex)}`,
          root,
        );
        const core = this.createStandaloneShakerMesh(
          world.pearlCoreProto,
          `primal-shake-pearl-core-${String(poolIndex)}`,
          root,
        );
        meshes.push(shell, core);
      } else if (batch.key === "island-boulder" && this.boulderProto) {
        const b = this.createStandaloneShakerMesh(
          this.boulderProto,
          `primal-shake-boulder-${String(poolIndex)}`,
          root,
        );
        meshes.push(b);
      } else if (batch.key === "berry-bush" && this.bushFoliageProto) {
        const bush = this.createStandaloneShakerMesh(
          this.bushFoliageProto,
          `primal-shake-bush-${String(poolIndex)}`,
          root,
        );
        meshes.push(bush);
        if (this.bushBerryProto) {
          const berry = this.createStandaloneShakerMesh(
            this.bushBerryProto,
            `primal-shake-bush-berry-${String(poolIndex)}`,
            root,
          );
          meshes.push(berry);
        }
      } else {
        const trunk = CreateCylinder(
          `primal-shake-trunk-${batch.key}-${String(poolIndex)}`,
          { height: 5.8, diameterTop: 0.34, diameterBottom: 0.56, tessellation: 6 },
          this.scene,
        );
        trunk.position.y = 2.9;
        trunk.material =
          batch.key === "jungle-tree" ? this.jungleFallbackTrunkMat : this.palmFallbackTrunkMat;
        trunk.isPickable = false;
        trunk.parent = root;
        meshes.push(trunk);
      }
    }

    root.setEnabled(false);
    return { root, instance, meshes, inUseByNodeId: null };
  }

  private acquireShaker(batch: ResourceNodeBatch, visual: ResourceNodeVisual): PooledShakerVisual {
    let shaker: PooledShakerVisual | undefined;
    for (let i = 0; i < batch.shakers.length; i += 1) {
      const candidate = batch.shakers[i];
      if (candidate && candidate.inUseByNodeId === null) {
        shaker = candidate;
        break;
      }
    }
    if (!shaker) {
      shaker = this.createPooledShaker(batch, batch.shakers.length);
      batch.shakers.push(shaker);
    }
    const finalScale = visual.baseScale * getCompiledTreeBoost(batch);
    shaker.inUseByNodeId = visual.id;
    shaker.root.position.set(visual.baseX, visual.baseY, visual.baseZ);
    shaker.root.rotation.set(0, visual.baseYaw, 0);
    shaker.root.scaling.set(finalScale, finalScale, finalScale);
    shaker.root.setEnabled(true);
    return shaker;
  }

  private releaseShaker(visual: ResourceNodeVisual): void {
    const shaker = visual.activeShaker;
    if (!shaker) {
      return;
    }
    shaker.root.rotation.z = 0;
    shaker.root.setEnabled(false);
    shaker.inUseByNodeId = null;
    visual.activeShaker = null;
  }

  private registerResourceNodeVisual(node: ResourceNodeSnapshot): ResourceNodeVisual {
    const modelId = getResourceModelId(node.kind, node.x, node.z);
    const batchKey = getResourceBatchKey(node.kind, node.x, node.z);
    const batch = this.getOrCreateResourceBatch(batchKey);

    const visual: ResourceNodeVisual = {
      id: node.id,
      kind: node.kind,
      modelId,
      batchKey,
      baseX: node.x,
      baseY: node.y,
      baseZ: node.z,
      baseYaw: node.yaw,
      baseScale: node.scale,
      lastDepleted: node.depleted,
      lastShakeZero: node.hitShake <= 0.001,
      activeShaker: null,
    };

    batch.visuals.push(visual);
    batch.dirty = true;
    if (!node.depleted && !visual.lastShakeZero) {
      visual.activeShaker = this.acquireShaker(batch, visual);
      this.activeShakingCount += 1;
    }

    return visual;
  }

  private syncResourceNodes(nodes: readonly ResourceNodeSnapshot[], elapsedSeconds: number): void {
    if (nodes === this.lastNodesRef && this.activeShakingCount === 0) {
      return;
    }
    this.lastNodesRef = nodes;

    let shakingNow = 0;
    for (let i = 0; i < nodes.length; i += 1) {
      const node = nodes[i];
      if (!node) continue;

      let visual = this.nodeVisuals.get(node.id);
      if (!visual) {
        visual = this.registerResourceNodeVisual(node);
        this.nodeVisuals.set(node.id, visual);
        this.propShadowsDirty = true;
      }

      const batch = this.resourceBatches.get(visual.batchKey);
      if (!batch) {
        continue;
      }

      if (node.depleted !== visual.lastDepleted) {
        visual.lastDepleted = node.depleted;
        if (node.depleted) {
          this.releaseShaker(visual);
          visual.lastShakeZero = true;
        } else {
          visual.lastShakeZero = node.hitShake <= 0.001;
        }
        batch.dirty = true;
        this.propShadowsDirty = true;
      }

      if (!node.depleted) {
        if (node.hitShake > 0.001) {
          shakingNow += 1;
          if (visual.lastShakeZero) {
            visual.activeShaker = this.acquireShaker(batch, visual);
            visual.lastShakeZero = false;
            batch.dirty = true;
          }
          if (visual.activeShaker) {
            const wobble = Math.sin(elapsedSeconds * 46) * node.hitShake * 0.15;
            visual.activeShaker.root.rotation.z = wobble;
          }
        } else if (!visual.lastShakeZero) {
          this.releaseShaker(visual);
          visual.lastShakeZero = true;
          batch.dirty = true;
        }
      }
    }

    this.activeShakingCount = shakingNow;
  }

  private attachCampfireVolumetricFlames(visual: StructureVisual, lit: boolean): void {
    const world = this.world;
    if (!world) {
      return;
    }
    // Single merged 3-quad (0°, 60°, 120°) additive volumetric flame mesh with true HDR bloom glow (1 draw call)
    const flame = createCrossedQuadMeshFromSpecs(
      `primal-camp-ai-flame-${visual.id}`,
      CAMPFIRE_CROSSED_FLAME_SPECS,
      this.scene,
    );
    flame.position.set(0, 0.58, 0);
    flame.material = world.campfireVolumetricFlameMat;
    flame.isPickable = false;
    flame.doNotSyncBoundingInfo = true;
    flame.setEnabled(lit);
    flame.parent = visual.root;
    visual.fallbackMeshes.push(flame);
    visual.flameMeshes.push(flame);
  }

  private upgradeStructureVisual(visual: StructureVisual): void {
    const modelId = getStructureModelId(visual.kind);
    if (!modelId) {
      return;
    }
    const compiled = this.catalog.instantiate(modelId, { namePrefix: `primal-${visual.id}` });
    if (!compiled) {
      return;
    }
    for (const sm of visual.shadowMeshes) {
      this.removeStructureShadowCaster(sm);
    }
    visual.shadowMeshes.length = 0;
    for (const fb of visual.fallbackMeshes) {
      fb.dispose();
    }
    visual.fallbackMeshes = [];
    visual.flameMeshes = [];
    compiled.root.parent = visual.root;
    compiled.root.position.set(0, 0, 0);
    visual.root.computeWorldMatrix(true);
    compiled.freeze();
    for (const m of compiled.root.getChildMeshes(false)) {
      m.doNotSyncBoundingInfo = true;
      if (m.material && !m.material.isFrozen) {
        m.material.freeze();
      }
    }
    visual.instance = compiled;
    visual.usingCompiled = true;

    const childMeshes = compiled.root.getChildMeshes(false);
    const shadowCandidates: AbstractMesh[] = [];
    for (const mesh of childMeshes) {
      mesh.receiveShadows = true;
      mesh.doNotSyncBoundingInfo = true;
      const mat = mesh.material;
      if (mat && !mat.isFrozen) {
        mat.freeze();
      }
      if (visual.kind === "campfire" && mesh.name.includes("CampfireFlame")) {
        visual.flameMeshes.push(mesh);
        mesh.setEnabled(visual.lastLit);
      } else if (visual.kind === "refining-forge" && mesh.name.includes("ForgeEmber")) {
        visual.flameMeshes.push(mesh);
        mesh.setEnabled(visual.lastLit);
      } else if (isEligibleStructureShadowMesh(mesh)) {
        shadowCandidates.push(mesh);
      }
    }
    // Single-mesh AI campfire has no separate CampfireFlame child: attach 3 crossed vertical additive photorealistic flame cards
    if (visual.kind === "campfire" && visual.flameMeshes.length === 0) {
      this.attachCampfireVolumetricFlames(visual, visual.lastLit);
    }
    // Primary-hull-only shadow casters: top 1 largest opaque hull for every placed structure/station
    const maxStructCasters = 1;
    shadowCandidates.sort((a, b) => computeMeshShadowHullScore(b) - computeMeshShadowHullScore(a));
    const casterCount = Math.min(maxStructCasters, shadowCandidates.length);
    for (let i = 0; i < casterCount; i += 1) {
      const caster = shadowCandidates[i];
      if (!caster) continue;
      this.addStructureShadowCaster(caster);
      visual.shadowMeshes.push(caster);
    }

    if (visual.kind !== "campfire" && visual.kind !== "refining-forge") {
      visual.root.computeWorldMatrix(true);
      compiled.freeze();
    }
  }

  private createStructureVisual(structure: StructureSnapshot): StructureVisual {
    const world = this.world;
    const root = new TransformNode(`primal-struct-${structure.id}`, this.scene);
    root.position.set(structure.x, structure.y, structure.z);
    root.rotation.y = structure.yaw;
    root.parent = this.worldRoot;

    let firePoolMesh: Mesh | null = null;
    if (structure.kind === "campfire" && world) {
      firePoolMesh = CreateGround(
        `primal-fire-pool-${structure.id}`,
        { width: 5.2, height: 5.2, subdivisions: 1, updatable: false },
        this.scene,
      );
      firePoolMesh.position.y = 0.06;
      firePoolMesh.material = world.firePoolMat;
      firePoolMesh.isPickable = false;
      firePoolMesh.doNotSyncBoundingInfo = true;
      firePoolMesh.setEnabled(structure.lit);
      firePoolMesh.parent = root;
    }

    const visual: StructureVisual = {
      id: structure.id,
      kind: structure.kind,
      tier: structure.tier,
      baseX: structure.x,
      baseY: structure.y,
      baseZ: structure.z,
      root,
      instance: null,
      fallbackMeshes: [],
      flameMeshes: [],
      firePoolMesh,
      doorPivot: null,
      shadowMeshes: [],
      usingCompiled: false,
      lastLit: structure.lit,
      lastDoorOpen: structure.doorOpen,
    };

    const modelId = getStructureModelId(structure.kind);
    if (modelId && this.catalog.isLoaded(modelId)) {
      this.upgradeStructureVisual(visual);
      return visual;
    }

    const maxFallbackCasters = 1;
    const registerPart = (mesh: Mesh, castShadow = false, freeze = true): void => {
      mesh.isPickable = false;
      mesh.receiveShadows = true;
      mesh.parent = root;
      if (freeze) {
        mesh.computeWorldMatrix(true);
        mesh.freezeWorldMatrix();
      }
      visual.fallbackMeshes.push(mesh);
      if (castShadow && visual.shadowMeshes.length < maxFallbackCasters) {
        this.addStructureShadowCaster(mesh);
        visual.shadowMeshes.push(mesh);
      }
    };

    if (structure.kind === "campfire") {
      root.computeWorldMatrix(true);
      const ring = CreateTorus(
        `primal-fb-camp-stones-${structure.id}`,
        { diameter: 0.96, thickness: 0.22, tessellation: 8 },
        this.scene,
      );
      ring.position.y = 0.11;
      ring.material = this.campfireFallbackStoneMat;
      ring.isPickable = false;
      ring.doNotSyncBoundingInfo = true;
      ring.parent = root;
      ring.computeWorldMatrix(true);
      ring.freezeWorldMatrix();

      const log = CreateCylinder(
        `primal-fb-camp-log-${structure.id}`,
        { height: 0.72, diameter: 0.16, tessellation: 6 },
        this.scene,
      );
      log.position.y = 0.18;
      log.rotation.z = Math.PI * 0.42;
      log.material = this.campfireFallbackWoodMat;
      log.isPickable = false;
      log.doNotSyncBoundingInfo = true;
      log.parent = root;
      log.computeWorldMatrix(true);
      log.freezeWorldMatrix();

      visual.fallbackMeshes.push(ring, log);
      this.attachCampfireVolumetricFlames(visual, structure.lit);
    } else if (structure.kind === "storage-box") {
      root.computeWorldMatrix(true);
      const crate = CreateBox(
        `primal-fb-box-body-${structure.id}`,
        { width: 1.3, height: 0.72, depth: 0.84 },
        this.scene,
      );
      crate.position.y = 0.36;
      crate.material = this.storageBoxWoodMat;
      registerPart(crate, true);

      const lid = CreateBox(
        `primal-fb-box-lid-${structure.id}`,
        { width: 1.36, height: 0.14, depth: 0.9 },
        this.scene,
      );
      lid.position.y = 0.78;
      lid.material = this.storageBoxWoodMat;
      registerPart(lid);

      const strap = CreateBox(
        `primal-fb-box-strap-${structure.id}`,
        { width: 0.18, height: 0.86, depth: 0.92 },
        this.scene,
      );
      strap.position.y = 0.43;
      strap.material = this.storageBoxIronMat;
      registerPart(strap);
    } else if (structure.kind === "wood-shelter" && world) {
      // Lean procedural fallback (replaced immediately by compiled wood-shelter.glb when loaded)
      root.computeWorldMatrix(true);
      const deck = CreateBox(
        `primal-fb-wood-shelter-deck-${structure.id}`,
        { width: 3.9, height: 0.3, depth: 4.3 },
        this.scene,
      );
      deck.position.y = 0.15;
      deck.material = world.modularTrimMat;
      registerPart(deck);

      const walls = CreateBox(
        `primal-fb-wood-shelter-walls-${structure.id}`,
        { width: 3.6, height: 2.15, depth: 3.4 },
        this.scene,
      );
      walls.position.set(0, 1.38, -0.2);
      walls.material = world.modularTierMats.wood;
      registerPart(walls, true);

      const roof = CreateCylinder(
        `primal-fb-wood-shelter-roof-${structure.id}`,
        { height: 1.15, diameterTop: 0.35, diameterBottom: 5.1, tessellation: 4 },
        this.scene,
      );
      roof.position.set(0, 2.95, 0);
      roof.rotation.y = Math.PI * 0.25;
      roof.material = world.modularTrimMat;
      registerPart(roof, true);
    } else if (structure.kind === "mortar-pestle" && world) {
      root.computeWorldMatrix(true);
      const bowl = CreateCylinder(
        `primal-fb-mortar-bowl-${structure.id}`,
        { height: 0.38, diameterTop: 0.62, diameterBottom: 0.44, tessellation: 10 },
        this.scene,
      );
      bowl.position.y = 0.19;
      bowl.material = this.stationFallbackStoneMat;
      registerPart(bowl, true);

      const pestle = CreateCylinder(
        `primal-fb-mortar-pestle-${structure.id}`,
        { height: 0.46, diameterTop: 0.1, diameterBottom: 0.12, tessellation: 7 },
        this.scene,
      );
      pestle.position.set(0.1, 0.38, 0.04);
      pestle.rotation.z = -0.45;
      pestle.material = world.modularTrimMat;
      registerPart(pestle);
    } else if (structure.kind === "refining-forge") {
      root.computeWorldMatrix(true);
      const kiln = CreateCylinder(
        `primal-fb-forge-kiln-${structure.id}`,
        { height: 2.1, diameterTop: 0.68, diameterBottom: 1.72, tessellation: 10 },
        this.scene,
      );
      kiln.position.y = 1.05;
      kiln.material = this.stationFallbackStoneMat;
      registerPart(kiln, true);

      const ember = CreateBox(
        `primal-fb-forge-ember-${structure.id}`,
        { width: 0.52, height: 0.44, depth: 0.4 },
        this.scene,
      );
      ember.position.set(0, 0.56, -0.62);
      ember.material = this.stationFallbackEmberMat;
      ember.isPickable = false;
      ember.setEnabled(structure.lit);
      ember.parent = root;
      visual.fallbackMeshes.push(ember);
      visual.flameMeshes.push(ember);
    } else if (structure.kind === "smithy" && world) {
      root.computeWorldMatrix(true);
      const bench = CreateBox(
        `primal-fb-smithy-bench-${structure.id}`,
        { width: 1.66, height: 0.88, depth: 0.9 },
        this.scene,
      );
      bench.position.y = 0.44;
      bench.material = world.modularTierMats.wood;
      registerPart(bench, true);

      const anvil = CreateBox(
        `primal-fb-smithy-anvil-${structure.id}`,
        { width: 0.56, height: 0.36, depth: 0.28 },
        this.scene,
      );
      anvil.position.set(0.38, 1.06, 0);
      anvil.material = this.stationFallbackMetalMat;
      registerPart(anvil);
    } else if (structure.kind === "foundation" && world) {
      const tierMat = world.modularTierMats[structure.tier];
      root.computeWorldMatrix(true);
      const slab = CreateBox(
        `primal-mod-foundation-slab-${structure.id}`,
        { width: SNAP_GRID_SIZE, height: 0.36, depth: SNAP_GRID_SIZE },
        this.scene,
      );
      slab.position.y = 0.18;
      slab.material = tierMat;
      registerPart(slab, true);

      const trim = CreateBox(
        `primal-mod-foundation-trim-${structure.id}`,
        { width: SNAP_GRID_SIZE + 0.06, height: 0.12, depth: SNAP_GRID_SIZE + 0.06 },
        this.scene,
      );
      trim.position.y = 0.06;
      trim.material = world.modularTrimMat;
      registerPart(trim);
    } else if (structure.kind === "wall" && world) {
      const tierMat = world.modularTierMats[structure.tier];
      root.computeWorldMatrix(true);
      const panel = CreateBox(
        `primal-mod-wall-panel-${structure.id}`,
        { width: SNAP_GRID_SIZE, height: 2.86, depth: 0.22 },
        this.scene,
      );
      panel.position.y = 1.43;
      panel.material = tierMat;
      registerPart(panel, true);

      const cap = CreateBox(
        `primal-mod-wall-cap-${structure.id}`,
        { width: SNAP_GRID_SIZE + 0.04, height: 0.14, depth: 0.28 },
        this.scene,
      );
      cap.position.y = 2.84;
      cap.material = world.modularTrimMat;
      registerPart(cap);
    } else if (structure.kind === "doorframe" && world) {
      const tierMat = world.modularTierMats[structure.tier];
      root.computeWorldMatrix(true);

      const frameParts: Mesh[] = [];
      const leftPier = CreateBox(
        `primal-mod-df-l-${structure.id}`,
        { width: 1.0, height: 2.86, depth: 0.22 },
        this.scene,
      );
      leftPier.position.set(-1.1, 1.43, 0);
      leftPier.computeWorldMatrix(true);
      frameParts.push(leftPier);

      const rightPier = CreateBox(
        `primal-mod-df-r-${structure.id}`,
        { width: 1.0, height: 2.86, depth: 0.22 },
        this.scene,
      );
      rightPier.position.set(1.1, 1.43, 0);
      rightPier.computeWorldMatrix(true);
      frameParts.push(rightPier);

      const header = CreateBox(
        `primal-mod-df-h-${structure.id}`,
        { width: 1.24, height: 0.72, depth: 0.22 },
        this.scene,
      );
      header.position.set(0, 2.5, 0);
      header.computeWorldMatrix(true);
      frameParts.push(header);

      const mergedFrame = Mesh.MergeMeshes(frameParts, true, true, undefined, false, false);
      if (mergedFrame) {
        mergedFrame.name = `primal-mod-doorframe-body-${structure.id}`;
        mergedFrame.material = tierMat;
        registerPart(mergedFrame, true);
      }

      // Hinged pivoting wooden door leaf synced to structure.doorOpen
      const doorPivot = new TransformNode(`primal-mod-door-pivot-${structure.id}`, this.scene);
      doorPivot.position.set(-0.58, 0, 0);
      doorPivot.rotation.y = structure.doorOpen ? DOOR_OPEN_ANGLE_RAD : 0;
      doorPivot.parent = root;
      visual.doorPivot = doorPivot;

      const doorLeaf = CreateBox(
        `primal-mod-door-leaf-${structure.id}`,
        { width: 1.14, height: 2.08, depth: 0.1 },
        this.scene,
      );
      doorLeaf.position.set(0.57, 1.06, 0);
      doorLeaf.material = world.modularDoorMat;
      doorLeaf.isPickable = false;
      doorLeaf.receiveShadows = true;
      doorLeaf.parent = doorPivot;
      visual.fallbackMeshes.push(doorLeaf);
    } else if (structure.kind === "roof" && world) {
      const tierMat = world.modularTierMats[structure.tier];
      root.computeWorldMatrix(true);
      const slab = CreateBox(
        `primal-mod-roof-slab-${structure.id}`,
        { width: SNAP_GRID_SIZE + 0.1, height: 0.22, depth: SNAP_GRID_SIZE + 0.1 },
        this.scene,
      );
      slab.position.y = 0.11;
      slab.material = tierMat;
      registerPart(slab, true);

      const beam = CreateBox(
        `primal-mod-roof-beam-${structure.id}`,
        { width: SNAP_GRID_SIZE, height: 0.14, depth: 0.22 },
        this.scene,
      );
      beam.position.y = -0.04;
      beam.material = world.modularTrimMat;
      registerPart(beam);
    } else {
      // Thatch Hut lean fallback
      root.computeWorldMatrix(true);
      const base = CreateBox(
        `primal-fb-hut-base-${structure.id}`,
        { width: 3.5, height: 0.32, depth: 3.6 },
        this.scene,
      );
      base.position.y = 0.16;
      base.material = this.hutFallbackTimberMat;
      registerPart(base);

      const walls = CreateBox(
        `primal-fb-hut-walls-${structure.id}`,
        { width: 3.3, height: 2.1, depth: 3.4 },
        this.scene,
      );
      walls.position.y = 1.35;
      walls.material = this.hutFallbackThatchMat;
      registerPart(walls, true);

      const roof = CreateCylinder(
        `primal-fb-hut-roof-${structure.id}`,
        { height: 1.15, diameterTop: 0.25, diameterBottom: 4.5, tessellation: 4 },
        this.scene,
      );
      roof.position.y = 2.9;
      roof.rotation.y = Math.PI * 0.25;
      roof.material = this.hutFallbackThatchMat;
      registerPart(roof, true);
    }

    return visual;
  }

  private syncStructuresAndCampfireLight(
    structures: readonly StructureSnapshot[],
    player: PrimalSnapshot["player"],
    elapsedSeconds: number,
  ): void {
    this.seenStructureIds.clear();

    let nearestFireDistSq = CAMPFIRE_LIGHT_RANGE_SQ;
    let nearestFireX = 0;
    let nearestFireY = 0;
    let nearestFireZ = 0;
    let hasNearbyFire = false;
    let nearestCampfireDistSq = CAMPFIRE_LIGHT_RANGE_SQ;
    let nearestCampfireX = 0;
    let nearestCampfireY = 0;
    let nearestCampfireZ = 0;
    let hasNearbyCampfire = false;

    for (let i = 0; i < structures.length; i += 1) {
      const st = structures[i];
      if (!st) continue;
      this.seenStructureIds.add(st.id);

      let visual = this.structureVisuals.get(st.id);
      if (!visual) {
        visual = this.createStructureVisual(st);
        this.structureVisuals.set(st.id, visual);
        this.propShadowsDirty = true;
        this.grassTuftsDirty = true;
      }

      if (st.kind === "campfire" || st.kind === "refining-forge") {
        if (st.lit !== visual.lastLit) {
          visual.lastLit = st.lit;
          for (const flame of visual.flameMeshes) {
            flame.setEnabled(st.lit);
          }
          visual.firePoolMesh?.setEnabled(st.lit);
        }
        if (st.lit) {
          const flicker =
            0.94 +
            Math.sin(elapsedSeconds * 14 + i * 2.1) * 0.12 +
            Math.sin(elapsedSeconds * 23 + i * 1.3) * 0.05;
          for (let fi = 0; fi < visual.flameMeshes.length; fi += 1) {
            const flame = visual.flameMeshes[fi];
            if (!flame) continue;
            const tongueFlicker =
              0.94 +
              Math.sin(elapsedSeconds * (12.5 + fi * 2.9) + i * 2.1 + fi * 1.7) * 0.12 +
              Math.sin(elapsedSeconds * (21 + fi * 3.7) + i * 1.3) * 0.055;
            const xzScale = 0.94 + (tongueFlicker - 0.94) * 0.52;
            flame.scaling.set(xzScale, tongueFlicker, xzScale);
            if (st.kind === "campfire") {
              flame.rotation.z = Math.sin(elapsedSeconds * (5.2 + fi * 1.4) + i + fi * 2.1) * 0.055;
            }
          }
          if (visual.firePoolMesh) {
            const poolScale = 0.95 + (flicker - 0.92) * 0.4;
            visual.firePoolMesh.scaling.set(poolScale, 1, poolScale);
          }
          const dx = st.x - player.x;
          const dz = st.z - player.z;
          const distSq = dx * dx + dz * dz;
          if (distSq < nearestFireDistSq) {
            nearestFireDistSq = distSq;
            nearestFireX = st.x;
            nearestFireY = st.y;
            nearestFireZ = st.z;
            hasNearbyFire = true;
          }
          if (st.kind === "campfire" && distSq < nearestCampfireDistSq) {
            nearestCampfireDistSq = distSq;
            nearestCampfireX = st.x;
            nearestCampfireY = st.y;
            nearestCampfireZ = st.z;
            hasNearbyCampfire = true;
          }
        }
      } else if (st.kind === "doorframe" && visual.doorPivot) {
        const targetAngle = st.doorOpen ? DOOR_OPEN_ANGLE_RAD : 0;
        if (st.doorOpen !== visual.lastDoorOpen) {
          visual.lastDoorOpen = st.doorOpen;
        }
        const curr = visual.doorPivot.rotation.y;
        const delta = targetAngle - curr;
        if (Math.abs(delta) > 0.005) {
          visual.doorPivot.rotation.y = curr + delta * 0.25;
        } else if (curr !== targetAngle) {
          visual.doorPivot.rotation.y = targetAngle;
        }
      }
    }

    // Reconcile demolished structures cleanly
    for (const [id, visual] of this.structureVisuals) {
      if (!this.seenStructureIds.has(id)) {
        this.disposeStructureVisual(visual);
        this.structureVisuals.delete(id);
        this.propShadowsDirty = true;
        this.grassTuftsDirty = true;
      }
    }

    const env = this.env;
    const world = this.world;
    if (!env || !world) {
      return;
    }
    const nightWeight = clamp01(1 - this.lastSunVisible);
    const fireLightActive = hasNearbyFire && !player.underwater;
    if (fireLightActive) {
      if (!this.campfireLightActive) {
        this.campfireLightActive = true;
        this.pointLightToggleGeneration += 1;
      }
      env.campfireLight.position.set(nearestFireX, nearestFireY + 1.35, nearestFireZ);
      const baseIntensity = lerp(
        CAMPFIRE_DAY_BASE_INTENSITY,
        CAMPFIRE_NIGHT_BASE_INTENSITY,
        nightWeight,
      );
      const flickerAmp = lerp(0.24, 1.0, nightWeight);
      const rawIntensity =
        baseIntensity +
        (Math.sin(elapsedSeconds * 13.5) * 0.14 + Math.sin(elapsedSeconds * 21.3) * 0.08) *
          flickerAmp;
      env.campfireLight.intensity = Math.min(CAMPFIRE_MAX_INTENSITY, rawIntensity);
      world.firePoolMat.alpha = lerp(0.45, 0.84, nightWeight);
    } else if (this.campfireLightActive || env.campfireLight.intensity !== 0) {
      const wasActive = this.campfireLightActive;
      this.campfireLightActive = false;
      env.campfireLight.intensity = 0;
      env.campfireLight.position.set(0, -100, 0);
      if (wasActive) {
        this.pointLightToggleGeneration += 1;
      }
    }

    const showCampParticles = hasNearbyCampfire && !player.underwater;
    if (showCampParticles !== this.lastCampfireParticlesEnabled) {
      world.campfireParticlesRoot.setEnabled(showCampParticles);
      this.lastCampfireParticlesEnabled = showCampParticles;
    }
    if (showCampParticles) {
      world.campfireParticlesRoot.position.set(
        nearestCampfireX,
        nearestCampfireY,
        nearestCampfireZ,
      );
      if (
        elapsedSeconds - this.lastCampfireEmberUploadSec >= 0.032 ||
        elapsedSeconds < this.lastCampfireEmberUploadSec
      ) {
        this.lastCampfireEmberUploadSec = elapsedSeconds;
        for (let i = 0; i < CAMPFIRE_EMBER_COUNT; i += 1) {
          const life = (elapsedSeconds * (0.58 + (i % 3) * 0.11) + i / CAMPFIRE_EMBER_COUNT) % 1;
          const angle = i * 1.9 + elapsedSeconds * (2.1 + (i % 4) * 0.32);
          const rad = 0.07 + life * (0.36 + (i % 3) * 0.08);
          const swayX = Math.sin(elapsedSeconds * 3.4 + i * 2.3) * 0.07 * life;
          const swayZ = Math.cos(elapsedSeconds * 2.9 + i * 1.7) * 0.07 * life;
          const s = Math.max(0.18, (1.15 - life * 0.92) * (0.78 + (i % 3) * 0.18));
          writeTrsToBuffer(
            world.campfireEmberMatrices,
            i,
            Math.cos(angle) * rad + swayX,
            0.34 + life * 2.45,
            Math.sin(angle) * rad + swayZ,
            0,
            angle,
            0,
            s,
            s,
            s,
          );
        }
        world.campfireEmbersMesh.thinInstanceBufferUpdated("matrix");
      }
      for (let i = 0; i < this.campfireSmokes.length; i += 1) {
        const smoke = this.campfireSmokes[i];
        if (!smoke) continue;
        const life = (elapsedSeconds * 0.32 + i / CAMPFIRE_SMOKE_COUNT) % 1;
        const driftX =
          life * 0.42 + Math.sin(elapsedSeconds * 0.95 + i * 1.9) * (0.08 + life * 0.16);
        const driftZ = Math.cos(elapsedSeconds * 0.75 + i * 1.5) * (0.08 + life * 0.16);
        smoke.position.set(driftX, 0.72 + life * 2.25, driftZ);
        const fadeEnv = Math.sin(life * Math.PI);
        const s = (0.42 + life * 0.78) * (0.45 + 0.55 * fadeEnv);
        smoke.scaling.set(s, s, 1);
      }
    }
  }

  private syncTorchLight(snapshot: PrimalSnapshot, elapsedSeconds: number): void {
    const env = this.env;
    if (!env) {
      return;
    }
    const activeSlot = snapshot.hotbar[snapshot.player.selectedSlot];
    const holdingTorch =
      snapshot.mode !== "title" &&
      !snapshot.player.underwater &&
      snapshot.player.mountedDinoId === null &&
      activeSlot !== undefined &&
      activeSlot.unlocked &&
      activeSlot.itemId === "torch";

    if (holdingTorch) {
      if (!this.torchLightActive) {
        this.torchLightActive = true;
        this.pointLightToggleGeneration += 1;
      }
      const sinYaw = Math.sin(snapshot.player.yaw);
      const cosYaw = Math.cos(snapshot.player.yaw);
      const tx = snapshot.player.x + sinYaw * 0.75 + cosYaw * 0.35;
      const ty = snapshot.player.y + PLAYER_EYE_HEIGHT - 0.12;
      const tz = snapshot.player.z + cosYaw * 0.75 - sinYaw * 0.35;
      env.torchLight.position.set(tx, ty, tz);
      const nightWeight = clamp01(1 - this.lastSunVisible);
      const baseIntensity = lerp(TORCH_DAY_BASE_INTENSITY, TORCH_NIGHT_BASE_INTENSITY, nightWeight);
      const flickerAmp = lerp(0.25, 1.0, nightWeight);
      const rawIntensity =
        baseIntensity +
        (Math.sin(elapsedSeconds * 16.2) * 0.12 + Math.sin(elapsedSeconds * 24.7) * 0.07) *
          flickerAmp;
      env.torchLight.intensity = Math.min(TORCH_MAX_INTENSITY, rawIntensity);
    } else if (this.torchLightActive || env.torchLight.intensity !== 0) {
      const wasActive = this.torchLightActive;
      this.torchLightActive = false;
      env.torchLight.intensity = 0;
      env.torchLight.position.set(0, -100, 0);
      if (wasActive) {
        this.pointLightToggleGeneration += 1;
      }
    }
  }

  private createBeaconVisual(beacon: SupplyBeaconSnapshot, world: TerrainStageRig): BeaconVisual {
    const root = new TransformNode(`primal-beacon-${beacon.id}`, this.scene);
    root.position.set(beacon.x, beacon.groundY, beacon.z);
    root.parent = this.worldRoot;
    root.computeWorldMatrix(true);

    const tierMat = world.beaconTierMats[beacon.tier];
    const beamMesh = createCrossedQuadMesh(
      `primal-beacon-beam-${beacon.id}`,
      3.4,
      115,
      2,
      this.scene,
    );
    beamMesh.position.y = 57.5;
    beamMesh.material = tierMat;
    beamMesh.isPickable = false;
    beamMesh.doNotSyncBoundingInfo = true;
    beamMesh.parent = root;
    beamMesh.computeWorldMatrix(true);
    beamMesh.freezeWorldMatrix();

    const beamCoreMesh = CreatePlane(
      `primal-beacon-beam-core-${beacon.id}`,
      { width: 1.05, height: 115 },
      this.scene,
    );
    beamCoreMesh.position.y = 57.5;
    beamCoreMesh.rotation.y = Math.PI * 0.25;
    beamCoreMesh.material = world.beaconCoreMat;
    beamCoreMesh.isPickable = false;
    beamCoreMesh.doNotSyncBoundingInfo = true;
    beamCoreMesh.parent = root;
    beamCoreMesh.computeWorldMatrix(true);
    beamCoreMesh.freezeWorldMatrix();

    const ringMesh = CreateTorus(
      `primal-beacon-ring-${beacon.id}`,
      { diameter: 3.4, thickness: 0.16, tessellation: 12 },
      this.scene,
    );
    ringMesh.position.y = 0.22;
    ringMesh.material = tierMat;
    ringMesh.isPickable = false;
    ringMesh.doNotSyncBoundingInfo = true;
    ringMesh.parent = root;

    const podAnchor = new TransformNode(`primal-beacon-pod-${beacon.id}`, this.scene);
    podAnchor.position.y = Math.max(0, beacon.currentY - beacon.groundY);
    podAnchor.parent = root;

    let instance: ModelInstance | null = null;
    const fallbackMeshes: Mesh[] = [];
    let usingCompiled = false;

    const compiled = this.catalog.instantiate("supply-beacon", {
      namePrefix: `primal-${beacon.id}`,
    });
    if (compiled) {
      compiled.root.parent = podAnchor;
      instance = compiled;
      usingCompiled = true;
    } else {
      const pod = CreateCylinder(
        `primal-fb-beacon-pod-${beacon.id}`,
        { height: 2.1, diameterTop: 1.2, diameterBottom: 1.45, tessellation: 8 },
        this.scene,
      );
      pod.position.y = 1.05;
      pod.material = this.beaconFallbackHullMat;
      pod.isPickable = false;
      pod.parent = podAnchor;
      fallbackMeshes.push(pod);
    }

    root.setEnabled(!beacon.looted);

    return {
      id: beacon.id,
      tier: beacon.tier,
      root,
      podAnchor,
      beamMesh,
      beamCoreMesh,
      ringMesh,
      instance,
      fallbackMeshes,
      usingCompiled,
      lastLooted: beacon.looted,
    };
  }

  private syncBeacons(beacons: readonly SupplyBeaconSnapshot[], elapsedSeconds: number): void {
    const world = this.world;
    if (!world) {
      return;
    }
    for (let i = 0; i < beacons.length; i += 1) {
      const beacon = beacons[i];
      if (!beacon) continue;

      let visual = this.beaconVisuals.get(beacon.id);
      if (!visual) {
        visual = this.createBeaconVisual(beacon, world);
        this.beaconVisuals.set(beacon.id, visual);
      }

      // Refresh tier beam/ring materials when Sandbox mode recycles a beacon pad with a new tier
      if (beacon.tier !== visual.tier) {
        visual.tier = beacon.tier;
        const nextTierMat = world.beaconTierMats[beacon.tier];
        visual.beamMesh.material = nextTierMat;
        visual.ringMesh.material = nextTierMat;
      }

      if (
        visual.root.position.x !== beacon.x ||
        visual.root.position.y !== beacon.groundY ||
        visual.root.position.z !== beacon.z
      ) {
        visual.root.position.set(beacon.x, beacon.groundY, beacon.z);
        visual.root.computeWorldMatrix(true);
        visual.beamMesh.unfreezeWorldMatrix();
        visual.beamMesh.computeWorldMatrix(true);
        visual.beamMesh.freezeWorldMatrix();
        visual.beamCoreMesh.unfreezeWorldMatrix();
        visual.beamCoreMesh.computeWorldMatrix(true);
        visual.beamCoreMesh.freezeWorldMatrix();
      }

      if (beacon.looted !== visual.lastLooted) {
        visual.root.setEnabled(!beacon.looted);
        visual.lastLooted = beacon.looted;
      }

      if (!beacon.looted) {
        visual.podAnchor.position.y = Math.max(0, beacon.currentY - beacon.groundY);
        visual.podAnchor.rotation.y = elapsedSeconds * (beacon.landed ? 0.35 : 0.9);
        const ringScale = 1 + Math.sin(elapsedSeconds * 3.2 + i) * 0.1;
        visual.ringMesh.scaling.set(ringScale, 1, ringScale);
      }
    }
  }

  private upgradeFieldJournalVisual(visual: FieldJournalVisual): void {
    const compiled = this.catalog.instantiate("field-journal", {
      namePrefix: `primal-${visual.id}`,
    });
    if (!compiled) {
      return;
    }
    for (const fb of visual.fallbackMeshes) {
      fb.dispose();
    }
    visual.fallbackMeshes = [];
    visual.glyphMeshes = [];
    compiled.root.parent = visual.root;
    compiled.root.position.set(0, 0, 0);
    visual.root.computeWorldMatrix(true);
    compiled.freeze();
    for (const m of compiled.root.getChildMeshes(false)) {
      m.doNotSyncBoundingInfo = true;
      if (m.material && !m.material.isFrozen) {
        m.material.freeze();
      }
    }
    visual.instance = compiled;
    visual.usingCompiled = true;

    for (const mesh of compiled.root.getChildMeshes(false)) {
      if (mesh.name.includes("NoteCyanGlyph")) {
        visual.glyphMeshes.push(mesh);
        mesh.setEnabled(!visual.lastDiscovered);
      }
    }
  }

  private createFieldJournalVisual(
    note: FieldJournalSnapshot,
    world: TerrainStageRig,
  ): FieldJournalVisual {
    const root = new TransformNode(`primal-note-${note.id}`, this.scene);
    root.position.set(note.x, note.y, note.z);
    root.rotation.y = note.yaw;
    root.parent = this.worldRoot;

    const auraMesh = CreateCylinder(
      `primal-note-aura-${note.id}`,
      { height: 3.4, diameterTop: 0.22, diameterBottom: 0.65, tessellation: 8 },
      this.scene,
    );
    auraMesh.position.y = 1.9;
    auraMesh.material = world.fieldJournalAuraMat;
    auraMesh.isPickable = false;
    auraMesh.setEnabled(!note.discovered);
    auraMesh.parent = root;

    const visual: FieldJournalVisual = {
      id: note.id,
      baseX: note.x,
      baseZ: note.z,
      root,
      auraMesh,
      instance: null,
      fallbackMeshes: [],
      glyphMeshes: [],
      usingCompiled: false,
      lastDiscovered: note.discovered,
      lastInRange: true,
    };

    if (this.catalog.isLoaded("field-journal")) {
      this.upgradeFieldJournalVisual(visual);
      return visual;
    }

    const chest = CreateBox(
      `primal-fb-note-chest-${note.id}`,
      { width: 0.96, height: 0.62, depth: 0.64 },
      this.scene,
    );
    chest.position.y = 0.31;
    chest.material = this.fieldJournalFallbackStoneMat;
    chest.isPickable = false;
    chest.parent = root;

    const glyph = CreateIcoSphere(
      `primal-fb-note-glyph-${note.id}`,
      { radius: 0.16, subdivisions: 1, flat: true },
      this.scene,
    );
    glyph.position.y = 0.92;
    glyph.material = world.fieldJournalAuraMat;
    glyph.isPickable = false;
    glyph.setEnabled(!note.discovered);
    glyph.parent = root;

    visual.fallbackMeshes.push(chest, glyph);
    visual.glyphMeshes.push(glyph);
    return visual;
  }

  private syncFieldJournals(
    notes: readonly FieldJournalSnapshot[],
    player: PrimalSnapshot["player"],
    elapsedSeconds: number,
  ): void {
    const world = this.world;
    if (!world) {
      return;
    }
    for (let i = 0; i < notes.length; i += 1) {
      const note = notes[i];
      if (!note) continue;
      let visual = this.fieldJournalVisuals.get(note.id);
      if (!visual) {
        visual = this.createFieldJournalVisual(note, world);
        this.fieldJournalVisuals.set(note.id, visual);
      }
      const dx = visual.baseX - player.x;
      const dz = visual.baseZ - player.z;
      const inRange = dx * dx + dz * dz <= FIELD_JOURNAL_CULL_DIST_SQ;
      if (inRange !== visual.lastInRange) {
        visual.lastInRange = inRange;
        visual.root.setEnabled(inRange);
      }
      if (note.discovered !== visual.lastDiscovered) {
        visual.lastDiscovered = note.discovered;
        visual.auraMesh.setEnabled(!note.discovered);
        for (const g of visual.glyphMeshes) {
          g.setEnabled(!note.discovered);
        }
      }
      if (inRange && !note.discovered) {
        const pulse = 0.92 + Math.sin(elapsedSeconds * 2.8 + i * 1.4) * 0.12;
        visual.auraMesh.scaling.set(pulse, 1, pulse);
      }
    }
  }

  private syncArtifactCave(
    cave: ArtifactCaveSnapshot,
    player: PrimalSnapshot["player"],
    elapsedSeconds: number,
  ): void {
    const world = this.world;
    if (!world) {
      return;
    }
    const dxEnt = player.x - cave.entranceX;
    const dzEnt = player.z - cave.entranceZ;
    const dxPed = player.x - cave.pedestalX;
    const dzPed = player.z - cave.pedestalZ;
    const nearCave =
      dxEnt * dxEnt + dzEnt * dzEnt <= ARTIFACT_CAVE_CULL_DIST_SQ ||
      dxPed * dxPed + dzPed * dzPed <= ARTIFACT_CAVE_CULL_DIST_SQ;

    if (nearCave !== this.lastArtifactCaveVisible) {
      this.lastArtifactCaveVisible = nearCave;
      world.artifactCaveRoot.setEnabled(nearCave);
    }
    if (cave.artifactReady !== this.lastArtifactCaveReady) {
      this.lastArtifactCaveReady = cave.artifactReady;
      world.artifactCaveCrystal.setEnabled(cave.artifactReady);
    }
    if (nearCave && cave.artifactReady) {
      world.artifactCaveCrystal.position.set(
        cave.pedestalX,
        cave.pedestalY + 1.58 + Math.sin(elapsedSeconds * 2.4) * 0.16,
        cave.pedestalZ,
      );
      world.artifactCaveCrystal.rotation.y = elapsedSeconds * 1.6;
    }
  }

  private syncPlacementGhost(snapshot: PrimalSnapshot): void {
    const world = this.world;
    if (!world) {
      return;
    }
    const kind = snapshot.player.placementKind;
    const pos = snapshot.player.placementPos;
    const active = kind !== null && pos !== null && snapshot.mode === "playing";

    if (!active) {
      if (this.lastPlacementKind !== null) {
        world.placementGhosts[this.lastPlacementKind].setEnabled(false);
        world.placementRoot.setEnabled(false);
        this.lastPlacementKind = null;
        this.lastPlacementColorMode = null;
        this.lastPlacementYawInputX = Number.NaN;
        this.lastPlacementYawInputZ = Number.NaN;
        this.lastPlacementYawRaw = Number.NaN;
        this.lastPlacementStructuresRef = null;
      }
      return;
    }

    const kindChanged = this.lastPlacementKind !== kind;
    if (kindChanged) {
      world.placementRoot.setEnabled(true);
      const prevKind = this.lastPlacementKind;
      if (prevKind) {
        world.placementGhosts[prevKind].setEnabled(false);
      }
      world.placementGhosts[kind].setEnabled(true);
      this.lastPlacementKind = kind;
    }

    const colorMode: "invalid" | "valid" | "snapped" = !snapshot.player.placementValid
      ? "invalid"
      : snapshot.player.placementSnapped
        ? "snapped"
        : "valid";
    if (this.lastPlacementColorMode !== colorMode) {
      world.placementGhostMat.emissiveColor.copyFrom(
        colorMode === "invalid"
          ? COLOR_GHOST_INVALID
          : colorMode === "snapped"
            ? COLOR_GHOST_SNAPPED
            : COLOR_GHOST_VALID,
      );
      this.lastPlacementColorMode = colorMode;
    }

    world.placementRoot.position.set(pos.x, pos.y, pos.z);
    const rawYaw = snapshot.player.yaw + Math.PI + snapshot.player.placementYawOffset;
    if (isModularStructureKind(kind)) {
      if (
        kindChanged ||
        pos.x !== this.lastPlacementYawInputX ||
        pos.z !== this.lastPlacementYawInputZ ||
        rawYaw !== this.lastPlacementYawRaw ||
        snapshot.structures !== this.lastPlacementStructuresRef
      ) {
        this.lastPlacementYawInputX = pos.x;
        this.lastPlacementYawInputZ = pos.z;
        this.lastPlacementYawRaw = rawYaw;
        this.lastPlacementStructuresRef = snapshot.structures;
        const snap = computeModularSnapPose(
          kind,
          pos.x,
          pos.z,
          rawYaw,
          snapshot.structures,
          sampleTerrainHeight,
        );
        this.lastPlacementResolvedYaw = snap.yaw;
      }
      world.placementRoot.rotation.y = this.lastPlacementResolvedYaw;
    } else {
      world.placementRoot.rotation.y = rawYaw;
    }
  }

  dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;

    this.resetDynamicWorld(-1);

    if (this.ssaoPipeline) {
      this.ssaoPipeline.dispose(true);
      this.ssaoPipeline = null;
    }
    if (this.renderPipeline) {
      this.renderPipeline.dispose();
      this.renderPipeline = null;
    }
    this.terrainSplatPlugin = null;
    this.terrainSplatTextures = null;
    this.procTextures = null;
    this.campfireFlameTex = null;
    this.skyBeamTex = null;

    this.shadowCasters.clear();
    this.structureShadowCasters.clear();
    this.activeDynamicShadowCasters.clear();
    this.canopyShadowCasters.clear();
    this.foliageLeafMats.clear();
    if (this.shadowGenerator) {
      this.shadowGenerator.dispose();
      this.shadowGenerator = null;
    }

    this.obeliskInstance?.dispose();
    this.obeliskInstance = null;
    for (const inst of this.distantObeliskInstances) {
      inst.dispose();
    }
    this.distantObeliskInstances.length = 0;
    this.disposeDistantObeliskFallbacks();
    this.skyBeamMeshes.length = 0;
    for (const fb of this.obeliskFallbacks) {
      fb.dispose();
    }
    this.obeliskFallbacks = [];
    for (const mat of this.fallbackMaterials) {
      mat.dispose();
    }
    this.fallbackMaterials.length = 0;

    // Dispose any remaining procedural fallback prototypes & materials not already purged on .glb upgrade
    const remainingFallbackProtos: (Mesh | null)[] = [
      this.boulderProto,
      this.bushFoliageProto,
      this.bushBerryProto,
    ];
    for (const proto of remainingFallbackProtos) {
      proto?.dispose();
    }
    this.boulderProto = null;
    this.bushFoliageProto = null;
    this.bushBerryProto = null;

    const remainingFallbackMats: (StandardMaterial | null)[] = [
      this.boulderFallbackMat,
      this.bushFallbackMat,
      this.berryFallbackMat,
      this.palmFallbackTrunkMat,
      this.palmFallbackCrownMat,
      this.jungleFallbackTrunkMat,
      this.jungleFallbackCrownMat,
      this.campfireFallbackStoneMat,
      this.campfireFallbackWoodMat,
      this.hutFallbackTimberMat,
      this.hutFallbackThatchMat,
      this.storageBoxWoodMat,
      this.storageBoxIronMat,
      this.beaconFallbackHullMat,
      this.stationFallbackStoneMat,
      this.stationFallbackMetalMat,
      this.stationFallbackEmberMat,
      this.fieldJournalFallbackStoneMat,
    ];
    for (const mat of remainingFallbackMats) {
      mat?.dispose();
    }
    this.boulderFallbackMat = null;
    this.bushFallbackMat = null;
    this.berryFallbackMat = null;
    this.palmFallbackTrunkMat = null;
    this.palmFallbackCrownMat = null;
    this.jungleFallbackTrunkMat = null;
    this.jungleFallbackCrownMat = null;
    this.campfireFallbackStoneMat = null;
    this.campfireFallbackWoodMat = null;
    this.hutFallbackTimberMat = null;
    this.hutFallbackThatchMat = null;
    this.storageBoxWoodMat = null;
    this.storageBoxIronMat = null;
    this.beaconFallbackHullMat = null;
    this.stationFallbackStoneMat = null;
    this.stationFallbackMetalMat = null;
    this.stationFallbackEmberMat = null;
    this.fieldJournalFallbackStoneMat = null;

    const world = this.world;
    this.world = null;
    if (world) {
      world.rainLayerB.dispose();
    }
    for (const smoke of this.campfireSmokes) {
      smoke.dispose();
    }
    this.campfireSmokes.length = 0;

    for (const p of this.pteranodons) {
      p.body.dispose();
      p.leftWing.dispose();
      p.rightWing.dispose();
      p.root.dispose();
    }
    this.pteranodons.length = 0;

    for (const puff of this.volcanoSmokePuffs) {
      puff.dispose();
    }
    this.volcanoSmokePuffs.length = 0;

    for (const mesh of this.staticMeshes) {
      mesh.dispose();
    }
    this.staticMeshes.length = 0;
    this.obeliskRingMeshes.length = 0;

    if (world) {
      world.obeliskRingMat.reflectionTexture = null;
    }

    for (const mat of this.materials) {
      mat.dispose();
    }
    this.materials.length = 0;
    this.frozenPbrMats.clear();

    const env = this.env;
    this.env = null;
    if (env) {
      if (this.scene.environmentTexture === env.environmentTex) {
        this.scene.environmentTexture = null;
      }
      env.environmentTex.dispose();
    }

    for (const tex of this.textures) {
      tex.dispose();
    }
    this.textures.length = 0;

    if (env) {
      env.hemiLight.dispose();
      env.sunLight.dispose();
      env.campfireLight.dispose();
      env.torchLight.dispose();
    }

    if (world) {
      world.underwaterBubblesRoot.dispose();
      world.artifactCaveRoot.dispose();
      world.rainRoot.dispose();
      world.campfireParticlesRoot.dispose();
      world.obeliskRoot.dispose();
      world.deathBeaconRoot.dispose();
      world.placementRoot.dispose();
    }
    this.worldRoot.dispose();
  }
}
