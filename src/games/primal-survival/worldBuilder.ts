import "@babylonjs/core/Engines/Extensions/engine.rawTexture";
import "@babylonjs/core/Lights/Shadows/shadowGeneratorSceneComponent";
import "@babylonjs/core/Meshes/instancedMesh";
import "@babylonjs/core/Meshes/thinInstanceMesh";
import { Constants } from "@babylonjs/core/Engines/constants";
import { DirectionalLight } from "@babylonjs/core/Lights/directionalLight";
import { HemisphericLight } from "@babylonjs/core/Lights/hemisphericLight";
import { PointLight } from "@babylonjs/core/Lights/pointLight";
import { ShadowGenerator } from "@babylonjs/core/Lights/Shadows/shadowGenerator";
import { FresnelParameters } from "@babylonjs/core/Materials/fresnelParameters";
import { ImageProcessingConfiguration } from "@babylonjs/core/Materials/imageProcessingConfiguration";
import { Material } from "@babylonjs/core/Materials/material";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import type { BaseTexture } from "@babylonjs/core/Materials/Textures/baseTexture";
import { RawCubeTexture } from "@babylonjs/core/Materials/Textures/rawCubeTexture";
import { RawTexture } from "@babylonjs/core/Materials/Textures/rawTexture";
import { Texture } from "@babylonjs/core/Materials/Textures/texture";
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
import { Scene } from "@babylonjs/core/scene";
import type { ModelInstance } from "../../shared/modelAssets.ts";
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
  readonly cloudTint: Color3;
  readonly waterTint: Color3;
  readonly sunVisible: number;
  readonly moonVisible: number;
}

const LIGHTING_KEYFRAMES: readonly LightingKeyframe[] = [
  {
    // 00:00 Midnight — deep moody nocturnal indigo so campfire & torch light carve dramatic warmth
    minute: 0,
    skyZenith: Color3.FromHexString("#040914"),
    skyHorizon: Color3.FromHexString("#0c1a30"),
    fog: Color3.FromHexString("#091526"),
    fogStart: 34,
    fogEnd: 155,
    hemiDiffuse: Color3.FromHexString("#2e4a7a"),
    hemiGround: Color3.FromHexString("#0a101a"),
    hemiIntensity: 0.18,
    sunDir: new Vector3(0.32, -0.78, -0.54).normalize(),
    sunColor: Color3.FromHexString("#6e98d8"),
    sunIntensity: 0.26,
    envIntensity: 0.24,
    cloudTint: Color3.FromHexString("#1c2b44"),
    waterTint: Color3.FromHexString("#0e2234"),
    sunVisible: 0,
    moonVisible: 1,
  },
  {
    // 05:30 Pre-Dawn — golden-apricot tropical sunrise horizon with rich cool shadows
    minute: 330,
    skyZenith: Color3.FromHexString("#1e3463"),
    skyHorizon: Color3.FromHexString("#eea96b"),
    fog: Color3.FromHexString("#cf9974"),
    fogStart: 46,
    fogEnd: 185,
    hemiDiffuse: Color3.FromHexString("#d8a088"),
    hemiGround: Color3.FromHexString("#2c262c"),
    hemiIntensity: 0.36,
    sunDir: new Vector3(-0.82, -0.28, -0.5).normalize(),
    sunColor: Color3.FromHexString("#ffae68"),
    sunIntensity: 1.32,
    envIntensity: 0.52,
    cloudTint: Color3.FromHexString("#ffd2b0"),
    waterTint: Color3.FromHexString("#2e576d"),
    sunVisible: 0.55,
    moonVisible: 0.35,
  },
  {
    // 08:30 Tropical Morning — deep azure zenith, misty coastal horizon & high-contrast warm sunlight
    minute: 510,
    skyZenith: Color3.FromHexString("#1f58b0"),
    skyHorizon: Color3.FromHexString("#cbe3f5"),
    fog: Color3.FromHexString("#c6dff2"),
    fogStart: 64,
    fogEnd: 235,
    hemiDiffuse: Color3.FromHexString("#d2e8ff"),
    hemiGround: Color3.FromHexString("#3c4a34"),
    hemiIntensity: 0.42,
    sunDir: new Vector3(-0.54, -0.72, -0.44).normalize(),
    sunColor: Color3.FromHexString("#fff0cc"),
    sunIntensity: 1.88,
    envIntensity: 0.68,
    cloudTint: Color3.FromHexString("#fffcf5"),
    waterTint: Color3.FromHexString("#2e748e"),
    sunVisible: 1,
    moonVisible: 0,
  },
  {
    // 13:00 High Noon — crisp sunlit tropical sky with bold directional sun-vs-shadow 3D modeling
    minute: 780,
    skyZenith: Color3.FromHexString("#1b54ad"),
    skyHorizon: Color3.FromHexString("#cee6f8"),
    fog: Color3.FromHexString("#c8e1f4"),
    fogStart: 68,
    fogEnd: 245,
    hemiDiffuse: Color3.FromHexString("#dceeff"),
    hemiGround: Color3.FromHexString("#425038"),
    hemiIntensity: 0.44,
    sunDir: new Vector3(-0.32, -0.86, -0.38).normalize(),
    sunColor: Color3.FromHexString("#fff6de"),
    sunIntensity: 1.95,
    envIntensity: 0.72,
    cloudTint: Color3.FromHexString("#ffffff"),
    waterTint: Color3.FromHexString("#347f98"),
    sunVisible: 1,
    moonVisible: 0,
  },
  {
    // 18:15 Sunset Dusk — deep steel-indigo zenith melting into warm golden-apricot horizon
    minute: 1095,
    skyZenith: Color3.FromHexString("#1d3566"),
    skyHorizon: Color3.FromHexString("#eea25c"),
    fog: Color3.FromHexString("#d6935f"),
    fogStart: 48,
    fogEnd: 185,
    hemiDiffuse: Color3.FromHexString("#f0ad7a"),
    hemiGround: Color3.FromHexString("#302624"),
    hemiIntensity: 0.35,
    sunDir: new Vector3(0.84, -0.26, -0.47).normalize(),
    sunColor: Color3.FromHexString("#ff8e3e"),
    sunIntensity: 1.48,
    envIntensity: 0.55,
    cloudTint: Color3.FromHexString("#ffc490"),
    waterTint: Color3.FromHexString("#34566a"),
    sunVisible: 0.75,
    moonVisible: 0.25,
  },
  {
    // 20:30 Nightfall — dramatic obsidian-navy night settles over the coast
    minute: 1230,
    skyZenith: Color3.FromHexString("#050a14"),
    skyHorizon: Color3.FromHexString("#0d1c33"),
    fog: Color3.FromHexString("#0a1628"),
    fogStart: 34,
    fogEnd: 155,
    hemiDiffuse: Color3.FromHexString("#324e80"),
    hemiGround: Color3.FromHexString("#0b121e"),
    hemiIntensity: 0.2,
    sunDir: new Vector3(0.35, -0.76, -0.54).normalize(),
    sunColor: Color3.FromHexString("#749edc"),
    sunIntensity: 0.28,
    envIntensity: 0.26,
    cloudTint: Color3.FromHexString("#1e2f4a"),
    waterTint: Color3.FromHexString("#102538"),
    sunVisible: 0,
    moonVisible: 1,
  },
];

// Scratch objects for zero per-frame allocations inside sync()
const SCRATCH_ZENITH = new Color3();
const SCRATCH_HORIZON = new Color3();
const SCRATCH_FOG = new Color3();
const SCRATCH_HEMI_DIFF = new Color3();
const SCRATCH_HEMI_GND = new Color3();
const SCRATCH_SUN_COL = new Color3();
const SCRATCH_CLOUD = new Color3();
const SCRATCH_CLOUD_EMISSIVE = new Color3();
const SCRATCH_WATER = new Color3();
const SCRATCH_WATER_SPEC = new Color3();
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
const COLOR_LOW_SPEC = new Color3(0.07, 0.07, 0.07);
const COLOR_TERRAIN_DRY = new Color3(1, 1, 1);
const COLOR_TERRAIN_DRY_SPEC = new Color3(0.024, 0.022, 0.02);
const COLOR_TERRAIN_WET = Color3.FromHexString("#c2ccd2");
const COLOR_TERRAIN_WET_SPEC = new Color3(0.085, 0.088, 0.095);
const COLOR_CAMPFIRE_LIGHT = Color3.FromHexString("#ff8828");
const COLOR_CAMPFIRE_SPEC = Color3.FromHexString("#5c3110");
const COLOR_TORCH_LIGHT = Color3.FromHexString("#ff8c2a");
const COLOR_TORCH_SPEC = Color3.FromHexString("#6b3c18");
const COLOR_GHOST_VALID = Color3.FromHexString("#3be87a");
const COLOR_GHOST_SNAPPED = Color3.FromHexString("#22f2c8");
const COLOR_GHOST_INVALID = Color3.FromHexString("#ff4b4b");
const COLOR_RAIN_SKY = Color3.FromHexString("#2a3b4c");
const COLOR_RAIN_HORIZON = Color3.FromHexString("#4e6272");
const COLOR_RAIN_SUN = Color3.FromHexString("#b5c7d6");
const COLOR_LIGHTNING_FLASH = Color3.FromHexString("#cfe8ff");
const COLOR_FOG_MIST = Color3.FromHexString("#7b96a6");
const COLOR_FOG_NIGHT = Color3.FromHexString("#1e3145");
const COLOR_UNDERWATER_SHALLOW = Color3.FromHexString("#0c4b5c");
const COLOR_UNDERWATER_DEEP = Color3.FromHexString("#062330");
const COLOR_UNDERWATER_LIGHT = Color3.FromHexString("#6fd6e6");
const COLOR_UNDERWATER_GND = Color3.FromHexString("#0a3240");
const COLOR_UNDERWATER_WATER_EMISSIVE = Color3.FromHexString("#1a6f82");
const COLOR_SURFACE_WATER_EMISSIVE = Color3.FromHexString("#051c28");
const COLOR_WATER_FRESNEL_LEFT = Color3.FromHexString("#72acd4");
const COLOR_WATER_SPEC_DAY = Color3.FromHexString("#b8dcff");

const TERRAIN_SUBDIVISIONS = 96;
const OCEAN_SUBDIVISIONS = 56;
const OCEAN_SIZE = 340;
const CAMPFIRE_LIGHT_RANGE = 24;
const CAMPFIRE_LIGHT_RANGE_SQ = 34 * 34;
const CAMPFIRE_NIGHT_BASE_INTENSITY = 2.15;
const CAMPFIRE_DAY_BASE_INTENSITY = 0.55;
const CAMPFIRE_MAX_INTENSITY = 2.45;
const TORCH_LIGHT_RANGE = 20;
const TORCH_NIGHT_BASE_INTENSITY = 1.65;
const TORCH_DAY_BASE_INTENSITY = 0.35;
const TORCH_MAX_INTENSITY = 1.9;
const SHADOW_MAP_SIZE = 1024;
const SHADOW_ORTHO_HALF = 42;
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
const GRASS_TUFT_CULL_RADIUS = 58;
const GRASS_TUFT_CULL_RADIUS_SQ = GRASS_TUFT_CULL_RADIUS * GRASS_TUFT_CULL_RADIUS;
const PROP_SHADOW_CULL_RADIUS = 60;
const PROP_SHADOW_CULL_RADIUS_SQ = PROP_SHADOW_CULL_RADIUS * PROP_SHADOW_CULL_RADIUS;
const GROUND_CLUTTER_CULL_RADIUS = 64;
const GROUND_CLUTTER_CULL_RADIUS_SQ = GROUND_CLUTTER_CULL_RADIUS * GROUND_CLUTTER_CULL_RADIUS;
const SHADOW_FILTER_INTERVAL_SEC = 0.25;
const MAX_SHADOW_CASTERS = 36;
const MAX_PROP_SHADOWS = 280;
const ARTIFACT_CAVE_CULL_DIST = 55;
const ARTIFACT_CAVE_CULL_DIST_SQ = ARTIFACT_CAVE_CULL_DIST * ARTIFACT_CAVE_CULL_DIST;
const FIELD_JOURNAL_CULL_DIST = 75;
const FIELD_JOURNAL_CULL_DIST_SQ = FIELD_JOURNAL_CULL_DIST * FIELD_JOURNAL_CULL_DIST;
const STRUCTURE_SHADOW_SKIP_PATTERN =
  /flame|ember|coal|fire|glow|hinge|strap|buckle|handle|nail|bolt|rivet|latch|lock|rope|lash|trim/i;
const IBL_CUBE_SIZE = 16;
const RAIN_FALL_HEIGHT = 14;
const CAMPFIRE_EMBER_COUNT = 10;
const CAMPFIRE_SMOKE_COUNT = 5;
const UNDERWATER_CAUSTIC_SIZE = 18;
const UNDERWATER_CAUSTIC_SUBDIVISIONS = 12;
const UNDERWATER_CAUSTIC_REDRAPE_DIST_SQ = 2 * 2;
const UNDERWATER_CAUSTIC_HEIGHT_OFFSET = 0.18;
const UNDERWATER_BUBBLE_COUNT = 18;
const UNDERWATER_BUBBLE_BASE_RADIUS = 0.048;
const DOOR_OPEN_ANGLE_RAD = -1.48;

type ResourceBatchKey =
  | "palm-tree"
  | "jungle-tree"
  | "island-boulder"
  | "berry-bush"
  | "beach-stone"
  | "metal-node"
  | "silica-pearl";

const RESOURCE_PROP_CULL_RADIUS_BY_KEY: Readonly<Record<ResourceBatchKey, number>> = {
  "palm-tree": 96,
  "jungle-tree": 82,
  "island-boulder": 80,
  "berry-bush": 58,
  "beach-stone": 66,
  "metal-node": 66,
  "silica-pearl": 66,
};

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
  readonly ownedMeshes: Mesh[];
  readonly parts: BatchedMeshPart[];
  readonly visuals: ResourceNodeVisual[];
  capacity: number;
  activeCount: number;
  dirty: boolean;
  readonly shakers: PooledShakerVisual[];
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
  readonly specularTex: RawTexture;
}

interface SurfaceTexturePair {
  readonly albedoTex: RawTexture;
  readonly normalTex: RawTexture;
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

function createTerrainPbrTextures(scene: Scene): TerrainPbrTextures {
  const size = 512;
  const totalPixels = size * size;
  const heightfield = new Float32Array(totalPixels);
  const albedoData = new Uint8Array(totalPixels * 4);
  const normalData = new Uint8Array(totalPixels * 4);
  const specularData = new Uint8Array(totalPixels * 4);

  let pIdx = 0;
  let offset = 0;
  for (let py = 0; py < size; py += 1) {
    const v = py / size;
    for (let px = 0; px < size; px += 1) {
      const u = px / size;

      // Multi-octave natural ground relief: wind-blown coastal sand ripples, mossy soil clods & stratified rock grain
      const macro = periodicValueNoise(u, v, 8, 11);
      const mid = periodicValueNoise(u, v, 16, 23);
      const detail = periodicValueNoise(u, v, 32, 37);
      const fine = periodicValueNoise(u, v, 64, 53);
      const pebbleField = periodicValueNoise(u, v, 48, 79);

      // Asymmetric wind-blown sand ripples & stratified micro-ridges
      const ripplePhase = (u * 10 + v * 3 + macro * 1.35 + mid * 0.35) * Math.PI * 2;
      const rippleWave = 0.5 + 0.5 * Math.sin(ripplePhase + Math.sin(ripplePhase) * 0.28);
      const strata = 0.5 + 0.5 * Math.sin((v * 18 - u * 4 + mid * 1.1) * Math.PI * 2);

      // Rounded coastal pebbles & quartz grains embedded in the surface
      const pebbleBump = smoothstep01((pebbleField - 0.66) / 0.26);
      const microGrain = hashGrid2D(px, py, size, 97);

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

      // Subtle dry micro-grain specular variation (strictly capped 12–42 to eliminate plastic/foil glare)
      const quartzSparkle = microGrain > 0.975 ? 10 : 0;
      const specVal = Math.min(
        42,
        Math.max(12, clampByte(12 + rippleWave * 10 + pebbleBump * 10 + quartzSparkle)),
      );
      specularData[offset] = specVal;
      specularData[offset + 1] = specVal;
      specularData[offset + 2] = clampByte(specVal * 0.96);
      specularData[offset + 3] = 255;
      offset += 4;
    }
  }

  buildNormalMapFromHeightfield(heightfield, size, 2.15, normalData);

  const albedoTex = RawTexture.CreateRGBATexture(
    albedoData,
    size,
    size,
    scene,
    true,
    false,
    Texture.TRILINEAR_SAMPLINGMODE,
  );
  albedoTex.name = "primal-terrain-albedo-tex";
  albedoTex.wrapU = Texture.WRAP_ADDRESSMODE;
  albedoTex.wrapV = Texture.WRAP_ADDRESSMODE;
  albedoTex.uScale = 34;
  albedoTex.vScale = 34;

  const normalTex = RawTexture.CreateRGBATexture(
    normalData,
    size,
    size,
    scene,
    true,
    false,
    Texture.TRILINEAR_SAMPLINGMODE,
  );
  normalTex.name = "primal-terrain-normal-tex";
  normalTex.wrapU = Texture.WRAP_ADDRESSMODE;
  normalTex.wrapV = Texture.WRAP_ADDRESSMODE;
  normalTex.uScale = 34;
  normalTex.vScale = 34;
  normalTex.level = 0.62;

  const specularTex = RawTexture.CreateRGBATexture(
    specularData,
    size,
    size,
    scene,
    true,
    false,
    Texture.TRILINEAR_SAMPLINGMODE,
  );
  specularTex.name = "primal-terrain-specular-tex";
  specularTex.wrapU = Texture.WRAP_ADDRESSMODE;
  specularTex.wrapV = Texture.WRAP_ADDRESSMODE;
  specularTex.uScale = 34;
  specularTex.vScale = 34;

  return { albedoTex, normalTex, specularTex };
}

function createWaterWaveNormalTexture(scene: Scene): RawTexture {
  const size = 256;
  const totalPixels = size * size;
  const heights = new Float32Array(totalPixels);
  const normalData = new Uint8Array(totalPixels * 4);

  let idx = 0;
  for (let py = 0; py < size; py += 1) {
    const v = py / size;
    for (let px = 0; px < size; px += 1) {
      const u = px / size;
      // Multi-directional periodic tropical swells + wind chop + capillary ripples
      const swellA = Math.sin((u * 4 + v * 2) * Math.PI * 2);
      const swellB = Math.sin((u * 3 - v * 5) * Math.PI * 2 + 1.1);
      const chopA = Math.cos((u * 8 + v * 6) * Math.PI * 2 + 0.4);
      const chopB = Math.sin((u * 7 - v * 9) * Math.PI * 2 + 2.3);
      const cap = Math.cos((u * 14 + v * 11) * Math.PI * 2);
      const turb = periodicValueNoise(u, v, 16, 109) - 0.5;
      const micro = periodicValueNoise(u, v, 32, 131) - 0.5;

      heights[idx] =
        0.5 +
        swellA * 0.16 +
        swellB * 0.14 +
        chopA * 0.08 +
        chopB * 0.07 +
        cap * 0.04 +
        turb * 0.14 +
        micro * 0.07;
      idx += 1;
    }
  }

  buildNormalMapFromHeightfield(heights, size, 4.2, normalData);

  const normalTex = RawTexture.CreateRGBATexture(
    normalData,
    size,
    size,
    scene,
    true,
    false,
    Texture.TRILINEAR_SAMPLINGMODE,
  );
  normalTex.name = "primal-water-normal-tex";
  normalTex.wrapU = Texture.WRAP_ADDRESSMODE;
  normalTex.wrapV = Texture.WRAP_ADDRESSMODE;
  normalTex.uScale = 28;
  normalTex.vScale = 28;
  normalTex.level = 0.78;
  return normalTex;
}

function createWaterRippleTexture(scene: Scene): RawTexture {
  const size = 128;
  const data = new Uint8Array(size * size * 4);
  let offset = 0;
  for (let py = 0; py < size; py += 1) {
    const v = py / size;
    for (let px = 0; px < size; px += 1) {
      const u = px / size;
      const w1 = Math.sin((u * 6 + v * 2) * Math.PI * 2);
      const w2 = Math.sin((u * 4 - v * 7) * Math.PI * 2);
      const w3 = Math.cos((u * 11 + v * 9) * Math.PI * 2);
      const n = periodicValueNoise(u, v, 8, 17);
      const crest = clamp01(0.5 + w1 * 0.22 + w2 * 0.22 + w3 * 0.12 + (n - 0.5) * 0.28);
      const caustic = Math.pow(crest, 2.8);

      data[offset] = clampByte(178 + crest * 46 + caustic * 31);
      data[offset + 1] = clampByte(205 + crest * 34 + caustic * 16);
      data[offset + 2] = clampByte(216 + crest * 28 + caustic * 11);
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
  tex.name = "primal-water-ripple-tex";
  tex.wrapU = Texture.WRAP_ADDRESSMODE;
  tex.wrapV = Texture.WRAP_ADDRESSMODE;
  tex.uScale = 22;
  tex.vScale = 22;
  return tex;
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
        Math.sin(u * Math.PI * 4) * 0.065 +
        Math.cos(u * Math.PI * 10 + 0.7) * 0.035 +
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

      const foam =
        innerBand * (0.68 + 0.24 * lace) +
        midBand * (0.56 + 0.34 * lace) +
        outerBand * (0.64 + 0.24 * lace) +
        trailMask * lace * 0.42;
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

function createCumulusCloudTexture(scene: Scene): RawTexture {
  const size = 256;
  const data = new Uint8Array(size * size * 4);
  const lobes: readonly {
    readonly cx: number;
    readonly cy: number;
    readonly rx: number;
    readonly ry: number;
    readonly weight: number;
  }[] = [
    // Flat condensation base + multi-lobed billowing cumulus dome (v=0 bottom, v=1 sunlit crown)
    { cx: 0.48, cy: 0.35, rx: 0.33, ry: 0.145, weight: 0.96 },
    { cx: 0.44, cy: 0.54, rx: 0.23, ry: 0.25, weight: 1.04 },
    { cx: 0.61, cy: 0.5, rx: 0.2, ry: 0.22, weight: 0.98 },
    { cx: 0.27, cy: 0.42, rx: 0.19, ry: 0.165, weight: 0.88 },
    { cx: 0.74, cy: 0.4, rx: 0.18, ry: 0.15, weight: 0.86 },
    { cx: 0.52, cy: 0.65, rx: 0.16, ry: 0.17, weight: 0.82 },
    { cx: 0.15, cy: 0.36, rx: 0.11, ry: 0.095, weight: 0.58 },
    { cx: 0.85, cy: 0.35, rx: 0.11, ry: 0.09, weight: 0.56 },
  ];

  let offset = 0;
  for (let py = 0; py < size; py += 1) {
    const v = (py + 0.5) / size;
    const edgeV = Math.min(v / 0.1, (1 - v) / 0.1);
    for (let px = 0; px < size; px += 1) {
      const u = (px + 0.5) / size;
      const edgeU = Math.min(u / 0.09, (1 - u) / 0.09);
      const borderFade = smoothstep01(Math.min(edgeU, edgeV));

      // Multi-octave FBM domain warp creates wispy billowing cumulus edges
      const n4 = periodicValueNoise(u, v, 4, 601);
      const n8 = periodicValueNoise(u, v, 8, 617);
      const n16 = periodicValueNoise(u, v, 16, 631);
      const n32 = periodicValueNoise(u, v, 32, 647);
      const fbm = n4 * 0.48 + n8 * 0.27 + n16 * 0.16 + n32 * 0.09;
      const fbmWarp = periodicValueNoise(u + 0.37, v + 0.19, 8, 661) - 0.5;

      const wu = u + (fbm - 0.5) * 0.115;
      const wv = v + fbmWarp * 0.085;

      let lobeMax = 0;
      for (let li = 0; li < lobes.length; li += 1) {
        const l = lobes[li];
        if (!l) continue;
        const dx = (wu - l.cx) / l.rx;
        const dy = (wv - l.cy) / l.ry;
        const d2 = dx * dx + dy * dy;
        if (d2 < 1.35) {
          const val = Math.pow(clamp01(1 - Math.sqrt(d2)), 0.72) * l.weight;
          if (val > lobeMax) {
            lobeMax = val;
          }
        }
      }

      // Flatten lower condensation base gently while keeping airy outer wisps
      const baseCut = smoothstep01((wv - 0.19) / 0.12);
      const density = clamp01(lobeMax * (0.76 + fbm * 0.48) * (0.35 + 0.65 * baseCut));
      const alpha = smoothstep01((density - 0.13) / 0.52) * borderFade * 0.96;

      // Volumetric self-shading: warm sunlit #fffdf7 tops -> cool sky-blue #9fb7d4 shadowed base
      const topHeight = smoothstep01((v - 0.24) / 0.5);
      const crownRim = smoothstep01((v - 0.32) / 0.4) * (1 - smoothstep01((density - 0.32) / 0.42));
      const sunLit = clamp01(topHeight * 0.72 + (fbm - 0.35) * 0.34 + crownRim * 0.26);
      const r = lerp(159, 255, sunLit);
      const g = lerp(183, 253, sunLit);
      const b = lerp(212, 247, sunLit);

      data[offset] = clampByte(r);
      data[offset + 1] = clampByte(g);
      data[offset + 2] = clampByte(b);
      data[offset + 3] = clampByte(alpha * 255);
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
  tex.name = "primal-cumulus-cloud-tex";
  tex.hasAlpha = true;
  tex.wrapU = Texture.CLAMP_ADDRESSMODE;
  tex.wrapV = Texture.CLAMP_ADDRESSMODE;
  return tex;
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
  const size = 128;
  const totalPixels = size * size;
  const heights = new Float32Array(totalPixels);
  const albedoData = new Uint8Array(totalPixels * 4);
  const normalData = new Uint8Array(totalPixels * 4);

  const courseH = 32;
  const blockW = 64;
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
      const edgeDist = Math.min(distEdgeX, distEdgeY);
      const isMortar = edgeDist <= 1;
      const bevel = smoothstep01((edgeDist - 1) / 3.5);

      const blockTint = (hashGrid2D(col, course, 8, 461) - 0.5) * 26;
      const grain = periodicValueNoise(u, v, 16, 479);
      const chisel = periodicValueNoise(u, v, 32, 491);
      const speck = hashGrid2D(px, py, size, 503);

      const h = isMortar
        ? 0.14 + grain * 0.08
        : clamp01(0.32 + bevel * 0.44 + grain * 0.14 + chisel * 0.08 + speck * 0.04);
      heights[pIdx] = h;
      pIdx += 1;

      const base = isMortar
        ? 92 + grain * 18
        : 158 + h * 58 + blockTint + (speck > 0.94 ? 12 : speck < 0.06 ? -14 : 0);
      albedoData[offset] = clampByte(base + 1);
      albedoData[offset + 1] = clampByte(base + 2);
      albedoData[offset + 2] = clampByte(base + 5);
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

function createUnderwaterCausticTexture(scene: Scene): RawTexture {
  const size = 128;
  const data = new Uint8Array(size * size * 4);
  let offset = 0;
  for (let py = 0; py < size; py += 1) {
    const v = py / size;
    for (let px = 0; px < size; px += 1) {
      const u = px / size;
      const n1 = periodicValueNoise(u, v, 6, 31);
      const n2 = periodicValueNoise(u, v, 12, 47);
      const ridgeA = 1 - Math.abs(Math.sin((u * 4 + v * 2.5 + n1 * 1.15) * Math.PI * 2));
      const ridgeB = 1 - Math.abs(Math.sin((u * 2.5 - v * 4.5 + n2 * 1.2) * Math.PI * 2));
      const web = Math.pow(clamp01(ridgeA * 0.56 + ridgeB * 0.56), 2.5);
      data[offset] = 135;
      data[offset + 1] = 248;
      data[offset + 2] = 255;
      data[offset + 3] = clampByte(web * 245);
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
  tex.name = "primal-underwater-caustic-tex";
  tex.hasAlpha = true;
  tex.wrapU = Texture.WRAP_ADDRESSMODE;
  tex.wrapV = Texture.WRAP_ADDRESSMODE;
  tex.uScale = 3.5;
  tex.vScale = 3.5;
  return tex;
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

/**
 * Nudges any palm/jungle tree that falls directly inside the narrow title-camera -> Green Obelisk
 * sightline corridor so `01-title.png` always frames an unobstructed Obelisk landmark.
 */
function computeSightlineSafeRenderPos(
  kind: ResourceNodeKind,
  x: number,
  y: number,
  z: number,
): { readonly x: number; readonly y: number; readonly z: number } {
  if (kind !== "palm-tree" || z < -70 || z > 22) {
    return { x, y, z };
  }
  // Sightline A: shifted title camera (3.8, -69.5) -> Green Obelisk (0, 68)
  const rayAX = 3.8 * ((OBELISK_POS.z - z) / (OBELISK_POS.z - -69.5));
  // Sightline B: legacy title camera (-14, -74) -> Green Obelisk (0, 68)
  const rayBX = -14 * ((OBELISK_POS.z - z) / (OBELISK_POS.z - -74));

  const dxA = x - rayAX;
  const dxB = x - rayBX;

  if (Math.abs(dxA) < 3.6) {
    const dir = dxA >= 0 ? 1 : -1;
    const nudgedX = rayAX + dir * 4.8;
    return { x: nudgedX, y: sampleTerrainHeight(nudgedX, z), z };
  }
  if (z < -34 && Math.abs(dxB) < 2.6) {
    const dir = dxB >= 0 ? 1 : -1;
    const nudgedX = rayBX + dir * 4.4;
    return { x: nudgedX, y: sampleTerrainHeight(nudgedX, z), z };
  }
  return { x, y, z };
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

/**
 * Builds and synchronizes the 3D Island world, procedural IBL, 24-hour Day–Night + Weather lighting rig,
 * 3-Obelisk skyline, animated ocean & organic shore foam, ThinInstance foliage & shadows,
 * compiled `.glb` resource nodes, placed structures, and beacons.
 */
export class PrimalWorldBuilder {
  private readonly scene: Scene;
  private readonly catalog: PrimalModelCatalog;
  private readonly worldRoot: TransformNode;

  // 4-Light steady Babylon budget (all 4 lights stay permanently enabled — intensity=0 when off -> ZERO shader recompile spikes!)
  private readonly hemiLight: HemisphericLight;
  private readonly sunLight: DirectionalLight;
  private readonly campfireLight: PointLight;
  private readonly torchLight: PointLight;
  private campfireLightActive = false;
  private torchLightActive = false;
  private pointLightToggleGeneration = 0;

  // Player-centered 1024x1024 directional ShadowGenerator (null safely in headless NullEngine)
  // Reserved strictly for hero dinos, placed camp structures/stations, and the 3P survivor.
  private shadowGenerator: ShadowGenerator | null = null;
  private readonly shadowCasters = new Set<AbstractMesh>();
  private readonly structureShadowCasters = new Set<AbstractMesh>();
  private readonly activeDynamicShadowCasters = new Set<AbstractMesh>();
  private shadowCastersDirty = false;
  private lastShadowFilterX = Number.NaN;
  private lastShadowFilterZ = Number.NaN;
  private lastShadowFilterTime = Number.NEGATIVE_INFINITY;
  private lastShadowSnapX = Number.NaN;
  private lastShadowSnapY = Number.NaN;
  private lastShadowSnapZ = Number.NaN;

  // Procedural IBL & tracked disposables
  private readonly environmentTex: BaseTexture;
  private readonly textures: BaseTexture[] = [];
  private readonly materials: StandardMaterial[] = [];
  private readonly staticMeshes: Mesh[] = [];
  private readonly fallbackMaterials: StandardMaterial[] = [];

  // Shared environment materials & animated meshes
  private readonly skyDomeMat: StandardMaterial;
  private readonly horizonBandMat: StandardMaterial;
  private readonly cloudMat: StandardMaterial;
  private readonly cloudMesh: Mesh;
  private readonly starfieldMat: StandardMaterial;
  private readonly starfieldMesh: Mesh;
  private readonly terrainMat: StandardMaterial;
  private readonly waterMat: StandardMaterial;
  private readonly waterRippleTex: RawTexture;
  private readonly waterNormalTex: RawTexture;
  private readonly waterReflectionFresnel: FresnelParameters;
  private readonly shoreFoamMat: StandardMaterial;
  private readonly shoreFoamTex: RawTexture;
  private readonly sunDiscMesh: Mesh;
  private readonly sunCoronaMat: StandardMaterial;
  private readonly moonDiscMesh: Mesh;
  private readonly obeliskRingMeshes: Mesh[] = [];
  private readonly obeliskTerminalRing: Mesh;
  private readonly volcanoSmokePuffs: InstancedMesh[] = [];
  private readonly pteranodons: SoaringPteranodon[] = [];

  // Underwater immersion visuals (terrain-draped 12x12 caustic mesh + forward rising breath bubbles)
  private readonly underwaterCausticsMesh: Mesh;
  private readonly underwaterCausticsTex: RawTexture;
  private readonly underwaterCausticPositions: Float32Array;
  private lastCausticAnchorX = Number.NaN;
  private lastCausticAnchorZ = Number.NaN;
  private readonly underwaterBubblesRoot: TransformNode;
  private readonly underwaterBubblesMesh: Mesh;
  private readonly underwaterBubbleMatrices: Float32Array;
  private underwaterVisualActive = false;

  // Highland Artifact Cave group (distance-culled > 55m from cave) & pedestal crystal
  private readonly artifactCaveRoot: TransformNode;
  private readonly artifactCaveCrystal: Mesh;
  private lastArtifactCaveReady = true;
  private lastArtifactCaveVisible = true;

  // Weather Rain VFX & lightning/wet-terrain state
  private readonly rainRoot: TransformNode;
  private readonly rainLayerA: Mesh;
  private readonly rainLayerB: AbstractMesh;
  private lastTerrainWet = false;
  private lastLightningActive = false;

  // Campfire fire-pool decal & batched rising ember/smoke particles
  private readonly firePoolMat: StandardMaterial;
  private readonly campfireParticlesRoot: TransformNode;
  private readonly campfireEmbersMesh: Mesh;
  private readonly campfireEmberMatrices: Float32Array;
  private readonly campfireSmokes: InstancedMesh[] = [];

  // Grounded ThinInstance contact shadow discs beneath props & structures (distance-filtered <= 75m)
  private readonly propShadowsMesh: Mesh;
  private readonly propShadowMatrices: Float32Array;
  private propShadowsDirty = false;

  // Single-mesh distance-filtered ThinInstance ground cover (pebbles/driftwood <= 80m, grass <= 72m + 2.6m structure clearance)
  private readonly pebbleMesh: Mesh;
  private readonly pebbleMatrices: Float32Array;
  private readonly pebbleAnchors: readonly GroundPropAnchor[];
  private readonly grassTuftsMesh: Mesh;
  private readonly grassTuftMatrices: Float32Array;
  private readonly grassTuftAnchors: readonly GroundPropAnchor[];
  private readonly driftwoodMesh: Mesh;
  private readonly driftwoodMatrices: Float32Array;
  private readonly driftwoodAnchors: readonly GroundPropAnchor[];
  private grassTuftsDirty = false;
  private groundClutterDirty = false;
  private lastPropFilterX = Number.NaN;
  private lastPropFilterZ = Number.NaN;

  // Alien Obelisk visual slot
  private readonly obeliskRoot: TransformNode;
  private obeliskInstance: ModelInstance | null = null;
  private obeliskFallbacks: Mesh[] = [];
  private obeliskUsingCompiled = false;

  // Prototype meshes & disposable fallback materials (purged once .glb models load)
  private boulderProto: Mesh | null;
  private bushFoliageProto: Mesh | null;
  private bushBerryProto: Mesh | null;
  private readonly beachStoneProto: Mesh;
  private readonly metalRockProto: Mesh;
  private readonly metalVeinProto: Mesh;
  private readonly pearlShellProto: Mesh;
  private readonly pearlCoreProto: Mesh;
  private boulderFallbackMat: StandardMaterial | null = null;
  private bushFallbackMat: StandardMaterial | null = null;
  private berryFallbackMat: StandardMaterial | null = null;
  private palmFallbackTrunkMat: StandardMaterial | null;
  private palmFallbackCrownMat: StandardMaterial | null;
  private jungleFallbackTrunkMat: StandardMaterial | null;
  private jungleFallbackCrownMat: StandardMaterial | null;
  private campfireFallbackStoneMat: StandardMaterial | null;
  private campfireFallbackWoodMat: StandardMaterial | null;
  private campfireFlameMat: StandardMaterial | null;
  private hutFallbackTimberMat: StandardMaterial | null;
  private hutFallbackThatchMat: StandardMaterial | null;
  private storageBoxWoodMat: StandardMaterial | null;
  private storageBoxIronMat: StandardMaterial | null;
  private beaconFallbackHullMat: StandardMaterial | null;
  private stationFallbackStoneMat: StandardMaterial | null;
  private stationFallbackMetalMat: StandardMaterial | null;
  private stationFallbackEmberMat: StandardMaterial | null;
  private fieldJournalFallbackStoneMat: StandardMaterial | null;

  // Shared modular structure tier materials (unfrozen 4-light so campfire & torch wash walls)
  private readonly modularTierMats: Readonly<Record<StructureTier, StandardMaterial>>;
  private readonly modularTrimMat: StandardMaterial;
  private readonly modularDoorMat: StandardMaterial;
  private readonly fieldJournalAuraMat: StandardMaterial;
  private readonly beaconTierMats: Readonly<Record<BeaconTier, StandardMaterial>>;

  // Dynamic world collections reconciled with PrimalSnapshot
  private readonly resourceBatches = new Map<ResourceBatchKey, ResourceNodeBatch>();
  private readonly nodeVisuals = new Map<string, ResourceNodeVisual>();
  private readonly structureVisuals = new Map<string, StructureVisual>();
  private readonly beaconVisuals = new Map<string, BeaconVisual>();
  private readonly fieldJournalVisuals = new Map<string, FieldJournalVisual>();
  private readonly seenStructureIds = new Set<string>();
  private lastNodesRef: readonly ResourceNodeSnapshot[] | null = null;
  private activeShakingCount = 0;

  // Death beacon & structure placement ghost (all 11 StructureKinds)
  private readonly deathBeaconRoot: TransformNode;
  private readonly deathBeaconDiamond: Mesh;
  private readonly placementRoot: TransformNode;
  private readonly placementGhostMat: StandardMaterial;
  private readonly placementGhosts: Readonly<Record<StructureKind, Mesh>>;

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

  constructor(scene: Scene, catalog: PrimalModelCatalog) {
    this.scene = scene;
    this.catalog = catalog;
    this.worldRoot = new TransformNode("primal-world-root", scene);

    // Procedural IBL environment texture so PBR metals & structures never render pitch-black
    this.environmentTex = createIslandEnvironmentIbl(scene);
    scene.environmentTexture = this.environmentTex;
    scene.environmentIntensity = 0.68;

    // ACES Filmic tone mapping for rich cinematic highlights, deep shadows & atmospheric depth
    const ip = scene.imageProcessingConfiguration;
    ip.toneMappingEnabled = true;
    ip.toneMappingType = ImageProcessingConfiguration.TONEMAPPING_ACES;
    ip.contrast = 1.24;
    ip.exposure = 1.08;

    // Fog & clear color initialized to tropical morning (synced seamlessly to lower horizon haze)
    scene.fogMode = Scene.FOGMODE_LINEAR;
    scene.fogStart = 64;
    scene.fogEnd = 235;
    scene.fogColor = Color3.FromHexString("#c6dff2");
    scene.clearColor = new Color4(0.122, 0.345, 0.69, 1);

    // 1. Hemispheric Sky/Ground Light (permanently enabled)
    this.hemiLight = new HemisphericLight("primal-hemi", new Vector3(0.1, 1, 0.1), scene);
    this.hemiLight.intensity = 0.42;

    // 2. Directional Sun / Moon Light (permanently enabled, with tight player-centered shadow frustum)
    this.sunLight = new DirectionalLight(
      "primal-sun",
      new Vector3(-0.54, -0.72, -0.44).normalize(),
      scene,
    );
    this.sunLight.intensity = 1.88;
    this.sunLight.shadowMinZ = 1;
    this.sunLight.shadowMaxZ = 120;
    this.sunLight.autoCalcShadowZBounds = false;
    this.sunLight.autoUpdateExtends = false;
    this.sunLight.shadowOrthoScale = 0;
    this.sunLight.orthoLeft = -SHADOW_ORTHO_HALF;
    this.sunLight.orthoRight = SHADOW_ORTHO_HALF;
    this.sunLight.orthoTop = SHADOW_ORTHO_HALF;
    this.sunLight.orthoBottom = -SHADOW_ORTHO_HALF;
    this.sunLight.position.set(30, 56, -40);

    // Create 1024x1024 fast hardware PCF directional ShadowGenerator only on real WebGL2 engines (skipped safely in NullEngine)
    if (canUseWebGlEnvironment(scene)) {
      const sg = new ShadowGenerator(SHADOW_MAP_SIZE, this.sunLight);
      sg.usePercentageCloserFiltering = true;
      sg.filteringQuality = SHADOW_FILTERING_QUALITY;
      sg.frustumEdgeFalloff = SHADOW_FRUSTUM_EDGE_FALLOFF;
      sg.bias = 0.0008;
      sg.normalBias = 0.025;
      sg.darkness = 0.18;
      this.shadowGenerator = sg;
    }

    // 3. Steady-State Campfire / Forge PointLight (permanently enabled at intensity=0 when off -> zero shader recompile!)
    this.campfireLight = new PointLight("primal-campfire-light", new Vector3(0, -100, 0), scene);
    this.campfireLight.diffuse = COLOR_CAMPFIRE_LIGHT.clone();
    this.campfireLight.specular = COLOR_CAMPFIRE_SPEC.clone();
    this.campfireLight.range = CAMPFIRE_LIGHT_RANGE;
    this.campfireLight.intensity = 0;

    // 4. Steady-State Held Torch PointLight (permanently enabled at intensity=0 when off -> zero shader recompile!)
    this.torchLight = new PointLight("primal-torch-light", new Vector3(0, -100, 0), scene);
    this.torchLight.diffuse = COLOR_TORCH_LIGHT.clone();
    this.torchLight.specular = COLOR_TORCH_SPEC.clone();
    this.torchLight.range = TORCH_LIGHT_RANGE;
    this.torchLight.intensity = 0;

    // Sky dome, atmospheric horizon haze, starfield, sun corona + moon disc, feathered billboard cumulus clouds
    const sky = this.buildSkyAndClouds();
    this.skyDomeMat = sky.skyDomeMat;
    this.horizonBandMat = sky.horizonBandMat;
    this.cloudMat = sky.cloudMat;
    this.cloudMesh = sky.cloudMesh;
    this.starfieldMat = sky.starfieldMat;
    this.starfieldMesh = sky.starfieldMesh;
    this.sunDiscMesh = sky.sunDisc;
    this.sunCoronaMat = sky.sunCoronaMat;
    this.moonDiscMesh = sky.moonDisc;

    // Static indexed smooth Island terrain (receives directional shadows) + reflective normal-mapped Fresnel ocean + organic shore foam
    this.terrainMat = this.buildIslandTerrain();
    const ocean = this.buildOceanAndSeabed();
    this.waterMat = ocean.waterMat;
    this.waterRippleTex = ocean.waterRippleTex;
    this.waterNormalTex = ocean.waterNormalTex;
    this.waterReflectionFresnel = ocean.waterReflectionFresnel;
    this.shoreFoamMat = ocean.shoreFoamMat;
    this.shoreFoamTex = ocean.shoreFoamTex;

    // Underwater immersion terrain-draped caustic mesh & forward rising breath bubbles
    const underwater = this.buildUnderwaterVisuals();
    this.underwaterCausticsMesh = underwater.causticsMesh;
    this.underwaterCausticsTex = underwater.causticsTex;
    this.underwaterCausticPositions = underwater.causticPositions;
    this.underwaterBubblesRoot = underwater.bubblesRoot;
    this.underwaterBubblesMesh = underwater.bubblesMesh;
    this.underwaterBubbleMatrices = underwater.bubbleMatrices;

    // Shared procedural PBR textures (tracked in this.textures for guaranteed zero-leak disposal)
    const woodGrainTex = createWoodGrainTexture(scene);
    const basaltTex = createVolcanicBasaltTextures(scene);
    const stoneTex = createStratifiedStoneTextures(scene);
    const metalOreTex = createMetallicOreTextures(scene);
    const grassCutoutTex = createMeadowGrassCutoutTexture(scene);
    const thatchTex = createWovenThatchTextures(scene);
    const dressedStoneTex = createDressedStoneTextures(scene);
    this.textures.push(
      woodGrainTex,
      basaltTex.albedoTex,
      basaltTex.normalTex,
      stoneTex.albedoTex,
      stoneTex.normalTex,
      metalOreTex.albedoTex,
      metalOreTex.normalTex,
      grassCutoutTex,
      thatchTex.albedoTex,
      thatchTex.normalTex,
      dressedStoneTex.albedoTex,
      dressedStoneTex.normalTex,
    );

    // Horizon landmarks: textured basalt volcanic peak + distant Red & Blue Obelisks + soaring Pteranodons + Artifact Cave
    this.buildDistantVolcanicPeak(basaltTex);
    this.buildDistantObelisks();
    this.buildSoaringPteranodons();
    const artifactCave = this.buildArtifactCave(basaltTex);
    this.artifactCaveRoot = artifactCave.root;
    this.artifactCaveCrystal = artifactCave.crystal;

    // Deterministic single-mesh distance-filtered ThinInstance ground clutter (coastal pebbles/shells, alpha-cutout meadow grass & driftwood)
    const groundCover = this.buildThinInstanceGroundCover(woodGrainTex, stoneTex, grassCutoutTex);
    this.pebbleMesh = groundCover.pebbleMesh;
    this.pebbleMatrices = groundCover.pebbleMatrices;
    this.pebbleAnchors = groundCover.pebbleAnchors;
    this.grassTuftsMesh = groundCover.grassTuftsMesh;
    this.grassTuftMatrices = groundCover.grassTuftMatrices;
    this.grassTuftAnchors = groundCover.grassTuftAnchors;
    this.driftwoodMesh = groundCover.driftwoodMesh;
    this.driftwoodMatrices = groundCover.driftwoodMatrices;
    this.driftwoodAnchors = groundCover.driftwoodAnchors;
    this.rebuildGroundClutterMatrices(PLAYER_SPAWN.x, PLAYER_SPAWN.z);
    this.rebuildGrassTuftMatrices(PLAYER_SPAWN.x, PLAYER_SPAWN.z);

    // Shared grounded contact shadow ThinInstance mesh
    const shadows = this.buildPropShadowBatch();
    this.propShadowsMesh = shadows.mesh;
    this.propShadowMatrices = shadows.matrices;

    // Rain weather streak volume & campfire ember/smoke pool
    const rain = this.buildRainVolume();
    this.rainRoot = rain.root;
    this.rainLayerA = rain.layerA;
    this.rainLayerB = rain.layerB;

    const firePoolTex = createRadialSoftTexture(
      scene,
      "primal-fire-pool-tex",
      255,
      138,
      44,
      0.42,
      1.75,
    );
    this.textures.push(firePoolTex);
    this.firePoolMat = this.createEmissiveMat("primal-fire-pool-mat", "#ff8c2a", false, 0.78);
    this.firePoolMat.opacityTexture = firePoolTex;
    this.firePoolMat.zOffset = -1;

    const campfireParticles = this.buildCampfireParticlePool();
    this.campfireParticlesRoot = campfireParticles.root;
    this.campfireEmbersMesh = campfireParticles.embersMesh;
    this.campfireEmberMatrices = campfireParticles.emberMatrices;

    // Disposable fallback materials (purged once compiled .glb models load)
    this.palmFallbackTrunkMat = this.createFallbackLitMat("primal-palm-fb-trunk", "#6e5840", 4);
    this.palmFallbackCrownMat = this.createFallbackLitMat("primal-palm-fb-crown", "#4d7c2b", 4);
    this.jungleFallbackTrunkMat = this.createFallbackLitMat("primal-jungle-fb-trunk", "#4d3d2c", 4);
    this.jungleFallbackCrownMat = this.createFallbackLitMat("primal-jungle-fb-crown", "#2b4d1d", 4);
    this.campfireFallbackStoneMat = this.createFallbackLitMat("primal-camp-fb-stone", "#5b6268", 4);
    this.campfireFallbackWoodMat = this.createFallbackLitMat("primal-camp-fb-wood", "#4a3322", 4);
    this.campfireFlameMat = this.createFallbackEmissiveMat("primal-camp-flame", "#ff9a2e", false);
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
    const thatchTierMat = this.createLitMat("primal-modular-thatch-mat", "#d2b476", 4, false);
    thatchTierMat.diffuseTexture = thatchTex.albedoTex;
    thatchTierMat.bumpTexture = thatchTex.normalTex;
    thatchTierMat.specularColor = new Color3(0.03, 0.028, 0.022);
    thatchTierMat.specularPower = 10;
    const woodTierMat = this.createLitMat("primal-modular-wood-mat", "#8c613b", 4, false);
    woodTierMat.diffuseTexture = woodGrainTex;
    const stoneTierMat = this.createLitMat("primal-modular-stone-mat", "#9aa4ad", 4, false);
    stoneTierMat.diffuseTexture = dressedStoneTex.albedoTex;
    stoneTierMat.bumpTexture = dressedStoneTex.normalTex;
    stoneTierMat.specularColor = new Color3(0.055, 0.058, 0.062);
    stoneTierMat.specularPower = 14;
    this.modularTierMats = {
      thatch: thatchTierMat,
      wood: woodTierMat,
      stone: stoneTierMat,
    };
    this.modularTrimMat = this.createLitMat("primal-modular-trim-mat", "#5d3e24", 4, false);
    this.modularTrimMat.diffuseTexture = woodGrainTex;
    this.modularDoorMat = this.createLitMat("primal-modular-door-mat", "#7f5532", 4, false);
    this.modularDoorMat.diffuseTexture = woodGrainTex;

    this.fieldJournalAuraMat = this.createEmissiveMat(
      "primal-note-aura-mat",
      "#4fe8ff",
      true,
      0.24,
    );

    this.beaconTierMats = {
      white: this.createEmissiveMat("primal-beacon-white", SUPPLY_BEACON_COLORS.white, true, 0.28),
      green: this.createEmissiveMat("primal-beacon-green", SUPPLY_BEACON_COLORS.green, true, 0.3),
      blue: this.createEmissiveMat("primal-beacon-blue", SUPPLY_BEACON_COLORS.blue, true, 0.3),
      gold: this.createEmissiveMat("primal-beacon-gold", SUPPLY_BEACON_COLORS.gold, true, 0.32),
    };

    // Instanced resource prototypes (including smooth textured beach-stone, metal-node & seabed silica-pearl)
    const protos = this.buildResourcePrototypes(stoneTex, metalOreTex);
    this.boulderProto = protos.boulderProto;
    this.bushFoliageProto = protos.bushFoliageProto;
    this.bushBerryProto = protos.bushBerryProto;
    this.beachStoneProto = protos.beachStoneProto;
    this.metalRockProto = protos.metalRockProto;
    this.metalVeinProto = protos.metalVeinProto;
    this.pearlShellProto = protos.pearlShellProto;
    this.pearlCoreProto = protos.pearlCoreProto;

    // Towering Alien Obelisk landmark on northern plateau
    const obelisk = this.buildObeliskLandmark();
    this.obeliskRoot = obelisk.root;
    this.obeliskTerminalRing = obelisk.terminalRing;

    // Reusable Death Beacon shaft + grounded leather survivor backpack
    const death = this.buildDeathBeacon();
    this.deathBeaconRoot = death.root;
    this.deathBeaconDiamond = death.diamond;

    // Reusable Structure Placement Ghost (all 11 structure kinds)
    const ghost = this.buildPlacementGhost();
    this.placementRoot = ghost.root;
    this.placementGhostMat = ghost.mat;
    this.placementGhosts = ghost.ghosts;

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
    readonly dynamicMaxDist: number;
    readonly structureMaxDist: number;
  } {
    return {
      mapSize: SHADOW_MAP_SIZE,
      filteringQuality: this.shadowGenerator?.filteringQuality ?? SHADOW_FILTERING_QUALITY,
      frustumEdgeFalloff: this.shadowGenerator?.frustumEdgeFalloff ?? SHADOW_FRUSTUM_EDGE_FALLOFF,
      dynamicMaxDist: SHADOW_CASTER_MAX_DIST,
      structureMaxDist: STRUCTURE_SHADOW_CASTER_MAX_DIST,
    };
  }

  getActiveShadowCasterCount(): number {
    return this.activeDynamicShadowCasters.size;
  }

  getActiveDynamicShadowCasterCount(): number {
    return this.activeDynamicShadowCasters.size;
  }

  getStaticShadowCasterCount(): number {
    return 0;
  }

  isShadowCasterActive(mesh: AbstractMesh): boolean {
    return this.activeDynamicShadowCasters.has(mesh);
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
    return this.campfireLight;
  }

  getActiveLightCount(): number {
    let count = 0;
    if (this.hemiLight.isEnabled()) count += 1;
    if (this.sunLight.isEnabled()) count += 1;
    if (this.campfireLight.isEnabled()) count += 1;
    if (this.torchLight.isEnabled()) count += 1;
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
   * Upgrades procedural fallback meshes (Obelisk, Palm/Jungle Trees, Boulders, Berry Bushes,
   * Campfires, Thatch Huts, Storage Boxes, Supply Beacons) to compiled `.glb` instances once
   * `PrimalModelCatalog` finishes loading.
   */
  rebuildFromModels(): void {
    if (this.disposed) {
      return;
    }

    // 1. Upgrade Alien Obelisk
    if (!this.obeliskUsingCompiled && this.catalog.isLoaded("alien-obelisk")) {
      const inst = this.catalog.instantiate("alien-obelisk", {
        namePrefix: "primal-obelisk-glb",
        freezeWorldMatrix: false,
      });
      if (inst) {
        inst.root.parent = this.obeliskRoot;
        inst.root.position.set(0, 0, 0);
        inst.freeze();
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

    // 2. Upgrade Resource Node ThinInstance Batches (palm-tree, jungle-tree, island-boulder, berry-bush)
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
    this.lastNodesRef = null;

    // 3. Upgrade existing placed Structures
    for (const st of this.structureVisuals.values()) {
      const modelId = getStructureModelId(st.kind);
      if (st.usingCompiled || !modelId || !this.catalog.isLoaded(modelId)) {
        continue;
      }
      this.upgradeStructureVisual(st);
    }

    // 4. Upgrade existing Supply Beacons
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

    // 4b. Upgrade existing Field Journal ruin chests
    if (this.catalog.isLoaded("field-journal")) {
      for (const note of this.fieldJournalVisuals.values()) {
        if (!note.usingCompiled) {
          this.upgradeFieldJournalVisual(note);
        }
      }
    }

    // 5. Purge unused procedural fallback prototypes & materials once compiled .glb models replace them
    this.disposeUpgradedFallbackResources();

    // 6. Resync active dynamic lights onto all newly loaded AssetContainer source meshes
    this.catalog.resyncContainerLights();

    if (this.catalog.areModelsReady() && this.catalog.getLoadedCount() > 0) {
      this.modelsUpgraded = true;
    }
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
      if (this.campfireFlameMat) {
        this.campfireFlameMat.dispose();
        this.campfireFlameMat = null;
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
    if (this.disposed) {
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

    // 2. Animate sky elements: drifting clouds, twinkling stars, ocean ripples, shore foam, volcano smoke, Pteranodons
    this.cloudMesh.rotation.y = elapsedSeconds * 0.0045;
    if (this.lastStarsEnabled && !this.underwaterVisualActive) {
      const baseStarAlpha = clamp01((this.lastMoonVisible - 0.12) * 1.15);
      this.starfieldMat.alpha = baseStarAlpha * (0.82 + Math.sin(elapsedSeconds * 2.1) * 0.18);
    }

    this.waterRippleTex.uOffset = (elapsedSeconds * 0.022) % 1;
    this.waterRippleTex.vOffset =
      (elapsedSeconds * 0.015 + Math.sin(elapsedSeconds * 0.4) * 0.008) % 1;
    this.waterNormalTex.uOffset = (((-elapsedSeconds * 0.016) % 1) + 1) % 1;
    this.waterNormalTex.vOffset =
      (elapsedSeconds * 0.021 + Math.cos(elapsedSeconds * 0.35) * 0.007) % 1;
    this.shoreFoamTex.uOffset = (elapsedSeconds * 0.014) % 1;
    this.shoreFoamTex.vOffset = Math.sin(elapsedSeconds * 1.1) * 0.035;
    const foamNightScale = 1 - this.lastMoonVisible * 0.42;
    this.shoreFoamMat.alpha = (0.6 + Math.sin(elapsedSeconds * 1.45) * 0.05) * foamNightScale;

    this.animateVolcanoAndPteranodons(elapsedSeconds);
    this.syncWeatherVfx(snapshot, elapsedSeconds);

    // 3. Animate Obelisk rotating cyan energy rings & terminal pulse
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
    this.obeliskTerminalRing.scaling.set(pulseScale, pulseScale, pulseScale);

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
      this.deathBeaconRoot.setEnabled(deathActive);
      this.lastDeathBeaconActive = deathActive;
    }
    if (deathActive) {
      this.deathBeaconRoot.position.set(
        snapshot.deathBeacon.x,
        snapshot.deathBeacon.y,
        snapshot.deathBeacon.z,
      );
      this.deathBeaconDiamond.rotation.y = elapsedSeconds * 2.2;
      this.deathBeaconDiamond.position.y = 2.4 + Math.sin(elapsedSeconds * 3.1) * 0.35;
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
  ): StandardMaterial {
    const mat = new StandardMaterial(name, this.scene);
    mat.disableLighting = true;
    mat.diffuseColor = COLOR_BLACK.clone();
    mat.specularColor = COLOR_BLACK.clone();
    mat.emissiveColor = Color3.FromHexString(hex);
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

  private buildSkyAndClouds(): {
    readonly skyDomeMat: StandardMaterial;
    readonly horizonBandMat: StandardMaterial;
    readonly cloudMat: StandardMaterial;
    readonly cloudMesh: Mesh;
    readonly starfieldMat: StandardMaterial;
    readonly starfieldMesh: Mesh;
    readonly sunDisc: Mesh;
    readonly sunCoronaMat: StandardMaterial;
    readonly moonDisc: Mesh;
  } {
    const skyDomeMat = this.createEmissiveMat("primal-sky-dome-mat", "#1f58b0", false, 1, false);
    skyDomeMat.backFaceCulling = false;

    const skyDome = CreateSphere("primal-sky-dome", { diameter: 380, segments: 14 }, this.scene);
    skyDome.material = skyDomeMat;
    skyDome.isPickable = false;
    skyDome.alphaIndex = -6;
    skyDome.parent = this.worldRoot;
    skyDome.computeWorldMatrix(true);
    skyDome.freezeWorldMatrix();
    this.staticMeshes.push(skyDome);

    // Multi-stop vertical atmospheric horizon-to-zenith haze gradient (zero hard sky seams)
    const gradRows = 64;
    const gradData = new Uint8Array(gradRows * 4);
    for (let row = 0; row < gradRows; row += 1) {
      const v = row / (gradRows - 1);
      // Dense luminous horizon haze below v=0.26 fading gracefully through mid-sky to transparent zenith
      const fade = v <= 0.24 ? 1 : Math.pow(Math.max(0, 1 - (v - 0.24) / 0.76), 1.65);
      const alphaByte = Math.round(fade * 244);
      const idx = row * 4;
      gradData[idx] = 255;
      gradData[idx + 1] = 255;
      gradData[idx + 2] = 255;
      gradData[idx + 3] = alphaByte;
    }
    const horizonOpacityTex = RawTexture.CreateRGBATexture(
      gradData,
      1,
      gradRows,
      this.scene,
      false,
      false,
    );
    horizonOpacityTex.name = "primal-horizon-gradient-tex";
    horizonOpacityTex.hasAlpha = true;
    horizonOpacityTex.wrapU = RawTexture.CLAMP_ADDRESSMODE;
    horizonOpacityTex.wrapV = RawTexture.CLAMP_ADDRESSMODE;
    this.textures.push(horizonOpacityTex);

    const horizonBandMat = this.createEmissiveMat(
      "primal-horizon-band-mat",
      "#cbe3f5",
      false,
      0.99,
      false,
    );
    horizonBandMat.opacityTexture = horizonOpacityTex;
    horizonBandMat.disableDepthWrite = true;
    const horizonBand = CreateCylinder(
      "primal-horizon-band",
      { height: 200, diameterTop: 356, diameterBottom: 356, tessellation: 24, cap: Mesh.NO_CAP },
      this.scene,
    );
    horizonBand.position.y = 66;
    horizonBand.material = horizonBandMat;
    horizonBand.isPickable = false;
    horizonBand.alphaIndex = -5;
    horizonBand.parent = this.worldRoot;
    horizonBand.computeWorldMatrix(true);
    horizonBand.freezeWorldMatrix();
    this.staticMeshes.push(horizonBand);

    // Twinkling night starfield dome (160 ThinInstance stars in 1 draw call, disabled during daytime)
    // Use a 4-tri tetrahedron (640 tris total) rather than CreateIcoSphere(subdivisions: 0), which
    // Babylon falls back to subdivisions: 4 (320 tris × 160 = 51,200 tris!).
    const starfieldMat = this.createEmissiveMat(
      "primal-starfield-mat",
      "#e2f0ff",
      false,
      0.9,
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

    // Sun disc + additive HDR atmospheric glare corona (fog disabled BEFORE freezing)
    const sunMat = this.createEmissiveMat("primal-sun-disc-mat", "#fff8dc", true, 1, false);
    const sunDisc = CreateSphere("primal-sun-disc", { diameter: 14, segments: 10 }, this.scene);
    sunDisc.material = sunMat;
    sunDisc.isPickable = false;
    sunDisc.alphaIndex = -4;
    sunDisc.parent = this.worldRoot;
    this.staticMeshes.push(sunDisc);

    const sunCoronaTex = createSunCoronaTexture(this.scene);
    this.textures.push(sunCoronaTex);
    const sunCoronaMat = new StandardMaterial("primal-sun-corona-mat", this.scene);
    sunCoronaMat.disableLighting = true;
    sunCoronaMat.diffuseColor = COLOR_BLACK.clone();
    sunCoronaMat.specularColor = COLOR_BLACK.clone();
    sunCoronaMat.diffuseTexture = sunCoronaTex;
    sunCoronaMat.useAlphaFromDiffuseTexture = true;
    sunCoronaMat.emissiveColor = Color3.FromHexString("#fff0cc");
    sunCoronaMat.alpha = 0.92;
    sunCoronaMat.alphaMode = Constants.ALPHA_ADD;
    sunCoronaMat.disableDepthWrite = true;
    sunCoronaMat.backFaceCulling = false;
    sunCoronaMat.fogEnabled = false;
    this.materials.push(sunCoronaMat);

    const sunCorona = CreatePlane("primal-sun-corona", { size: 78 }, this.scene);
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

    // Soft painterly alpha-feathered volumetric cumulus cloud billboards (32 quads = 64 tris, 1 ThinInstance draw call)
    const cloudTex = createCumulusCloudTexture(this.scene);
    this.textures.push(cloudTex);
    const cloudMat = new StandardMaterial("primal-cloud-mat", this.scene);
    cloudMat.disableLighting = true;
    cloudMat.diffuseColor = COLOR_BLACK.clone();
    cloudMat.specularColor = COLOR_BLACK.clone();
    cloudMat.diffuseTexture = cloudTex;
    cloudMat.useAlphaFromDiffuseTexture = true;
    cloudMat.emissiveColor = Color3.FromHexString("#fffcf5");
    cloudMat.alpha = 0.92;
    cloudMat.disableDepthWrite = true;
    cloudMat.backFaceCulling = false;
    cloudMat.fogEnabled = false;
    this.materials.push(cloudMat);

    const cloudMesh = CreatePlane("primal-clouds", { width: 1, height: 1 }, this.scene);
    cloudMesh.material = cloudMat;
    cloudMesh.isPickable = false;
    cloudMesh.alphaIndex = -2;
    cloudMesh.parent = this.worldRoot;

    const cloudCount = 32;
    const cloudBuf = new Float32Array(cloudCount * 16);
    const cloudRng = createSeededRng(0x434c4f55);
    for (let i = 0; i < cloudCount; i += 1) {
      const isUpperLayer = i >= 20;
      const layerIdx = isUpperLayer ? i - 20 : i;
      const layerTotal = isUpperLayer ? cloudCount - 20 : 20;
      const baseAngle = (layerIdx / layerTotal) * Math.PI * 2 + (isUpperLayer ? 0.27 : 0.08);
      const angle = baseAngle + (cloudRng() - 0.5) * 0.22;
      const dist = isUpperLayer ? 132 + cloudRng() * 38 : 118 + cloudRng() * 38;
      const cx = Math.cos(angle) * dist;
      const cz = Math.sin(angle) * dist;
      const cy = isUpperLayer ? 72 + cloudRng() * 28 : 42 + cloudRng() * 24;
      const width =
        (isUpperLayer ? 54 + cloudRng() * 32 : 42 + cloudRng() * 26) * (i % 2 === 0 ? 1 : -1);
      const height = isUpperLayer ? 22 + cloudRng() * 12 : 20 + cloudRng() * 12;

      // Orient each billboard inward toward the world center with gentle downward tilt so clouds never look edge-on
      const faceYaw = Math.atan2(-cx, -cz) + Math.PI;
      const tiltPitch = -Math.atan2(cy - 14, dist) * 0.42;
      writeTrsToBuffer(cloudBuf, i, cx, cy, cz, tiltPitch, faceYaw, 0, width, height, 1);
    }
    cloudMesh.thinInstanceSetBuffer("matrix", cloudBuf, 16, true);
    cloudMesh.thinInstanceRefreshBoundingInfo(false);
    cloudMesh.alwaysSelectAsActiveMesh = true;
    this.staticMeshes.push(cloudMesh);

    return {
      skyDomeMat,
      horizonBandMat,
      cloudMat,
      cloudMesh,
      starfieldMat,
      starfieldMesh,
      sunDisc,
      sunCoronaMat,
      moonDisc,
    };
  }

  private buildIslandTerrain(): StandardMaterial {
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

    // Indexed 97×97 = 9,409-vertex smooth terrain buffer (saves ~45k duplicate verts vs unindexed soup)
    const vertCount = gridVerts * gridVerts;
    const positions = new Float32Array(vertCount * 3);
    const uvs = new Float32Array(vertCount * 2);
    const colors = new Float32Array(vertCount * 4);
    const indices = new Uint16Array(subs * subs * 6);
    const rgb: [number, number, number] = [0, 0, 0];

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

        positions[p3] = x;
        positions[p3 + 1] = y;
        positions[p3 + 2] = z;

        const p2 = vIdx * 2;
        uvs[p2] = ix / subs;
        uvs[p2 + 1] = vCoord;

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
    vertexData.colors = colors;
    vertexData.indices = indices;
    vertexData.applyToMesh(terrain, false);

    const terrainPbrTex = createTerrainPbrTextures(this.scene);
    this.textures.push(terrainPbrTex.albedoTex, terrainPbrTex.normalTex, terrainPbrTex.specularTex);

    const terrainMat = new StandardMaterial("primal-terrain-mat", this.scene);
    terrainMat.diffuseColor = Color3.White();
    terrainMat.diffuseTexture = terrainPbrTex.albedoTex;
    terrainMat.bumpTexture = terrainPbrTex.normalTex;
    terrainMat.specularTexture = terrainPbrTex.specularTex;
    terrainMat.specularColor = COLOR_TERRAIN_DRY_SPEC.clone();
    terrainMat.specularPower = 10;
    terrainMat.maxSimultaneousLights = 4;
    // Keep terrainMat unfrozen so dynamic campfireLight & torchLight shader defines bind at night
    this.materials.push(terrainMat);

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
    readonly causticsMesh: Mesh;
    readonly causticsTex: RawTexture;
    readonly causticPositions: Float32Array;
    readonly bubblesRoot: TransformNode;
    readonly bubblesMesh: Mesh;
    readonly bubbleMatrices: Float32Array;
  } {
    const causticsTex = createUnderwaterCausticTexture(this.scene);
    this.textures.push(causticsTex);
    const causticsMat = this.createEmissiveMat(
      "primal-underwater-caustics-mat",
      "#7af4ff",
      false,
      0.48,
    );
    causticsMat.opacityTexture = causticsTex;
    causticsMat.alphaMode = Constants.ALPHA_ADD;
    causticsMat.zOffset = -2;
    causticsMat.backFaceCulling = false;
    causticsMat.disableDepthWrite = true;

    const causticsMesh = CreateGround(
      "primal-underwater-caustics",
      {
        width: UNDERWATER_CAUSTIC_SIZE,
        height: UNDERWATER_CAUSTIC_SIZE,
        subdivisions: UNDERWATER_CAUSTIC_SUBDIVISIONS,
        updatable: true,
      },
      this.scene,
    );
    const rawPositions = causticsMesh.getVerticesData("position");
    const causticPositions = rawPositions ? new Float32Array(rawPositions) : new Float32Array(0);
    causticsMesh.material = causticsMat;
    causticsMesh.isPickable = false;
    causticsMesh.alwaysSelectAsActiveMesh = true;
    causticsMesh.alphaIndex = 0;
    causticsMesh.parent = this.worldRoot;
    causticsMesh.setEnabled(false);
    this.staticMeshes.push(causticsMesh);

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
      causticsMesh,
      causticsTex,
      causticPositions,
      bubblesRoot,
      bubblesMesh,
      bubbleMatrices,
    };
  }

  private drapeUnderwaterCaustics(anchorX: number, anchorZ: number): void {
    this.lastCausticAnchorX = anchorX;
    this.lastCausticAnchorZ = anchorZ;
    this.underwaterCausticsMesh.position.set(anchorX, 0, anchorZ);
    const pos = this.underwaterCausticPositions;
    for (let i = 0; i < pos.length; i += 3) {
      const lx = pos[i] ?? 0;
      const lz = pos[i + 2] ?? 0;
      const groundY = sampleTerrainHeight(anchorX + lx, anchorZ + lz);
      pos[i + 1] =
        groundY >= WATER_Y - 0.12
          ? groundY - 0.35
          : Math.min(WATER_Y - 0.12, groundY + UNDERWATER_CAUSTIC_HEIGHT_OFFSET);
    }
    this.underwaterCausticsMesh.updateVerticesData("position", pos, false, false);
  }

  private buildOceanAndSeabed(): {
    readonly waterMat: StandardMaterial;
    readonly waterRippleTex: RawTexture;
    readonly waterNormalTex: RawTexture;
    readonly waterReflectionFresnel: FresnelParameters;
    readonly shoreFoamMat: StandardMaterial;
    readonly shoreFoamTex: RawTexture;
  } {
    const seabedMat = this.createLitMat("primal-seabed-mat", "#0e3148", 2);
    const seabed = CreateGround(
      "primal-seabed",
      { width: OCEAN_SIZE, height: OCEAN_SIZE, subdivisions: 2, updatable: false },
      this.scene,
    );
    seabed.position.y = -2.65;
    seabed.material = seabedMat;
    seabed.isPickable = false;
    seabed.parent = this.worldRoot;
    seabed.computeWorldMatrix(true);
    seabed.freezeWorldMatrix();
    this.staticMeshes.push(seabed);

    const waterRippleTex = createWaterRippleTexture(this.scene);
    const waterNormalTex = createWaterWaveNormalTexture(this.scene);
    this.textures.push(waterRippleTex, waterNormalTex);

    const waterReflectionFresnel = new FresnelParameters();
    waterReflectionFresnel.bias = 0.04;
    waterReflectionFresnel.power = 3.4;
    waterReflectionFresnel.leftColor = COLOR_WATER_FRESNEL_LEFT.clone();
    waterReflectionFresnel.rightColor = new Color3(0.03, 0.06, 0.1);

    const waterMat = new StandardMaterial("primal-water-mat", this.scene);
    waterMat.diffuseColor = Color3.FromHexString("#387890");
    waterMat.diffuseTexture = waterRippleTex;
    waterMat.bumpTexture = waterNormalTex;
    waterMat.reflectionTexture = this.environmentTex;
    waterMat.reflectionFresnelParameters = waterReflectionFresnel;
    waterMat.emissiveColor = COLOR_SURFACE_WATER_EMISSIVE.clone();
    waterMat.specularColor = COLOR_WATER_SPEC_DAY.clone();
    waterMat.specularPower = 128;
    waterMat.alpha = 0.82;
    waterMat.maxSimultaneousLights = 2;
    this.materials.push(waterMat);

    // Custom depth-tinted ocean grid: clear coastal turquoise (#1e828c) -> deep ocean cobalt (#0c2946)
    const subs = OCEAN_SUBDIVISIONS;
    const half = OCEAN_SIZE * 0.5;
    const step = OCEAN_SIZE / subs;
    const gridVerts = subs + 1;
    const vertCount = gridVerts * gridVerts;
    const positions = new Float32Array(vertCount * 3);
    const normals = new Float32Array(vertCount * 3);
    const uvs = new Float32Array(vertCount * 2);
    const colors = new Float32Array(vertCount * 4);
    const indices = new Uint32Array(subs * subs * 6);

    let vIdx = 0;
    for (let iz = 0; iz <= subs; iz += 1) {
      const z = -half + iz * step;
      for (let ix = 0; ix <= subs; ix += 1) {
        const x = -half + ix * step;
        const dist = Math.hypot(x, z);
        const coastR = sampleCoastRadius(x, z);
        const terrainY = sampleTerrainHeight(x, z);

        // Shallow turquoise (#1e828c) along coastline shelf & Emerald Jungle river -> deep cobalt (#0c2946) offshore
        const shelfDepth = clamp01((dist - (coastR - 4)) / 32);
        const depthT = terrainY > -0.95 ? 0 : smoothstep01(shelfDepth);
        const r = lerp(0.118, 0.047, depthT);
        const g = lerp(0.51, 0.161, depthT);
        const b = lerp(0.549, 0.275, depthT);

        const p3 = vIdx * 3;
        positions[p3] = x;
        positions[p3 + 1] = WATER_Y;
        positions[p3 + 2] = z;
        normals[p3] = 0;
        normals[p3 + 1] = 1;
        normals[p3 + 2] = 0;

        const p2 = vIdx * 2;
        uvs[p2] = ix / subs;
        uvs[p2 + 1] = iz / subs;

        const p4 = vIdx * 4;
        colors[p4] = r;
        colors[p4 + 1] = g;
        colors[p4 + 2] = b;
        colors[p4 + 3] = 1;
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
    waterData.uvs = uvs;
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
    const shoreFoamTex = createShoreFoamTexture(this.scene);
    this.textures.push(shoreFoamTex);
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
      fUvs[i0 * 2] = frac * 28;
      fUvs[i0 * 2 + 1] = 0;

      fPos[i1 * 3] = cosA * rOuter;
      fPos[i1 * 3 + 1] = WATER_Y + 0.085;
      fPos[i1 * 3 + 2] = sinA * rOuter;
      fNorm[i1 * 3] = 0;
      fNorm[i1 * 3 + 1] = 1;
      fNorm[i1 * 3 + 2] = 0;
      fUvs[i1 * 2] = frac * 28;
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
      waterRippleTex,
      waterNormalTex,
      waterReflectionFresnel,
      shoreFoamMat,
      shoreFoamTex,
    };
  }

  private buildDistantVolcanicPeak(basaltTex: SurfaceTexturePair): void {
    const peakMat = this.createLitMat("primal-volcano-mat", "#7d8a94", 2, false);
    peakMat.diffuseTexture = basaltTex.albedoTex;
    peakMat.bumpTexture = basaltTex.normalTex;
    peakMat.specularColor = new Color3(0.05, 0.055, 0.06);
    peakMat.specularPower = 14;
    peakMat.freeze();

    const darkCragMat = this.createLitMat("primal-volcano-crag-mat", "#626e78", 2, false);
    darkCragMat.diffuseTexture = basaltTex.albedoTex;
    darkCragMat.bumpTexture = basaltTex.normalTex;
    darkCragMat.specularColor = new Color3(0.045, 0.05, 0.055);
    darkCragMat.specularPower = 14;
    darkCragMat.freeze();

    const peak = CreateCylinder(
      "primal-distant-volcano",
      { height: 44, diameterTop: 10, diameterBottom: 58, tessellation: 18, subdivisions: 4 },
      this.scene,
    );
    sculptCaveColumnMesh(peak, 801, 0.08);
    scaleMeshUvs(peak, 2.5, 1.8);
    peak.position.set(78, 19.5, 98);
    peak.material = peakMat;
    peak.isPickable = false;
    peak.parent = this.worldRoot;
    peak.computeWorldMatrix(true);
    peak.freezeWorldMatrix();
    this.staticMeshes.push(peak);

    // Jagged rocky volcanic flank crags (merge adjacent dark basalt flank crags into 1 static mesh)
    const darkCragParts: Mesh[] = [];
    const cragSpecs: readonly {
      readonly name: string;
      readonly x: number;
      readonly y: number;
      readonly z: number;
      readonly h: number;
      readonly db: number;
      readonly dt: number;
    }[] = [
      { name: "primal-volcano-crag-1", x: 64, y: 12.5, z: 92, h: 28, db: 30, dt: 4 },
      { name: "primal-volcano-crag-2", x: 92, y: 11.0, z: 88, h: 25, db: 26, dt: 3.5 },
      { name: "primal-distant-ridge", x: -86, y: 10.5, z: 94, h: 26, db: 44, dt: 6 },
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
          tessellation: 14,
          subdivisions: 3,
        },
        this.scene,
      );
      sculptCaveColumnMesh(m, 811 + ci * 17, 0.1);
      scaleMeshUvs(m, 2, 1.4);
      m.position.set(crag.x, crag.y, crag.z);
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

    // Subtle crimson volcanic caldera rim glow
    const calderaMat = this.createEmissiveMat("primal-volcano-caldera-mat", "#ff5428", true, 0.72);
    const caldera = CreateTorus(
      "primal-volcano-caldera",
      { diameter: 8.4, thickness: 1.25, tessellation: 16 },
      this.scene,
    );
    caldera.position.set(78, 41.2, 98);
    caldera.material = calderaMat;
    caldera.isPickable = false;
    caldera.parent = this.worldRoot;
    caldera.computeWorldMatrix(true);
    caldera.freezeWorldMatrix();
    this.staticMeshes.push(caldera);

    // 3 slow-drifting soft translucent volcanic ash-mist puffs (1 instanced GPU draw call)
    const smokeMat = new StandardMaterial("primal-volcano-smoke-mat", this.scene);
    smokeMat.disableLighting = false;
    smokeMat.maxSimultaneousLights = 2;
    smokeMat.diffuseColor = Color3.FromHexString("#b8c2cc");
    smokeMat.emissiveColor = Color3.FromHexString("#7b8896");
    smokeMat.specularColor = COLOR_BLACK.clone();
    smokeMat.alpha = 0.14;
    smokeMat.disableDepthWrite = true;
    smokeMat.freeze();
    this.materials.push(smokeMat);

    const smokeProto = CreateIcoSphere(
      "primal-volcano-smoke-proto",
      { radius: 3.9, subdivisions: 2, flat: false },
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
      puff.position.set(78, 44 + i * 7, 98);
      puff.rotation.y = i * 2.1;
      puff.isPickable = false;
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

    const caveRockMat = this.createLitMat("primal-artifact-cave-rock-mat", "#8a95a0", 4, false);
    caveRockMat.diffuseTexture = basaltTex.albedoTex;
    caveRockMat.bumpTexture = basaltTex.normalTex;
    caveRockMat.specularColor = new Color3(0.11, 0.125, 0.14);
    caveRockMat.specularPower = 24;

    const cavePedestalMat = this.createLitMat(
      "primal-artifact-cave-pedestal-mat",
      "#9aa6b2",
      4,
      false,
    );
    cavePedestalMat.diffuseTexture = basaltTex.albedoTex;
    cavePedestalMat.bumpTexture = basaltTex.normalTex;
    cavePedestalMat.specularColor = new Color3(0.12, 0.14, 0.16);
    cavePedestalMat.specularPower = 26;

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

  private buildDistantObelisks(): void {
    const hullMat = this.createLitMat("primal-distant-obelisk-hull", "#3d4e5e", 2, false);
    hullMat.emissiveColor = Color3.FromHexString("#16202b");
    hullMat.fogEnabled = false;
    hullMat.freeze();

    const plinthMat = this.createLitMat("primal-distant-obelisk-plinth", "#3a454f", 2, false);
    plinthMat.emissiveColor = Color3.FromHexString("#0e151c");
    plinthMat.freeze();

    for (const ob of DISTANT_OBELISKS) {
      const coreMat = this.createEmissiveMat(
        `primal-distant-obelisk-core-${ob.id}`,
        ob.colorHex,
        true,
        0.96,
        false,
      );
      const beamInnerMat = this.createEmissiveMat(
        `primal-distant-obelisk-beam-inner-${ob.id}`,
        ob.colorHex,
        true,
        0.74,
        false,
      );
      const beamOuterMat = this.createEmissiveMat(
        `primal-distant-obelisk-beam-${ob.id}`,
        ob.colorHex,
        true,
        0.34,
        false,
      );

      // 1. Grounded coastal cliff island plinth & stepped basalt terrace rising out of the sea
      const plinthParts: Mesh[] = [];
      const islandH = ob.y + 5.5;
      const islandBase = CreateCylinder(
        `primal-distant-obelisk-isle-${ob.id}`,
        { height: islandH, diameterTop: 20, diameterBottom: 46, tessellation: 8 },
        this.scene,
      );
      islandBase.position.set(ob.x, islandH * 0.5 - 2.2, ob.z);
      islandBase.computeWorldMatrix(true);
      plinthParts.push(islandBase);

      const terrace = CreateCylinder(
        `primal-distant-obelisk-terrace-${ob.id}`,
        { height: 3.6, diameterTop: 12.5, diameterBottom: 17.5, tessellation: 6 },
        this.scene,
      );
      terrace.position.set(ob.x, ob.y + 4.2, ob.z);
      terrace.computeWorldMatrix(true);
      plinthParts.push(terrace);

      const mergedPlinth = Mesh.MergeMeshes(plinthParts, true, true, undefined, false, false);
      if (mergedPlinth) {
        mergedPlinth.name = `primal-distant-obelisk-plinth-${ob.id}`;
        mergedPlinth.material = plinthMat;
        mergedPlinth.isPickable = false;
        mergedPlinth.parent = this.worldRoot;
        mergedPlinth.computeWorldMatrix(true);
        mergedPlinth.freezeWorldMatrix();
        this.staticMeshes.push(mergedPlinth);
      }

      // 2. Iconic floating monolith ribs framing an open glowing core waist (merged into 1 mesh)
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

        // Outward-leaning plaza standing stone flanking the grounded terrace
        const stone = CreateCylinder(
          `primal-distant-obelisk-monolith-${ob.id}-${String(i)}`,
          { height: 7.5, diameterTop: 0.65, diameterBottom: 2.1, tessellation: 4 },
          this.scene,
        );
        stone.position.set(ob.x + ca * 7.6, ob.y + 7.4, ob.z + sa * 7.6);
        stone.rotation.z = -ca * 0.22;
        stone.rotation.x = sa * 0.22;
        stone.computeWorldMatrix(true);
        hullParts.push(stone);
      }

      const spire = Mesh.MergeMeshes(hullParts, true, true, undefined, false, false);
      if (spire) {
        spire.name = `primal-distant-obelisk-${ob.id}`;
        spire.material = hullMat;
        spire.isPickable = false;
        spire.parent = this.worldRoot;
        spire.computeWorldMatrix(true);
        spire.freezeWorldMatrix();
        this.staticMeshes.push(spire);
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
        core.parent = this.worldRoot;
        core.computeWorldMatrix(true);
        core.freezeWorldMatrix();
        this.staticMeshes.push(core);
      }

      // 4. Crisp double-layer vertical skybeam (bright plasma core + soft outer aura, fog disabled)
      const innerBeam = CreateCylinder(
        `primal-distant-obelisk-beam-inner-mesh-${ob.id}`,
        { height: 185, diameterTop: 1.5, diameterBottom: 2.6, tessellation: 8 },
        this.scene,
      );
      innerBeam.position.set(ob.x, ob.y + 98, ob.z);
      innerBeam.material = beamInnerMat;
      innerBeam.isPickable = false;
      innerBeam.parent = this.worldRoot;
      innerBeam.computeWorldMatrix(true);
      innerBeam.freezeWorldMatrix();
      this.staticMeshes.push(innerBeam);

      const beam = CreateCylinder(
        `primal-distant-obelisk-beam-mesh-${ob.id}`,
        { height: 185, diameterTop: 4.0, diameterBottom: 6.8, tessellation: 8 },
        this.scene,
      );
      beam.position.set(ob.x, ob.y + 98, ob.z);
      beam.material = beamOuterMat;
      beam.isPickable = false;
      beam.parent = this.worldRoot;
      beam.computeWorldMatrix(true);
      beam.freezeWorldMatrix();
      this.staticMeshes.push(beam);
    }
  }

  private buildSoaringPteranodons(): void {
    const bodyMat = this.createLitMat("primal-pteranodon-mat", "#2c3842", 2);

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
    grassCutoutTex: RawTexture,
  ): {
    readonly pebbleMesh: Mesh;
    readonly pebbleMatrices: Float32Array;
    readonly pebbleAnchors: readonly GroundPropAnchor[];
    readonly grassTuftsMesh: Mesh;
    readonly grassTuftMatrices: Float32Array;
    readonly grassTuftAnchors: readonly GroundPropAnchor[];
    readonly driftwoodMesh: Mesh;
    readonly driftwoodMatrices: Float32Array;
    readonly driftwoodAnchors: readonly GroundPropAnchor[];
  } {
    const rng = createSeededRng(0x41524b47);

    // 1. ~225 smooth rounded 8-tri coastal beach pebbles & shells (1 single ThinInstance mesh, distance-filtered <= 80m)
    // Outward winding + upward-biased smooth normals + warm coastal limestone/shell albedo (#c8bea8)
    const pebbleMat = this.createLitMat("primal-beach-pebbles-mat", "#c8bea8", 4, false);
    pebbleMat.diffuseTexture = stoneTex.albedoTex;
    pebbleMat.bumpTexture = stoneTex.normalTex;
    pebbleMat.specularColor = new Color3(0.028, 0.026, 0.024);
    pebbleMat.specularPower = 12;

    const pebbleMesh = new Mesh("primal-beach-pebbles", this.scene);
    const pebblePos = new Float32Array([
      // Top sunlit pebble/shell crown
      0, 0.135, 0,
      // 4 asymmetric rounded rim vertices
      0.17, 0.052, 0.02, -0.01, 0.058, 0.155, -0.165, 0.048, -0.025, 0.02, 0.054, -0.16,
      // Shallow grounded base vertex
      0, -0.005, 0,
    ]);
    // Outward left-handed Babylon winding so crown triangles face +Y (never inverted/dark)
    const pebbleIdx = new Uint16Array([
      0, 1, 2, 0, 2, 3, 0, 3, 4, 0, 4, 1, 5, 2, 1, 5, 3, 2, 5, 4, 3, 5, 1, 4,
    ]);
    const pebbleNorm = new Float32Array(pebblePos.length);
    VertexData.ComputeNormals(pebblePos, pebbleIdx, pebbleNorm);
    // Gently bias smooth rim normals upward so low sun angles stay warm sun-kissed limestone
    for (let vi = 1; vi <= 4; vi += 1) {
      const nIdx = vi * 3;
      const nx = pebbleNorm[nIdx] ?? 0;
      const ny = (pebbleNorm[nIdx + 1] ?? 0) + 0.42;
      const nz = pebbleNorm[nIdx + 2] ?? 0;
      const inv = 1 / (Math.hypot(nx, ny, nz) || 1);
      pebbleNorm[nIdx] = nx * inv;
      pebbleNorm[nIdx + 1] = ny * inv;
      pebbleNorm[nIdx + 2] = nz * inv;
    }
    const pebbleUvs = new Float32Array([
      0.5, 0.5, 0.95, 0.5, 0.5, 0.95, 0.05, 0.5, 0.5, 0.05, 0.5, 0.5,
    ]);
    const pebbleCols = new Float32Array([
      0.98, 0.96, 0.91, 1, 0.91, 0.88, 0.82, 1, 0.93, 0.9, 0.84, 1, 0.89, 0.86, 0.8, 1, 0.91, 0.88,
      0.82, 1, 0.82, 0.79, 0.73, 1,
    ]);
    const pebbleData = new VertexData();
    pebbleData.positions = pebblePos;
    pebbleData.normals = pebbleNorm;
    pebbleData.uvs = pebbleUvs;
    pebbleData.colors = pebbleCols;
    pebbleData.indices = pebbleIdx;
    pebbleData.applyToMesh(pebbleMesh, false);
    pebbleMesh.material = pebbleMat;
    pebbleMesh.isPickable = false;
    pebbleMesh.alwaysSelectAsActiveMesh = false;
    pebbleMesh.parent = this.worldRoot;

    const targetPebbles = 225;
    const pebbleAnchors: GroundPropAnchor[] = [];
    let attempts = 0;
    while (pebbleAnchors.length < targetPebbles && attempts < targetPebbles * 14) {
      attempts += 1;
      const x = (rng() * 2 - 1) * 78;
      const z = -86 + rng() * 56;
      if (Math.hypot(x, z) > 86) continue;
      const y = sampleTerrainHeight(x, z);
      if (y < 0.14 || y > 2.65) continue;
      const isShell = pebbleAnchors.length % 3 === 0;
      const sx = isShell ? 0.55 + rng() * 0.75 : 0.7 + rng() * 1.15;
      const sy = isShell ? 0.24 + rng() * 0.18 : 0.36 + rng() * 0.32;
      const sz = isShell ? 0.65 + rng() * 0.8 : 0.65 + rng() * 1.05;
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
      });
    }
    const pebbleMatrices = new Float32Array(Math.max(1, pebbleAnchors.length) * 16);
    pebbleMesh.thinInstanceCount = 0;
    pebbleMesh.thinInstanceSetBuffer("matrix", pebbleMatrices, 16, false);
    pebbleMesh.thinInstanceCount = 0;
    pebbleMesh.isVisible = false;
    pebbleMesh.setEnabled(false);
    pebbleMesh.computeWorldMatrix(true);
    pebbleMesh.freezeWorldMatrix();
    this.staticMeshes.push(pebbleMesh);

    // 2. ~760 layered alpha-cutout tropical meadow grass & fern clumps on 1 single ThinInstance mesh
    // (distance-filtered <= 72m around player, 2.6m cleared around placed structures, 9m Artifact Cave corridor excluded)
    const grassMat = this.createLitMat("primal-grass-tufts-mat", "#ffffff", 4, false);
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
      const hw = c % 2 === 0 ? 0.58 : 0.52;
      const h = c % 2 === 0 ? 0.72 : 0.64;
      const flare = c % 2 === 0 ? 0.08 : -0.08;
      const shade = c % 2 === 0 ? 1.0 : 0.92;
      const base = c * 4;

      // Bottom-left (v=0 root AO)
      tPos.push(-cosA * hw, 0, -sinA * hw);
      tNorm.push(-cosA * 0.25, 0.94, -sinA * 0.25);
      tUv.push(0, 0);
      tCol.push(0.72 * shade, 0.76 * shade, 0.68 * shade, 1);

      // Bottom-right (v=0 root AO)
      tPos.push(cosA * hw, 0, sinA * hw);
      tNorm.push(cosA * 0.25, 0.94, sinA * 0.25);
      tUv.push(1, 0);
      tCol.push(0.72 * shade, 0.76 * shade, 0.68 * shade, 1);

      // Top-right (v=1 sunlit tips, gently flared outward so aerial/mounted views see lush volume)
      tPos.push(cosA * (hw * 1.12) + perpX * flare, h, sinA * (hw * 1.12) + perpZ * flare);
      tNorm.push(cosA * 0.28 + perpX * 0.14, 0.92, sinA * 0.28 + perpZ * 0.14);
      tUv.push(1, 1);
      tCol.push(1.0 * shade, 1.0 * shade, 0.95 * shade, 1);

      // Top-left (v=1 sunlit tips)
      tPos.push(-cosA * (hw * 1.12) + perpX * flare, h, -sinA * (hw * 1.12) + perpZ * flare);
      tNorm.push(-cosA * 0.28 + perpX * 0.14, 0.92, -sinA * 0.28 + perpZ * 0.14);
      tUv.push(0, 1);
      tCol.push(1.0 * shade, 1.0 * shade, 0.95 * shade, 1);

      tIdx.push(base, base + 1, base + 2, base, base + 2, base + 3);
    }
    tuftData.positions = tPos;
    tuftData.normals = tNorm;
    tuftData.uvs = tUv;
    tuftData.colors = tCol;
    tuftData.indices = tIdx;

    const targetTufts = 760;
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
    while (grassTuftAnchors.length < targetTufts && attempts < targetTufts * 16) {
      attempts += 1;
      const x = (rng() * 2 - 1) * 82;
      const z = -66 + rng() * 124;
      if (Math.hypot(x, z) > 84) continue;
      if (Math.hypot(x - OBELISK_POS.x, z - OBELISK_POS.z) < 16.5) continue;
      // Keep the flat South Beach starter camp clearing tidy around PLAYER_SPAWN
      if (Math.hypot(x - PLAYER_SPAWN.x, z - PLAYER_SPAWN.z) < 7.5) continue;
      // Exclude Artifact Cave entrance-to-pedestal basalt corridor (9m clearance)
      const tSeg = clamp01(((x - caveEx) * caveDx + (z - caveEz) * caveDz) / caveLenSq);
      const caveDistX = x - (caveEx + caveDx * tSeg);
      const caveDistZ = z - (caveEz + caveDz * tSeg);
      if (caveDistX * caveDistX + caveDistZ * caveDistZ < caveClearanceSq) continue;
      const y = sampleTerrainHeight(x, z);
      if (y < 0.9) continue;
      // Shorter breezy coastal dune tufts near South Beach; dense lush tropical meadow carpet inland
      const isSouthBeachFlat = z < -44;
      const s = isSouthBeachFlat ? 0.68 + rng() * 0.42 : 0.92 + rng() * 0.72;
      const sy = s * (isSouthBeachFlat ? 0.65 + rng() * 0.25 : 0.88 + rng() * 0.44);
      const rx = (rng() - 0.5) * 0.12;
      const ry = rng() * Math.PI * 2;
      const rz = (rng() - 0.5) * 0.12;
      const yPos = y - 0.04;
      grassTuftAnchors.push({ x, y: yPos, z, rx, ry, rz, sx: s, sy, sz: s });
    }

    const grassTuftsMesh = new Mesh("primal-grass-tufts", this.scene);
    tuftData.applyToMesh(grassTuftsMesh, false);
    grassTuftsMesh.material = grassMat;
    grassTuftsMesh.parent = this.worldRoot;
    grassTuftsMesh.isPickable = false;
    grassTuftsMesh.alwaysSelectAsActiveMesh = false;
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
    const driftwoodMat = this.createLitMat("primal-beach-driftwood-mat", "#a99a82", 4, false);
    driftwoodMat.diffuseTexture = woodGrainTex;
    driftwoodMat.specularColor = new Color3(0.06, 0.055, 0.05);
    driftwoodMat.specularPower = 12;

    const driftParts: Mesh[] = [];
    const mainTrunk = CreateCylinder(
      "primal-drift-trunk",
      { height: 2.35, diameterTop: 0.22, diameterBottom: 0.36, tessellation: 8 },
      this.scene,
    );
    mainTrunk.rotation.z = Math.PI * 0.5;
    mainTrunk.position.set(0, 0.12, 0);
    mainTrunk.computeWorldMatrix(true);
    driftParts.push(mainTrunk);

    const bentTip = CreateCylinder(
      "primal-drift-tip",
      { height: 0.95, diameterTop: 0.12, diameterBottom: 0.22, tessellation: 7 },
      this.scene,
    );
    bentTip.rotation.z = Math.PI * 0.5 - 0.18;
    bentTip.rotation.y = 0.22;
    bentTip.position.set(-1.52, 0.16, 0.09);
    bentTip.computeWorldMatrix(true);
    driftParts.push(bentTip);

    const stubBranch = CreateCylinder(
      "primal-drift-stub",
      { height: 0.62, diameterTop: 0.07, diameterBottom: 0.15, tessellation: 6 },
      this.scene,
    );
    stubBranch.rotation.z = 0.72;
    stubBranch.rotation.x = 0.45;
    stubBranch.position.set(0.32, 0.26, 0.14);
    stubBranch.computeWorldMatrix(true);
    driftParts.push(stubBranch);

    const driftwoodMesh =
      Mesh.MergeMeshes(driftParts, true, true, undefined, false, false) ??
      CreateCylinder(
        "primal-beach-driftwood",
        { height: 2.3, diameterTop: 0.2, diameterBottom: 0.34, tessellation: 8 },
        this.scene,
      );
    driftwoodMesh.name = "primal-beach-driftwood";
    driftwoodMesh.material = driftwoodMat;
    driftwoodMesh.isPickable = false;
    driftwoodMesh.alwaysSelectAsActiveMesh = false;
    driftwoodMesh.receiveShadows = true;
    driftwoodMesh.parent = this.worldRoot;

    const targetDriftwood = 28;
    const driftwoodAnchors: GroundPropAnchor[] = [];
    attempts = 0;
    while (driftwoodAnchors.length < targetDriftwood && attempts < targetDriftwood * 24) {
      attempts += 1;
      const x = (rng() * 2 - 1) * 76;
      const z = -88 + rng() * 54;
      if (Math.hypot(x, z) > 85) continue;
      if (Math.hypot(x - PLAYER_SPAWN.x, z - PLAYER_SPAWN.z) < 5.5) continue;
      if (Math.hypot(x - OBELISK_POS.x, z - OBELISK_POS.z) < 16.5) continue;
      const tSeg = clamp01(((x - caveEx) * caveDx + (z - caveEz) * caveDz) / caveLenSq);
      const caveDistX = x - (caveEx + caveDx * tSeg);
      const caveDistZ = z - (caveEz + caveDz * tSeg);
      if (caveDistX * caveDistX + caveDistZ * caveDistZ < caveClearanceSq) continue;
      const y = sampleTerrainHeight(x, z);
      if (y < 0.24 || y > 2.25) continue;
      const lenScale = 0.75 + rng() * 0.85;
      const thickScale = 0.72 + rng() * 0.55;
      driftwoodAnchors.push({
        x,
        y: y - 0.02,
        z,
        rx: (rng() - 0.5) * 0.1,
        ry: rng() * Math.PI * 2,
        rz: (rng() - 0.5) * 0.08,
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
      pebbleAnchors,
      grassTuftsMesh,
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
    this.groundClutterDirty = false;
    this.rebuildFilteredAnchorBatch(
      this.pebbleMesh,
      this.pebbleMatrices,
      this.pebbleAnchors,
      playerX,
      playerZ,
      GROUND_CLUTTER_CULL_RADIUS_SQ,
    );
    this.rebuildFilteredAnchorBatch(
      this.driftwoodMesh,
      this.driftwoodMatrices,
      this.driftwoodAnchors,
      playerX,
      playerZ,
      GROUND_CLUTTER_CULL_RADIUS_SQ,
    );
  }

  private rebuildGrassTuftMatrices(playerX: number, playerZ: number): void {
    this.grassTuftsDirty = false;
    const clearRadiusSq = 2.6 * 2.6;
    const anchors = this.grassTuftAnchors;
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
        this.grassTuftMatrices,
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

    this.commitDynamicThinInstanceMesh(this.grassTuftsMesh, activeCount);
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
        this.propShadowMatrices,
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
        this.propShadowMatrices,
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

    this.commitDynamicThinInstanceMesh(this.propShadowsMesh, count);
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

    const emberMat = this.createEmissiveMat("primal-campfire-ember-mat", "#ffbe42", true);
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

    // ThinInstance-batched rising embers (10 embers in 1 draw call, zero per-frame allocations)
    const embersMesh = CreateBox("primal-campfire-embers", { size: 0.058 }, this.scene);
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
    const stoneMat = this.createLitMat("primal-beach-stone-mat", "#9aa1a7", 4, false);
    stoneMat.diffuseTexture = stoneTex.albedoTex;
    stoneMat.bumpTexture = stoneTex.normalTex;
    stoneMat.specularColor = new Color3(0.038, 0.038, 0.036);
    stoneMat.specularPower = 14;
    const beachStoneProto = CreateIcoSphere(
      "primal-beach-stone-proto",
      { radius: 0.36, subdivisions: 2, flat: false },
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
    const metalRockMat = this.createLitMat("primal-metal-node-rock-mat", "#596168", 4, false);
    metalRockMat.diffuseTexture = stoneTex.albedoTex;
    metalRockMat.bumpTexture = stoneTex.normalTex;
    metalRockMat.specularColor = new Color3(0.14, 0.15, 0.17);
    metalRockMat.specularPower = 22;
    const metalRockProto = CreateIcoSphere(
      "primal-metal-node-rock-proto",
      { radius: 1.08, subdivisions: 1, flat: false },
      this.scene,
    );
    sculptOrganicRockMesh(metalRockProto, 319, 0.2, 0.16, 0.18, 0.16, 0.28);
    metalRockProto.scaling.set(1.22, 0.92, 1.08);
    metalRockProto.material = metalRockMat;
    metalRockProto.isPickable = false;
    metalRockProto.setEnabled(false);
    metalRockProto.parent = this.worldRoot;
    this.staticMeshes.push(metalRockProto);

    const metalVeinMat = this.createLitMat("primal-metal-node-vein-mat", "#dec172", 4, false);
    metalVeinMat.diffuseTexture = metalOreTex.albedoTex;
    metalVeinMat.bumpTexture = metalOreTex.normalTex;
    metalVeinMat.specularColor = Color3.FromHexString("#ffebb0");
    metalVeinMat.specularPower = 54;
    metalVeinMat.emissiveColor = Color3.FromHexString("#221706");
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
        { radius: 1, subdivisions: 1, flat: false },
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
    metalVeinProto.material = metalVeinMat;
    metalVeinProto.isPickable = false;
    metalVeinProto.setEnabled(false);
    metalVeinProto.parent = this.worldRoot;
    this.staticMeshes.push(metalVeinProto);

    // Seabed silica-pearl giant clam: fluted pale-teal bivalve shell + luminous emissive pearl core
    const pearlShellMat = this.createLitMat("primal-silica-pearl-shell-mat", "#7c949c", 4, false);
    const shellParts: Mesh[] = [];
    const lowerShell = CreateIcoSphere(
      "primal-pearl-shell-lower",
      { radius: 0.56, subdivisions: 1, flat: true },
      this.scene,
    );
    lowerShell.scaling.set(1.22, 0.32, 1.05);
    lowerShell.position.set(0, 0.16, 0);
    lowerShell.computeWorldMatrix(true);
    shellParts.push(lowerShell);

    const upperShell = CreateIcoSphere(
      "primal-pearl-shell-upper",
      { radius: 0.54, subdivisions: 1, flat: true },
      this.scene,
    );
    upperShell.scaling.set(1.18, 0.28, 1.0);
    upperShell.position.set(0, 0.52, -0.22);
    upperShell.rotation.x = -0.68;
    upperShell.computeWorldMatrix(true);
    shellParts.push(upperShell);

    const mergedShell = Mesh.MergeMeshes(shellParts, true, true, undefined, false, false);
    const pearlShellProto =
      mergedShell ??
      CreateIcoSphere(
        "primal-silica-pearl-shell-proto",
        { radius: 0.52, subdivisions: 1, flat: true },
        this.scene,
      );
    pearlShellProto.name = "primal-silica-pearl-shell-proto";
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
      metalVeinProto,
      pearlShellProto,
      pearlCoreProto,
    };
  }

  private buildObeliskLandmark(): { readonly root: TransformNode; readonly terminalRing: Mesh } {
    const root = new TransformNode("primal-obelisk-root", this.scene);
    root.position.set(OBELISK_POS.x, OBELISK_PLATEAU_Y, OBELISK_POS.z);
    root.parent = this.worldRoot;

    // Towering translucent emerald-cyan vertical sky beam (visible from South Beach spawn!)
    const beamMat = this.createEmissiveMat("primal-obelisk-beam-mat", "#52f0b8", true, 0.25, false);
    const beam = CreateCylinder(
      "primal-obelisk-sky-beam",
      { height: 135, diameterTop: 1.4, diameterBottom: 2.8, tessellation: 12 },
      this.scene,
    );
    beam.position.y = 76;
    beam.material = beamMat;
    beam.isPickable = false;
    beam.parent = root;
    beam.computeWorldMatrix(true);
    beam.freezeWorldMatrix();
    this.staticMeshes.push(beam);

    // 3 slowly counter-rotating glowing energy rings (alien-obelisk.glb has zero static rings)
    const ringMat = this.createEmissiveMat("primal-obelisk-ring-mat", "#4be8cc", true);
    const ringConfigs: readonly {
      readonly y: number;
      readonly diameter: number;
      readonly thickness: number;
    }[] = [
      { y: 12.5, diameter: 8.6, thickness: 0.26 },
      { y: 16.5, diameter: 6.6, thickness: 0.22 },
      { y: 20.5, diameter: 4.8, thickness: 0.18 },
    ];
    for (let i = 0; i < ringConfigs.length; i += 1) {
      const cfg = ringConfigs[i];
      if (!cfg) continue;
      const ring = CreateTorus(
        `primal-obelisk-halo-${String(i)}`,
        { diameter: cfg.diameter, thickness: cfg.thickness, tessellation: 6 },
        this.scene,
      );
      ring.position.y = cfg.y;
      ring.material = ringMat;
      ring.isPickable = false;
      ring.parent = root;
      this.obeliskRingMeshes.push(ring);
      this.staticMeshes.push(ring);
    }

    // Glowing Tribute Terminal console ring on south front of pedestal
    const terminalRing = CreateTorus(
      "primal-obelisk-terminal-ring",
      { diameter: 2.2, thickness: 0.14, tessellation: 6 },
      this.scene,
    );
    terminalRing.position.set(0, 1.3, -4.4);
    terminalRing.rotation.x = Math.PI * 0.25;
    terminalRing.material = ringMat;
    terminalRing.isPickable = false;
    terminalRing.parent = root;
    this.staticMeshes.push(terminalRing);

    const compiled = this.catalog.instantiate("alien-obelisk", {
      namePrefix: "primal-obelisk-glb",
    });
    if (compiled) {
      compiled.root.parent = root;
      compiled.freeze();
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
      pedestal.parent = root;

      const spire = CreateCylinder(
        "primal-obelisk-fb-spire",
        { height: 21, diameterTop: 0.35, diameterBottom: 4.8, tessellation: 6 },
        this.scene,
      );
      spire.position.y = 13.5;
      spire.material = obsidianMat;
      spire.isPickable = false;
      spire.parent = root;

      this.obeliskFallbacks.push(pedestal, spire);
    }

    return { root, terminalRing };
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

    const dir = this.sunLight.direction;
    this.sunLight.position.set(snapX - dir.x * 58, snapY - dir.y * 58, snapZ - dir.z * 58);
  }

  private syncAtmosphereAndUnderwater(snapshot: PrimalSnapshot, elapsedSeconds: number): void {
    const underwater = snapshot.player.underwater;

    if (underwater !== this.underwaterVisualActive) {
      this.underwaterVisualActive = underwater;
      this.underwaterCausticsMesh.setEnabled(underwater);
      this.underwaterBubblesRoot.setEnabled(underwater);
      this.waterMat.backFaceCulling = !underwater;
      this.waterReflectionFresnel.isEnabled = !underwater;
      if (underwater) {
        this.waterMat.emissiveColor.copyFrom(COLOR_UNDERWATER_WATER_EMISSIVE);
        if (this.lastSunEnabled !== false) {
          this.sunDiscMesh.setEnabled(false);
          this.lastSunEnabled = false;
        }
        if (this.lastMoonEnabled !== false) {
          this.moonDiscMesh.setEnabled(false);
          this.lastMoonEnabled = false;
        }
        if (this.lastStarsEnabled !== false) {
          this.starfieldMesh.setEnabled(false);
          this.lastStarsEnabled = false;
        }
        if (this.shadowGenerator) {
          this.shadowGenerator.darkness = 0.85;
        }
      } else {
        this.waterMat.emissiveColor.copyFrom(COLOR_SURFACE_WATER_EMISSIVE);
        this.lastCausticAnchorX = Number.NaN;
        this.lastCausticAnchorZ = Number.NaN;
        // Force immediate surface sky/fog/light re-application on surfacing
        this.lastLightingMinute = -1;
      }
    }

    if (underwater) {
      const depthT = clamp01((WATER_Y - snapshot.player.y) / 4.5);
      Color3.LerpToRef(COLOR_UNDERWATER_SHALLOW, COLOR_UNDERWATER_DEEP, depthT, SCRATCH_UW_FOG);
      this.scene.fogStart = 4;
      this.scene.fogEnd = 38;
      this.scene.fogColor.copyFrom(SCRATCH_UW_FOG);
      this.scene.clearColor.set(SCRATCH_UW_FOG.r, SCRATCH_UW_FOG.g, SCRATCH_UW_FOG.b, 1);
      this.skyDomeMat.emissiveColor.copyFrom(SCRATCH_UW_FOG);
      this.horizonBandMat.emissiveColor.copyFrom(SCRATCH_UW_FOG);
      this.scene.environmentIntensity = 0.42;

      this.hemiLight.diffuse.copyFrom(COLOR_UNDERWATER_LIGHT);
      this.hemiLight.groundColor.copyFrom(COLOR_UNDERWATER_GND);
      this.hemiLight.intensity = lerp(0.68, 0.46, depthT);

      this.sunLight.diffuse.copyFrom(COLOR_UNDERWATER_LIGHT);
      this.sunLight.specular.copyFrom(COLOR_UNDERWATER_LIGHT);
      this.sunLight.intensity = lerp(0.55, 0.3, depthT);

      // Terrain-draped 12x12 seabed caustic lace (re-draped in-place whenever diver swims > 2m)
      const sinYaw = Math.sin(snapshot.player.yaw);
      const cosYaw = Math.cos(snapshot.player.yaw);
      const causticAnchorX = snapshot.player.x + sinYaw * 3.5;
      const causticAnchorZ = snapshot.player.z + cosYaw * 3.5;
      const cdx = causticAnchorX - this.lastCausticAnchorX;
      const cdz = causticAnchorZ - this.lastCausticAnchorZ;
      if (
        Number.isNaN(this.lastCausticAnchorX) ||
        Number.isNaN(this.lastCausticAnchorZ) ||
        cdx * cdx + cdz * cdz > UNDERWATER_CAUSTIC_REDRAPE_DIST_SQ
      ) {
        this.drapeUnderwaterCaustics(causticAnchorX, causticAnchorZ);
      }
      this.underwaterCausticsTex.uOffset = (elapsedSeconds * 0.065) % 1;
      this.underwaterCausticsTex.vOffset =
        (elapsedSeconds * 0.048 + Math.sin(elapsedSeconds * 0.7) * 0.02) % 1;

      // Rising pearlescent breath bubbles forward of camera eye (1.65–4.5m ahead, zero allocations)
      const eyeY = Math.max(
        sampleTerrainHeight(snapshot.player.x, snapshot.player.z) + 0.35,
        snapshot.player.y + PLAYER_EYE_HEIGHT,
      );
      this.underwaterBubblesRoot.position.set(snapshot.player.x, eyeY, snapshot.player.z);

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
        writeTrsToBuffer(this.underwaterBubbleMatrices, i, bx, by, bz, 0, 0, 0, s, s, s);
      }
      this.underwaterBubblesMesh.thinInstanceBufferUpdated("matrix");
      return;
    }

    this.applyDayNightLighting(snapshot.timeMinutes, snapshot.weather, elapsedSeconds);
  }

  private applyDayNightLighting(
    timeMinutes: number,
    weather: WeatherKind,
    elapsedSeconds: number,
  ): void {
    const wrapped = ((timeMinutes % DAY_MINUTES) + DAY_MINUTES) % DAY_MINUTES;
    const wetNow = weather === "rain";
    if (wetNow !== this.lastTerrainWet) {
      this.lastTerrainWet = wetNow;
      if (wetNow) {
        this.terrainMat.diffuseColor.copyFrom(COLOR_TERRAIN_WET);
        this.terrainMat.specularColor.copyFrom(COLOR_TERRAIN_WET_SPEC);
        this.terrainMat.specularPower = 24;
      } else {
        this.terrainMat.diffuseColor.copyFrom(COLOR_TERRAIN_DRY);
        this.terrainMat.specularColor.copyFrom(COLOR_TERRAIN_DRY_SPEC);
        this.terrainMat.specularPower = 10;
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
    Color3.LerpToRef(a.cloudTint, b.cloudTint, t, SCRATCH_CLOUD);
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

    if (weather === "rain") {
      const stormMix = 0.58 * (1 - moonVis * 0.45);
      Color3.LerpToRef(SCRATCH_ZENITH, COLOR_RAIN_SKY, stormMix, SCRATCH_ZENITH);
      Color3.LerpToRef(SCRATCH_HORIZON, COLOR_RAIN_HORIZON, stormMix, SCRATCH_HORIZON);
      Color3.LerpToRef(SCRATCH_FOG, COLOR_RAIN_HORIZON, stormMix, SCRATCH_FOG);
      Color3.LerpToRef(SCRATCH_SUN_COL, COLOR_RAIN_SUN, 0.5, SCRATCH_SUN_COL);
      Color3.LerpToRef(SCRATCH_CLOUD, COLOR_RAIN_HORIZON, 0.65, SCRATCH_CLOUD);
      fogStart *= 0.58;
      fogEnd *= 0.68;
      sunIntensity *= 0.54;
      hemiIntensity *= 0.85;
      envIntensity *= 0.78;
    } else if (weather === "fog") {
      const mistTarget = moonVis > 0.5 ? COLOR_FOG_NIGHT : COLOR_FOG_MIST;
      Color3.LerpToRef(SCRATCH_HORIZON, mistTarget, 0.65, SCRATCH_HORIZON);
      Color3.LerpToRef(SCRATCH_FOG, mistTarget, 0.72, SCRATCH_FOG);
      Color3.LerpToRef(SCRATCH_CLOUD, mistTarget, 0.5, SCRATCH_CLOUD);
      fogStart = 12;
      fogEnd = 74;
      sunIntensity *= 0.72;
      envIntensity *= 0.86;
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
      this.skyDomeMat.emissiveColor.copyFrom(SCRATCH_FLASH_ZENITH);
      this.horizonBandMat.emissiveColor.copyFrom(SCRATCH_FLASH_HORIZON);
      hemiIntensity += lightningFlash * 0.52;
      sunIntensity += lightningFlash * 0.7;
    } else {
      this.scene.clearColor.set(SCRATCH_ZENITH.r, SCRATCH_ZENITH.g, SCRATCH_ZENITH.b, 1);
      this.skyDomeMat.emissiveColor.copyFrom(SCRATCH_ZENITH);
      this.horizonBandMat.emissiveColor.copyFrom(SCRATCH_HORIZON);
    }

    this.scene.fogColor.copyFrom(SCRATCH_FOG);
    this.scene.fogStart = fogStart;
    this.scene.fogEnd = fogEnd;
    this.scene.environmentIntensity = envIntensity;

    const cloudNightBlend = clamp01(moonVis);
    Color3.LerpToRef(SCRATCH_CLOUD, SCRATCH_HORIZON, 0.18, SCRATCH_CLOUD_EMISSIVE);
    SCRATCH_CLOUD_EMISSIVE.scaleToRef(
      lerp(1.0, 0.56, cloudNightBlend),
      this.cloudMat.emissiveColor,
    );
    this.cloudMat.alpha = lerp(0.92, 0.42, cloudNightBlend);
    this.sunCoronaMat.emissiveColor.copyFrom(SCRATCH_SUN_COL);
    this.sunCoronaMat.alpha = clamp01(sunVis) * (weather === "fog" ? 0.35 : 0.92);
    this.waterMat.diffuseColor.copyFrom(SCRATCH_WATER);
    const weatherWaterDim = weather === "rain" ? 0.62 : weather === "fog" ? 0.78 : 1;
    const twilightMix = clamp01((0.9 - sunVis) / 0.9);
    Color3.LerpToRef(
      COLOR_WATER_FRESNEL_LEFT,
      SCRATCH_HORIZON,
      twilightMix * 0.45,
      this.waterReflectionFresnel.leftColor,
    );
    this.waterReflectionFresnel.leftColor.scaleInPlace(
      lerp(1, 0.34, cloudNightBlend) * weatherWaterDim,
    );
    Color3.LerpToRef(COLOR_WATER_SPEC_DAY, SCRATCH_SUN_COL, twilightMix * 0.45, SCRATCH_WATER_SPEC);
    SCRATCH_WATER_SPEC.scaleToRef(
      lerp(1, 0.42, cloudNightBlend) * weatherWaterDim,
      this.waterMat.specularColor,
    );

    this.hemiLight.diffuse.copyFrom(SCRATCH_HEMI_DIFF);
    this.hemiLight.groundColor.copyFrom(SCRATCH_HEMI_GND);
    this.hemiLight.intensity = hemiIntensity;

    this.sunLight.direction.copyFrom(SCRATCH_SUN_DIR);
    this.sunLight.diffuse.copyFrom(SCRATCH_SUN_COL);
    this.sunLight.specular.copyFrom(SCRATCH_SUN_COL);
    this.sunLight.intensity = sunIntensity;
    this.lastShadowSnapX = Number.NaN;
    if (this.shadowGenerator) {
      this.shadowGenerator.darkness = lerp(0.16, 0.56, clamp01(1 - sunVis));
    }

    // Position sun & moon opposite directional light vector
    const sunEnabled = sunVis > 0.05 && weather !== "rain";
    if (sunEnabled !== this.lastSunEnabled) {
      this.sunDiscMesh.setEnabled(sunEnabled);
      this.lastSunEnabled = sunEnabled;
    }
    if (sunEnabled) {
      this.sunDiscMesh.position.set(
        -SCRATCH_SUN_DIR.x * 162,
        Math.max(12, -SCRATCH_SUN_DIR.y * 162),
        -SCRATCH_SUN_DIR.z * 162,
      );
    }

    const moonEnabled = moonVis > 0.05;
    if (moonEnabled !== this.lastMoonEnabled) {
      this.moonDiscMesh.setEnabled(moonEnabled);
      this.lastMoonEnabled = moonEnabled;
    }
    if (moonEnabled) {
      this.moonDiscMesh.position.set(
        -SCRATCH_SUN_DIR.x * 160,
        Math.max(24, -SCRATCH_SUN_DIR.y * 160),
        -SCRATCH_SUN_DIR.z * 160,
      );
    }

    const starsEnabled = moonVis > 0.12 && weather === "clear";
    if (starsEnabled !== this.lastStarsEnabled) {
      this.starfieldMesh.setEnabled(starsEnabled);
      this.lastStarsEnabled = starsEnabled;
    }
  }

  private animateVolcanoAndPteranodons(elapsedSeconds: number): void {
    // Gentle volcanic smoke puffs rising & drifting northeast
    for (let i = 0; i < this.volcanoSmokePuffs.length; i += 1) {
      const puff = this.volcanoSmokePuffs[i];
      if (!puff) continue;
      const cycle = (((elapsedSeconds * 0.055 + i / this.volcanoSmokePuffs.length) % 1) + 1) % 1;
      puff.position.set(78 + cycle * 11, 42.5 + cycle * 22, 98 + cycle * 6);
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
    const raining = snapshot.weather === "rain" && !snapshot.player.underwater;
    if (raining !== this.lastRainEnabled) {
      this.rainRoot.setEnabled(raining);
      this.lastRainEnabled = raining;
    }
    if (raining) {
      this.rainRoot.position.set(snapshot.player.x, snapshot.player.y - 2, snapshot.player.z);
      const fallA = (elapsedSeconds * 24) % RAIN_FALL_HEIGHT;
      const fallB = (elapsedSeconds * 24 + RAIN_FALL_HEIGHT * 0.5) % RAIN_FALL_HEIGHT;
      this.rainLayerA.position.y = RAIN_FALL_HEIGHT * 0.5 - fallA;
      this.rainLayerB.position.y = RAIN_FALL_HEIGHT * 0.5 - fallB;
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

    this.commitDynamicThinInstanceMesh(this.propShadowsMesh, 0);
    this.propShadowsDirty = true;
    this.grassTuftsDirty = true;
    this.groundClutterDirty = true;
    this.lastPropFilterX = Number.NaN;
    this.lastPropFilterZ = Number.NaN;
    this.shadowCastersDirty = true;
    this.lastShadowFilterX = Number.NaN;
    this.lastShadowFilterZ = Number.NaN;
    this.lastShadowFilterTime = Number.NEGATIVE_INFINITY;
    this.lastCausticAnchorX = Number.NaN;
    this.lastCausticAnchorZ = Number.NaN;
    this.lastPlacementYawInputX = Number.NaN;
    this.lastPlacementYawInputZ = Number.NaN;
    this.lastPlacementYawRaw = Number.NaN;
    this.lastPlacementStructuresRef = null;
  }

  private getInitialBatchCapacity(key: ResourceBatchKey): number {
    switch (key) {
      case "palm-tree":
        return 32;
      case "jungle-tree":
        return 48;
      case "island-boulder":
        return 36;
      case "berry-bush":
        return 40;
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
        templateInstance.freeze();

        return {
          key,
          modelId,
          usingCompiled: true,
          templateInstance,
          ownedMeshes: [],
          parts,
          visuals: [],
          capacity,
          activeCount: 0,
          dirty: false,
          shakers: [],
        };
      }
    }

    // Procedural fallback single-mesh ThinInstance batch (used for beach-stone/metal/pearl always, or before .glb loads)
    const ownedMeshes: Mesh[] = [];
    const parts: BatchedMeshPart[] = [];

    if (key === "beach-stone") {
      this.beachStoneProto.position.set(0, 0.16, 0);
      this.beachStoneProto.scaling.set(1.3, 0.56, 1.05);
      parts.push(this.createBatchedPart(this.beachStoneProto, capacity, false));
    } else if (key === "metal-node") {
      this.metalRockProto.position.set(0, 0.62, 0);
      this.metalRockProto.scaling.set(1.22, 0.92, 1.08);
      parts.push(this.createBatchedPart(this.metalRockProto, capacity, false));

      this.metalVeinProto.position.set(0, 0.62, 0);
      this.metalVeinProto.scaling.set(1, 1, 1);
      parts.push(this.createBatchedPart(this.metalVeinProto, capacity, false));
    } else if (key === "silica-pearl") {
      this.pearlShellProto.position.set(0, 0, 0);
      this.pearlShellProto.scaling.set(1, 1, 1);
      parts.push(this.createBatchedPart(this.pearlShellProto, capacity, false));

      this.pearlCoreProto.position.set(0, 0.28, 0.04);
      this.pearlCoreProto.scaling.set(1, 1, 1);
      parts.push(this.createBatchedPart(this.pearlCoreProto, capacity, false));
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
      ownedMeshes,
      parts,
      visuals: [],
      capacity,
      activeCount: 0,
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
      for (const part of batch.parts) {
        this.commitDynamicThinInstanceMesh(part.mesh, 0);
      }
      return;
    }

    this.ensureBatchCapacity(batch, totalVisuals);
    const cullRadius = RESOURCE_PROP_CULL_RADIUS_BY_KEY[batch.key];
    const cullRadiusSq = cullRadius * cullRadius;
    let activeCount = 0;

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
      SCRATCH_SCALE.set(visual.baseScale, visual.baseScale, visual.baseScale);
      Quaternion.FromEulerAnglesToRef(0, visual.baseYaw, 0, SCRATCH_QUAT);
      SCRATCH_POS.set(visual.baseX, visual.baseY + yOffset, visual.baseZ);
      Matrix.ComposeToRef(SCRATCH_SCALE, SCRATCH_QUAT, SCRATCH_POS, SCRATCH_NODE_MATRIX);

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

    batch.activeCount = activeCount;
    for (let p = 0; p < batch.parts.length; p += 1) {
      const part = batch.parts[p];
      if (!part) continue;
      this.commitDynamicThinInstanceMesh(part.mesh, activeCount);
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
        instance = compiled;
      }
    }

    if (!instance) {
      if (batch.key === "beach-stone") {
        const stone = this.beachStoneProto.createInstance(
          `primal-shake-stone-${String(poolIndex)}`,
        );
        stone.position.y = 0.16;
        stone.isPickable = false;
        stone.parent = root;
        meshes.push(stone);
      } else if (batch.key === "metal-node") {
        const rock = this.metalRockProto.createInstance(`primal-shake-metal-${String(poolIndex)}`);
        rock.position.y = 0.62;
        rock.isPickable = false;
        rock.parent = root;
        const vein = this.metalVeinProto.createInstance(`primal-shake-vein-${String(poolIndex)}`);
        vein.position.y = 0.62;
        vein.isPickable = false;
        vein.parent = root;
        meshes.push(rock, vein);
      } else if (batch.key === "silica-pearl") {
        const shell = this.pearlShellProto.createInstance(
          `primal-shake-pearl-${String(poolIndex)}`,
        );
        shell.isPickable = false;
        shell.parent = root;
        const core = this.pearlCoreProto.createInstance(
          `primal-shake-pearl-core-${String(poolIndex)}`,
        );
        core.position.set(0, 0.28, 0.04);
        core.isPickable = false;
        core.parent = root;
        meshes.push(shell, core);
      } else if (batch.key === "island-boulder" && this.boulderProto) {
        const b = this.boulderProto.createInstance(`primal-shake-boulder-${String(poolIndex)}`);
        b.position.y = 0.58;
        b.isPickable = false;
        b.parent = root;
        meshes.push(b);
      } else if (batch.key === "berry-bush" && this.bushFoliageProto) {
        const bush = this.bushFoliageProto.createInstance(`primal-shake-bush-${String(poolIndex)}`);
        bush.position.y = 0.44;
        bush.isPickable = false;
        bush.parent = root;
        meshes.push(bush);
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
    shaker.inUseByNodeId = visual.id;
    shaker.root.position.set(visual.baseX, visual.baseY, visual.baseZ);
    shaker.root.rotation.set(0, visual.baseYaw, 0);
    shaker.root.scaling.set(visual.baseScale, visual.baseScale, visual.baseScale);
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
    const renderPos = computeSightlineSafeRenderPos(node.kind, node.x, node.y, node.z);

    const visual: ResourceNodeVisual = {
      id: node.id,
      kind: node.kind,
      modelId,
      batchKey,
      baseX: renderPos.x,
      baseY: renderPos.y,
      baseZ: renderPos.z,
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
    visual.instance = compiled;
    visual.usingCompiled = true;

    const childMeshes = compiled.root.getChildMeshes(false);
    const shadowCandidates: AbstractMesh[] = [];
    for (const mesh of childMeshes) {
      mesh.receiveShadows = true;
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
    const root = new TransformNode(`primal-struct-${structure.id}`, this.scene);
    root.position.set(structure.x, structure.y, structure.z);
    root.rotation.y = structure.yaw;
    root.parent = this.worldRoot;

    let firePoolMesh: Mesh | null = null;
    if (structure.kind === "campfire") {
      firePoolMesh = CreateGround(
        `primal-fire-pool-${structure.id}`,
        { width: 5.2, height: 5.2, subdivisions: 1, updatable: false },
        this.scene,
      );
      firePoolMesh.position.y = 0.06;
      firePoolMesh.material = this.firePoolMat;
      firePoolMesh.isPickable = false;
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
      const ring = CreateTorus(
        `primal-fb-camp-stones-${structure.id}`,
        { diameter: 0.96, thickness: 0.22, tessellation: 8 },
        this.scene,
      );
      ring.position.y = 0.11;
      ring.material = this.campfireFallbackStoneMat;
      ring.isPickable = false;
      ring.parent = root;

      const log = CreateCylinder(
        `primal-fb-camp-log-${structure.id}`,
        { height: 0.72, diameter: 0.16, tessellation: 6 },
        this.scene,
      );
      log.position.y = 0.18;
      log.rotation.z = Math.PI * 0.42;
      log.material = this.campfireFallbackWoodMat;
      log.isPickable = false;
      log.parent = root;

      const flame = CreateCylinder(
        `primal-fb-camp-flame-${structure.id}`,
        { height: 0.56, diameterTop: 0.04, diameterBottom: 0.34, tessellation: 6 },
        this.scene,
      );
      flame.position.y = 0.44;
      flame.material = this.campfireFlameMat;
      flame.isPickable = false;
      flame.setEnabled(structure.lit);
      flame.parent = root;

      visual.fallbackMeshes.push(ring, log, flame);
      visual.flameMeshes.push(flame);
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
    } else if (structure.kind === "wood-shelter") {
      // Lean procedural fallback (replaced immediately by compiled wood-shelter.glb when loaded)
      root.computeWorldMatrix(true);
      const deck = CreateBox(
        `primal-fb-wood-shelter-deck-${structure.id}`,
        { width: 3.9, height: 0.3, depth: 4.3 },
        this.scene,
      );
      deck.position.y = 0.15;
      deck.material = this.modularTrimMat;
      registerPart(deck);

      const walls = CreateBox(
        `primal-fb-wood-shelter-walls-${structure.id}`,
        { width: 3.6, height: 2.15, depth: 3.4 },
        this.scene,
      );
      walls.position.set(0, 1.38, -0.2);
      walls.material = this.modularTierMats.wood;
      registerPart(walls, true);

      const roof = CreateCylinder(
        `primal-fb-wood-shelter-roof-${structure.id}`,
        { height: 1.15, diameterTop: 0.35, diameterBottom: 5.1, tessellation: 4 },
        this.scene,
      );
      roof.position.set(0, 2.95, 0);
      roof.rotation.y = Math.PI * 0.25;
      roof.material = this.modularTrimMat;
      registerPart(roof, true);
    } else if (structure.kind === "mortar-pestle") {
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
      pestle.material = this.modularTrimMat;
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
    } else if (structure.kind === "smithy") {
      root.computeWorldMatrix(true);
      const bench = CreateBox(
        `primal-fb-smithy-bench-${structure.id}`,
        { width: 1.66, height: 0.88, depth: 0.9 },
        this.scene,
      );
      bench.position.y = 0.44;
      bench.material = this.modularTierMats.wood;
      registerPart(bench, true);

      const anvil = CreateBox(
        `primal-fb-smithy-anvil-${structure.id}`,
        { width: 0.56, height: 0.36, depth: 0.28 },
        this.scene,
      );
      anvil.position.set(0.38, 1.06, 0);
      anvil.material = this.stationFallbackMetalMat;
      registerPart(anvil);
    } else if (structure.kind === "foundation") {
      const tierMat = this.modularTierMats[structure.tier];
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
      trim.material = this.modularTrimMat;
      registerPart(trim);
    } else if (structure.kind === "wall") {
      const tierMat = this.modularTierMats[structure.tier];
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
      cap.material = this.modularTrimMat;
      registerPart(cap);
    } else if (structure.kind === "doorframe") {
      const tierMat = this.modularTierMats[structure.tier];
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
      doorLeaf.material = this.modularDoorMat;
      doorLeaf.isPickable = false;
      doorLeaf.receiveShadows = true;
      doorLeaf.parent = doorPivot;
      visual.fallbackMeshes.push(doorLeaf);
    } else if (structure.kind === "roof") {
      const tierMat = this.modularTierMats[structure.tier];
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
      beam.material = this.modularTrimMat;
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
            0.92 +
            Math.sin(elapsedSeconds * 14 + i * 2.1) * 0.1 +
            Math.sin(elapsedSeconds * 23 + i * 1.3) * 0.04;
          for (const flame of visual.flameMeshes) {
            flame.scaling.set(
              0.92 + (flicker - 0.92) * 0.45,
              flicker,
              0.92 + (flicker - 0.92) * 0.45,
            );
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

    const nightWeight = clamp01(1 - this.lastSunVisible);
    const fireLightActive = hasNearbyFire && !player.underwater;
    if (fireLightActive) {
      if (!this.campfireLightActive) {
        this.campfireLightActive = true;
        this.pointLightToggleGeneration += 1;
      }
      this.campfireLight.position.set(nearestFireX, nearestFireY + 1.35, nearestFireZ);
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
      this.campfireLight.intensity = Math.min(CAMPFIRE_MAX_INTENSITY, rawIntensity);
      this.firePoolMat.alpha = lerp(0.45, 0.84, nightWeight);
    } else if (this.campfireLightActive || this.campfireLight.intensity !== 0) {
      const wasActive = this.campfireLightActive;
      this.campfireLightActive = false;
      this.campfireLight.intensity = 0;
      this.campfireLight.position.set(0, -100, 0);
      if (wasActive) {
        this.pointLightToggleGeneration += 1;
      }
    }

    const showCampParticles = hasNearbyCampfire && !player.underwater;
    if (showCampParticles !== this.lastCampfireParticlesEnabled) {
      this.campfireParticlesRoot.setEnabled(showCampParticles);
      this.lastCampfireParticlesEnabled = showCampParticles;
    }
    if (showCampParticles) {
      this.campfireParticlesRoot.position.set(nearestCampfireX, nearestCampfireY, nearestCampfireZ);
      for (let i = 0; i < CAMPFIRE_EMBER_COUNT; i += 1) {
        const life = (elapsedSeconds * 0.72 + i / CAMPFIRE_EMBER_COUNT) % 1;
        const angle = i * 1.7 + elapsedSeconds * 2.4;
        const rad = 0.08 + life * 0.34;
        const s = Math.max(0.2, 1 - life * 0.85);
        writeTrsToBuffer(
          this.campfireEmberMatrices,
          i,
          Math.cos(angle) * rad,
          0.36 + life * 2.15,
          Math.sin(angle) * rad,
          0,
          angle,
          0,
          s,
          s,
          s,
        );
      }
      this.campfireEmbersMesh.thinInstanceBufferUpdated("matrix");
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
      this.torchLight.position.set(tx, ty, tz);
      const nightWeight = clamp01(1 - this.lastSunVisible);
      const baseIntensity = lerp(TORCH_DAY_BASE_INTENSITY, TORCH_NIGHT_BASE_INTENSITY, nightWeight);
      const flickerAmp = lerp(0.25, 1.0, nightWeight);
      const rawIntensity =
        baseIntensity +
        (Math.sin(elapsedSeconds * 16.2) * 0.12 + Math.sin(elapsedSeconds * 24.7) * 0.07) *
          flickerAmp;
      this.torchLight.intensity = Math.min(TORCH_MAX_INTENSITY, rawIntensity);
    } else if (this.torchLightActive || this.torchLight.intensity !== 0) {
      const wasActive = this.torchLightActive;
      this.torchLightActive = false;
      this.torchLight.intensity = 0;
      this.torchLight.position.set(0, -100, 0);
      if (wasActive) {
        this.pointLightToggleGeneration += 1;
      }
    }
  }

  private createBeaconVisual(beacon: SupplyBeaconSnapshot): BeaconVisual {
    const root = new TransformNode(`primal-beacon-${beacon.id}`, this.scene);
    root.position.set(beacon.x, beacon.groundY, beacon.z);
    root.parent = this.worldRoot;

    const tierMat = this.beaconTierMats[beacon.tier];
    const beamMesh = CreateCylinder(
      `primal-beacon-beam-${beacon.id}`,
      { height: 110, diameterTop: 0.7, diameterBottom: 1.5, tessellation: 10 },
      this.scene,
    );
    beamMesh.position.y = 55;
    beamMesh.material = tierMat;
    beamMesh.isPickable = false;
    beamMesh.parent = root;

    const ringMesh = CreateTorus(
      `primal-beacon-ring-${beacon.id}`,
      { diameter: 3.4, thickness: 0.16, tessellation: 12 },
      this.scene,
    );
    ringMesh.position.y = 0.22;
    ringMesh.material = tierMat;
    ringMesh.isPickable = false;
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
      ringMesh,
      instance,
      fallbackMeshes,
      usingCompiled,
      lastLooted: beacon.looted,
    };
  }

  private syncBeacons(beacons: readonly SupplyBeaconSnapshot[], elapsedSeconds: number): void {
    for (let i = 0; i < beacons.length; i += 1) {
      const beacon = beacons[i];
      if (!beacon) continue;

      let visual = this.beaconVisuals.get(beacon.id);
      if (!visual) {
        visual = this.createBeaconVisual(beacon);
        this.beaconVisuals.set(beacon.id, visual);
      }

      // Refresh tier beam/ring materials when Sandbox mode recycles a beacon pad with a new tier
      if (beacon.tier !== visual.tier) {
        visual.tier = beacon.tier;
        const nextTierMat = this.beaconTierMats[beacon.tier];
        visual.beamMesh.material = nextTierMat;
        visual.ringMesh.material = nextTierMat;
      }

      if (
        visual.root.position.x !== beacon.x ||
        visual.root.position.y !== beacon.groundY ||
        visual.root.position.z !== beacon.z
      ) {
        visual.root.position.set(beacon.x, beacon.groundY, beacon.z);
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
    visual.instance = compiled;
    visual.usingCompiled = true;

    for (const mesh of compiled.root.getChildMeshes(false)) {
      if (mesh.name.includes("NoteCyanGlyph")) {
        visual.glyphMeshes.push(mesh);
        mesh.setEnabled(!visual.lastDiscovered);
      }
    }
  }

  private createFieldJournalVisual(note: FieldJournalSnapshot): FieldJournalVisual {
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
    auraMesh.material = this.fieldJournalAuraMat;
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
    glyph.material = this.fieldJournalAuraMat;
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
    for (let i = 0; i < notes.length; i += 1) {
      const note = notes[i];
      if (!note) continue;
      let visual = this.fieldJournalVisuals.get(note.id);
      if (!visual) {
        visual = this.createFieldJournalVisual(note);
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
    const dxEnt = player.x - cave.entranceX;
    const dzEnt = player.z - cave.entranceZ;
    const dxPed = player.x - cave.pedestalX;
    const dzPed = player.z - cave.pedestalZ;
    const nearCave =
      dxEnt * dxEnt + dzEnt * dzEnt <= ARTIFACT_CAVE_CULL_DIST_SQ ||
      dxPed * dxPed + dzPed * dzPed <= ARTIFACT_CAVE_CULL_DIST_SQ;

    if (nearCave !== this.lastArtifactCaveVisible) {
      this.lastArtifactCaveVisible = nearCave;
      this.artifactCaveRoot.setEnabled(nearCave);
    }
    if (cave.artifactReady !== this.lastArtifactCaveReady) {
      this.lastArtifactCaveReady = cave.artifactReady;
      this.artifactCaveCrystal.setEnabled(cave.artifactReady);
    }
    if (nearCave && cave.artifactReady) {
      this.artifactCaveCrystal.position.set(
        cave.pedestalX,
        cave.pedestalY + 1.58 + Math.sin(elapsedSeconds * 2.4) * 0.16,
        cave.pedestalZ,
      );
      this.artifactCaveCrystal.rotation.y = elapsedSeconds * 1.6;
    }
  }

  private syncPlacementGhost(snapshot: PrimalSnapshot): void {
    const kind = snapshot.player.placementKind;
    const pos = snapshot.player.placementPos;
    const active = kind !== null && pos !== null && snapshot.mode === "playing";

    if (!active) {
      if (this.lastPlacementKind !== null) {
        this.placementGhosts[this.lastPlacementKind].setEnabled(false);
        this.placementRoot.setEnabled(false);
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
      this.placementRoot.setEnabled(true);
      const prevKind = this.lastPlacementKind;
      if (prevKind) {
        this.placementGhosts[prevKind].setEnabled(false);
      }
      this.placementGhosts[kind].setEnabled(true);
      this.lastPlacementKind = kind;
    }

    const colorMode: "invalid" | "valid" | "snapped" = !snapshot.player.placementValid
      ? "invalid"
      : snapshot.player.placementSnapped
        ? "snapped"
        : "valid";
    if (this.lastPlacementColorMode !== colorMode) {
      this.placementGhostMat.emissiveColor.copyFrom(
        colorMode === "invalid"
          ? COLOR_GHOST_INVALID
          : colorMode === "snapped"
            ? COLOR_GHOST_SNAPPED
            : COLOR_GHOST_VALID,
      );
      this.lastPlacementColorMode = colorMode;
    }

    this.placementRoot.position.set(pos.x, pos.y, pos.z);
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
      this.placementRoot.rotation.y = this.lastPlacementResolvedYaw;
    } else {
      this.placementRoot.rotation.y = rawYaw;
    }
  }

  dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;

    this.resetDynamicWorld(-1);

    this.shadowCasters.clear();
    this.structureShadowCasters.clear();
    this.activeDynamicShadowCasters.clear();
    if (this.shadowGenerator) {
      this.shadowGenerator.dispose();
      this.shadowGenerator = null;
    }

    this.obeliskInstance?.dispose();
    this.obeliskInstance = null;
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
      this.campfireFlameMat,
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
    this.campfireFlameMat = null;
    this.hutFallbackTimberMat = null;
    this.hutFallbackThatchMat = null;
    this.storageBoxWoodMat = null;
    this.storageBoxIronMat = null;
    this.beaconFallbackHullMat = null;
    this.stationFallbackStoneMat = null;
    this.stationFallbackMetalMat = null;
    this.stationFallbackEmberMat = null;
    this.fieldJournalFallbackStoneMat = null;

    this.rainLayerB.dispose();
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

    this.waterMat.reflectionTexture = null;

    for (const mat of this.materials) {
      mat.dispose();
    }
    this.materials.length = 0;

    if (this.scene.environmentTexture === this.environmentTex) {
      this.scene.environmentTexture = null;
    }
    this.environmentTex.dispose();

    for (const tex of this.textures) {
      tex.dispose();
    }
    this.textures.length = 0;

    this.hemiLight.dispose();
    this.sunLight.dispose();
    this.campfireLight.dispose();
    this.torchLight.dispose();

    this.underwaterBubblesRoot.dispose();
    this.artifactCaveRoot.dispose();
    this.rainRoot.dispose();
    this.campfireParticlesRoot.dispose();
    this.obeliskRoot.dispose();
    this.deathBeaconRoot.dispose();
    this.placementRoot.dispose();
    this.worldRoot.dispose();
  }
}
