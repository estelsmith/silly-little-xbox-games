import { VertexBuffer } from "@babylonjs/core/Buffers/buffer";
import { FreeCamera } from "@babylonjs/core/Cameras/freeCamera";
import { Constants } from "@babylonjs/core/Engines/constants";
import { DirectionalLight } from "@babylonjs/core/Lights/directionalLight";
import { HemisphericLight } from "@babylonjs/core/Lights/hemisphericLight";
import { PointLight } from "@babylonjs/core/Lights/pointLight";
import { ShadowGenerator } from "@babylonjs/core/Lights/Shadows/shadowGenerator";
import "@babylonjs/core/Lights/Shadows/shadowGeneratorSceneComponent";
import { ImageProcessingConfiguration } from "@babylonjs/core/Materials/imageProcessingConfiguration";
import type { Material } from "@babylonjs/core/Materials/material";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { DynamicTexture } from "@babylonjs/core/Materials/Textures/dynamicTexture";
import { RawCubeTexture } from "@babylonjs/core/Materials/Textures/rawCubeTexture";
import { Texture } from "@babylonjs/core/Materials/Textures/texture";
import { Color3, Color4 } from "@babylonjs/core/Maths/math.color";
import { Matrix, Quaternion, Vector3 } from "@babylonjs/core/Maths/math.vector";
import type { AbstractMesh } from "@babylonjs/core/Meshes/abstractMesh";
import { CreateBox } from "@babylonjs/core/Meshes/Builders/boxBuilder";
import { CreateCylinder } from "@babylonjs/core/Meshes/Builders/cylinderBuilder";
import { CreateDisc } from "@babylonjs/core/Meshes/Builders/discBuilder";
import { CreatePlane } from "@babylonjs/core/Meshes/Builders/planeBuilder";
import { CreateTorus } from "@babylonjs/core/Meshes/Builders/torusBuilder";
import { InstancedMesh } from "@babylonjs/core/Meshes/instancedMesh";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import "@babylonjs/core/Meshes/thinInstanceMesh";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import { DefaultRenderingPipeline } from "@babylonjs/core/PostProcesses/RenderPipeline/Pipelines/defaultRenderingPipeline";
import type { Scene } from "@babylonjs/core/scene";
import {
  runWideFovShaderWarmup,
  type ConcurrentQueueHandle,
  type WideFovWarmupPose,
} from "../../shared/babylonLoading.ts";
import type { ModelContainerLoader, ModelInstance } from "../../shared/modelAssets.ts";
import {
  getFloorHeightAt,
  type BarZone,
  type DestructiblePropKind,
  type SurfaceRect,
} from "./barLayout.ts";
import {
  MOOSE_HEAD_POS,
  PLAYER_CROUCH_EYE_HEIGHT,
  PLAYER_EYE_HEIGHT,
  type BreakMaterial,
  type LevelId,
  type PickupWeaponId,
  type SeveredLimb,
  type WeaponId,
} from "./config.ts";
import { buildLevelEnvironment, type LevelEnvironmentInstance } from "./levelEnvironments.ts";
import type { LevelDefinition } from "./levels.ts";
import {
  BarModelCatalog,
  markFrozenMaterialsLightDirty,
  type BarModelCatalogLoadOptions,
  type BarModelId,
} from "./modelCatalog.ts";
import type {
  BrawlSimulation,
  BrawlStateSnapshot,
  SimEvent,
  ThrownProjectileEntity,
  WorldPickupEntity,
} from "./simulation.ts";
import {
  VoxelFighterRig,
  VoxelFighterSharedAssets,
  type FaceRepaintBudget,
} from "./voxelFighter.ts";

export interface BarWorldRendererOptions {
  readonly modelLoader?: ModelContainerLoader;
  readonly deferBuild?: boolean;
}

export interface BarWorldStats {
  readonly activeLevelId: LevelId;
  readonly activeBloodVoxels: number;
  readonly activeBloodDecals: number;
  readonly loadedModels: number;
  readonly totalModels: number;
  readonly modelsReady: boolean;
  readonly activeLights: number;
  readonly fighterCount: number;
  readonly pickupCount: number;
  readonly projectileCount: number;
  readonly drawCalls: number;
  readonly activeTriangles: number;
  readonly decodedTextureMb: number;
}

interface ShadowAwareEnvironment {
  readonly getShadowCasterMeshes?: () => readonly AbstractMesh[];
  readonly getShadowReceiverMeshes?: () => readonly AbstractMesh[];
  readonly getExtraActiveLightCount?: () => number;
}

interface ShadowAwareFighter {
  readonly getShadowMeshes?: () => readonly AbstractMesh[];
}

interface DestructiblePropLike {
  readonly id: string;
  readonly kind: DestructiblePropKind;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly rotY: number;
  readonly radius: number;
  readonly breakMaterial: Exclude<BreakMaterial, "none">;
  readonly hp: number;
  readonly maxHp: number;
  readonly broken: boolean;
}

interface DestructiblePropsCarrier {
  readonly destructibleProps?: readonly DestructiblePropLike[];
}

interface RuntimeEventLike {
  readonly type: string;
  readonly x?: number;
  readonly y?: number;
  readonly z?: number;
  readonly dirX?: number;
  readonly dirY?: number;
  readonly dirZ?: number;
  readonly normalX?: number;
  readonly normalY?: number;
  readonly normalZ?: number;
  readonly count?: number;
  readonly scale?: number;
  readonly radius?: number;
  readonly heavy?: boolean;
  readonly sharp?: boolean;
  readonly ko?: boolean;
  readonly headshot?: boolean;
  readonly byPlayer?: boolean;
  readonly blocked?: boolean;
  readonly material?: BreakMaterial;
  readonly weaponId?: WeaponId;
  readonly limb?: SeveredLimb;
  readonly skinHex?: string;
  readonly shirtHex?: string;
  readonly hairHex?: string;
  readonly isKoKick?: boolean;
}

interface VoxelParticleSlot {
  active: boolean;
  settled: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  rotX: number;
  rotY: number;
  rotZ: number;
  angX: number;
  angY: number;
  angZ: number;
  scaleX: number;
  scaleY: number;
  scaleZ: number;
  age: number;
  lifetime: number;
  r: number;
  g: number;
  b: number;
}

interface FlameVoxelSlot {
  active: boolean;
  fromLeft: boolean;
  ox: number;
  oy: number;
  oz: number;
  vx: number;
  vy: number;
  vz: number;
  rotX: number;
  rotY: number;
  rotZ: number;
  angY: number;
  baseScale: number;
  age: number;
  lifetime: number;
  r: number;
  g: number;
  b: number;
}

interface SeveredLimbSlot {
  active: boolean;
  settled: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  rotX: number;
  rotY: number;
  rotZ: number;
  angX: number;
  angY: number;
  angZ: number;
  age: number;
  lifetime: number;
  halfHeight: number;
  readonly root: TransformNode;
  readonly mainBlock: InstancedMesh;
  readonly secondaryBlock: InstancedMesh;
  readonly stumpBlock: InstancedMesh;
}

interface PickupVisual {
  readonly id: string;
  readonly weaponId: PickupWeaponId;
  readonly isMooseMachete: boolean;
  readonly root: TransformNode;
  instance: ModelInstance | null;
  fallbackMesh: AbstractMesh | null;
  usingCompiledModel: boolean;
}

interface ProjectileVisual {
  readonly id: string;
  readonly weaponId: PickupWeaponId;
  readonly root: TransformNode;
  instance: ModelInstance | null;
  fallbackMesh: AbstractMesh | null;
}

interface DestructiblePropVisual {
  readonly id: string;
  readonly kind: DestructiblePropKind;
  readonly root: TransformNode;
  instance: ModelInstance | null;
  readonly meshes: AbstractMesh[];
  usingCompiledModel: boolean;
  damaged: boolean;
}

interface FpWeaponTransform {
  readonly posX: number;
  readonly posY: number;
  readonly posZ: number;
  readonly rotX: number;
  readonly rotY: number;
  readonly rotZ: number;
  readonly scale: number;
}

interface ScenarioPostProcessPreset {
  readonly exposure: number;
  readonly contrast: number;
  readonly bloomThreshold: number;
  readonly bloomWeight: number;
  readonly bloomKernel: number;
  readonly environmentIntensity: number;
}

const MAX_BLOOD_VOXELS = 640;
const MAX_BLOOD_DECALS = 720;
const MAX_FLAME_VOXELS = 80;
const MAX_SEVERED_LIMBS = 8;
const MAX_CONTACT_SHADOWS = 32;
const MAX_FACE_REPAINTS_PER_FRAME = 3;
const SMITE_ARC_STRANDS = 4;
const SMITE_ARC_SEGMENTS_PER_STRAND = 8;
const SMITE_ARC_COUNT = SMITE_ARC_STRANDS * SMITE_ARC_SEGMENTS_PER_STRAND;
const VOXEL_GRAVITY = 17.5;
const VOXEL_RESTITUTION = 0.28;
const BASE_CAMERA_FOV = 0.96;
const BERSERK_CAMERA_FOV = 1.08;
const SMITE_DURATION_SEC = 0.65;
const SHOCKWAVE_DURATION_SEC = 0.42;
const STARTUP_WARMUP_POSES: readonly WideFovWarmupPose[] = [
  {
    x: -7.5,
    y: 4.2,
    z: -9.5,
    yaw: Math.atan2(11.5, 17.0),
    pitch: Math.atan2(2.8, Math.hypot(11.5, 17.0)),
  },
  {
    x: 7.5,
    y: 4.2,
    z: 9.5,
    yaw: Math.atan2(-11.5, -17.0),
    pitch: Math.atan2(2.8, Math.hypot(11.5, 17.0)),
  },
];

const ZERO_SCALE_VEC = new Vector3(0, 0, 0);
const IDENTITY_QUAT = Quaternion.Identity();
const SCRATCH_MENU_TARGET = new Vector3();
const SCRATCH_POS = new Vector3();
const SCRATCH_SCALE = new Vector3();
const SCRATCH_QUAT = new Quaternion();
const SCRATCH_MATRIX = new Matrix();
const SCRATCH_AXIS = new Vector3();
const SCRATCH_LOCAL_KNUCKLE = new Vector3();
const SCRATCH_LEFT_KNUCKLE = new Vector3();
const SCRATCH_RIGHT_KNUCKLE = new Vector3();
const SMITE_FLASH_COLOR = Color3.FromHexString("#18F0FF");
const GUNSHOT_FLASH_COLOR = Color3.FromHexString("#FFD478");

const BLOOD_PALETTE_RGB: readonly (readonly [number, number, number])[] = [
  [0.85, 0.08, 0.1], // #D8141A vibrant wet crimson
  [0.78, 0.055, 0.065], // #C70E10 classic PTTR blood red
  [0.61, 0.03, 0.055], // #9C080E rich dark crimson
  [0.45, 0.018, 0.03], // #730508 deep pooled gore
];
const BLOOD_DECAL_TINTS: readonly (readonly [number, number, number])[] = [
  [1.0, 1.0, 1.0],
  [0.92, 0.9, 0.9],
  [0.82, 0.78, 0.8],
  [1.04, 0.96, 0.96],
];
const SMALL_PROP_SHADOW_EXCLUDES: readonly string[] = [
  "bottle",
  "mug",
  "glass",
  "lamp",
  "bulb",
  "flare",
  "cone",
  "sign",
  "poster",
  "dart",
  "tray",
  "stool",
  "chair",
  "decal",
  "spark",
  "flame",
  "spindle",
  "gusset",
  "fighter-",
];
const FLESH_BONE_RGB: readonly (readonly [number, number, number])[] = [
  [0.94, 0.47, 0.51], // #F07882 raw exposed flesh
  [0.93, 0.9, 0.84], // #EDE6D6 bone / teeth chip
  [0.85, 0.13, 0.16], // #D92028 deep tissue
];
const WOOD_PALETTE_RGB: readonly (readonly [number, number, number])[] = [
  [0.43, 0.27, 0.15],
  [0.31, 0.19, 0.12],
  [0.56, 0.38, 0.22],
];
const GLASS_PALETTE_RGB: readonly (readonly [number, number, number])[] = [
  [0.18, 0.62, 0.29],
  [0.36, 0.82, 0.48],
  [0.78, 0.94, 0.8],
];
const METAL_SPARK_PALETTE_RGB: readonly (readonly [number, number, number])[] = [
  [1.65, 1.55, 1.15], // #FFFAD1 HDR hot white-gold spark core
  [1.6, 1.38, 0.42], // #FFE652 HDR bright gold spark
  [1.48, 1.08, 0.16], // #FFC71F HDR deep amber spark
];
const SMITE_CHARCOAL_RGB: readonly (readonly [number, number, number])[] = [
  [0.12, 0.11, 0.12], // #1E1C1E charred charcoal cube
  [0.18, 0.15, 0.17], // #2E262B dark cinder
  [0.08, 0.07, 0.09], // #141217 soot black
];
const SMITE_CYAN_RGB: readonly (readonly [number, number, number])[] = [
  [0.27, 0.97, 1.0], // #46F9FF electric cyan
  [0.91, 1.0, 1.0], // #E8FFFF white-cyan hot spark
];
const BERSERK_FLAME_RGB: readonly (readonly [number, number, number])[] = [
  [1.95, 1.62, 0.24], // bright golden-yellow core (stays golden under ACES bloom)
  [1.9, 1.38, 0.12], // #FDD502 blazing molten yellow-gold
  [1.82, 0.98, 0.08], // #FFB018 glowing golden-orange
  [1.68, 0.58, 0.05], // #FF7812 fiery orange
  [1.42, 0.28, 0.03], // #E03E0B hot ember orange
];

const SCENARIO_POST_PRESETS: Readonly<Record<LevelId, ScenarioPostProcessPreset>> = {
  "biker-bar": {
    exposure: 1.02,
    contrast: 1.16,
    bloomThreshold: 0.74,
    bloomWeight: 0.45,
    bloomKernel: 64,
    environmentIntensity: 0.72,
  },
  disco: {
    exposure: 0.96,
    contrast: 1.2,
    bloomThreshold: 0.72,
    bloomWeight: 0.52,
    bloomKernel: 64,
    environmentIntensity: 0.8,
  },
  prison: {
    exposure: 1.04,
    contrast: 1.12,
    bloomThreshold: 0.76,
    bloomWeight: 0.42,
    bloomKernel: 64,
    environmentIntensity: 0.7,
  },
};

const FP_WEAPON_TRANSFORMS: Readonly<Record<PickupWeaponId, FpWeaponTransform>> = {
  "beer-bottle": {
    posX: 0.005,
    posY: 0.015,
    posZ: 0.01,
    rotX: 0.22,
    rotY: 0.12,
    rotZ: -0.08,
    scale: 1.16,
  },
  "broken-bottle": {
    posX: 0.005,
    posY: 0.012,
    posZ: 0.015,
    rotX: 0.28,
    rotY: 0.14,
    rotZ: -0.1,
    scale: 1.24,
  },
  "pool-cue": {
    posX: -0.015,
    posY: -0.16,
    posZ: 0.035,
    rotX: 0.44,
    rotY: 0.14,
    rotZ: 0.14,
    scale: 0.96,
  },
  "broken-cue": {
    posX: -0.012,
    posY: -0.14,
    posZ: 0.03,
    rotX: 0.4,
    rotY: 0.14,
    rotZ: 0.14,
    scale: 1.0,
  },
  "wood-leg": {
    posX: 0.0,
    posY: -0.06,
    posZ: 0.02,
    rotX: 0.28,
    rotY: 0.12,
    rotZ: 0.14,
    scale: 1.04,
  },
  "baseball-bat": {
    posX: 0.0,
    posY: -0.06,
    posZ: 0.02,
    rotX: 0.26,
    rotY: 0.14,
    rotZ: 0.14,
    scale: 1.04,
  },
  "kitchen-cleaver": {
    posX: -0.015,
    posY: 0.045,
    posZ: 0.02,
    rotX: 0.26,
    rotY: 0.54,
    rotZ: 0.28,
    scale: 1.16,
  },
  machete: {
    posX: -0.01,
    posY: 0.03,
    posZ: 0.025,
    rotX: 0.26,
    rotY: 0.56,
    rotZ: 0.32,
    scale: 1.1,
  },
  katana: {
    posX: -0.015,
    posY: -0.02,
    posZ: 0.03,
    rotX: 0.28,
    rotY: 0.56,
    rotZ: 0.3,
    scale: 1.06,
  },
  "bar-stool": {
    posX: -0.07,
    posY: -0.15,
    posZ: 0.16,
    rotX: 0.5,
    rotY: 0.24,
    rotZ: 0.22,
    scale: 0.8,
  },
  "wooden-chair": {
    posX: -0.09,
    posY: -0.18,
    posZ: 0.2,
    rotX: 0.42,
    rotY: 0.2,
    rotZ: 0.16,
    scale: 0.74,
  },
  "pimp-cane": {
    posX: 0.045,
    posY: -0.44,
    posZ: -0.075,
    rotX: 0.24,
    rotY: 0.12,
    rotZ: 0.12,
    scale: 0.86,
  },
  nunchucks: {
    posX: 0.0,
    posY: 0.025,
    posZ: 0.03,
    rotX: 0.26,
    rotY: 0.4,
    rotZ: 0.14,
    scale: 1.1,
  },
  "police-baton": {
    posX: 0.0,
    posY: -0.1,
    posZ: 0.025,
    rotX: 0.34,
    rotY: 0.18,
    rotZ: 0.14,
    scale: 0.98,
  },
  "cafeteria-tray": {
    posX: -0.05,
    posY: 0.03,
    posZ: 0.12,
    rotX: 1.24,
    rotY: 0.22,
    rotZ: 0.24,
    scale: 1.02,
  },
  dumbbell: {
    posX: 0.0,
    posY: -0.04,
    posZ: 0.04,
    rotX: 0.18,
    rotY: Math.PI * 0.5 + 0.14,
    rotZ: 0.12,
    scale: 1.02,
  },
  shotgun: {
    posX: -0.02,
    posY: 0.035,
    posZ: 0.04,
    rotX: 0.02,
    rotY: -0.05,
    rotZ: 0.0,
    scale: 1.06,
  },
  pistol: {
    posX: -0.01,
    posY: 0.052,
    posZ: 0.05,
    rotX: 0.0,
    rotY: -0.04,
    rotZ: 0.0,
    scale: 1.15,
  },
};

function lerpNum(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

function smoothstep01(t: number): number {
  const c = clamp01(t);
  return c * c * (3 - 2 * c);
}

function isFirearmWeapon(weaponId: WeaponId): boolean {
  return weaponId === "shotgun" || weaponId === "pistol";
}

function canCreateDynamicTexture(scene: Scene): boolean {
  if (!scene.getEngine().getRenderingCanvas() || typeof document === "undefined") {
    return false;
  }
  try {
    const probe = document.createElement("canvas");
    probe.width = 4;
    probe.height = 4;
    return probe.getContext("2d") !== null;
  } catch {
    return false;
  }
}

function getEnvShadowCasters(env: ShadowAwareEnvironment | null): readonly AbstractMesh[] {
  return env?.getShadowCasterMeshes ? env.getShadowCasterMeshes() : [];
}

function getEnvShadowReceivers(env: ShadowAwareEnvironment | null): readonly AbstractMesh[] {
  return env?.getShadowReceiverMeshes ? env.getShadowReceiverMeshes() : [];
}

function getFighterShadowMeshes(rig: ShadowAwareFighter): readonly AbstractMesh[] {
  return rig.getShadowMeshes ? rig.getShadowMeshes() : [];
}

function getDestructibleProps(sim: DestructiblePropsCarrier): readonly DestructiblePropLike[] {
  return sim.destructibleProps ?? [];
}

/**
 * Selects both mutually-exclusive torso proxy meshes (`torso-intact` and `torso-damaged`)
 * per fighter for PCF shadow casting so carved fighters never lose directional shadows
 * while active shadow draw calls remain strictly 1 per fighter.
 */
export function selectFighterShadowCasters(meshes: readonly AbstractMesh[]): AbstractMesh[] {
  const torsoCasters: AbstractMesh[] = [];
  let fallback: AbstractMesh | null = null;
  for (const mesh of meshes) {
    if (mesh.isDisposed() || mesh instanceof InstancedMesh) {
      continue;
    }
    if (mesh.name.includes("torso")) {
      torsoCasters.push(mesh);
    } else if (!fallback) {
      fallback = mesh;
    }
  }
  if (torsoCasters.length > 0) {
    return torsoCasters;
  }
  return fallback ? [fallback] : [];
}

/**
 * Selects the primary torso proxy mesh per fighter (compat wrapper over `selectFighterShadowCasters`).
 */
export function selectFighterShadowCaster(meshes: readonly AbstractMesh[]): AbstractMesh | null {
  return selectFighterShadowCasters(meshes)[0] ?? null;
}

/**
 * Filters environment shadow casters strictly to hero static furniture/architecture
 * (tables, bar counters, pool tables, structural batches — including instanced `.glb` landmarks)
 * and excludes small decorative props and fighter meshes.
 */
export function isHeroEnvShadowCaster(mesh: AbstractMesh): boolean {
  if (mesh.isDisposed() || !mesh.isEnabled() || !mesh.isVisible) {
    return false;
  }
  const lower = mesh.name.toLowerCase();
  for (const excluded of SMALL_PROP_SHADOW_EXCLUDES) {
    if (lower.includes(excluded)) {
      return false;
    }
  }
  return true;
}

function orientUpToDirToRef(dx: number, dy: number, dz: number, out: Quaternion): void {
  const len = Math.hypot(dx, dy, dz);
  if (len <= 1e-5) {
    out.set(0, 0, 0, 1);
    return;
  }
  const nx = dx / len;
  const ny = dy / len;
  const nz = dz / len;
  const axisLen = Math.hypot(nz, nx);
  if (axisLen <= 1e-5) {
    if (ny < 0) {
      SCRATCH_AXIS.set(1, 0, 0);
      Quaternion.RotationAxisToRef(SCRATCH_AXIS, Math.PI, out);
    } else {
      out.set(0, 0, 0, 1);
    }
    return;
  }
  SCRATCH_AXIS.set(nz / axisLen, 0, -nx / axisLen);
  const angle = Math.acos(Math.max(-1, Math.min(1, ny)));
  Quaternion.RotationAxisToRef(SCRATCH_AXIS, angle, out);
}

function findSurfaceHeightAt(
  x: number,
  z: number,
  refY: number,
  surfaces: readonly SurfaceRect[],
): number | null {
  let bestY: number | null = null;
  for (const s of surfaces) {
    if (
      (s.kind === "table" || s.kind === "counter" || s.kind === "pool-table") &&
      x >= s.minX + 0.06 &&
      x <= s.maxX - 0.06 &&
      z >= s.minZ + 0.06 &&
      z <= s.maxZ - 0.06 &&
      Math.abs(s.heightY - refY) <= 1.25
    ) {
      if (bestY === null || s.heightY > bestY) {
        bestY = s.heightY;
      }
    }
  }
  return bestY;
}

/**
 * Generates a compact 32x32 6-face procedural reflection cubemap tailored to each
 * scenario's lighting palette so metallic blades, glass bottles, chrome trusses,
 * disco ball mirror tiles, and wet crimson blood catch rich directional specular IBL.
 */
function createProceduralEnvironmentCube(scene: Scene, levelId: LevelId): RawCubeTexture {
  const size = 32;
  const faces: Uint8Array[] = [];

  // Per-scenario directional studio IBL colors (RGB 0..255)
  const sky =
    levelId === "disco" ? [36, 98, 92] : levelId === "prison" ? [235, 240, 245] : [196, 162, 118];
  const ground =
    levelId === "disco" ? [28, 72, 92] : levelId === "prison" ? [108, 120, 102] : [64, 54, 48];
  const wall =
    levelId === "disco" ? [28, 22, 44] : levelId === "prison" ? [184, 140, 66] : [114, 96, 72];
  const hotA =
    levelId === "disco"
      ? [20, 255, 195] // emerald neon overhead
      : levelId === "prison"
        ? [255, 255, 255] // crisp institutional fluorescent
        : [255, 198, 108]; // warm bar amber tungsten
  const hotB =
    levelId === "disco"
      ? [255, 78, 212] // club magenta pin-spot
      : levelId === "prison"
        ? [226, 236, 250] // skylight fluorescent fill
        : [28, 236, 255]; // cyan stage spotlight flare

  // Babylon RawCubeTexture face order: +X, -X, +Y, -Y, +Z, -Z
  for (let face = 0; face < 6; face += 1) {
    const data = new Uint8Array(size * size * 4);
    for (let y = 0; y < size; y += 1) {
      const v = ((y + 0.5) / size) * 2 - 1;
      for (let x = 0; x < size; x += 1) {
        const u = ((x + 0.5) / size) * 2 - 1;
        let dx: number;
        let dy: number;
        let dz: number;
        if (face === 0) {
          dx = 1;
          dy = -v;
          dz = -u;
        } else if (face === 1) {
          dx = -1;
          dy = -v;
          dz = u;
        } else if (face === 2) {
          dx = u;
          dy = 1;
          dz = v;
        } else if (face === 3) {
          dx = u;
          dy = -1;
          dz = -v;
        } else if (face === 4) {
          dx = u;
          dy = -v;
          dz = 1;
        } else {
          dx = -u;
          dy = -v;
          dz = -1;
        }
        const len = Math.hypot(dx, dy, dz) || 1;
        dx /= len;
        dy /= len;
        dz /= len;

        // Vertical gradient: ground -> wall -> sky
        let r: number;
        let g: number;
        let b: number;
        if (dy >= 0) {
          const t = Math.pow(dy, 0.72);
          r = lerpNum(wall[0] ?? 100, sky[0] ?? 200, t);
          g = lerpNum(wall[1] ?? 100, sky[1] ?? 200, t);
          b = lerpNum(wall[2] ?? 100, sky[2] ?? 200, t);
        } else {
          const t = Math.pow(-dy, 0.75);
          r = lerpNum(wall[0] ?? 100, ground[0] ?? 60, t);
          g = lerpNum(wall[1] ?? 100, ground[1] ?? 60, t);
          b = lerpNum(wall[2] ?? 100, ground[2] ?? 60, t);
        }

        // Crisp overhead & accent specular light panels (drive metallic gleams!)
        const dotA = Math.max(0, dx * -0.45 + dy * 0.8 + dz * -0.38);
        const lobeA = Math.pow(dotA, 7) * 1.15;
        const dotB = Math.max(0, dx * 0.62 + dy * 0.65 + dz * 0.44);
        const lobeB = Math.pow(dotB, 9) * 1.1;

        r = Math.min(255, Math.round(r + (hotA[0] ?? 255) * lobeA + (hotB[0] ?? 255) * lobeB));
        g = Math.min(255, Math.round(g + (hotA[1] ?? 255) * lobeA + (hotB[1] ?? 255) * lobeB));
        b = Math.min(255, Math.round(b + (hotA[2] ?? 255) * lobeA + (hotB[2] ?? 255) * lobeB));

        const idx = (y * size + x) * 4;
        data[idx] = r;
        data[idx + 1] = g;
        data[idx + 2] = b;
        data[idx + 3] = 255;
      }
    }
    faces.push(data);
  }

  const cube = new RawCubeTexture(
    scene,
    faces,
    size,
    Constants.TEXTUREFORMAT_RGBA,
    Constants.TEXTURETYPE_UNSIGNED_BYTE,
    true,
    false,
    Texture.TRILINEAR_SAMPLINGMODE,
  );
  cube.name = `ibl-env-${levelId}`;
  return cube;
}

/**
 * Generates a crisp 256x256 integer-grid (16x16) stepped geometric crimson voxel puddle texture
 * with zero blurry noise or pixel speckles so floor & tabletop blood merges into sharp glossy
 * angular PTTR blood carpets (ref-01, ref-03, ref-10).
 */
function createVoxelBloodSplatterTexture(scene: Scene): DynamicTexture {
  const tex = new DynamicTexture(
    "vfx-blood-splatter-tex",
    { width: 256, height: 256 },
    scene,
    false,
    Texture.NEAREST_SAMPLINGMODE,
  );
  tex.hasAlpha = true;
  tex.wrapU = Texture.CLAMP_ADDRESSMODE;
  tex.wrapV = Texture.CLAMP_ADDRESSMODE;

  const ctx = tex.getContext();
  if ("imageSmoothingEnabled" in ctx) {
    ctx.imageSmoothingEnabled = false;
  }
  ctx.clearRect(0, 0, 256, 256);

  // Strictly integer-aligned 16x16 stepped geometric voxel pool (1-cell transparent border)
  const puddleMask: readonly string[] = [
    "................",
    ".....1111.......",
    "....1222211.....",
    "...123333221.11.",
    "..1234433321.11.",
    ".123333333221...",
    ".1233333333221..",
    ".1233333333221..",
    "..1233333332211.",
    "..1223333332221.",
    "...12233442221..",
    "....122222211...",
    ".11..112211.....",
    ".11....11.......",
    "................",
    "................",
  ];
  const cell = 16;

  for (let gy = 0; gy < puddleMask.length; gy += 1) {
    const row = puddleMask[gy];
    if (!row) continue;
    for (let gx = 0; gx < row.length; gx += 1) {
      const ch = row[gx];
      if (ch === ".") continue;
      if (ch === "4") {
        ctx.fillStyle = "#E62228";
      } else if (ch === "3") {
        ctx.fillStyle = "#98070C";
      } else if (ch === "2") {
        ctx.fillStyle = "#BC0C12";
      } else {
        ctx.fillStyle = "#D8141A";
      }
      ctx.fillRect(gx * cell, gy * cell, cell, cell);
    }
  }

  tex.update(true);
  return tex;
}

/**
 * Generates a tapered curved crescent melee slash texture with strictly transparent borders
 * so weapon swings flash a crisp, subtle silver-white kinetic arc (never a solid pink slab).
 */
function createSlashCrescentTexture(scene: Scene): DynamicTexture {
  const tex = new DynamicTexture(
    "fp-slash-crescent-tex",
    { width: 256, height: 128 },
    scene,
    false,
    Texture.BILINEAR_SAMPLINGMODE,
  );
  tex.hasAlpha = true;
  tex.wrapU = Texture.CLAMP_ADDRESSMODE;
  tex.wrapV = Texture.CLAMP_ADDRESSMODE;

  const ctx = tex.getContext();
  ctx.clearRect(0, 0, 256, 128);

  // Outer-to-inner feathered crescent silhouette strictly padded inside [18..238] x [14..114]
  const radGrad = ctx.createRadialGradient(132, 128, 56, 132, 128, 112);
  radGrad.addColorStop(0.0, "rgba(255, 255, 255, 0.0)");
  radGrad.addColorStop(0.42, "rgba(255, 252, 245, 0.46)");
  radGrad.addColorStop(0.76, "rgba(255, 255, 255, 1.0)");
  radGrad.addColorStop(0.91, "rgba(255, 254, 248, 0.72)");
  radGrad.addColorStop(1.0, "rgba(255, 255, 255, 0.0)");

  ctx.fillStyle = radGrad;
  ctx.beginPath();
  ctx.moveTo(22, 98);
  ctx.quadraticCurveTo(128, 16, 234, 88);
  ctx.quadraticCurveTo(132, 56, 22, 98);
  ctx.closePath();
  ctx.fill();

  // Taper both crescent tips smoothly to zero alpha so quad borders are 100% invisible
  const compositeCtx = ctx as typeof ctx & {
    globalCompositeOperation?: GlobalCompositeOperation;
  };
  if ("globalCompositeOperation" in compositeCtx) {
    compositeCtx.globalCompositeOperation = "destination-in";
    const tipFade = ctx.createLinearGradient(18, 0, 238, 0);
    tipFade.addColorStop(0.0, "rgba(255, 255, 255, 0.0)");
    tipFade.addColorStop(0.16, "rgba(255, 255, 255, 0.55)");
    tipFade.addColorStop(0.55, "rgba(255, 255, 255, 1.0)");
    tipFade.addColorStop(0.86, "rgba(255, 255, 255, 0.6)");
    tipFade.addColorStop(1.0, "rgba(255, 255, 255, 0.0)");
    ctx.fillStyle = tipFade;
    ctx.fillRect(0, 0, 256, 128);
    compositeCtx.globalCompositeOperation = "source-over";
  }

  tex.update(false);
  return tex;
}

/**
 * Generates a vertical streaky electric-cyan plasma sheath opacity texture for Smite
 * so the outer energy column reads as multi-strand ionized filaments instead of a flat tube.
 */
function createSmitePlasmaTexture(scene: Scene): DynamicTexture {
  const tex = new DynamicTexture(
    "vfx-smite-plasma-tex",
    { width: 128, height: 256 },
    scene,
    false,
    Texture.BILINEAR_SAMPLINGMODE,
  );
  tex.hasAlpha = true;
  tex.wrapU = Texture.WRAP_ADDRESSMODE;
  tex.wrapV = Texture.WRAP_ADDRESSMODE;

  const ctx = tex.getContext();
  ctx.clearRect(0, 0, 128, 256);

  // Soft base ionized sheath
  ctx.fillStyle = "rgba(255, 255, 255, 0.14)";
  ctx.fillRect(0, 0, 128, 256);

  // Crisp vertical electric-cyan energy filaments
  const streaks: readonly [number, number, number][] = [
    [14, 12, 0.72],
    [34, 8, 0.92],
    [56, 14, 0.68],
    [78, 9, 0.95],
    [102, 12, 0.78],
    [118, 7, 0.85],
  ];
  for (const [cx, halfW, peakAlpha] of streaks) {
    const grad = ctx.createLinearGradient(cx - halfW, 0, cx + halfW, 0);
    grad.addColorStop(0.0, "rgba(255, 255, 255, 0.0)");
    grad.addColorStop(0.5, `rgba(255, 255, 255, ${String(peakAlpha)})`);
    grad.addColorStop(1.0, "rgba(255, 255, 255, 0.0)");
    ctx.fillStyle = grad;
    ctx.fillRect(cx - halfW, 0, halfW * 2, 256);
  }

  tex.update(false);
  return tex;
}

/**
 * Generates a soft grounded radial contact-shadow disc texture for beneath fighters.
 */
function createContactShadowTexture(scene: Scene): DynamicTexture {
  const tex = new DynamicTexture(
    "fighter-contact-shadow-tex",
    { width: 64, height: 64 },
    scene,
    false,
    Texture.BILINEAR_SAMPLINGMODE,
  );
  tex.hasAlpha = true;
  const ctx = tex.getContext();
  ctx.clearRect(0, 0, 64, 64);
  const grad = ctx.createRadialGradient(32, 32, 4, 32, 32, 31);
  grad.addColorStop(0, "rgba(6, 5, 8, 0.68)");
  grad.addColorStop(0.42, "rgba(6, 5, 8, 0.56)");
  grad.addColorStop(0.74, "rgba(6, 5, 8, 0.24)");
  grad.addColorStop(1, "rgba(6, 5, 8, 0.0)");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 64, 64);
  tex.update(false);
  return tex;
}

export class BarWorldRenderer {
  private readonly scene: Scene;
  private readonly sim: BrawlSimulation;
  private readonly catalog: BarModelCatalog;
  private readonly camera: FreeCamera;
  private readonly isHeadless: boolean;

  // Core 4 always-active scene lights + 2 transient FX lights (disabled when inactive!)
  private readonly hemiLight: HemisphericLight;
  private readonly keyLight: DirectionalLight;
  private readonly barWarmLight: PointLight;
  private readonly zoneAccentLight: PointLight;
  private readonly berserkLight: PointLight;
  private readonly fxFlashLight: PointLight;
  private readonly zoneLightColors: Record<BarZone, Color3>;

  // Post-processing, IBL & PCF Shadows (guarded when headless NullEngine)
  private renderPipeline: DefaultRenderingPipeline | null = null;
  private shadowGenerator: ShadowGenerator | null = null;
  private envCubeTexture: RawCubeTexture | null = null;
  private splatterTexture: DynamicTexture | null = null;
  private slashArcTexture: DynamicTexture | null = null;
  private smitePlasmaTexture: DynamicTexture | null = null;
  private contactShadowTexture: DynamicTexture | null = null;
  private postProcessInitialized = false;
  private lightingAndFighterAssetsInitialized = false;
  private vfxTexturesInitialized = false;
  private initialBuildComplete = false;

  // Persistent resource tracking (level architecture lives in `levelEnv` for zero-leak swaps)
  private readonly materials: StandardMaterial[] = [];
  private readonly fpMeshes: Mesh[] = [];
  private levelEnv: LevelEnvironmentInstance | null = null;
  private activeLevelId: LevelId;

  // Dynamic entity visual registries
  private fighterSharedAssets: VoxelFighterSharedAssets | null = null;
  private readonly fighters = new Map<string, VoxelFighterRig>();
  private readonly pickups = new Map<string, PickupVisual>();
  private readonly projectiles = new Map<string, ProjectileVisual>();
  private readonly destructibles = new Map<string, DestructiblePropVisual>();
  private readonly activePickupIds = new Set<string>();
  private readonly activeProjectileIds = new Set<string>();
  private readonly activeDestructibleIds = new Set<string>();

  // Shared materials & 1-draw-call instanced prototypes for destructible props & fallback weapons
  private readonly fallbackWeaponMat: StandardMaterial;
  private readonly destructibleWoodMat: StandardMaterial;
  private readonly destructibleDarkWoodMat: StandardMaterial;
  private readonly destructibleGlassMat: StandardMaterial;
  private readonly destructibleFrameMat: StandardMaterial;
  private readonly fallbackWeaponProto: Mesh;
  private readonly destructibleWoodProto: Mesh;
  private readonly destructibleDarkWoodProto: Mesh;
  private readonly destructibleGlassProto: Mesh;
  private readonly destructibleFrameProto: Mesh;

  // Pickup target & Moose Machete highlight rings
  private readonly targetHighlightRing: Mesh;
  private readonly mooseGlintRing: Mesh;

  // Grounded contact shadow discs under fighters (1 draw call via ThinInstance, dirty-tracked)
  private readonly contactMat: StandardMaterial;
  private readonly contactShadowProto: Mesh;
  private readonly contactShadowMatrices: Float32Array;
  private readonly contactShadowCacheX = new Int32Array(MAX_CONTACT_SHADOWS);
  private readonly contactShadowCacheY = new Int32Array(MAX_CONTACT_SHADOWS);
  private readonly contactShadowCacheZ = new Int32Array(MAX_CONTACT_SHADOWS);
  private readonly contactShadowCacheState = new Int8Array(MAX_CONTACT_SHADOWS);
  private lastContactShadowCount = -1;
  private contactShadowsDirty = true;
  private readonly faceRepaintBudget: FaceRepaintBudget = {
    remaining: MAX_FACE_REPAINTS_PER_FRAME,
  };

  // First-person slimmer wrapped-finger voxel viewmodel (parented to camera)
  private readonly fpRoot: TransformNode;
  private readonly fpLeftArmPivot: TransformNode;
  private readonly fpRightArmPivot: TransformNode;
  private readonly fpRightFingersNode: TransformNode;
  private readonly fpWeaponMount: TransformNode;
  private readonly fpKickLegPivot: TransformNode;
  private readonly fpSlashArcMesh: Mesh;
  private readonly fpSlashArcMat: StandardMaterial;
  private readonly fpMuzzleFlashRoot: TransformNode;
  private readonly fpMuzzleFlashMat: StandardMaterial;
  private readonly fpSmiteTipMesh: Mesh;
  private readonly fpSmiteTipMat: StandardMaterial;
  private readonly fpSkinMat: StandardMaterial;
  private readonly fpForearmMidMat: StandardMaterial;
  private readonly fpForearmRearMat: StandardMaterial;
  private readonly fpCuffMat: StandardMaterial;
  private readonly fpSleeveMat: StandardMaterial;
  private readonly fpBloodKnuckleMat: StandardMaterial;
  private readonly fpBloodKnuckleMeshes: Mesh[] = [];
  private readonly fpBaseSkinColor: Color3;
  private readonly fpBaseCuffColor: Color3;
  private readonly fpBaseSleeveColor: Color3;
  private fpWeaponId: WeaponId = "fists";
  private fpWeaponInstance: ModelInstance | null = null;
  private fpWeaponFallback: AbstractMesh | null = null;
  private fpWeaponUsingModel = false;
  private lastBerserkVisual = false;
  private lastWeaponBloodLevel = -1;
  private firearmRecoilTimer = 0;
  private muzzleFlashTimer = 0;

  // 440-slot ThinInstance flying bimodal blood/gore/debris/spark voxel pool
  private readonly voxelProto: Mesh;
  private readonly voxelSlots: VoxelParticleSlot[] = [];
  private readonly voxelMatrices: Float32Array;
  private readonly voxelColors: Float32Array;
  private voxelWriteCursor = 0;
  private activeVoxelCount = 0;
  private voxelsMatrixDirty = false;
  private voxelsColorDirty = false;

  // 560-slot ThinInstance flush jagged crimson floor/wall/tabletop blood splatters
  private readonly decalMat: StandardMaterial;
  private readonly decalProto: Mesh;
  private readonly decalMatrices: Float32Array;
  private readonly decalColors: Float32Array;
  private decalWriteCursor = 0;
  private activeDecalCount = 0;
  private decalsDirty = false;

  // 56-slot camera-local ThinInstance Berserk blazing cubic flame cloud
  private readonly flameProto: Mesh;
  private readonly flameSlots: FlameVoxelSlot[] = [];
  private readonly flameMatrices: Float32Array;
  private readonly flameColors: Float32Array;
  private flameWriteCursor = 0;
  private activeFlameCount = 0;
  private flameEmitAccum = 0;
  private flamesDirty = false;

  // 8-slot 1-draw-call InstancedMesh flying severed voxel heads & arms
  private readonly severedBoxProto: Mesh;
  private readonly severedLimbSlots: SeveredLimbSlot[] = [];
  private severedLimbCursor = 0;
  private activeSeveredCount = 0;

  // Expanding crimson Shockwave ring
  private readonly shockwaveMesh: Mesh;
  private readonly shockwaveMat: StandardMaterial;
  private shockwaveTimer = 0;
  private shockwaveMaxRadius = 4.8;

  // Electric-cyan multi-strand Smite plasma column & blast ring (ref-10)
  private readonly smiteRoot: TransformNode;
  private readonly smiteCoreMesh: Mesh;
  private readonly smiteOuterMesh: Mesh;
  private readonly smiteArcProto: Mesh;
  private readonly smiteArcMatrices: Float32Array;
  private readonly smiteGroundRing: Mesh;
  private readonly smiteCoreMat: StandardMaterial;
  private readonly smiteOuterMat: StandardMaterial;
  private readonly smiteArcMat: StandardMaterial;
  private smiteTimer = 0;
  private smiteMaxRadius = 2.6;
  private smiteDebrisStepped = false;

  // Transient light flash state (Smite / gunshot) & cached FX light / bloom dirty state
  private fxFlashTimer = 0;
  private fxFlashDuration = 0.1;
  private fxFlashPeakIntensity = 0;
  private lastDynamicFxLightMask = 0;
  private lastBloomThreshold = Number.NaN;
  private lastBloomWeight = Number.NaN;

  // Camera shake, crouch smoothing, menu flyby, and deterministic PRNG state
  private currentEyeHeight = PLAYER_EYE_HEIGHT;
  private lastWorldRevision = -1;
  private animTime = 0;
  private shakeTrauma = 0;
  private hitPunchOffset = 0;
  private rngState = 0x51a7c3d9;
  private disposed = false;

  constructor(scene: Scene, sim: BrawlSimulation, options: BarWorldRendererOptions = {}) {
    this.scene = scene;
    this.sim = sim;
    this.activeLevelId = sim.levelId;
    this.isHeadless = !scene.getEngine().getRenderingCanvas();

    // First-person camera (Babylon inputs detached — all input routes through src/shared/input.ts)
    this.camera = new FreeCamera(
      "bar-fp-camera",
      new Vector3(sim.playerX, sim.playerY + PLAYER_EYE_HEIGHT, sim.playerZ),
      scene,
    );
    this.camera.fov = BASE_CAMERA_FOV;
    this.camera.minZ = 0.08;
    this.camera.maxZ = 75;
    this.camera.updateUpVectorFromRotation = true;
    this.camera.inputs.clear();
    scene.activeCamera = this.camera;

    // ---- Core 4-Light Rig + 2 Disabled-By-Default Transient FX Lights ----
    this.hemiLight = new HemisphericLight("bar-hemi", new Vector3(0, 1, 0), scene);
    this.keyLight = new DirectionalLight(
      "bar-key",
      new Vector3(-0.22, -1.0, 0.25).normalize(),
      scene,
    );
    this.keyLight.position.set(4, 14, -2);
    this.keyLight.shadowMinZ = 1;
    this.keyLight.shadowMaxZ = 34;
    this.keyLight.autoCalcShadowZBounds = false;
    this.keyLight.shadowFrustumSize = 26;

    this.barWarmLight = new PointLight("bar-warm-light", new Vector3(0, 3, 0), scene);
    this.zoneAccentLight = new PointLight("bar-zone-accent", new Vector3(0, 3, 0), scene);

    // Transient Berserk fire-fist point light (strictly disabled when inactive!)
    this.berserkLight = new PointLight("bar-berserk-fx-light", new Vector3(0, 2, 0), scene);
    this.berserkLight.diffuse = Color3.FromHexString("#FF9A2E");
    this.berserkLight.specular = Color3.FromHexString("#FFF094");
    this.berserkLight.intensity = 4.5;
    this.berserkLight.range = 15.0;
    this.berserkLight.setEnabled(false);

    // Transient Smite / gunshot flash point light (strictly disabled when inactive!)
    this.fxFlashLight = new PointLight("bar-fx-flash-light", new Vector3(0, 2, 0), scene);
    this.fxFlashLight.diffuse = SMITE_FLASH_COLOR.clone();
    this.fxFlashLight.specular = Color3.FromHexString("#B8FFFF");
    this.fxFlashLight.intensity = 0;
    this.fxFlashLight.range = 20.0;
    this.fxFlashLight.setEnabled(false);

    const deferBuild = options.deferBuild === true;

    this.zoneLightColors = {
      "main-hall": Color3.White(),
      stage: Color3.White(),
      mezzanine: Color3.White(),
      backroom: Color3.White(),
    };

    // Shared 6-light materials & 1-draw-call instanced prototypes for fallback weapons & destructibles
    this.fallbackWeaponMat = this.makeMat("bar-wp-fallback", "#9BA2AB", 6);
    this.fallbackWeaponMat.freeze();
    this.destructibleWoodMat = this.makeMat("bar-destructible-wood", "#633D22", 6);
    this.destructibleWoodMat.freeze();
    this.destructibleDarkWoodMat = this.makeMat("bar-destructible-darkwood", "#3F2616", 6);
    this.destructibleDarkWoodMat.freeze();
    this.destructibleFrameMat = this.makeMat("bar-destructible-frame", "#2E333B", 6);
    this.destructibleFrameMat.specularColor = new Color3(0.35, 0.35, 0.38);
    this.destructibleFrameMat.freeze();
    this.destructibleGlassMat = this.makeMat("bar-destructible-glass", "#9CD8D2", 6);
    this.destructibleGlassMat.alpha = 0.42;
    this.destructibleGlassMat.specularColor = new Color3(0.65, 0.85, 0.85);
    this.destructibleGlassMat.specularPower = 64;
    this.destructibleGlassMat.backFaceCulling = false;
    this.destructibleGlassMat.freeze();

    this.fallbackWeaponProto = CreateBox("bar-wp-fallback-proto", { size: 1 }, scene);
    this.fallbackWeaponProto.material = this.fallbackWeaponMat;
    this.fallbackWeaponProto.isPickable = false;
    this.fallbackWeaponProto.isVisible = false;

    this.destructibleWoodProto = CreateBox("bar-destructible-wood-proto", { size: 1 }, scene);
    this.destructibleWoodProto.material = this.destructibleWoodMat;
    this.destructibleWoodProto.isPickable = false;
    this.destructibleWoodProto.isVisible = false;
    this.destructibleWoodProto.receiveShadows = true;

    this.destructibleDarkWoodProto = CreateBox(
      "bar-destructible-darkwood-proto",
      { size: 1 },
      scene,
    );
    this.destructibleDarkWoodProto.material = this.destructibleDarkWoodMat;
    this.destructibleDarkWoodProto.isPickable = false;
    this.destructibleDarkWoodProto.isVisible = false;

    this.destructibleFrameProto = CreateBox("bar-destructible-frame-proto", { size: 1 }, scene);
    this.destructibleFrameProto.material = this.destructibleFrameMat;
    this.destructibleFrameProto.isPickable = false;
    this.destructibleFrameProto.isVisible = false;

    this.destructibleGlassProto = CreateBox("bar-destructible-glass-proto", { size: 1 }, scene);
    this.destructibleGlassProto.material = this.destructibleGlassMat;
    this.destructibleGlassProto.isPickable = false;
    this.destructibleGlassProto.isVisible = false;

    // ---- Model Catalog (lazily loads active level's .glb models) ----
    this.catalog = new BarModelCatalog(scene, {
      ...(options.modelLoader ? { loader: options.modelLoader } : {}),
      initialLevelId: this.activeLevelId,
      autoLoad: !deferBuild,
      onAllLoaded: () => {
        if (!this.disposed && this.initialBuildComplete) {
          this.upgradeLoadedModels();
        }
      },
    });

    // ---- Grounded Fighter Contact-Shadow Discs (1 draw call via ThinInstance) ----
    this.contactMat = new StandardMaterial("fighter-contact-shadow-mat", scene);
    this.contactMat.diffuseColor = new Color3(0.015, 0.012, 0.018);
    this.contactMat.emissiveColor = new Color3(0.008, 0.006, 0.01);
    this.contactMat.specularColor = new Color3(0, 0, 0);
    this.contactMat.disableLighting = true;
    this.contactMat.disableDepthWrite = true;
    this.contactMat.zOffset = -1;
    this.materials.push(this.contactMat);

    this.contactShadowProto = CreateDisc(
      "fighter-contact-shadow-proto",
      { radius: 0.56, tessellation: 16 },
      scene,
    );
    this.contactShadowProto.rotation.x = Math.PI * 0.5;
    this.contactShadowProto.material = this.contactMat;
    this.contactShadowProto.isPickable = false;
    this.contactShadowProto.alwaysSelectAsActiveMesh = true;
    this.contactShadowMatrices = new Float32Array(MAX_CONTACT_SHADOWS * 16);
    for (let i = 0; i < MAX_CONTACT_SHADOWS; i += 1) {
      this.writeHiddenMatrix(this.contactShadowMatrices, i);
    }
    this.contactShadowProto.thinInstanceSetBuffer("matrix", this.contactShadowMatrices, 16, false);
    this.contactShadowProto.thinInstanceCount = MAX_CONTACT_SHADOWS;

    // ---- Build Slimmer Wrapped-Finger First-Person Voxel Viewmodel (6-light rig) ----
    this.fpRoot = new TransformNode("fp-viewmodel-root", scene);
    this.fpRoot.parent = this.camera;

    this.fpSkinMat = this.makeMat("fp-skin-mat", "#DCA682", 6);
    this.fpBaseSkinColor = this.fpSkinMat.diffuseColor.clone();
    this.fpForearmMidMat = this.makeMat("fp-forearm-mid-mat", "#D49B76", 6);
    this.fpForearmRearMat = this.makeMat("fp-forearm-rear-mat", "#CC926D", 6);
    this.fpCuffMat = this.makeMat("fp-cuff-mat", "#A8A095", 6);
    this.fpCuffMat.specularColor.set(0.05, 0.05, 0.05);
    this.fpBaseCuffColor = this.fpCuffMat.diffuseColor.clone();
    this.fpSleeveMat = this.makeMat("fp-sleeve-mat", "#222936", 6);
    this.fpBaseSleeveColor = this.fpSleeveMat.diffuseColor.clone();
    this.fpBloodKnuckleMat = this.makeMat("fp-blood-knuckle-mat", "#B80E12", 6);
    this.fpBloodKnuckleMat.specularColor = new Color3(0.5, 0.14, 0.14);
    this.fpBloodKnuckleMat.specularPower = 56;
    this.fpBloodKnuckleMat.emissiveColor = new Color3(0.14, 0.01, 0.01);
    this.fpBloodKnuckleMat.freeze();

    this.fpLeftArmPivot = new TransformNode("fp-arm-left", scene);
    this.fpLeftArmPivot.parent = this.fpRoot;
    this.fpLeftArmPivot.scaling.setAll(0.78);
    this.fpRightArmPivot = new TransformNode("fp-arm-right", scene);
    this.fpRightArmPivot.parent = this.fpRoot;
    this.fpRightArmPivot.scaling.setAll(0.78);
    this.fpRightFingersNode = new TransformNode("fp-right-fingers", scene);
    this.fpRightFingersNode.parent = this.fpRightArmPivot;
    this.fpWeaponMount = new TransformNode("fp-weapon-mount", scene);
    this.fpWeaponMount.parent = this.fpRightArmPivot;
    this.fpWeaponMount.position.set(0.0, 0.025, 0.345);

    this.fpKickLegPivot = new TransformNode("fp-kick-leg", scene);
    this.fpKickLegPivot.parent = this.camera;
    this.fpKickLegPivot.setEnabled(false);

    // Tapered curved crescent melee slash arc (transparent alpha borders, subtle cool-white/warm-amber)
    this.fpSlashArcMat = this.makeEmissiveMat("fp-slash-arc-mat", "#F2E0D1", 0.0);
    this.fpSlashArcMat.emissiveColor.set(0.95, 0.88, 0.82);
    this.fpSlashArcMat.backFaceCulling = false;
    this.fpSlashArcMat.disableDepthWrite = true;
    this.fpSlashArcMat.alphaMode = Constants.ALPHA_COMBINE;
    this.fpSlashArcMesh = CreatePlane(
      "fp-slash-arc-ribbon",
      { width: 0.48, height: 0.16 },
      this.scene,
    );
    this.fpSlashArcMesh.parent = this.fpRoot;
    this.fpSlashArcMesh.position.set(0.06, -0.14, 0.56);
    this.fpSlashArcMesh.scaling.set(0.58, 0.58, 1);
    this.fpSlashArcMesh.material = this.fpSlashArcMat;
    this.fpSlashArcMesh.isPickable = false;
    this.fpSlashArcMesh.setEnabled(false);

    // Firearm muzzle flash starburst (parented to weapon mount)
    this.fpMuzzleFlashMat = this.makeEmissiveMat("fp-muzzle-flash-mat", "#FFE680", 0.92);
    this.fpMuzzleFlashMat.emissiveColor = new Color3(1.8, 1.35, 0.45);
    this.fpMuzzleFlashRoot = new TransformNode("fp-muzzle-flash-root", scene);
    this.fpMuzzleFlashRoot.parent = this.fpWeaponMount;
    this.fpMuzzleFlashRoot.setEnabled(false);
    for (let i = 0; i < 3; i += 1) {
      const fin = CreateBox(
        `fp-muzzle-fin-${String(i)}`,
        { width: 0.035, height: 0.24, depth: 0.14 },
        scene,
      );
      fin.parent = this.fpMuzzleFlashRoot;
      fin.rotation.z = (i * Math.PI) / 3;
      fin.material = this.fpMuzzleFlashMat;
      fin.isPickable = false;
      this.fpMeshes.push(fin);
    }

    // Smite finger-gun cyan aim spark tip
    this.fpSmiteTipMat = this.makeEmissiveMat("fp-smite-tip-mat", "#46F9FF", 0.92);
    this.fpSmiteTipMat.emissiveColor = new Color3(0.6, 1.8, 2.0);
    this.fpSmiteTipMesh = CreateBox("fp-smite-aim-tip", { size: 0.075 }, scene);
    this.fpSmiteTipMesh.parent = this.fpRightArmPivot;
    this.fpSmiteTipMesh.position.set(0.0, 0.04, 0.45);
    this.fpSmiteTipMesh.material = this.fpSmiteTipMat;
    this.fpSmiteTipMesh.isPickable = false;
    this.fpSmiteTipMesh.setEnabled(false);

    this.buildFirstPersonViewmodel();

    // ---- Pickup Target & Moose Machete Highlight Rings ----
    const highlightMat = this.makeEmissiveMat("pickup-highlight-mat", "#FFCC33", 0.85);
    highlightMat.freeze();
    this.targetHighlightRing = CreateTorus(
      "pickup-target-ring",
      { diameter: 0.62, thickness: 0.035, tessellation: 18 },
      scene,
    );
    this.targetHighlightRing.material = highlightMat;
    this.targetHighlightRing.isPickable = false;
    this.targetHighlightRing.setEnabled(false);

    const mooseGlintMat = this.makeEmissiveMat("moose-machete-glint", "#FF3624", 0.75);
    mooseGlintMat.freeze();
    this.mooseGlintRing = CreateTorus(
      "moose-glint-ring",
      { diameter: 0.78, thickness: 0.03, tessellation: 20 },
      scene,
    );
    this.mooseGlintRing.material = mooseGlintMat;
    this.mooseGlintRing.isPickable = false;
    this.mooseGlintRing.rotation.z = Math.PI * 0.5;
    this.mooseGlintRing.position.set(
      MOOSE_HEAD_POS.x - 0.52,
      MOOSE_HEAD_POS.y - 0.38,
      MOOSE_HEAD_POS.z,
    );
    this.mooseGlintRing.setEnabled(this.activeLevelId === "biker-bar");

    // ---- 640-Slot ThinInstance Bimodal Blood, Flesh, Debris & Spark Voxel Pool (6-light rig) ----
    const voxelMat = this.makeMat("vfx-voxel-mat", "#FFFFFF", 6);
    voxelMat.emissiveColor = new Color3(0.12, 0.012, 0.012);
    voxelMat.specularColor = new Color3(0.38, 0.14, 0.14);
    voxelMat.specularPower = 54;
    voxelMat.freeze();
    this.voxelProto = CreateBox("vfx-voxel-proto", { size: 1 }, scene);
    this.voxelProto.material = voxelMat;
    this.voxelProto.isPickable = false;
    this.voxelProto.alwaysSelectAsActiveMesh = true;

    this.voxelMatrices = new Float32Array(MAX_BLOOD_VOXELS * 16);
    this.voxelColors = new Float32Array(MAX_BLOOD_VOXELS * 4);
    for (let i = 0; i < MAX_BLOOD_VOXELS; i += 1) {
      this.voxelSlots.push({
        active: false,
        settled: false,
        x: 0,
        y: -50,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        rotX: 0,
        rotY: 0,
        rotZ: 0,
        angX: 0,
        angY: 0,
        angZ: 0,
        scaleX: 0,
        scaleY: 0,
        scaleZ: 0,
        age: 0,
        lifetime: 1,
        r: 0.85,
        g: 0.08,
        b: 0.1,
      });
      this.writeHiddenMatrix(this.voxelMatrices, i);
      this.writeColor4(this.voxelColors, i, 0.85, 0.08, 0.1, 1);
    }
    this.voxelProto.thinInstanceSetBuffer("matrix", this.voxelMatrices, 16, false);
    this.voxelProto.thinInstanceSetBuffer("color", this.voxelColors, 4, false);
    this.voxelProto.thinInstanceCount = MAX_BLOOD_VOXELS;
    this.voxelProto.setEnabled(false);

    // ---- 720-Slot ThinInstance Flush Glossy Crimson Voxel Blood Pools (V6, 6-light rig) ----
    this.decalMat = this.makeMat("vfx-decal-mat", "#D8141A", 6);
    this.decalMat.emissiveColor = new Color3(0.14, 0.008, 0.01);
    this.decalMat.specularColor = new Color3(0.72, 0.24, 0.24);
    this.decalMat.specularPower = 72;
    this.decalMat.zOffset = -2;
    this.decalProto = CreateBox("vfx-decal-proto", { width: 1, height: 0.0022, depth: 1 }, scene);
    this.decalProto.material = this.decalMat;
    this.decalProto.isPickable = false;
    this.decalProto.alwaysSelectAsActiveMesh = true;

    this.decalMatrices = new Float32Array(MAX_BLOOD_DECALS * 16);
    this.decalColors = new Float32Array(MAX_BLOOD_DECALS * 4);
    for (let i = 0; i < MAX_BLOOD_DECALS; i += 1) {
      this.writeHiddenMatrix(this.decalMatrices, i);
      this.writeColor4(this.decalColors, i, 1.0, 1.0, 1.0, 1);
    }
    this.decalProto.thinInstanceSetBuffer("matrix", this.decalMatrices, 16, false);
    this.decalProto.thinInstanceSetBuffer("color", this.decalColors, 4, false);
    this.decalProto.thinInstanceCount = MAX_BLOOD_DECALS;
    this.decalProto.setEnabled(false);

    // ---- 80-Slot Camera-Local ThinInstance Berserk Blazing Cubic Flame Cloud (ref-06) ----
    // Use emissiveColor = White so unclamped HDR thin-instance colors drive true white-gold bloom!
    const flameMat = this.makeEmissiveMat("vfx-berserk-flame-mat", "#FFFFFF", 0.88);
    flameMat.emissiveColor = new Color3(1.0, 1.0, 1.0);
    flameMat.freeze();
    this.flameProto = CreateBox("vfx-berserk-flame-proto", { size: 1 }, scene);
    this.flameProto.parent = this.fpRoot;
    this.flameProto.material = flameMat;
    this.flameProto.isPickable = false;
    this.flameProto.alwaysSelectAsActiveMesh = true;

    this.flameMatrices = new Float32Array(MAX_FLAME_VOXELS * 16);
    this.flameColors = new Float32Array(MAX_FLAME_VOXELS * 4);
    for (let i = 0; i < MAX_FLAME_VOXELS; i += 1) {
      this.flameSlots.push({
        active: false,
        fromLeft: i % 2 === 0,
        ox: 0,
        oy: 0,
        oz: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        rotX: 0,
        rotY: 0,
        rotZ: 0,
        angY: 0,
        baseScale: 0.055,
        age: 0,
        lifetime: 0.3,
        r: 1,
        g: 0.85,
        b: 0.1,
      });
      this.writeHiddenMatrix(this.flameMatrices, i);
      this.writeColor4(this.flameColors, i, 1, 0.85, 0.1, 0.88);
    }
    this.flameProto.thinInstanceSetBuffer("matrix", this.flameMatrices, 16, false);
    this.flameProto.thinInstanceSetBuffer("color", this.flameColors, 4, false);
    this.flameProto.thinInstanceCount = MAX_FLAME_VOXELS;
    this.flameProto.setEnabled(false);

    // ---- 8-Slot 1-Draw-Call InstancedMesh Severed Heads & Arms Pool (V5, 6-light rig) ----
    const severedMat = this.makeMat("vfx-severed-limb-mat", "#FFFFFF", 6);
    severedMat.specularColor = new Color3(0.24, 0.1, 0.1);
    severedMat.freeze();
    this.severedBoxProto = CreateBox("vfx-severed-box-proto", { size: 1 }, scene);
    this.severedBoxProto.material = severedMat;
    this.severedBoxProto.isPickable = false;
    this.severedBoxProto.isVisible = false;
    this.severedBoxProto.registerInstancedBuffer("color", 4);
    this.severedBoxProto.instancedBuffers["color"] = new Color4(0.86, 0.65, 0.51, 1);

    for (let i = 0; i < MAX_SEVERED_LIMBS; i += 1) {
      const root = new TransformNode(`vfx-severed-root-${String(i)}`, scene);
      root.setEnabled(false);

      const mainBlock = this.severedBoxProto.createInstance(`vfx-severed-main-${String(i)}`);
      mainBlock.parent = root;
      mainBlock.isPickable = false;
      mainBlock.instancedBuffers["color"] = new Color4(0.86, 0.65, 0.51, 1);

      const secondaryBlock = this.severedBoxProto.createInstance(`vfx-severed-sec-${String(i)}`);
      secondaryBlock.parent = root;
      secondaryBlock.isPickable = false;
      secondaryBlock.instancedBuffers["color"] = new Color4(0.2, 0.16, 0.14, 1);

      const stumpBlock = this.severedBoxProto.createInstance(`vfx-severed-stump-${String(i)}`);
      stumpBlock.parent = root;
      stumpBlock.isPickable = false;
      stumpBlock.instancedBuffers["color"] = new Color4(0.68, 0.04, 0.04, 1);

      this.severedLimbSlots.push({
        active: false,
        settled: false,
        x: 0,
        y: -50,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        rotX: 0,
        rotY: 0,
        rotZ: 0,
        angX: 0,
        angY: 0,
        angZ: 0,
        age: 0,
        lifetime: 10,
        halfHeight: 0.17,
        root,
        mainBlock,
        secondaryBlock,
        stumpBlock,
      });
    }

    // ---- Expanding Crimson Shockwave Ring ----
    this.shockwaveMat = this.makeEmissiveMat("vfx-shockwave-mat", "#FF3018", 0.0);
    this.shockwaveMat.emissiveColor = new Color3(1.5, 0.25, 0.12);
    this.shockwaveMesh = CreateTorus(
      "vfx-shockwave-ring",
      { diameter: 2.0, thickness: 0.18, tessellation: 28 },
      scene,
    );
    this.shockwaveMesh.material = this.shockwaveMat;
    this.shockwaveMesh.isPickable = false;
    this.shockwaveMesh.setEnabled(false);

    // ---- Towering Multi-Strand Electric-Cyan Smite Plasma Column (ref-10) ----
    this.smiteRoot = new TransformNode("vfx-smite-root", scene);
    this.smiteRoot.setEnabled(false);

    this.smiteCoreMat = this.makeEmissiveMat("vfx-smite-core-mat", "#E8FFFF", 0.98);
    this.smiteCoreMat.emissiveColor = new Color3(1.8, 3.0, 3.2);
    this.smiteCoreMat.alphaMode = Constants.ALPHA_ADD;
    this.smiteCoreMat.disableDepthWrite = true;
    this.smiteCoreMesh = CreateCylinder(
      "vfx-smite-core",
      { height: 11.0, diameter: 0.4, tessellation: 10 },
      scene,
    );
    this.smiteCoreMesh.parent = this.smiteRoot;
    this.smiteCoreMesh.position.y = 5.5;
    this.smiteCoreMesh.material = this.smiteCoreMat;
    this.smiteCoreMesh.isPickable = false;

    this.smiteOuterMat = this.makeEmissiveMat("vfx-smite-outer-mat", "#18F0FF", 0.48);
    this.smiteOuterMat.emissiveColor = new Color3(0.35, 2.25, 2.75);
    this.smiteOuterMat.alphaMode = Constants.ALPHA_ADD;
    this.smiteOuterMat.disableDepthWrite = true;
    this.smiteOuterMat.backFaceCulling = false;
    this.smiteOuterMesh = CreateCylinder(
      "vfx-smite-outer",
      { height: 11.0, diameter: 1.12, tessellation: 12 },
      scene,
    );
    this.smiteOuterMesh.parent = this.smiteRoot;
    this.smiteOuterMesh.position.y = 5.5;
    this.smiteOuterMesh.material = this.smiteOuterMat;
    this.smiteOuterMesh.isPickable = false;

    // 4 crackling jagged electric-cyan plasma strands (32 ThinInstance segments = 1 draw call!)
    this.smiteArcMat = this.makeEmissiveMat("vfx-smite-arc-mat", "#68FBFF", 0.94);
    this.smiteArcMat.emissiveColor = new Color3(0.95, 2.65, 3.05);
    this.smiteArcMat.alphaMode = Constants.ALPHA_ADD;
    this.smiteArcMat.disableDepthWrite = true;
    this.smiteArcProto = CreateBox("vfx-smite-arc-proto", { size: 1 }, scene);
    this.smiteArcProto.parent = this.smiteRoot;
    this.smiteArcProto.material = this.smiteArcMat;
    this.smiteArcProto.isPickable = false;
    this.smiteArcProto.alwaysSelectAsActiveMesh = true;
    this.smiteArcMatrices = new Float32Array(SMITE_ARC_COUNT * 16);
    for (let i = 0; i < SMITE_ARC_COUNT; i += 1) {
      this.writeHiddenMatrix(this.smiteArcMatrices, i);
    }
    this.smiteArcProto.thinInstanceSetBuffer("matrix", this.smiteArcMatrices, 16, false);
    this.smiteArcProto.thinInstanceCount = SMITE_ARC_COUNT;

    this.smiteGroundRing = CreateTorus(
      "vfx-smite-ground-ring",
      { diameter: 2.0, thickness: 0.14, tessellation: 24 },
      scene,
    );
    this.smiteGroundRing.parent = this.smiteRoot;
    this.smiteGroundRing.position.y = 0.08;
    this.smiteGroundRing.material = this.smiteArcMat;
    this.smiteGroundRing.isPickable = false;

    if (!deferBuild) {
      this.initPostProcessAndShadows();
      this.initLightingAndFighterAssets();
      this.initVfxDynamicTextures();
      this.buildInitialLevelEnvironment();
      this.rebuildDynamicEntities();
      this.lastWorldRevision = sim.worldRevision;
      this.initialBuildComplete = true;

      if (this.catalog.isReady()) {
        this.upgradeLoadedModels(false);
      }

      // Pre-warm 5/6-light shader permutations once at startup so first Berserk/Smite/gunshot never hitches
      this.prewarmDynamicFxLightShaders();
    }
  }

  getCamera(): FreeCamera {
    return this.camera;
  }

  getTotalModelCount(): number {
    return this.catalog.getTotalCount();
  }

  getLoadedModelCount(): number {
    return this.catalog.getLoadedCount();
  }

  /**
   * Starts active-level 3D .glb model loading via concurrency-limited queue for progressive startup.
   */
  startInitialModelLoad(
    options: BarModelCatalogLoadOptions = {},
  ): ConcurrentQueueHandle<BarModelId> {
    return this.catalog.startActiveLevelLoad({
      notifyOnComplete: false,
      ...options,
    });
  }

  /**
   * Progressive Stage 1A: Creates DefaultRenderingPipeline (ACES + half-res bloom) and 1024px PCF ShadowGenerator.
   */
  initPostProcessAndShadows(): void {
    if (this.disposed || this.postProcessInitialized) {
      return;
    }
    this.postProcessInitialized = true;
    if (this.isHeadless) {
      return;
    }

    const pipeline = new DefaultRenderingPipeline("bar-default-pipeline", true, this.scene, [
      this.camera,
    ]);
    pipeline.samples = 1;
    pipeline.fxaaEnabled = false;
    pipeline.imageProcessingEnabled = true;
    pipeline.imageProcessing.toneMappingEnabled = true;
    pipeline.imageProcessing.toneMappingType = ImageProcessingConfiguration.TONEMAPPING_ACES;
    pipeline.bloomEnabled = true;
    pipeline.bloomScale = 0.5;
    this.renderPipeline = pipeline;

    const sg = new ShadowGenerator(1024, this.keyLight);
    sg.usePercentageCloserFiltering = true;
    sg.filteringQuality = ShadowGenerator.QUALITY_LOW;
    sg.bias = 0.0012;
    sg.normalBias = 0.015;
    sg.darkness = 0.35;
    this.shadowGenerator = sg;
  }

  /**
   * Progressive Stage 1B: Applies scenario lighting + procedural RawCubeTexture IBL and builds shared fighter assets.
   */
  initLightingAndFighterAssets(): void {
    if (this.disposed || this.lightingAndFighterAssetsInitialized) {
      return;
    }
    this.lightingAndFighterAssetsInitialized = true;
    this.applyLevelLighting(this.sim.level, true);
    this.fighterSharedAssets = new VoxelFighterSharedAssets(this.scene);
  }

  /**
   * Progressive Stage 1C: Generates the 4 VFX DynamicTextures (contact shadow, slash crescent,
   * voxel blood splatter, and Smite plasma sheath) and freezes their static materials.
   */
  initVfxDynamicTextures(): void {
    if (this.disposed || this.vfxTexturesInitialized) {
      return;
    }
    this.vfxTexturesInitialized = true;
    const hasDynamicTex = canCreateDynamicTexture(this.scene);

    if (hasDynamicTex) {
      this.contactShadowTexture = createContactShadowTexture(this.scene);
      this.contactMat.diffuseTexture = this.contactShadowTexture;
      this.contactMat.useAlphaFromDiffuseTexture = true;
    } else {
      this.contactMat.alpha = 0.56;
    }
    this.contactMat.freeze();

    if (hasDynamicTex) {
      this.slashArcTexture = createSlashCrescentTexture(this.scene);
      this.fpSlashArcMat.opacityTexture = this.slashArcTexture;
    }

    if (hasDynamicTex) {
      this.decalMat.diffuseColor = Color3.White();
      this.splatterTexture = createVoxelBloodSplatterTexture(this.scene);
      this.decalMat.diffuseTexture = this.splatterTexture;
      this.decalMat.useAlphaFromDiffuseTexture = true;
      this.decalMat.alphaCutOff = 0.4;
    }
    this.decalMat.freeze();

    if (hasDynamicTex) {
      this.smitePlasmaTexture = createSmitePlasmaTexture(this.scene);
      this.smiteOuterMat.opacityTexture = this.smitePlasmaTexture;
    }
  }

  /**
   * Progressive Stage 2A: Builds the active scenario's 3D architecture & static landmarks.
   */
  buildInitialLevelEnvironment(): void {
    if (this.disposed || this.levelEnv) {
      return;
    }
    this.levelEnv = buildLevelEnvironment(this.sim.level, this.scene, this.catalog);
    this.mooseGlintRing.setEnabled(this.activeLevelId === "biker-bar");
  }

  /**
   * Progressive Stage 2B: Spawns a chunk of articulated VoxelFighterRigs across yielded frames.
   * Returns the next patron index after spawning up to `count` fighters.
   */
  spawnFightersBatch(startIndex: number, count: number): number {
    if (this.disposed) {
      return this.sim.patrons.length;
    }
    const sharedAssets =
      this.fighterSharedAssets ??
      (this.fighterSharedAssets = new VoxelFighterSharedAssets(this.scene));
    const safeStart = Math.max(0, Math.floor(startIndex));
    const safeCount = Math.max(1, Math.floor(count));
    const end = Math.min(this.sim.patrons.length, safeStart + safeCount);
    for (let i = safeStart; i < end; i += 1) {
      const patron = this.sim.patrons[i];
      if (!patron || this.fighters.has(patron.id)) {
        continue;
      }
      const rig = new VoxelFighterRig(this.scene, patron, sharedAssets);
      rig.update(patron, this.catalog, this.animTime, this.sim.brawlActive);
      this.fighters.set(patron.id, rig);
    }
    return end;
  }

  /**
   * Progressive Stage 2C: Finalizes destructible props, contact shadows, and PCF shadow caster lists.
   */
  finalizeInitialEntities(): void {
    if (this.disposed || this.initialBuildComplete) {
      return;
    }
    this.syncDestructibleProps();
    this.contactShadowsDirty = true;
    this.lastContactShadowCount = -1;
    this.refreshShadowCastersAndReceivers();
    this.lastWorldRevision = this.sim.worldRevision;
    this.initialBuildComplete = true;
  }

  /**
   * Progressive Stage 4: Runs after render muting is restored. Pre-warms 5/6-light shader
   * permutations and sweeps a 2-pass wide-FOV camera warmup from opposite roadhouse corners,
   * then restores the exact initial camera pose and `animTime = 0`.
   */
  runStartupShaderWarmup(snapshot: BrawlStateSnapshot): void {
    if (this.disposed || !this.initialBuildComplete) {
      return;
    }
    this.sync(snapshot, [], 0);
    this.prewarmDynamicFxLightShaders();

    runWideFovShaderWarmup(this.scene, this.camera, {
      warmupFov: 1.55,
      poses: STARTUP_WARMUP_POSES,
      onAfterRestore: () => {
        this.animTime = 0;
        this.camera.fov = BASE_CAMERA_FOV;
        this.camera.upVector.set(0, 1, 0);
        this.updateCamera(snapshot, snapshot.isCrouching, snapshot.hitstopRemainingSec, 0);
      },
    });
  }

  /**
   * Idempotent fallback helper used by error-recovery paths to guarantee the renderer is fully built.
   */
  ensureFallbackBuildComplete(): void {
    if (this.disposed) {
      return;
    }
    this.initPostProcessAndShadows();
    this.initLightingAndFighterAssets();
    this.initVfxDynamicTextures();
    this.buildInitialLevelEnvironment();
    if (!this.initialBuildComplete) {
      this.spawnFightersBatch(0, Math.max(1, this.sim.patrons.length));
      this.finalizeInitialEntities();
    }
    if (this.catalog.isReady()) {
      this.upgradeLoadedModels(false);
    }
    this.prewarmDynamicFxLightShaders();
  }

  getStats(): BarWorldStats {
    let drawCalls = 0;
    let activeTriangles = 0;
    const activeInstancedProtos = new Set<Mesh>();
    for (const mesh of this.scene.meshes) {
      if (!mesh.isEnabled() || !mesh.isVisible || mesh.visibility <= 0) {
        continue;
      }
      const indices = mesh.getTotalIndices();
      if (indices <= 0) {
        continue;
      }
      const triPerInst = Math.floor(indices / 3);
      if (mesh instanceof InstancedMesh) {
        activeTriangles += triPerInst;
        const src = mesh.sourceMesh;
        if (!src.isVisible || !src.isEnabled()) {
          activeInstancedProtos.add(src);
        }
        continue;
      }
      const subs = mesh.subMeshes as readonly unknown[] | undefined;
      const subCount = Math.max(1, Array.isArray(subs) ? subs.length : 0);
      drawCalls += subCount;
      const thinCount =
        mesh instanceof Mesh && mesh.thinInstanceCount > 0 ? mesh.thinInstanceCount : 1;
      activeTriangles += triPerInst * thinCount;
    }
    for (const proto of activeInstancedProtos) {
      const subs = proto.subMeshes as readonly unknown[] | undefined;
      drawCalls += Math.max(1, Array.isArray(subs) ? subs.length : 0);
    }

    if (this.shadowGenerator) {
      const renderList = this.shadowGenerator.getShadowMap()?.renderList;
      if (renderList) {
        const activeShadowInstancedProtos = new Set<Mesh>();
        for (const caster of renderList) {
          if (caster.isDisposed() || !caster.isEnabled() || !caster.isVisible) {
            continue;
          }
          if (caster instanceof InstancedMesh) {
            activeShadowInstancedProtos.add(caster.sourceMesh);
            continue;
          }
          const casterSubs = caster.subMeshes as readonly unknown[] | undefined;
          drawCalls += Math.max(1, Array.isArray(casterSubs) ? casterSubs.length : 0);
        }
        for (const proto of activeShadowInstancedProtos) {
          const protoSubs = proto.subMeshes as readonly unknown[] | undefined;
          drawCalls += Math.max(1, Array.isArray(protoSubs) ? protoSubs.length : 0);
        }
      }
    }

    let decodedBytes = 0;
    for (const tex of this.scene.textures) {
      const size = tex.getSize();
      if (size.width > 0 && size.height > 0) {
        const faces = tex.isCube ? 6 : 1;
        decodedBytes += size.width * size.height * 4 * faces * 1.333;
      }
    }
    if (this.shadowGenerator) {
      decodedBytes += 1024 * 1024 * 4;
    }
    if (this.renderPipeline) {
      // Half-res bloom & image processing render targets (~4.5 MB at 1280x720)
      decodedBytes += 4.5 * 1024 * 1024;
    }

    return {
      activeLevelId: this.activeLevelId,
      activeBloodVoxels: this.activeVoxelCount,
      activeBloodDecals: this.activeDecalCount,
      loadedModels: this.catalog.getLoadedCount(),
      totalModels: this.catalog.getTotalCount(),
      modelsReady: this.catalog.isReady(),
      activeLights: this.scene.lights.filter((l) => l.isEnabled()).length,
      fighterCount: this.fighters.size,
      pickupCount: this.pickups.size,
      projectileCount: this.projectiles.size,
      drawCalls,
      activeTriangles,
      decodedTextureMb: Math.round((decodedBytes / (1024 * 1024)) * 100) / 100,
    };
  }

  /**
   * Triggers the towering electric-cyan Smite laser pillar & explosive charcoal/crimson
   * voxel debris storm (ref-10). Exposed publicly for deterministic debug capture.
   */
  triggerSmiteVisual(x: number, y: number, z: number, radius = 2.6): void {
    this.smiteTimer = SMITE_DURATION_SEC;
    this.smiteMaxRadius = Math.max(1.8, radius);
    this.smiteDebrisStepped = false;
    this.smiteRoot.position.set(x, y, z);
    this.smiteRoot.setEnabled(true);
    this.applySmitePose(0);

    // Burst 96 tumbling charcoal, crimson & cyan voxel debris cubes (ref-10)
    this.spawnSmiteDebrisStorm(x, y, z, this.smiteMaxRadius);

    // Stamp sprawling crimson splatter carpet around the detonation zone
    this.stampBloodSplatter(x, y + 0.01, z, 0, 1, 0, 1.05, 6, 0, 0);

    // Electric cyan point-light room wash (ref-10)
    this.triggerFxFlashLight(x, y + 2.4, z, SMITE_FLASH_COLOR, 5.5, 0.62, 20.0);
    this.shakeTrauma = Math.min(1, this.shakeTrauma + 0.85);
  }

  /**
   * Deterministically scrubs the active Smite laser column & airborne debris cloud
   * to a normalized progress value in [0, 1] for matched screenshot capture.
   */
  setSmiteVisualProgress(progress: number): void {
    const p = clamp01(progress);
    this.smiteTimer = Math.max(0.001, (1 - p) * SMITE_DURATION_SEC);
    this.smiteRoot.setEnabled(true);
    this.applySmitePose(p);

    if (this.fxFlashTimer > 0) {
      const flashRatio = Math.max(0, 1 - p * 0.72);
      this.fxFlashLight.intensity = this.fxFlashPeakIntensity * flashRatio;
    }

    if (!this.smiteDebrisStepped && p > 0) {
      this.smiteDebrisStepped = true;
      const steps = Math.max(1, Math.round((p * 0.55) / 0.03));
      for (let i = 0; i < steps; i += 1) {
        this.updateVoxelParticles(0.03);
      }
      this.flushThinInstanceBuffers();
    }
  }

  /**
   * Spawns a burst of crisp white-gold square combat sparks (ref-08) at a world point.
   */
  triggerSlashSparkVisual(x: number, y: number, z: number): void {
    this.spawnMetalSparks(x, y, z, 18);
    this.flushThinInstanceBuffers();
  }

  sync(snapshot: BrawlStateSnapshot, events: readonly SimEvent[], dtSec: number): void {
    if (this.disposed || !this.initialBuildComplete) {
      return;
    }

    const dt = Number.isFinite(dtSec) ? Math.max(0, Math.min(0.1, dtSec)) : 0;
    this.animTime += dt;

    // Detect scenario switches and swap static 3D architecture with zero resource leaks
    const willRebuildDynamic = snapshot.worldRevision !== this.lastWorldRevision;
    if (this.sim.levelId !== this.activeLevelId) {
      this.rebuildLevelEnvironment(!willRebuildDynamic);
    }

    // Flush transient blood voxels, decals, severed limbs & rebuild entities on run reset
    if (willRebuildDynamic) {
      this.lastWorldRevision = snapshot.worldRevision;
      this.flushBloodAndVfx();
      this.rebuildDynamicEntities();
    }

    // Step level-specific animations (e.g., Disco LED dance floor & spinning mirror ball)
    this.levelEnv?.update(this.animTime, dt);

    // Consume simulation events into bimodal gore, splatters, dismemberment, gunshots, Smite & shake
    this.consumeEvents(events);

    // Update camera (menu scenic overview vs first-person brawler eye w/ crouch & hitstop punch)
    this.updateCamera(snapshot, snapshot.isCrouching, snapshot.hitstopRemainingSec, dt);

    // Smoothly tune dynamic 4th accent light + transient FX lights + bloom weight
    this.updateZoneAccentLight(snapshot.zone, dt);
    this.updateDynamicFxLights(snapshot, dt);

    // Update all articulated voxel fighters (budgeted face repaints) & dirty-tracked contact-shadow discs
    this.faceRepaintBudget.remaining = MAX_FACE_REPAINTS_PER_FRAME;
    const camX = this.camera.position.x;
    const camZ = this.camera.position.z;
    let shadowIdx = 0;
    let contactShadowsChanged = this.contactShadowsDirty;
    for (const patron of this.sim.patrons) {
      const rig = this.fighters.get(patron.id);
      if (rig) {
        const dx = patron.x - camX;
        const dz = patron.z - camZ;
        rig.update(
          patron,
          this.catalog,
          this.animTime,
          snapshot.brawlActive,
          dx * dx + dz * dz,
          this.faceRepaintBudget,
        );
      }
      if (shadowIdx < MAX_CONTACT_SHADOWS) {
        const qx = Math.round(patron.x * 100);
        const qy = Math.round(patron.y * 100);
        const qz = Math.round(patron.z * 100);
        const qState = patron.state === "downed" ? 1 : 0;
        if (
          this.contactShadowsDirty ||
          shadowIdx >= this.lastContactShadowCount ||
          this.contactShadowCacheX[shadowIdx] !== qx ||
          this.contactShadowCacheY[shadowIdx] !== qy ||
          this.contactShadowCacheZ[shadowIdx] !== qz ||
          this.contactShadowCacheState[shadowIdx] !== qState
        ) {
          this.contactShadowCacheX[shadowIdx] = qx;
          this.contactShadowCacheY[shadowIdx] = qy;
          this.contactShadowCacheZ[shadowIdx] = qz;
          this.contactShadowCacheState[shadowIdx] = qState;
          const floorY = getFloorHeightAt(patron.x, patron.z, patron.y + 0.25, this.sim.level);
          const heightAboveFloor = Math.max(0, patron.y - floorY);
          const airShrink = Math.max(0.45, 1 - heightAboveFloor * 0.22);
          const koExpand = qState === 1 ? 1.38 : 1.0;
          const rad = patron.widthScale * airShrink * koExpand;
          SCRATCH_POS.set(patron.x, floorY + 0.004, patron.z);
          SCRATCH_SCALE.set(rad, rad, 1);
          Quaternion.RotationYawPitchRollToRef(0, Math.PI * 0.5, 0, SCRATCH_QUAT);
          Matrix.ComposeToRef(SCRATCH_SCALE, SCRATCH_QUAT, SCRATCH_POS, SCRATCH_MATRIX);
          SCRATCH_MATRIX.copyToArray(this.contactShadowMatrices, shadowIdx * 16);
          contactShadowsChanged = true;
        }
        shadowIdx += 1;
      }
    }
    if (this.contactShadowsDirty || shadowIdx < this.lastContactShadowCount) {
      const clearEnd = this.contactShadowsDirty
        ? MAX_CONTACT_SHADOWS
        : Math.min(MAX_CONTACT_SHADOWS, Math.max(shadowIdx, this.lastContactShadowCount));
      for (let i = shadowIdx; i < clearEnd; i += 1) {
        this.writeHiddenMatrix(this.contactShadowMatrices, i);
      }
      contactShadowsChanged = true;
    }
    if (contactShadowsChanged || shadowIdx !== this.lastContactShadowCount) {
      this.contactShadowProto.thinInstanceBufferUpdated("matrix");
      this.contactShadowProto.setEnabled(shadowIdx > 0);
      this.lastContactShadowCount = shadowIdx;
      this.contactShadowsDirty = false;
    }

    // Sync world weapon pickups, destructible props & airborne projectiles
    this.syncPickups(snapshot);
    this.syncDestructibleProps();
    this.syncProjectiles();

    // Update slimmer wrapped-finger FP viewmodel, firearms, slash crescent, Berserk flames & kick leg
    this.updateFirstPersonViewmodel(
      snapshot,
      snapshot.weaponBloodLevel,
      snapshot.smiteAiming,
      snapshot.hitstopRemainingSec,
      dt,
    );

    // Step flying gore/debris voxels, Berserk flames, severed limbs, Shockwave & Smite column
    this.updateVoxelParticles(dt);
    this.updateBerserkFlames(snapshot.berserkActive && snapshot.mode !== "menu", dt);
    this.updateSeveredLimbs(dt);
    this.updateShockwave(dt);
    this.updateSmiteVisual(dt);

    // Flush thin-instance buffers at most once per frame & disable empty pools
    this.flushThinInstanceBuffers();
  }

  // ============================================================================
  // Per-Level Lighting, Post-Processing, IBL, Shadows & Zero-Leak Level Swaps
  // ============================================================================

  private applyLevelLighting(level: LevelDefinition, snapZone: boolean): void {
    const lt = level.lighting;
    const clearC = Color3.FromHexString(lt.clearHex);
    this.scene.clearColor = new Color4(clearC.r, clearC.g, clearC.b, 1.0);
    this.scene.ambientColor = Color3.FromHexString(lt.ambientHex);

    this.hemiLight.diffuse = Color3.FromHexString(lt.hemiDiffuseHex);
    this.hemiLight.groundColor = Color3.FromHexString(lt.hemiGroundHex);
    this.hemiLight.intensity = lt.hemiIntensity;

    this.keyLight.direction.set(lt.keyDir[0], lt.keyDir[1], lt.keyDir[2]).normalize();
    this.keyLight.diffuse = Color3.FromHexString(lt.keyDiffuseHex);
    this.keyLight.intensity = lt.keyIntensity;

    this.barWarmLight.position.set(lt.primaryLight.x, lt.primaryLight.y, lt.primaryLight.z);
    this.barWarmLight.diffuse = Color3.FromHexString(lt.primaryLight.colorHex);
    this.barWarmLight.intensity = lt.primaryLight.intensity;
    this.barWarmLight.range = lt.primaryLight.range;

    const zones: readonly BarZone[] = ["main-hall", "stage", "mezzanine", "backroom"];
    for (const z of zones) {
      this.zoneLightColors[z] = Color3.FromHexString(lt.zoneLights[z].colorHex);
    }

    if (snapZone) {
      const initZone = lt.zoneLights["main-hall"];
      this.zoneAccentLight.position.set(initZone.x, initZone.y, initZone.z);
      this.zoneAccentLight.diffuse.copyFrom(this.zoneLightColors["main-hall"]);
      this.zoneAccentLight.intensity = initZone.intensity;
      this.zoneAccentLight.range = initZone.range;
    }

    // Per-scenario ACES tone-mapping, half-res bloom & procedural cubemap IBL
    const post = SCENARIO_POST_PRESETS[level.id];
    if (this.renderPipeline) {
      this.renderPipeline.imageProcessing.exposure = post.exposure;
      this.renderPipeline.imageProcessing.contrast = post.contrast;
      this.renderPipeline.bloomThreshold = post.bloomThreshold;
      this.renderPipeline.bloomWeight = post.bloomWeight;
      this.renderPipeline.bloomKernel = post.bloomKernel;
      this.lastBloomThreshold = post.bloomThreshold;
      this.lastBloomWeight = post.bloomWeight;
    }

    if (!this.isHeadless) {
      if (this.envCubeTexture) {
        this.scene.environmentTexture = null;
        this.envCubeTexture.dispose();
        this.envCubeTexture = null;
      }
      this.envCubeTexture = createProceduralEnvironmentCube(this.scene, level.id);
      this.scene.environmentTexture = this.envCubeTexture;
      this.scene.environmentIntensity = post.environmentIntensity;
    }
  }

  private refreshShadowCastersAndReceivers(): void {
    if (!this.shadowGenerator) {
      return;
    }
    const shadowMap = this.shadowGenerator.getShadowMap();
    if (!shadowMap) {
      return;
    }
    shadowMap.renderList = [];

    // Register shadow receivers from level environment (plus fallback floor meshes)
    const receivers = getEnvShadowReceivers(this.levelEnv);
    if (receivers.length > 0) {
      for (const mesh of receivers) {
        if (mesh instanceof InstancedMesh) {
          mesh.sourceMesh.receiveShadows = true;
        } else {
          mesh.receiveShadows = true;
        }
      }
    } else {
      for (const mesh of this.scene.meshes) {
        if (
          !(mesh instanceof InstancedMesh) &&
          (mesh.name.includes("floor") ||
            mesh.name.includes("slab") ||
            mesh.name.includes("mezz") ||
            mesh.name.includes("stage"))
        ) {
          mesh.receiveShadows = true;
        }
      }
    }

    // Register casters strictly to hero static tables/bar + both mutually-exclusive torso proxies per fighter!
    // Never register full multi-mesh fighter hierarchies, small props, destructibles, or particles
    // (fighters & small clutter are grounded by 1-draw-call contactShadowProto ThinInstance discs).
    for (const mesh of getEnvShadowCasters(this.levelEnv)) {
      if (isHeroEnvShadowCaster(mesh)) {
        this.shadowGenerator.addShadowCaster(mesh, false);
      }
    }
    for (const [, rig] of this.fighters) {
      for (const torsoProxy of selectFighterShadowCasters(getFighterShadowMeshes(rig))) {
        this.shadowGenerator.addShadowCaster(torsoProxy, false);
      }
    }
  }

  private rebuildLevelEnvironment(refreshShadows = true): void {
    if (this.levelEnv) {
      this.levelEnv.dispose();
      this.levelEnv = null;
    }

    this.clearFpWeapon();
    this.fpWeaponId = "fists";
    this.fpWeaponUsingModel = false;

    for (const [, rig] of this.fighters) {
      rig.dispose();
    }
    this.fighters.clear();
    for (const [, visual] of this.pickups) {
      this.disposePickupVisual(visual);
    }
    this.pickups.clear();
    for (const [, visual] of this.projectiles) {
      this.disposeProjectileVisual(visual);
    }
    this.projectiles.clear();
    for (const [, visual] of this.destructibles) {
      this.disposeDestructibleVisual(visual);
    }
    this.destructibles.clear();

    this.activeLevelId = this.sim.levelId;
    this.catalog.setActiveLevel(this.activeLevelId);
    this.applyLevelLighting(this.sim.level, true);
    this.levelEnv = buildLevelEnvironment(this.sim.level, this.scene, this.catalog);
    if (this.catalog.isReady()) {
      this.levelEnv.upgradeCompiledModels(this.catalog);
    }
    this.mooseGlintRing.setEnabled(this.activeLevelId === "biker-bar");
    this.contactShadowsDirty = true;
    this.lastContactShadowCount = -1;
    if (refreshShadows) {
      this.refreshShadowCastersAndReceivers();
    }
    this.prewarmDynamicFxLightShaders();
  }

  // ============================================================================
  // Material Helpers
  // ============================================================================

  private makeMat(name: string, hex: string, maxLights = 4): StandardMaterial {
    const mat = new StandardMaterial(name, this.scene);
    mat.diffuseColor = Color3.FromHexString(hex);
    mat.specularColor = new Color3(0.12, 0.12, 0.12);
    mat.emissiveColor = new Color3(0, 0, 0);
    mat.maxSimultaneousLights = maxLights;
    this.materials.push(mat);
    return mat;
  }

  private makeEmissiveMat(name: string, hex: string, alpha = 1.0): StandardMaterial {
    const mat = new StandardMaterial(name, this.scene);
    mat.diffuseColor = new Color3(0, 0, 0);
    mat.specularColor = new Color3(0, 0, 0);
    mat.emissiveColor = Color3.FromHexString(hex);
    mat.disableLighting = true;
    mat.alpha = alpha;
    this.materials.push(mat);
    return mat;
  }

  // ============================================================================
  // Slimmer Wrapped-Finger First-Person Voxel Viewmodel (ref-01, 03, 06, 08, 12)
  // ============================================================================

  private buildFirstPersonViewmodel(): void {
    const bootMat = this.makeMat("fp-boot-mat", "#1A1717", 6);
    bootMat.freeze();
    const bootToeMat = this.makeMat("fp-boot-toe-mat", "#36393F", 6);
    bootToeMat.freeze();
    const jeansMat = this.makeMat("fp-jeans-mat", "#223045", 6);
    jeansMat.freeze();

    const buildWrappedArm = (
      side: "l" | "r",
      pivot: TransformNode,
      fingersParent: TransformNode,
    ): void => {
      const sign = side === "l" ? -1 : 1;
      const sleeve = CreateBox(
        `fp-sleeve-${side}`,
        { width: 0.118, height: 0.118, depth: 0.34 },
        this.scene,
      );
      sleeve.parent = pivot;
      sleeve.position.set(0, -0.02, -0.15);
      sleeve.material = this.fpSleeveMat;
      sleeve.isPickable = false;
      this.fpMeshes.push(sleeve);

      const cuff = CreateBox(
        `fp-cuff-${side}`,
        { width: 0.124, height: 0.124, depth: 0.05 },
        this.scene,
      );
      cuff.parent = pivot;
      cuff.position.set(0, -0.015, 0.032);
      cuff.material = this.fpCuffMat;
      cuff.isPickable = false;
      this.fpMeshes.push(cuff);

      // Two-segment forearm supports molten red -> orange -> yellow Berserk gradient (ref-06)
      const forearmRear = CreateBox(
        `fp-forearm-rear-${side}`,
        { width: 0.104, height: 0.104, depth: 0.125 },
        this.scene,
      );
      forearmRear.parent = pivot;
      forearmRear.position.set(0, -0.005, 0.118);
      forearmRear.material = this.fpForearmRearMat;
      forearmRear.isPickable = false;
      this.fpMeshes.push(forearmRear);

      const forearmFront = CreateBox(
        `fp-forearm-front-${side}`,
        { width: 0.098, height: 0.098, depth: 0.115 },
        this.scene,
      );
      forearmFront.parent = pivot;
      forearmFront.position.set(0, 0.002, 0.228);
      forearmFront.material = this.fpForearmMidMat;
      forearmFront.isPickable = false;
      this.fpMeshes.push(forearmFront);

      // Slimmer palm seated behind the weapon grip pocket (z = 0.345)
      const palm = CreateBox(
        `fp-palm-${side}`,
        { width: 0.108, height: 0.104, depth: 0.092 },
        this.scene,
      );
      palm.parent = pivot;
      palm.position.set(0, 0.014, 0.305);
      palm.material = this.fpSkinMat;
      palm.isPickable = false;
      this.fpMeshes.push(palm);

      // Articulated curled finger bridge & wrapped lower fingertips (clasps weapon shafts cleanly)
      const fingerBridge = CreateBox(
        `fp-fingers-bridge-${side}`,
        { width: 0.102, height: 0.048, depth: 0.068 },
        this.scene,
      );
      fingerBridge.parent = fingersParent;
      fingerBridge.position.set(sign * 0.004, 0.044, 0.365);
      fingerBridge.material = this.fpSkinMat;
      fingerBridge.isPickable = false;
      this.fpMeshes.push(fingerBridge);

      const fingerCurl = CreateBox(
        `fp-fingers-curl-${side}`,
        { width: 0.098, height: 0.068, depth: 0.038 },
        this.scene,
      );
      fingerCurl.parent = fingersParent;
      fingerCurl.position.set(sign * 0.006, 0.006, 0.39);
      fingerCurl.material = this.fpSkinMat;
      fingerCurl.isPickable = false;
      this.fpMeshes.push(fingerCurl);

      // Side-wrapped voxel thumb clasping the inner edge of handles (ref-01, ref-03)
      const thumb = CreateBox(
        `fp-thumb-${side}`,
        { width: 0.044, height: 0.052, depth: 0.092 },
        this.scene,
      );
      thumb.parent = pivot;
      thumb.position.set(-sign * 0.064, 0.038, 0.338);
      thumb.rotation.set(-0.12, sign * 0.14, sign * 0.28);
      thumb.material = this.fpSkinMat;
      thumb.isPickable = false;
      this.fpMeshes.push(thumb);

      // Progressive blood stain cap over knuckles (scales with snapshot.weaponBloodLevel)
      const bloodKnuckle = CreateBox(
        `fp-blood-knuckle-${side}`,
        { width: 0.104, height: 0.056, depth: 0.044 },
        this.scene,
      );
      bloodKnuckle.parent = fingersParent;
      bloodKnuckle.position.set(sign * 0.006, 0.032, 0.394);
      bloodKnuckle.material = this.fpBloodKnuckleMat;
      bloodKnuckle.isPickable = false;
      bloodKnuckle.setEnabled(false);
      this.fpMeshes.push(bloodKnuckle);
      this.fpBloodKnuckleMeshes.push(bloodKnuckle);
    };

    buildWrappedArm("l", this.fpLeftArmPivot, this.fpLeftArmPivot);
    buildWrappedArm("r", this.fpRightArmPivot, this.fpRightFingersNode);

    const shin = CreateBox("fp-kick-shin", { width: 0.17, height: 0.17, depth: 0.56 }, this.scene);
    shin.parent = this.fpKickLegPivot;
    shin.position.set(0, 0, -0.1);
    shin.material = jeansMat;
    shin.isPickable = false;
    this.fpMeshes.push(shin);

    const boot = CreateBox("fp-kick-boot", { width: 0.2, height: 0.27, depth: 0.2 }, this.scene);
    boot.parent = this.fpKickLegPivot;
    boot.position.set(0, 0.06, 0.24);
    boot.material = bootMat;
    boot.isPickable = false;
    this.fpMeshes.push(boot);

    const sole = CreateBox("fp-kick-sole", { width: 0.21, height: 0.29, depth: 0.05 }, this.scene);
    sole.parent = this.fpKickLegPivot;
    sole.position.set(0, 0.06, 0.34);
    sole.material = bootToeMat;
    sole.isPickable = false;
    this.fpMeshes.push(sole);
  }

  private syncFirstPersonWeapon(weaponId: WeaponId): void {
    const modelLoaded = weaponId !== "fists" && this.catalog.isLoaded(weaponId);
    if (weaponId === this.fpWeaponId && this.fpWeaponUsingModel === modelLoaded) {
      return;
    }

    this.clearFpWeapon();
    this.fpWeaponId = weaponId;
    this.fpWeaponUsingModel = false;

    if (weaponId === "fists") {
      return;
    }

    const xform = FP_WEAPON_TRANSFORMS[weaponId];
    const inst = this.catalog.instantiate(weaponId, {
      namePrefix: `fp-weapon-${weaponId}`,
      maxSimultaneousLights: 6,
    });
    if (inst) {
      inst.root.parent = this.fpWeaponMount;
      inst.root.position.set(xform.posX, xform.posY, xform.posZ);
      inst.root.rotation.set(xform.rotX, xform.rotY, xform.rotZ);
      inst.root.scaling.setAll(xform.scale);
      this.fpWeaponInstance = inst;
      this.fpWeaponUsingModel = true;
    } else {
      this.catalog.ensureModelLoaded(weaponId);
      const fb = this.createFallbackWeaponBox(`fp-fb-${weaponId}`, weaponId);
      fb.parent = this.fpWeaponMount;
      fb.position.set(
        xform.posX,
        xform.posY + (isFirearmWeapon(weaponId) ? 0.05 : 0.2),
        xform.posZ,
      );
      fb.rotation.set(xform.rotX, xform.rotY, xform.rotZ);
      this.fpWeaponFallback = fb;
    }

    // Position muzzle flash node at the front barrel tip for firearms
    if (weaponId === "shotgun") {
      this.fpMuzzleFlashRoot.position.set(-0.02, 0.1, 0.72);
    } else if (weaponId === "pistol") {
      this.fpMuzzleFlashRoot.position.set(-0.01, 0.11, 0.34);
    }
  }

  private clearFpWeapon(): void {
    if (this.fpWeaponInstance) {
      this.fpWeaponInstance.dispose();
      this.fpWeaponInstance = null;
    }
    if (this.fpWeaponFallback) {
      this.fpWeaponFallback.dispose();
      this.fpWeaponFallback = null;
    }
  }

  private updateFirstPersonViewmodel(
    snapshot: BrawlStateSnapshot,
    weaponBloodLevel: number,
    smiteAiming: boolean,
    hitstopRemainingSec: number,
    dtSec: number,
  ): void {
    const showFp = snapshot.mode !== "menu";
    this.fpRoot.setEnabled(showFp);
    if (!showFp) {
      this.fpKickLegPivot.setEnabled(false);
      this.fpSlashArcMesh.setEnabled(false);
      this.fpMuzzleFlashRoot.setEnabled(false);
      this.fpSmiteTipMesh.setEnabled(false);
      return;
    }

    const activeWeapon: WeaponId =
      snapshot.berserkActive || smiteAiming ? "fists" : snapshot.equippedWeapon;
    this.syncFirstPersonWeapon(activeWeapon);

    // Wrapped finger grip offset: open slightly forward around handles when holding a weapon
    const holdingWeapon = activeWeapon !== "fists";
    this.fpRightFingersNode.position.set(0, holdingWeapon ? 0.008 : 0, holdingWeapon ? 0.022 : 0);

    // Molten Berserk fire-fist shader transition (ref-06: glowing crimson sleeve -> orange forearm -> golden fist)
    let shouldSeedFlames = false;
    if (snapshot.berserkActive !== this.lastBerserkVisual) {
      this.lastBerserkVisual = snapshot.berserkActive;
      this.lastWeaponBloodLevel = -1;
      if (snapshot.berserkActive) {
        // Rich molten golden-yellow (#FDD502) fist facets -> blazing orange wrists -> fiery crimson forearms (ref-06)
        this.fpSkinMat.diffuseColor.set(1.0, 0.84, 0.04);
        this.fpSkinMat.emissiveColor.set(1.75, 1.25, 0.08);
        this.fpForearmMidMat.diffuseColor.set(0.98, 0.56, 0.06);
        this.fpForearmMidMat.emissiveColor.set(1.45, 0.58, 0.04);
        this.fpForearmRearMat.diffuseColor.set(0.9, 0.28, 0.04);
        this.fpForearmRearMat.emissiveColor.set(1.05, 0.26, 0.03);
        this.fpCuffMat.diffuseColor.set(0.84, 0.18, 0.04);
        this.fpCuffMat.emissiveColor.set(0.76, 0.16, 0.025);
        this.fpSleeveMat.diffuseColor.set(0.68, 0.12, 0.04);
        this.fpSleeveMat.emissiveColor.set(0.56, 0.1, 0.02);
        shouldSeedFlames = true;
      } else {
        this.fpSkinMat.emissiveColor.set(0, 0, 0);
        this.fpSkinMat.diffuseColor.copyFrom(this.fpBaseSkinColor);
        this.fpForearmMidMat.emissiveColor.set(0, 0, 0);
        this.fpForearmMidMat.diffuseColor.set(0.83, 0.61, 0.46);
        this.fpForearmRearMat.emissiveColor.set(0, 0, 0);
        this.fpForearmRearMat.diffuseColor.set(0.8, 0.57, 0.43);
        this.fpCuffMat.emissiveColor.set(0, 0, 0);
        this.fpCuffMat.diffuseColor.copyFrom(this.fpBaseCuffColor);
        this.fpSleeveMat.emissiveColor.set(0, 0, 0);
        this.fpSleeveMat.diffuseColor.copyFrom(this.fpBaseSleeveColor);
      }
    }

    // Progressive blood staining on knuckles (disabled during Berserk molten glow)
    const clampedBlood = clamp01(weaponBloodLevel);
    if (!snapshot.berserkActive && Math.abs(clampedBlood - this.lastWeaponBloodLevel) > 0.04) {
      this.lastWeaponBloodLevel = clampedBlood;
      const showBlood = clampedBlood > 0.08;
      for (const patch of this.fpBloodKnuckleMeshes) {
        patch.setEnabled(showBlood);
        if (showBlood) {
          const s = 0.68 + clampedBlood * 0.42;
          patch.scaling.set(s, s, 1);
        }
      }
      this.fpSkinMat.diffuseColor.set(
        lerpNum(this.fpBaseSkinColor.r, 0.72, clampedBlood * 0.35),
        lerpNum(this.fpBaseSkinColor.g, 0.22, clampedBlood * 0.45),
        lerpNum(this.fpBaseSkinColor.b, 0.18, clampedBlood * 0.45),
      );
    } else if (snapshot.berserkActive) {
      for (const patch of this.fpBloodKnuckleMeshes) {
        patch.setEnabled(false);
      }
    }

    // Decay firearm recoil & muzzle flash timers
    this.firearmRecoilTimer = Math.max(0, this.firearmRecoilTimer - dtSec);
    this.muzzleFlashTimer = Math.max(0, this.muzzleFlashTimer - dtSec);
    if (this.muzzleFlashTimer > 0 && isFirearmWeapon(activeWeapon)) {
      this.fpMuzzleFlashRoot.setEnabled(true);
      const ms = 0.75 + (this.muzzleFlashTimer / 0.065) * 0.55;
      this.fpMuzzleFlashRoot.scaling.setAll(ms);
      this.fpMuzzleFlashRoot.rotation.z = this.animTime * 42;
    } else {
      this.fpMuzzleFlashRoot.setEnabled(false);
    }

    const moveFactor = Math.min(1, this.sim.playerSpeed / 5.4);
    const walkBobX = Math.cos(this.sim.playerWalkPhase) * 0.022 * moveFactor;
    const walkBobY = Math.abs(Math.sin(this.sim.playerWalkPhase)) * 0.026 * moveFactor;
    const breathY = Math.sin(this.animTime * 2.4) * 0.006;

    // Canonical bare-fist boxing guard (slimmer lowered idle stance; symmetric wide blazing stance in Berserk, ref-06)
    let lx = (snapshot.berserkActive ? -0.28 : -0.26) + walkBobX;
    let ly = (snapshot.berserkActive ? -0.23 : -0.26) - walkBobY + breathY;
    let lz = snapshot.berserkActive ? 0.44 : 0.42;
    let lRotX = snapshot.berserkActive ? -0.14 : -0.16;
    let lRotY = snapshot.berserkActive ? 0.2 : 0.24;
    let lRotZ = snapshot.berserkActive ? -0.14 : -0.16;

    let rx = (snapshot.berserkActive ? 0.28 : 0.28) + walkBobX;
    let ry = (snapshot.berserkActive ? -0.23 : -0.3) - walkBobY + breathY;
    let rz = snapshot.berserkActive ? 0.44 : 0.38;
    let rRotX = snapshot.berserkActive ? -0.14 : -0.18;
    let rRotY = snapshot.berserkActive ? -0.2 : -0.22;
    let rRotZ = snapshot.berserkActive ? 0.14 : 0.16;

    if (activeWeapon === "shotgun") {
      // Two-handed roadhouse pump-shotgun stance
      rx = 0.21 + walkBobX * 0.6;
      ry = -0.23 - walkBobY * 0.6 + breathY;
      rz = 0.36;
      rRotX = -0.02;
      rRotY = -0.06;
      rRotZ = 0.02;

      lx = 0.05 + walkBobX * 0.6;
      ly = -0.26 - walkBobY * 0.6 + breathY;
      lz = 0.54;
      lRotX = -0.08;
      lRotY = 0.48;
      lRotZ = -0.12;
    } else if (activeWeapon === "pistol") {
      // Compact guard pistol two-hand ready stance
      rx = 0.2 + walkBobX * 0.6;
      ry = -0.21 - walkBobY * 0.6 + breathY;
      rz = 0.42;
      rRotX = -0.02;
      rRotY = -0.08;
      rRotZ = 0.02;

      lx = 0.08 + walkBobX * 0.6;
      ly = -0.24 - walkBobY * 0.6 + breathY;
      lz = 0.4;
      lRotX = -0.12;
      lRotY = 0.52;
      lRotZ = -0.22;
    } else if (activeWeapon !== "fists") {
      rx = 0.29 + walkBobX;
      ry = -0.25 - walkBobY + breathY;
      rz = 0.42;
      rRotX = -0.12;
      rRotY = -0.18;
      rRotZ = 0.1;
      ly -= 0.05;
    }

    // Apply snappy firearm kickback recoil when recently fired
    if (this.firearmRecoilTimer > 0 && isFirearmWeapon(activeWeapon)) {
      const rec = smoothstep01(this.firearmRecoilTimer / 0.22);
      const kick = activeWeapon === "shotgun" ? 1.0 : 0.55;
      rz -= 0.1 * rec * kick;
      ry += 0.045 * rec * kick;
      rRotX -= 0.32 * rec * kick;
      if (activeWeapon === "shotgun") {
        lz -= 0.09 * rec;
        ly += 0.03 * rec;
      }
    }

    let showSlashArc = false;
    let slashArcAlpha = 0;
    let slashArcProgress = 0;

    if (smiteAiming) {
      // Finger-gun slow-mo Smite targeting pose
      rx = 0.14;
      ry = -0.12;
      rz = 0.56;
      rRotX = 0.02;
      rRotY = -0.12;
      rRotZ = 0.04;
      lx = -0.3;
      ly = -0.34;
      lz = 0.34;
      this.fpSmiteTipMesh.setEnabled(true);
      const pulse = 0.85 + Math.sin(this.animTime * 22) * 0.25;
      this.fpSmiteTipMesh.scaling.setAll(pulse);
    } else {
      this.fpSmiteTipMesh.setEnabled(false);

      if (snapshot.isBlocking) {
        lx = -0.15;
        ly = -0.14;
        lz = 0.45;
        lRotX = -0.58;
        lRotY = 0.68;
        lRotZ = -0.54;

        rx = 0.16;
        ry = -0.16;
        rz = 0.43;
        rRotX = -0.52;
        rRotY = -0.64;
        rRotZ = 0.48;
      } else if (snapshot.heavyChargeRatio > 0) {
        const c = smoothstep01(snapshot.heavyChargeRatio);
        const shake = Math.sin(this.animTime * 48) * 0.011 * c;
        rx += 0.14 * c + shake;
        ry += 0.12 * c;
        rz -= 0.12 * c;
        rRotX -= 0.42 * c;
        rRotY += 0.28 * c;
        rRotZ -= 0.34 * c;

        lx -= 0.05 * c;
        lz += 0.06 * c;
      } else if (snapshot.isSwinging) {
        const p = snapshot.swingProgress;
        const punchArc = Math.sin(clamp01(p / 0.58) * Math.PI);
        const isHeavy = this.sim.swingIsHeavy;
        const comboStep = this.sim.swingComboStep;

        if (activeWeapon === "fists") {
          const leftStrike = snapshot.berserkActive
            ? comboStep % 2 === 0
            : !isHeavy && comboStep % 3 === 1;
          if (leftStrike) {
            if (snapshot.berserkActive) {
              lx = lerpNum(-0.28, -0.12, punchArc);
              ly = lerpNum(-0.22, -0.09, punchArc);
              lz = lerpNum(0.44, 0.68, punchArc);
              lRotX = lerpNum(-0.14, 0.04, punchArc);
              lRotY = lerpNum(0.2, 0.06, punchArc);
              lRotZ = lerpNum(-0.14, -0.26, punchArc);
            } else {
              lx = lerpNum(-0.25, -0.05, punchArc);
              ly = lerpNum(-0.22, -0.09, punchArc);
              lz = lerpNum(0.43, 0.78, punchArc);
              lRotX = lerpNum(-0.16, 0.06, punchArc);
              lRotY = lerpNum(0.24, -0.14, punchArc);
              lRotZ = lerpNum(-0.16, -0.58, punchArc);
            }
          } else if (snapshot.berserkActive) {
            rx = lerpNum(0.28, 0.12, punchArc);
            ry = lerpNum(-0.22, -0.09, punchArc);
            rz = lerpNum(0.44, 0.68, punchArc);
            rRotX = lerpNum(-0.14, 0.04, punchArc);
            rRotY = lerpNum(-0.2, -0.06, punchArc);
            rRotZ = lerpNum(0.14, 0.26, punchArc);
          } else {
            const boost = isHeavy ? 1.18 : 1.0;
            rx = lerpNum(0.27, -0.05, punchArc);
            ry = lerpNum(-0.27, -0.1, punchArc);
            rz = lerpNum(0.39, 0.76 * boost, punchArc);
            rRotX = lerpNum(-0.18, 0.14, punchArc);
            rRotY = lerpNum(-0.22, 0.38, punchArc);
            rRotZ = lerpNum(0.16, 0.78, punchArc);
          }
        } else {
          if (p < 0.2) {
            const w = smoothstep01(p / 0.2);
            rx = lerpNum(0.29, 0.42, w);
            ry = lerpNum(-0.25, -0.1, w);
            rz = lerpNum(0.42, 0.34, w);
            rRotX = lerpNum(-0.12, -0.42, w);
            rRotY = lerpNum(-0.18, 0.18, w);
            rRotZ = lerpNum(0.1, -0.32, w);
          } else if (p < 0.62) {
            const s = smoothstep01((p - 0.2) / 0.42);
            const fwd = Math.sin(s * Math.PI) * (isHeavy ? 0.3 : 0.2);
            rx = lerpNum(0.42, -0.18, s);
            ry = lerpNum(-0.1, -0.3, s);
            rz = lerpNum(0.34, 0.45, s) + fwd;
            rRotX = lerpNum(-0.42, 0.52, s);
            rRotY = lerpNum(0.18, -0.56, s);
            rRotZ = lerpNum(-0.32, 1.06, s);

            // Flash crisp tapered crescent ONLY during the peak 25% of an active melee swing
            if (!isFirearmWeapon(activeWeapon) && p >= 0.3 && p <= 0.55) {
              const peakT = (p - 0.3) / 0.25;
              showSlashArc = true;
              slashArcProgress = peakT;
              slashArcAlpha = Math.sin(peakT * Math.PI) * (isHeavy ? 0.36 : 0.32);
            }
          } else {
            const r = smoothstep01((p - 0.62) / 0.38);
            rx = lerpNum(-0.18, 0.29, r);
            ry = lerpNum(-0.3, -0.25, r);
            rz = lerpNum(0.45, 0.42, r);
            rRotX = lerpNum(0.52, -0.12, r);
            rRotY = lerpNum(-0.56, -0.18, r);
            rRotZ = lerpNum(1.06, 0.1, r);
          }
        }
      }
    }

    // Hitstop micro-shudder gives every solid blow palpable tactile weight (G2)
    if (hitstopRemainingSec > 0) {
      const shudder = Math.sin(this.animTime * 190) * 0.008;
      rx += shudder;
      ry -= shudder * 0.6;
      lx -= shudder * 0.5;
    }

    this.fpLeftArmPivot.position.set(lx, ly, lz);
    this.fpLeftArmPivot.rotation.set(lRotX, lRotY, lRotZ);
    this.fpRightArmPivot.position.set(rx, ry, rz);
    this.fpRightArmPivot.rotation.set(rRotX, rRotY, rRotZ);

    if (shouldSeedFlames) {
      this.seedBerserkFlameCloud();
    }

    // Crisp tapered curved crescent slash arc (peak 25% only, compact 0.62x scale, alpha ~0.34)
    if (showSlashArc && slashArcAlpha > 0.03) {
      this.fpSlashArcMesh.setEnabled(true);
      this.fpSlashArcMesh.position.set(
        lerpNum(0.2, -0.12, slashArcProgress),
        lerpNum(-0.08, -0.22, slashArcProgress),
        0.56,
      );
      this.fpSlashArcMesh.rotation.set(0.18, 0.0, lerpNum(0.44, -0.34, slashArcProgress));
      const crescentScale = 0.62 * (0.9 + Math.sin(slashArcProgress * Math.PI) * 0.14);
      this.fpSlashArcMesh.scaling.set(crescentScale, crescentScale, 1);
      this.fpSlashArcMat.alpha = Math.min(0.36, slashArcAlpha);
      if (this.sim.swingIsHeavy) {
        this.fpSlashArcMat.emissiveColor.set(1.0, 0.92, 0.78);
      } else {
        this.fpSlashArcMat.emissiveColor.set(0.98, 0.95, 0.88);
      }
    } else {
      this.fpSlashArcMesh.setEnabled(false);
    }

    if (snapshot.isKicking) {
      this.fpKickLegPivot.setEnabled(true);
      const kp = Math.sin(clamp01(snapshot.kickProgress) * Math.PI);
      this.fpKickLegPivot.position.set(0.02, lerpNum(-0.78, -0.18, kp), lerpNum(0.26, 0.64, kp));
      this.fpKickLegPivot.rotation.set(lerpNum(0.48, -0.18, kp), -0.05, 0.04);
    } else {
      this.fpKickLegPivot.setEnabled(false);
    }
  }

  // ============================================================================
  // Camera, Zone Accent Light & Transient Dynamic FX Lights
  // ============================================================================

  private updateCamera(
    snapshot: BrawlStateSnapshot,
    isCrouching: boolean,
    hitstopRemainingSec: number,
    dtSec: number,
  ): void {
    this.shakeTrauma = Math.max(0, this.shakeTrauma - dtSec * 3.6);
    this.hitPunchOffset = lerpNum(this.hitPunchOffset, 0, Math.min(1, dtSec * 18));

    if (snapshot.mode === "menu") {
      const mc = this.sim.level.menuCamera;
      const orbit = Math.sin(this.animTime * 0.22) * mc.orbitAmplitudeX;
      this.camera.upVector.set(0, 1, 0);
      this.camera.position.set(mc.posX + orbit, mc.posY, mc.posZ);
      SCRATCH_MENU_TARGET.set(mc.lookX, mc.lookY, mc.lookZ);
      this.camera.setTarget(SCRATCH_MENU_TARGET);
      this.camera.fov = BASE_CAMERA_FOV;
      return;
    }

    const targetEye = isCrouching ? PLAYER_CROUCH_EYE_HEIGHT : PLAYER_EYE_HEIGHT;
    this.currentEyeHeight = lerpNum(this.currentEyeHeight, targetEye, Math.min(1, dtSec * 14));

    const shakeMag = this.shakeTrauma * this.shakeTrauma;
    const shakeX = Math.sin(this.animTime * 57) * 0.042 * shakeMag;
    const shakeY = Math.cos(this.animTime * 63) * 0.036 * shakeMag;
    const shakeRoll =
      snapshot.mode === "playing" ? Math.sin(this.animTime * 49) * 0.024 * shakeMag : 0;

    const moveFactor = Math.min(1, this.sim.playerSpeed / 5.4);
    const camBobY = Math.sin(this.sim.playerWalkPhase * 2) * 0.024 * moveFactor;

    this.camera.position.set(
      snapshot.x + shakeX,
      snapshot.y + this.currentEyeHeight + camBobY + shakeY,
      snapshot.z,
    );
    this.camera.rotation.set(-snapshot.pitch + this.hitPunchOffset, snapshot.yaw, shakeRoll);

    const hitstopFovBump = hitstopRemainingSec > 0 ? -0.022 : 0;
    const targetFov =
      (snapshot.berserkActive ? BERSERK_CAMERA_FOV : BASE_CAMERA_FOV) + hitstopFovBump;
    this.camera.fov = lerpNum(this.camera.fov, targetFov, Math.min(1, dtSec * 8));
  }

  private updateZoneAccentLight(zone: BarZone, dtSec: number): void {
    const preset = this.sim.level.lighting.zoneLights[zone];
    const targetColor = this.zoneLightColors[zone];
    const alpha = Math.min(1, dtSec * 4.5);
    this.zoneAccentLight.position.x = lerpNum(this.zoneAccentLight.position.x, preset.x, alpha);
    this.zoneAccentLight.position.y = lerpNum(this.zoneAccentLight.position.y, preset.y, alpha);
    this.zoneAccentLight.position.z = lerpNum(this.zoneAccentLight.position.z, preset.z, alpha);
    Color3.LerpToRef(
      this.zoneAccentLight.diffuse,
      targetColor,
      alpha,
      this.zoneAccentLight.diffuse,
    );
    this.zoneAccentLight.intensity = lerpNum(
      this.zoneAccentLight.intensity,
      preset.intensity,
      alpha,
    );
    this.zoneAccentLight.range = lerpNum(this.zoneAccentLight.range, preset.range, alpha);
  }

  private syncDynamicFxLightMaterials(force = false): void {
    const mask = (this.berserkLight.isEnabled() ? 1 : 0) | (this.fxFlashLight.isEnabled() ? 2 : 0);
    if (!force && mask === this.lastDynamicFxLightMask) {
      return;
    }
    this.lastDynamicFxLightMask = mask;
    const dirtyMats = new Set<Material>();
    for (const mat of this.scene.materials) {
      const matLike = mat as Material & {
        maxSimultaneousLights?: number;
        disableLighting?: boolean;
      };
      if (mat.isFrozen && !matLike.disableLighting && (matLike.maxSimultaneousLights ?? 4) > 4) {
        dirtyMats.add(mat);
      }
    }
    markFrozenMaterialsLightDirty(this.scene, dirtyMats);
  }

  /**
   * Pre-warms 5-light and 6-light shader permutations once at startup / level load so
   * enabling `berserkLight` or `fxFlashLight` mid-fight hits the engine's compiled effect
   * cache immediately with zero ANGLE/D3D11 shader compile hitch.
   */
  private prewarmDynamicFxLightShaders(): void {
    if (this.isHeadless || this.disposed) {
      return;
    }
    type SubMeshEntry = NonNullable<AbstractMesh["subMeshes"]>[number];
    interface WarmEntry {
      readonly mat: Material;
      readonly mesh: AbstractMesh;
      readonly subMesh: SubMeshEntry;
      readonly useInstances: boolean;
    }
    const seenBuckets = new Set<string>();
    const entries: WarmEntry[] = [];
    for (const mesh of this.scene.meshes) {
      const meshSubs = mesh.subMeshes as SubMeshEntry[] | undefined;
      if (mesh.isDisposed() || !meshSubs || meshSubs.length === 0) {
        continue;
      }
      const isInst = mesh instanceof InstancedMesh;
      const targetMesh: AbstractMesh = isInst ? mesh.sourceMesh : mesh;
      const targetSubs = targetMesh.subMeshes as SubMeshEntry[] | undefined;
      if (targetMesh.isDisposed() || !targetSubs || targetSubs.length === 0) {
        continue;
      }
      const mat = targetMesh.material;
      if (!mat) {
        continue;
      }
      const matLike = mat as Material & {
        maxSimultaneousLights?: number;
        disableLighting?: boolean;
        diffuseTexture?: unknown;
      };
      if (matLike.disableLighting || (matLike.maxSimultaneousLights ?? 4) <= 4) {
        continue;
      }
      const hasThin = targetMesh instanceof Mesh && targetMesh.thinInstanceCount > 0;
      const hasVcol = targetMesh.isVerticesDataPresent(VertexBuffer.ColorKind);
      const bucketKey = `${mat.getClassName()}|${String(targetMesh.receiveShadows)}|${String(hasVcol)}|${String(Boolean(matLike.diffuseTexture))}|${String(isInst)}|${String(hasThin)}`;
      if (seenBuckets.has(bucketKey)) {
        continue;
      }
      const firstSub = targetSubs[0];
      if (!firstSub) {
        continue;
      }
      seenBuckets.add(bucketKey);
      entries.push({ mat, mesh: targetMesh, subMesh: firstSub, useInstances: isInst });
    }
    if (entries.length === 0) {
      return;
    }

    const prevBerserkEnabled = this.berserkLight.isEnabled();
    const prevBerserkIntensity = this.berserkLight.intensity;
    const prevFxEnabled = this.fxFlashLight.isEnabled();
    const prevFxIntensity = this.fxFlashLight.intensity;

    const states: readonly (readonly [boolean, boolean])[] = [
      [true, false],
      [false, true],
      [true, true],
    ];
    const prewarmMats = new Set<Material>(entries.map((entry) => entry.mat));
    for (const [bOn, fOn] of states) {
      this.berserkLight.intensity = Math.max(0.001, prevBerserkIntensity);
      this.berserkLight.setEnabled(bOn);
      this.fxFlashLight.intensity = Math.max(0.001, prevFxIntensity);
      this.fxFlashLight.setEnabled(fOn);
      markFrozenMaterialsLightDirty(this.scene, prewarmMats);
      for (const entry of entries) {
        try {
          entry.mat.isReadyForSubMesh(entry.mesh, entry.subMesh, entry.useInstances);
        } catch {
          // Ignore engine-specific prewarm edge cases; normal draw path will compile lazily
        }
      }
    }

    this.berserkLight.intensity = prevBerserkIntensity;
    this.berserkLight.setEnabled(prevBerserkEnabled);
    this.fxFlashLight.intensity = prevFxIntensity;
    this.fxFlashLight.setEnabled(prevFxEnabled);
    this.syncDynamicFxLightMaterials(true);
  }

  private triggerFxFlashLight(
    x: number,
    y: number,
    z: number,
    color: Color3,
    intensity: number,
    durationSec: number,
    range = 14.0,
  ): void {
    this.fxFlashLight.position.set(x, y, z);
    this.fxFlashLight.diffuse.copyFrom(color);
    this.fxFlashLight.range = range;
    this.fxFlashPeakIntensity = intensity;
    this.fxFlashDuration = Math.max(0.04, durationSec);
    this.fxFlashTimer = this.fxFlashDuration;
    this.fxFlashLight.intensity = intensity;
    this.fxFlashLight.setEnabled(true);
    this.syncDynamicFxLightMaterials();
  }

  private updateDynamicFxLights(snapshot: BrawlStateSnapshot, dtSec: number): void {
    // 1. Molten Berserk hand point light (strictly disabled when inactive!)
    const berserkOn = snapshot.berserkActive && snapshot.mode !== "menu";
    if (berserkOn) {
      const sinYaw = Math.sin(snapshot.yaw);
      const cosYaw = Math.cos(snapshot.yaw);
      this.berserkLight.position.set(
        snapshot.x + sinYaw * 0.75,
        snapshot.y + this.currentEyeHeight - 0.1,
        snapshot.z + cosYaw * 0.75,
      );
      const flicker =
        4.5 + Math.sin(this.animTime * 29) * 0.45 + Math.cos(this.animTime * 43) * 0.28;
      this.berserkLight.intensity = flicker;
      if (!this.berserkLight.isEnabled()) {
        this.berserkLight.setEnabled(true);
      }
    } else if (this.berserkLight.isEnabled()) {
      this.berserkLight.intensity = 0;
      this.berserkLight.setEnabled(false);
    }

    // 2. Transient Smite / gunshot flash point light
    if (this.fxFlashTimer > 0) {
      this.fxFlashTimer = Math.max(0, this.fxFlashTimer - dtSec);
      const ratio = this.fxFlashTimer / this.fxFlashDuration;
      this.fxFlashLight.intensity = this.fxFlashPeakIntensity * ratio * Math.sqrt(ratio);
      if (this.fxFlashTimer <= 0) {
        this.fxFlashLight.intensity = 0;
        this.fxFlashLight.setEnabled(false);
      }
    }

    // Notify frozen 6-light materials strictly on discrete FX light enable/disable transitions
    this.syncDynamicFxLightMaterials();

    // 3. Modulate half-res bloom threshold & weight during Berserk & Smite spectacle (dirty-checked!)
    if (this.renderPipeline) {
      const post = SCENARIO_POST_PRESETS[this.activeLevelId];
      const smiteFactor = this.smiteTimer > 0 ? clamp01(this.smiteTimer / SMITE_DURATION_SEC) : 0;
      const targetThreshold = berserkOn
        ? 0.68
        : smiteFactor > 0
          ? lerpNum(post.bloomThreshold, 0.66, smiteFactor)
          : post.bloomThreshold;
      const baseWeight = berserkOn ? 0.56 : post.bloomWeight;
      const targetWeight = Math.min(0.82, baseWeight + smiteFactor * 0.22);
      if (Math.abs(targetThreshold - this.lastBloomThreshold) > 1e-4) {
        this.renderPipeline.bloomThreshold = targetThreshold;
        this.lastBloomThreshold = targetThreshold;
      }
      if (Math.abs(targetWeight - this.lastBloomWeight) > 1e-4) {
        this.renderPipeline.bloomWeight = targetWeight;
        this.lastBloomWeight = targetWeight;
      }
    }
  }

  // ============================================================================
  // Dynamic Entity Sync (Fighters, Pickups, Destructible Props & Projectiles)
  // ============================================================================

  private rebuildDynamicEntities(): void {
    const canReuseRigs =
      this.fighters.size === this.sim.patrons.length &&
      this.sim.patrons.every((patron) => this.fighters.has(patron.id));

    if (canReuseRigs) {
      for (const patron of this.sim.patrons) {
        const rig = this.fighters.get(patron.id);
        rig?.resetForPatron(patron, this.catalog, this.animTime, this.sim.brawlActive);
      }
    } else {
      for (const [, rig] of this.fighters) {
        rig.dispose();
      }
      this.fighters.clear();
      const sharedAssets =
        this.fighterSharedAssets ??
        (this.fighterSharedAssets = new VoxelFighterSharedAssets(this.scene));
      for (const patron of this.sim.patrons) {
        const rig = new VoxelFighterRig(this.scene, patron, sharedAssets);
        rig.update(patron, this.catalog, this.animTime, this.sim.brawlActive);
        this.fighters.set(patron.id, rig);
      }
    }

    for (const [, visual] of this.pickups) {
      this.disposePickupVisual(visual);
    }
    this.pickups.clear();
    for (const [, visual] of this.projectiles) {
      this.disposeProjectileVisual(visual);
    }
    this.projectiles.clear();
    for (const [, visual] of this.destructibles) {
      this.disposeDestructibleVisual(visual);
    }
    this.destructibles.clear();

    this.syncDestructibleProps();
    this.contactShadowsDirty = true;
    this.lastContactShadowCount = -1;
    this.refreshShadowCastersAndReceivers();
  }

  upgradeLoadedModels(prewarmShaders = true): void {
    if (this.disposed) {
      return;
    }
    this.levelEnv?.upgradeCompiledModels(this.catalog);

    for (const [, visual] of this.pickups) {
      if (!visual.usingCompiledModel && this.catalog.isLoaded(visual.weaponId)) {
        this.attachPickupMesh(visual);
      }
    }

    for (const [, visual] of this.destructibles) {
      if (
        !visual.usingCompiledModel &&
        (visual.kind === "bar-stool" || visual.kind === "wooden-chair") &&
        this.catalog.isLoaded(visual.kind)
      ) {
        this.upgradeDestructibleMesh(visual);
      }
    }

    for (const patron of this.sim.patrons) {
      const rig = this.fighters.get(patron.id);
      if (rig) {
        rig.syncWeaponModel(patron.weaponId, this.catalog);
      }
    }

    if (
      this.fpWeaponId !== "fists" &&
      !this.fpWeaponUsingModel &&
      this.catalog.isLoaded(this.fpWeaponId)
    ) {
      this.syncFirstPersonWeapon(this.fpWeaponId);
    }

    this.refreshShadowCastersAndReceivers();
    if (prewarmShaders) {
      this.prewarmDynamicFxLightShaders();
    }
  }

  private createFallbackWeaponBox(name: string, weaponId: PickupWeaponId): InstancedMesh {
    let w = 0.08;
    let h = 0.55;
    let d = 0.08;
    if (weaponId === "beer-bottle" || weaponId === "broken-bottle") {
      w = 0.08;
      h = 0.28;
      d = 0.08;
    } else if (weaponId === "pool-cue") {
      w = 0.05;
      h = 1.35;
      d = 0.05;
    } else if (weaponId === "broken-cue") {
      w = 0.05;
      h = 0.84;
      d = 0.05;
    } else if (weaponId === "wood-leg") {
      w = 0.07;
      h = 0.56;
      d = 0.07;
    } else if (weaponId === "bar-stool" || weaponId === "wooden-chair") {
      w = 0.44;
      h = 0.78;
      d = 0.44;
    } else if (weaponId === "katana" || weaponId === "machete") {
      w = 0.05;
      h = 0.85;
      d = 0.09;
    } else if (weaponId === "pimp-cane") {
      w = 0.08;
      h = 0.96;
      d = 0.08;
    } else if (weaponId === "nunchucks") {
      w = 0.24;
      h = 0.44;
      d = 0.05;
    } else if (weaponId === "police-baton") {
      w = 0.055;
      h = 0.62;
      d = 0.16;
    } else if (weaponId === "cafeteria-tray") {
      w = 0.44;
      h = 0.04;
      d = 0.32;
    } else if (weaponId === "dumbbell") {
      w = 0.38;
      h = 0.15;
      d = 0.17;
    } else if (weaponId === "shotgun") {
      w = 0.08;
      h = 0.14;
      d = 0.88;
    } else if (weaponId === "pistol") {
      w = 0.05;
      h = 0.14;
      d = 0.26;
    }
    const inst = this.fallbackWeaponProto.createInstance(name);
    inst.scaling.set(w, h, d);
    inst.isPickable = false;
    return inst;
  }

  private attachPickupMesh(visual: PickupVisual): void {
    if (visual.instance) {
      visual.instance.dispose();
      visual.instance = null;
    }
    if (visual.fallbackMesh) {
      visual.fallbackMesh.dispose();
      visual.fallbackMesh = null;
    }

    const inst = this.catalog.instantiate(visual.weaponId, {
      namePrefix: `pickup-${visual.id}`,
      maxSimultaneousLights: 6,
    });
    if (inst) {
      inst.root.parent = visual.root;
      if (visual.isMooseMachete) {
        inst.root.rotation.set(0.25, 0, Math.PI * 0.5);
      } else if (visual.id === "wp-disco-machete") {
        inst.root.rotation.set(0.1, 0, Math.PI * 0.5);
      } else if (visual.weaponId === "shotgun" || visual.weaponId === "pistol") {
        // Lay firearms neatly on their side on counters/floors
        inst.root.rotation.set(0, 0, Math.PI * 0.5);
        inst.root.position.y = 0.045;
      } else if (
        visual.weaponId === "pool-cue" ||
        visual.weaponId === "broken-cue" ||
        visual.weaponId === "wood-leg" ||
        visual.weaponId === "kitchen-cleaver" ||
        visual.weaponId === "pimp-cane" ||
        visual.weaponId === "police-baton" ||
        visual.weaponId === "nunchucks" ||
        visual.weaponId === "machete" ||
        visual.weaponId === "katana"
      ) {
        inst.root.rotation.set(Math.PI * 0.5, 0, 0);
        inst.root.position.y = 0.045;
      }
      visual.instance = inst;
      visual.usingCompiledModel = true;
    } else {
      const fb = this.createFallbackWeaponBox(`pickup-fb-${visual.id}`, visual.weaponId);
      fb.parent = visual.root;
      fb.position.y =
        visual.isMooseMachete ||
        visual.weaponId === "cafeteria-tray" ||
        visual.weaponId === "dumbbell" ||
        visual.weaponId === "shotgun" ||
        visual.weaponId === "pistol"
          ? 0.07
          : 0.2;
      visual.fallbackMesh = fb;
      visual.usingCompiledModel = false;
    }
  }

  private disposePickupVisual(visual: PickupVisual): void {
    if (visual.instance) {
      visual.instance.dispose();
      visual.instance = null;
    }
    if (visual.fallbackMesh) {
      visual.fallbackMesh.dispose();
      visual.fallbackMesh = null;
    }
    visual.root.dispose(false, false);
  }

  private syncPickups(snapshot: BrawlStateSnapshot): void {
    const activeIds = this.activePickupIds;
    activeIds.clear();
    let mooseMachetePresent = false;

    for (const pickup of this.sim.pickups) {
      if (pickup.collected) {
        continue;
      }
      activeIds.add(pickup.id);
      if (pickup.isMooseMachete) {
        mooseMachetePresent = true;
      }

      let visual = this.pickups.get(pickup.id);
      if (!visual) {
        visual = this.createPickupVisual(pickup);
        this.pickups.set(pickup.id, visual);
      }

      const isTargeted = snapshot.targetedPickup?.id === pickup.id;
      const hoverY = isTargeted
        ? Math.sin(this.animTime * 5.2) * 0.04 + 0.03
        : pickup.isMooseMachete
          ? Math.sin(this.animTime * 3.2) * 0.03
          : 0;
      visual.root.position.set(pickup.x, pickup.y + hoverY, pickup.z);
      visual.root.rotation.y = pickup.yaw;
    }

    for (const [id, visual] of this.pickups) {
      if (!activeIds.has(id)) {
        this.disposePickupVisual(visual);
        this.pickups.delete(id);
      }
    }

    if (snapshot.targetedPickup) {
      const targetEntity = this.sim.pickups.find(
        (p) => p.id === snapshot.targetedPickup?.id && !p.collected,
      );
      if (targetEntity) {
        this.targetHighlightRing.setEnabled(true);
        const pulse = 1 + Math.sin(this.animTime * 7.5) * 0.08;
        this.targetHighlightRing.scaling.set(pulse, 1, pulse);
        this.targetHighlightRing.position.set(
          targetEntity.x,
          targetEntity.y + 0.04,
          targetEntity.z,
        );
      } else {
        this.targetHighlightRing.setEnabled(false);
      }
    } else {
      this.targetHighlightRing.setEnabled(false);
    }

    const showMooseGlint = this.activeLevelId === "biker-bar" && mooseMachetePresent;
    this.mooseGlintRing.setEnabled(showMooseGlint);
    if (showMooseGlint) {
      const p = 0.92 + Math.sin(this.animTime * 4.5) * 0.1;
      this.mooseGlintRing.scaling.setAll(p);
    }
  }

  private createPickupVisual(pickup: WorldPickupEntity): PickupVisual {
    const root = new TransformNode(`pickup-root-${pickup.id}`, this.scene);
    root.position.set(pickup.x, pickup.y, pickup.z);
    root.rotation.y = pickup.yaw;
    const visual: PickupVisual = {
      id: pickup.id,
      weaponId: pickup.weaponId,
      isMooseMachete: pickup.isMooseMachete,
      root,
      instance: null,
      fallbackMesh: null,
      usingCompiledModel: false,
    };
    this.attachPickupMesh(visual);
    return visual;
  }

  // ---- Destructible Props Sync (G6, V9) ----

  private syncDestructibleProps(): void {
    const props = getDestructibleProps(this.sim);
    const activeIds = this.activeDestructibleIds;
    activeIds.clear();

    for (const prop of props) {
      if (prop.broken) {
        continue;
      }
      activeIds.add(prop.id);
      let visual = this.destructibles.get(prop.id);
      if (!visual) {
        visual = this.createDestructibleVisual(prop);
        this.destructibles.set(prop.id, visual);
      }

      const isDamaged = prop.hp < prop.maxHp;
      if (isDamaged !== visual.damaged) {
        visual.damaged = isDamaged;
        visual.root.rotation.z = isDamaged ? 0.08 : 0;
        visual.root.rotation.x = isDamaged ? -0.05 : 0;
      }
    }

    for (const [id, visual] of this.destructibles) {
      if (!activeIds.has(id)) {
        this.disposeDestructibleVisual(visual);
        this.destructibles.delete(id);
      }
    }
  }

  private createDestructibleVisual(prop: DestructiblePropLike): DestructiblePropVisual {
    const root = new TransformNode(`destructible-root-${prop.id}`, this.scene);
    root.position.set(prop.x, prop.y, prop.z);
    root.rotation.y = prop.rotY;

    const visual: DestructiblePropVisual = {
      id: prop.id,
      kind: prop.kind,
      root,
      instance: null,
      meshes: [],
      usingCompiledModel: false,
      damaged: prop.hp < prop.maxHp,
    };

    if (prop.kind === "bar-stool" || prop.kind === "wooden-chair") {
      const inst = this.catalog.instantiate(prop.kind, {
        namePrefix: `destructible-${prop.id}`,
        maxSimultaneousLights: 6,
      });
      if (inst) {
        inst.root.parent = root;
        visual.instance = inst;
        visual.usingCompiledModel = true;
      } else {
        const seatH = prop.kind === "bar-stool" ? 0.74 : 0.82;
        const seat = this.destructibleWoodProto.createInstance(`destructible-fb-${prop.id}`);
        seat.parent = root;
        seat.scaling.set(0.46, seatH, 0.46);
        seat.position.y = seatH * 0.5;
        seat.isPickable = false;
        visual.meshes.push(seat);
      }
    } else if (prop.kind === "table") {
      const topW = Math.max(0.95, prop.radius * 1.65);
      const topD = Math.max(0.76, prop.radius * 1.25);
      const top = this.destructibleWoodProto.createInstance(`destructible-table-top-${prop.id}`);
      top.parent = root;
      top.scaling.set(topW, 0.08, topD);
      top.position.y = 0.78;
      top.isPickable = false;
      visual.meshes.push(top);

      const lx = topW * 0.4;
      const lz = topD * 0.38;
      const legOffsets: readonly [number, number][] = [
        [-lx, -lz],
        [lx, -lz],
        [-lx, lz],
        [lx, lz],
      ];
      for (let i = 0; i < legOffsets.length; i += 1) {
        const off = legOffsets[i];
        if (!off) continue;
        const leg = this.destructibleDarkWoodProto.createInstance(
          `destructible-table-leg-${prop.id}-${String(i)}`,
        );
        leg.parent = root;
        leg.scaling.set(0.08, 0.74, 0.08);
        leg.position.set(off[0], 0.37, off[1]);
        leg.isPickable = false;
        visual.meshes.push(leg);
      }
    } else {
      // glass-partition: steel frame + tempered translucent glass panel (instanced!)
      const panelW = Math.max(1.1, prop.radius * 1.9);
      const pane = this.destructibleGlassProto.createInstance(`destructible-glass-pane-${prop.id}`);
      pane.parent = root;
      pane.scaling.set(panelW, 1.5, 0.04);
      pane.position.y = 0.95;
      pane.isPickable = false;
      visual.meshes.push(pane);

      const frameTop = this.destructibleFrameProto.createInstance(
        `destructible-glass-top-${prop.id}`,
      );
      frameTop.parent = root;
      frameTop.scaling.set(panelW + 0.08, 0.07, 0.07);
      frameTop.position.y = 1.72;
      frameTop.isPickable = false;
      visual.meshes.push(frameTop);

      const frameBot = this.destructibleFrameProto.createInstance(
        `destructible-glass-bot-${prop.id}`,
      );
      frameBot.parent = root;
      frameBot.scaling.set(panelW + 0.08, 0.2, 0.09);
      frameBot.position.y = 0.1;
      frameBot.isPickable = false;
      visual.meshes.push(frameBot);
    }

    if (visual.damaged) {
      root.rotation.z = 0.08;
      root.rotation.x = -0.05;
    }

    return visual;
  }

  private upgradeDestructibleMesh(visual: DestructiblePropVisual): void {
    if (visual.kind !== "bar-stool" && visual.kind !== "wooden-chair") {
      return;
    }
    const inst = this.catalog.instantiate(visual.kind, {
      namePrefix: `destructible-${visual.id}`,
      maxSimultaneousLights: 6,
    });
    if (!inst) {
      return;
    }
    for (const mesh of visual.meshes) {
      mesh.dispose(false, false);
    }
    visual.meshes.length = 0;
    inst.root.parent = visual.root;
    visual.instance = inst;
    visual.usingCompiledModel = true;
  }

  private disposeDestructibleVisual(visual: DestructiblePropVisual): void {
    if (visual.instance) {
      visual.instance.dispose();
      visual.instance = null;
    }
    for (const mesh of visual.meshes) {
      mesh.dispose(false, false);
    }
    visual.meshes.length = 0;
    visual.root.dispose(false, false);
  }

  // ---- Airborne Thrown Projectiles ----

  private disposeProjectileVisual(visual: ProjectileVisual): void {
    if (visual.instance) {
      visual.instance.dispose();
      visual.instance = null;
    }
    if (visual.fallbackMesh) {
      visual.fallbackMesh.dispose();
      visual.fallbackMesh = null;
    }
    visual.root.dispose(false, false);
  }

  private syncProjectiles(): void {
    const activeIds = this.activeProjectileIds;
    activeIds.clear();
    for (const proj of this.sim.projectiles) {
      activeIds.add(proj.id);
      let visual = this.projectiles.get(proj.id);
      if (!visual) {
        visual = this.createProjectileVisual(proj);
        this.projectiles.set(proj.id, visual);
      }
      visual.root.position.set(proj.x, proj.y, proj.z);
      visual.root.rotation.set(proj.spin, proj.yaw, proj.spin * 0.45);
    }

    for (const [id, visual] of this.projectiles) {
      if (!activeIds.has(id)) {
        this.disposeProjectileVisual(visual);
        this.projectiles.delete(id);
      }
    }
  }

  private createProjectileVisual(proj: ThrownProjectileEntity): ProjectileVisual {
    const root = new TransformNode(`proj-root-${proj.id}`, this.scene);
    root.position.set(proj.x, proj.y, proj.z);
    const inst = this.catalog.instantiate(proj.weaponId, {
      namePrefix: `proj-${proj.id}`,
      maxSimultaneousLights: 6,
    });
    let fallbackMesh: AbstractMesh | null = null;
    if (inst) {
      inst.root.parent = root;
    } else {
      fallbackMesh = this.createFallbackWeaponBox(`proj-fb-${proj.id}`, proj.weaponId);
      fallbackMesh.parent = root;
    }
    return {
      id: proj.id,
      weaponId: proj.weaponId,
      root,
      instance: inst,
      fallbackMesh,
    };
  }

  // ============================================================================
  // Signature Paint the Town Red Gore, Dismemberment, Sparks & Powers VFX
  // ============================================================================

  private nextRand(): number {
    let x = this.rngState | 0;
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    this.rngState = x;
    return ((x >>> 0) % 10000) / 10000;
  }

  private consumeEvents(events: readonly SimEvent[]): void {
    for (const ev of events) {
      this.handleRuntimeEvent(ev);
    }
  }

  private handleRuntimeEvent(ev: RuntimeEventLike): void {
    switch (ev.type) {
      case "bloodBurst":
        this.spawnBloodBurst(
          ev.x ?? 0,
          ev.y ?? 1.2,
          ev.z ?? 0,
          ev.dirX ?? 0,
          ev.dirZ ?? 1,
          ev.count ?? 16,
          ev.heavy ?? false,
          ev.sharp ?? false,
        );
        if (ev.heavy) {
          this.shakeTrauma = Math.min(1, this.shakeTrauma + 0.34);
        }
        break;
      case "bloodSplatter":
        this.stampBloodSplatter(
          ev.x ?? 0,
          ev.y ?? 0.01,
          ev.z ?? 0,
          ev.normalX ?? 0,
          ev.normalY ?? 1,
          ev.normalZ ?? 0,
          ev.scale ?? 0.45,
          ev.count ?? 3,
          ev.dirX ?? 0,
          ev.dirZ ?? 0,
        );
        break;
      case "dismember":
        this.spawnSeveredLimb(
          ev.limb ?? "head",
          ev.x ?? 0,
          ev.y ?? 1.4,
          ev.z ?? 0,
          ev.dirX ?? 0,
          ev.dirZ ?? 1,
          ev.skinHex ?? "#DCA682",
          ev.shirtHex ?? "#262832",
          ev.hairHex ?? "#241A14",
        );
        this.spawnBloodBurst(
          ev.x ?? 0,
          ev.y ?? 1.4,
          ev.z ?? 0,
          ev.dirX ?? 0,
          ev.dirZ ?? 1,
          28,
          true,
          true,
        );
        this.shakeTrauma = Math.min(1, this.shakeTrauma + 0.46);
        break;
      case "gunshot":
        if (ev.byPlayer) {
          this.firearmRecoilTimer = 0.22;
          this.muzzleFlashTimer = 0.065;
          this.hitPunchOffset = ev.weaponId === "shotgun" ? -0.055 : -0.025;
          this.shakeTrauma = Math.min(
            1,
            this.shakeTrauma + (ev.weaponId === "shotgun" ? 0.52 : 0.26),
          );
        }
        this.triggerFxFlashLight(
          (ev.x ?? 0) + (ev.dirX ?? 0) * 0.7,
          (ev.y ?? 1.4) + (ev.dirY ?? 0) * 0.3,
          (ev.z ?? 0) + (ev.dirZ ?? 0) * 0.7,
          GUNSHOT_FLASH_COLOR,
          ev.weaponId === "shotgun" ? 2.6 : 1.7,
          0.08,
        );
        this.spawnMetalSparks(
          (ev.x ?? 0) + (ev.dirX ?? 0) * 0.65,
          (ev.y ?? 1.4) + (ev.dirY ?? 0) * 0.3,
          (ev.z ?? 0) + (ev.dirZ ?? 0) * 0.65,
          ev.weaponId === "shotgun" ? 10 : 5,
        );
        break;
      case "worldImpact":
        if (ev.material === "glass") {
          this.spawnDebrisBurst(ev.x ?? 0, ev.y ?? 1.0, ev.z ?? 0, "glass", 10);
        } else if (ev.material === "wood") {
          this.spawnDebrisBurst(ev.x ?? 0, ev.y ?? 1.0, ev.z ?? 0, "wood", 8);
        } else {
          this.spawnMetalSparks(ev.x ?? 0, ev.y ?? 1.0, ev.z ?? 0, 10);
        }
        this.shakeTrauma = Math.min(1, this.shakeTrauma + 0.14);
        break;
      case "propBreak":
        if (ev.material === "glass") {
          this.spawnDebrisBurst(ev.x ?? 0, (ev.y ?? 0) + 0.75, ev.z ?? 0, "glass", 24);
        } else if (ev.material === "metal") {
          this.spawnMetalSparks(ev.x ?? 0, (ev.y ?? 0) + 0.6, ev.z ?? 0, 18);
        } else {
          this.spawnDebrisBurst(ev.x ?? 0, (ev.y ?? 0) + 0.55, ev.z ?? 0, "wood", 22);
        }
        this.shakeTrauma = Math.min(1, this.shakeTrauma + 0.32);
        break;
      case "weaponBreak":
        if (ev.material === "glass") {
          this.spawnDebrisBurst(ev.x ?? 0, ev.y ?? 1.2, ev.z ?? 0, "glass", 16);
        } else if (ev.material === "metal") {
          this.spawnMetalSparks(ev.x ?? 0, ev.y ?? 1.2, ev.z ?? 0, 16);
        } else {
          this.spawnDebrisBurst(ev.x ?? 0, ev.y ?? 1.2, ev.z ?? 0, "wood", 16);
        }
        this.shakeTrauma = Math.min(1, this.shakeTrauma + 0.28);
        break;
      case "parry":
      case "guardBreak":
        this.spawnMetalSparks(ev.x ?? 0, ev.y ?? 1.3, ev.z ?? 0, 16);
        this.shakeTrauma = Math.min(1, this.shakeTrauma + 0.34);
        break;
      case "hit":
        if (ev.byPlayer) {
          this.shakeTrauma = Math.min(
            1,
            this.shakeTrauma + (ev.ko ? 0.45 : ev.heavy ? 0.32 : 0.16),
          );
          this.hitPunchOffset = ev.ko ? -0.028 : ev.heavy ? -0.02 : -0.01;
          if (ev.sharp || ev.heavy) {
            this.spawnMetalSparks(ev.x ?? 0, ev.y ?? 1.35, ev.z ?? 0, ev.heavy ? 10 : 6);
          }
        }
        break;
      case "kick":
        this.shakeTrauma = Math.min(1, this.shakeTrauma + (ev.isKoKick ? 0.36 : 0.24));
        break;
      case "playerHurt":
        this.shakeTrauma = Math.min(1, this.shakeTrauma + (ev.blocked ? 0.18 : 0.48));
        if (!ev.blocked) {
          this.hitPunchOffset = 0.032;
        }
        break;
      case "shockwave":
        this.triggerShockwaveVisual(ev.x ?? 0, ev.y ?? 1.0, ev.z ?? 0, ev.radius ?? 4.8);
        this.shakeTrauma = Math.min(1, this.shakeTrauma + 0.72);
        break;
      case "berserkStart":
        this.shakeTrauma = Math.min(1, this.shakeTrauma + 0.52);
        this.seedBerserkFlameCloud();
        break;
      case "smiteStrike":
        this.triggerSmiteVisual(ev.x ?? 0, ev.y ?? 0, ev.z ?? 0, ev.radius ?? 2.6);
        break;
      case "bossPhaseChange":
        this.triggerShockwaveVisual(ev.x ?? 0, (ev.y ?? 0) + 1.0, ev.z ?? 0, 3.4);
        this.shakeTrauma = Math.min(1, this.shakeTrauma + 0.55);
        break;
      default:
        break;
    }
  }

  private allocateVoxelSlot(): { readonly index: number; readonly slot: VoxelParticleSlot } | null {
    const index = this.voxelWriteCursor;
    this.voxelWriteCursor = (this.voxelWriteCursor + 1) % MAX_BLOOD_VOXELS;
    const slot = this.voxelSlots[index];
    if (!slot) {
      return null;
    }
    if (!slot.active) {
      this.activeVoxelCount += 1;
    }
    slot.active = true;
    slot.settled = false;
    return { index, slot };
  }

  private spawnBloodBurst(
    x: number,
    y: number,
    z: number,
    dirX: number,
    dirZ: number,
    count: number,
    heavy: boolean,
    sharp: boolean,
  ): void {
    const clamped = Math.max(6, Math.min(48, count));
    for (let i = 0; i < clamped; i += 1) {
      const alloc = this.allocateVoxelSlot();
      if (!alloc) continue;
      const { index: slotIndex, slot } = alloc;

      // Bimodal gore distribution: 40% fast tiny droplets + 50% chunky blood cubes + 10% flesh/bone chips
      const modeRoll = this.nextRand();
      const isMicroDroplet = modeRoll < 0.4;
      const isFleshOrBone = (heavy || sharp) && modeRoll >= 0.88;

      const spread = sharp ? 4.8 : 3.4;
      const speedFwd = (heavy ? 4.8 : 3.0) + this.nextRand() * (isMicroDroplet ? 5.2 : 3.4);
      const angleOffset = (this.nextRand() - 0.5) * (isMicroDroplet ? 1.8 : 1.3);
      const cosA = Math.cos(angleOffset);
      const sinA = Math.sin(angleOffset);
      const bdx = dirX * cosA - dirZ * sinA;
      const bdz = dirX * sinA + dirZ * cosA;

      let rgb: readonly [number, number, number];
      let cubeSize: number;
      if (isFleshOrBone) {
        rgb = FLESH_BONE_RGB[i % FLESH_BONE_RGB.length] ?? [0.94, 0.47, 0.51];
        cubeSize = 0.048 + this.nextRand() * 0.042;
      } else if (isMicroDroplet) {
        rgb = BLOOD_PALETTE_RGB[0] ?? [0.88, 0.085, 0.085];
        cubeSize = 0.026 + this.nextRand() * 0.024;
      } else {
        rgb = BLOOD_PALETTE_RGB[i % BLOOD_PALETTE_RGB.length] ?? [0.8, 0.06, 0.06];
        cubeSize = (heavy ? 0.075 : 0.06) + this.nextRand() * 0.056;
      }

      slot.x = x + (this.nextRand() - 0.5) * 0.24;
      slot.y = y + (this.nextRand() - 0.5) * 0.24;
      slot.z = z + (this.nextRand() - 0.5) * 0.24;
      slot.vx = bdx * speedFwd + (this.nextRand() - 0.5) * spread;
      slot.vy = (isMicroDroplet ? 2.6 : 1.9) + this.nextRand() * (heavy ? 5.2 : 3.6);
      slot.vz = bdz * speedFwd + (this.nextRand() - 0.5) * spread;
      slot.rotX = this.nextRand() * Math.PI * 2;
      slot.rotY = this.nextRand() * Math.PI * 2;
      slot.rotZ = this.nextRand() * Math.PI * 2;
      slot.angX = (this.nextRand() - 0.5) * 14;
      slot.angY = (this.nextRand() - 0.5) * 14;
      slot.angZ = (this.nextRand() - 0.5) * 14;
      slot.scaleX = cubeSize;
      slot.scaleY = cubeSize * (isFleshOrBone ? 0.72 : 1.0);
      slot.scaleZ = cubeSize;
      slot.age = 0;
      slot.lifetime = (isMicroDroplet ? 3.8 : 6.0) + this.nextRand() * 3.2;
      slot.r = rgb[0];
      slot.g = rgb[1];
      slot.b = rgb[2];

      this.writeColor4(this.voxelColors, slotIndex, slot.r, slot.g, slot.b, 1);
      this.writeSlotMatrix(slot, slotIndex, 1);
    }
    this.voxelsColorDirty = true;
    this.voxelsMatrixDirty = true;
  }

  private spawnDebrisBurst(
    x: number,
    y: number,
    z: number,
    kind: "wood" | "glass",
    count: number,
  ): void {
    const palette = kind === "glass" ? GLASS_PALETTE_RGB : WOOD_PALETTE_RGB;
    for (let i = 0; i < count; i += 1) {
      const alloc = this.allocateVoxelSlot();
      if (!alloc) continue;
      const { index: slotIndex, slot } = alloc;

      const ang = this.nextRand() * Math.PI * 2;
      const spd = 2.4 + this.nextRand() * 4.5;
      const rgb = palette[i % palette.length] ?? [0.43, 0.27, 0.15];
      const baseSize = kind === "glass" ? 0.052 : 0.082;

      slot.x = x + (this.nextRand() - 0.5) * 0.28;
      slot.y = y + (this.nextRand() - 0.5) * 0.26;
      slot.z = z + (this.nextRand() - 0.5) * 0.28;
      slot.vx = Math.cos(ang) * spd;
      slot.vy = 2.4 + this.nextRand() * 3.8;
      slot.vz = Math.sin(ang) * spd;
      slot.rotX = this.nextRand() * Math.PI;
      slot.rotY = this.nextRand() * Math.PI;
      slot.rotZ = this.nextRand() * Math.PI;
      slot.angX = (this.nextRand() - 0.5) * 16;
      slot.angY = (this.nextRand() - 0.5) * 16;
      slot.angZ = (this.nextRand() - 0.5) * 16;
      slot.scaleX = baseSize * (0.7 + this.nextRand() * 1.4);
      slot.scaleY = baseSize * 0.42;
      slot.scaleZ = baseSize * (1.2 + this.nextRand() * 2.0);
      slot.age = 0;
      slot.lifetime = 5.2 + this.nextRand() * 3.0;
      slot.r = rgb[0];
      slot.g = rgb[1];
      slot.b = rgb[2];

      this.writeColor4(this.voxelColors, slotIndex, slot.r, slot.g, slot.b, 1);
      this.writeSlotMatrix(slot, slotIndex, 1);
    }
    this.voxelsColorDirty = true;
    this.voxelsMatrixDirty = true;
  }

  private spawnMetalSparks(x: number, y: number, z: number, count: number): void {
    for (let i = 0; i < count; i += 1) {
      const alloc = this.allocateVoxelSlot();
      if (!alloc) continue;
      const { index: slotIndex, slot } = alloc;

      const ang = (i / Math.max(1, count)) * Math.PI * 2 + this.nextRand() * 0.45;
      const spd = 3.2 + this.nextRand() * 4.2;
      const rgb = METAL_SPARK_PALETTE_RGB[i % METAL_SPARK_PALETTE_RGB.length] ?? [1.0, 0.86, 0.22];

      slot.x = x + (this.nextRand() - 0.5) * 0.14;
      slot.y = y + (this.nextRand() - 0.5) * 0.14;
      slot.z = z + (this.nextRand() - 0.5) * 0.14;
      slot.vx = Math.cos(ang) * spd;
      slot.vy = 1.4 + this.nextRand() * 3.2;
      slot.vz = Math.sin(ang) * spd;
      slot.rotX = this.nextRand() * Math.PI;
      slot.rotY = ang;
      slot.rotZ = this.nextRand() * Math.PI;
      slot.angX = 16;
      slot.angY = 12;
      slot.angZ = 14;
      const sz = 0.042 + this.nextRand() * 0.032;
      slot.scaleX = sz;
      slot.scaleY = sz;
      slot.scaleZ = sz * 0.5;
      slot.age = 0;
      slot.lifetime = 0.42 + this.nextRand() * 0.28;
      slot.r = rgb[0];
      slot.g = rgb[1];
      slot.b = rgb[2];

      this.writeColor4(this.voxelColors, slotIndex, slot.r, slot.g, slot.b, 1);
      this.writeSlotMatrix(slot, slotIndex, 1);
    }
    this.voxelsColorDirty = true;
    this.voxelsMatrixDirty = true;
  }

  private spawnSmiteDebrisStorm(x: number, y: number, z: number, radius: number): void {
    // 2.5x denser explosive storm (240 cubes) of charcoal, crimson, ember & cyan debris (ref-10)
    const count = 240;
    for (let i = 0; i < count; i += 1) {
      const alloc = this.allocateVoxelSlot();
      if (!alloc) continue;
      const { index: slotIndex, slot } = alloc;

      const ang = this.nextRand() * Math.PI * 2;
      const isInnerColumn = i < 110;
      const radialDist = isInnerColumn
        ? (0.18 + Math.sqrt(this.nextRand()) * 0.72) * radius * 0.65
        : Math.sqrt(this.nextRand()) * radius * 1.05;
      const spd = isInnerColumn ? 1.8 + this.nextRand() * 4.4 : 3.0 + this.nextRand() * 7.2;
      const roll = this.nextRand();

      let rgb: readonly [number, number, number];
      let sz: number;
      if (roll < 0.54) {
        rgb = SMITE_CHARCOAL_RGB[i % SMITE_CHARCOAL_RGB.length] ?? [0.12, 0.11, 0.12];
        sz = 0.068 + this.nextRand() * 0.12;
      } else if (roll < 0.82) {
        rgb = BLOOD_PALETTE_RGB[i % BLOOD_PALETTE_RGB.length] ?? [0.85, 0.08, 0.1];
        sz = 0.058 + this.nextRand() * 0.085;
      } else if (roll < 0.92) {
        rgb = BERSERK_FLAME_RGB[i % BERSERK_FLAME_RGB.length] ?? [1.0, 0.54, 0.1];
        sz = 0.048 + this.nextRand() * 0.055;
      } else {
        rgb = SMITE_CYAN_RGB[i % SMITE_CYAN_RGB.length] ?? [0.27, 0.97, 1.0];
        sz = 0.048 + this.nextRand() * 0.05;
      }

      slot.x = x + Math.cos(ang) * radialDist;
      slot.y = y + 0.12 + this.nextRand() * (isInnerColumn ? 5.2 : 3.4);
      slot.z = z + Math.sin(ang) * radialDist;
      slot.vx = Math.cos(ang) * spd;
      slot.vy = 2.6 + this.nextRand() * 8.6;
      slot.vz = Math.sin(ang) * spd;
      slot.rotX = this.nextRand() * Math.PI * 2;
      slot.rotY = this.nextRand() * Math.PI * 2;
      slot.rotZ = this.nextRand() * Math.PI * 2;
      slot.angX = (this.nextRand() - 0.5) * 19;
      slot.angY = (this.nextRand() - 0.5) * 19;
      slot.angZ = (this.nextRand() - 0.5) * 19;
      slot.scaleX = sz;
      slot.scaleY = sz;
      slot.scaleZ = sz;
      slot.age = 0;
      slot.lifetime = 4.8 + this.nextRand() * 3.4;
      slot.r = rgb[0];
      slot.g = rgb[1];
      slot.b = rgb[2];

      this.writeColor4(this.voxelColors, slotIndex, slot.r, slot.g, slot.b, 1);
      this.writeSlotMatrix(slot, slotIndex, 1);
    }
    this.voxelsColorDirty = true;
    this.voxelsMatrixDirty = true;
  }

  private spawnSeveredLimb(
    limb: SeveredLimb,
    x: number,
    y: number,
    z: number,
    dirX: number,
    dirZ: number,
    skinHex: string,
    shirtHex: string,
    hairHex: string,
  ): void {
    const slotIndex = this.severedLimbCursor;
    this.severedLimbCursor = (this.severedLimbCursor + 1) % MAX_SEVERED_LIMBS;
    const slot = this.severedLimbSlots[slotIndex];
    if (!slot) {
      return;
    }
    if (!slot.active) {
      this.activeSeveredCount += 1;
    }

    const skinC = Color3.FromHexString(skinHex);
    const shirtC = Color3.FromHexString(shirtHex);
    const hairC = Color3.FromHexString(hairHex);

    if (limb === "head") {
      slot.halfHeight = 0.17;
      slot.mainBlock.scaling.set(0.32, 0.32, 0.32);
      slot.mainBlock.position.set(0, 0, 0);
      slot.mainBlock.instancedBuffers["color"] = new Color4(skinC.r, skinC.g, skinC.b, 1);

      slot.secondaryBlock.scaling.set(0.34, 0.1, 0.34);
      slot.secondaryBlock.position.set(0, 0.17, 0);
      slot.secondaryBlock.instancedBuffers["color"] = new Color4(hairC.r, hairC.g, hairC.b, 1);

      slot.stumpBlock.scaling.set(0.2, 0.08, 0.2);
      slot.stumpBlock.position.set(0, -0.17, 0);
      slot.stumpBlock.instancedBuffers["color"] = new Color4(0.72, 0.04, 0.05, 1);
    } else {
      slot.halfHeight = 0.09;
      slot.mainBlock.scaling.set(0.14, 0.28, 0.14);
      slot.mainBlock.position.set(0, 0.08, 0);
      slot.mainBlock.instancedBuffers["color"] = new Color4(shirtC.r, shirtC.g, shirtC.b, 1);

      slot.secondaryBlock.scaling.set(0.12, 0.26, 0.12);
      slot.secondaryBlock.position.set(0, -0.16, 0);
      slot.secondaryBlock.instancedBuffers["color"] = new Color4(skinC.r, skinC.g, skinC.b, 1);

      slot.stumpBlock.scaling.set(0.14, 0.08, 0.14);
      slot.stumpBlock.position.set(0, 0.24, 0);
      slot.stumpBlock.instancedBuffers["color"] = new Color4(0.76, 0.05, 0.06, 1);
    }

    const fwdSpd = 3.2 + this.nextRand() * 3.0;
    const lat = (this.nextRand() - 0.5) * 2.4;
    slot.active = true;
    slot.settled = false;
    slot.x = x;
    slot.y = y;
    slot.z = z;
    slot.vx = dirX * fwdSpd - dirZ * lat;
    slot.vy = 3.4 + this.nextRand() * 2.6;
    slot.vz = dirZ * fwdSpd + dirX * lat;
    slot.rotX = this.nextRand() * Math.PI;
    slot.rotY = this.nextRand() * Math.PI;
    slot.rotZ = this.nextRand() * Math.PI;
    slot.angX = (this.nextRand() - 0.5) * 14;
    slot.angY = (this.nextRand() - 0.5) * 12;
    slot.angZ = (this.nextRand() - 0.5) * 14;
    slot.age = 0;
    slot.lifetime = 14.0;
    slot.root.position.set(slot.x, slot.y, slot.z);
    slot.root.rotation.set(slot.rotX, slot.rotY, slot.rotZ);
    slot.root.scaling.setAll(1);
    slot.root.setEnabled(true);
  }

  private updateSeveredLimbs(dtSec: number): void {
    if (this.activeSeveredCount === 0 || dtSec <= 0) {
      return;
    }
    const b = this.sim.level.bounds;
    for (const slot of this.severedLimbSlots) {
      if (!slot.active) {
        continue;
      }
      slot.age += dtSec;
      if (slot.age >= slot.lifetime) {
        slot.active = false;
        slot.root.setEnabled(false);
        this.activeSeveredCount = Math.max(0, this.activeSeveredCount - 1);
        continue;
      }

      if (!slot.settled) {
        slot.vy -= VOXEL_GRAVITY * dtSec;
        slot.x += slot.vx * dtSec;
        slot.y += slot.vy * dtSec;
        slot.z += slot.vz * dtSec;
        slot.rotX += slot.angX * dtSec;
        slot.rotY += slot.angY * dtSec;
        slot.rotZ += slot.angZ * dtSec;

        // Bounce cleanly off room walls
        const minX = slot.z > b.mainMaxZ ? b.backroomMinX + 0.25 : b.mainMinX + 0.25;
        const maxX = slot.z > b.mainMaxZ ? b.backroomMaxX - 0.25 : b.mainMaxX - 0.25;
        if (slot.x < minX) {
          slot.x = minX;
          slot.vx = Math.abs(slot.vx) * 0.45;
        } else if (slot.x > maxX) {
          slot.x = maxX;
          slot.vx = -Math.abs(slot.vx) * 0.45;
        }
        if (slot.z < b.mainMinZ + 0.25) {
          slot.z = b.mainMinZ + 0.25;
          slot.vz = Math.abs(slot.vz) * 0.45;
        } else if (slot.z > b.backroomMaxZ - 0.25) {
          slot.z = b.backroomMaxZ - 0.25;
          slot.vz = -Math.abs(slot.vz) * 0.45;
        }

        const floorY = getFloorHeightAt(slot.x, slot.z, slot.y + 0.2, this.sim.level);
        const minY = floorY + slot.halfHeight;
        if (slot.y <= minY) {
          slot.y = minY;
          if (Math.abs(slot.vy) > 1.35) {
            slot.vy = -slot.vy * 0.34;
            slot.vx *= 0.65;
            slot.vz *= 0.65;
            slot.angX *= 0.55;
            slot.angY *= 0.55;
            slot.angZ *= 0.55;
            this.stampBloodSplatter(slot.x, floorY + 0.004, slot.z, 0, 1, 0, 0.32, 1, 0, 0);
          } else {
            slot.vx = 0;
            slot.vy = 0;
            slot.vz = 0;
            slot.settled = true;
          }
        }
        slot.root.position.set(slot.x, slot.y, slot.z);
        slot.root.rotation.set(slot.rotX, slot.rotY, slot.rotZ);
      }
    }
  }

  // ---- Flush Glossy Voxel Blood Pools (Floors, Walls & Tabletops) ----

  private stampBloodSplatter(
    x: number,
    y: number,
    z: number,
    normalX: number,
    normalY: number,
    normalZ: number,
    scale: number,
    count: number,
    dirX = 0,
    dirZ = 0,
  ): void {
    const isFloor = Math.abs(normalY) >= 0.5;
    const hasDir = Math.hypot(dirX, dirZ) > 0.1;
    const totalStamps = Math.max(3, Math.min(18, count * 2 + (isFloor ? 5 : 2)));

    for (let i = 0; i < totalStamps; i += 1) {
      const slotIndex = this.decalWriteCursor;
      this.decalWriteCursor = (this.decalWriteCursor + 1) % MAX_BLOOD_DECALS;
      if (this.activeDecalCount < MAX_BLOOD_DECALS) {
        this.activeDecalCount += 1;
      }

      const isPrimary = i <= count;
      if (isFloor) {
        const primaryScale = Math.max(
          0.68,
          Math.min(1.68, scale * (1.02 + this.nextRand() * 0.56)),
        );
        const dropScale = Math.max(0.28, scale * (0.38 + this.nextRand() * 0.36));
        const sz = isPrimary ? primaryScale : dropScale;
        const sx = sz * (0.86 + this.nextRand() * 0.36);
        const spread = isPrimary ? scale * 0.44 : scale * 1.15;
        const fwdBias = !isPrimary && hasDir ? 0.32 + this.nextRand() * 1.05 : 0;
        const ox = dirX * fwdBias + (this.nextRand() - 0.5) * spread * 2;
        const oz = dirZ * fwdBias + (this.nextRand() - 0.5) * spread * 2;
        const sxPos = x + ox;
        const szPos = z + oz;

        // Check tabletops & bar counters so glossy crimson pools coat tables as well as floors!
        const surfaceY = findSurfaceHeightAt(sxPos, szPos, y + 0.4, this.sim.level.surfaces);
        const baseY =
          surfaceY !== null
            ? surfaceY + 0.0025
            : getFloorHeightAt(sxPos, szPos, y + 0.35, this.sim.level) + 0.0025;
        const py = baseY + (slotIndex % 28) * 0.00028;

        SCRATCH_POS.set(sxPos, py, szPos);
        SCRATCH_SCALE.set(sx, 1, sz);
        const voxelYaw = Math.floor(this.nextRand() * 4) * (Math.PI * 0.5);
        Quaternion.RotationYawPitchRollToRef(voxelYaw, 0, 0, SCRATCH_QUAT);
      } else {
        const spread = isPrimary ? scale * 0.72 : scale * 1.48;
        const sz = (isPrimary ? scale * 1.15 : scale * 0.58) * (0.82 + this.nextRand() * 0.6);
        const sx = sz * (0.82 + this.nextRand() * 0.45);
        const oy = (this.nextRand() - 0.5) * spread * 1.35;
        const tang = (this.nextRand() - 0.5) * spread * 1.5;
        const tx = -normalZ;
        const tz = normalX;
        const wallOffset = 0.003 + (slotIndex % 12) * 0.00035;
        SCRATCH_POS.set(
          x + tx * tang + normalX * wallOffset,
          Math.max(0.18, y + oy),
          z + tz * tang + normalZ * wallOffset,
        );
        SCRATCH_SCALE.set(sx, 1, sz);
        const yaw = Math.atan2(normalX, normalZ);
        Quaternion.RotationYawPitchRollToRef(
          yaw,
          Math.PI * 0.5,
          this.nextRand() * Math.PI * 2,
          SCRATCH_QUAT,
        );
      }

      Matrix.ComposeToRef(SCRATCH_SCALE, SCRATCH_QUAT, SCRATCH_POS, SCRATCH_MATRIX);
      SCRATCH_MATRIX.copyToArray(this.decalMatrices, slotIndex * 16);

      // Subtle multiplicative tonal variation over the #9C080E / #D8141A glossy voxel pool texture
      const tint = this.splatterTexture
        ? (BLOOD_DECAL_TINTS[(slotIndex + i) % BLOOD_DECAL_TINTS.length] ?? [1, 1, 1])
        : (BLOOD_PALETTE_RGB[isPrimary ? (slotIndex % 2) + 2 : (slotIndex + i) % 2] ?? [
            0.85, 0.08, 0.1,
          ]);
      this.writeColor4(this.decalColors, slotIndex, tint[0], tint[1], tint[2], 1);
      this.decalsDirty = true;
    }
  }

  // ---- Berserk Blazing Cubic Flame Cloud (tightly knuckle/wrist-anchored, ref-06) ----

  private computeFpKnuckleLocalPos(fromLeft: boolean, out: Vector3): void {
    const pivot = fromLeft ? this.fpLeftArmPivot : this.fpRightArmPivot;
    const s = pivot.scaling.x;
    SCRATCH_LOCAL_KNUCKLE.set(0, 0.022 * s, 0.345 * s);
    Quaternion.RotationYawPitchRollToRef(
      pivot.rotation.y,
      pivot.rotation.x,
      pivot.rotation.z,
      SCRATCH_QUAT,
    );
    SCRATCH_LOCAL_KNUCKLE.rotateByQuaternionToRef(SCRATCH_QUAT, out);
    out.addInPlace(pivot.position);
  }

  private seedBerserkFlameCloud(): void {
    for (let i = 0; i < 64; i += 1) {
      const fromLeft = i % 2 === 0;
      this.emitSingleBerserkFlame(fromLeft, this.nextRand() * 0.68);
    }
    this.flamesDirty = true;
  }

  private emitSingleBerserkFlame(fromLeft: boolean, initialProgress = 0): void {
    const slotIndex = this.flameWriteCursor;
    this.flameWriteCursor = (this.flameWriteCursor + 1) % MAX_FLAME_VOXELS;
    const slot = this.flameSlots[slotIndex];
    if (!slot) {
      return;
    }
    if (!slot.active) {
      this.activeFlameCount += 1;
    }

    // 3-tier fire cloud: 55% blazing knuckle fireball core + 25% wrist collar + 20% hot rising sparks (ref-06)
    const tierRoll = this.nextRand();
    const isCore = tierRoll < 0.55;
    const isWrist = !isCore && tierRoll < 0.8;

    const life = isCore
      ? 0.24 + this.nextRand() * 0.18
      : isWrist
        ? 0.22 + this.nextRand() * 0.16
        : 0.26 + this.nextRand() * 0.2;
    const paletteIndex = isCore
      ? slotIndex % 2
      : isWrist
        ? 2 + (slotIndex % 2)
        : slotIndex % 3 === 0
          ? 0
          : 3 + (slotIndex % 2);
    const rgb = BERSERK_FLAME_RGB[paletteIndex] ?? [2.4, 2.0, 0.42];
    slot.active = true;
    slot.fromLeft = fromLeft;
    if (isCore) {
      slot.ox = (this.nextRand() - 0.5) * 0.16;
      slot.oy = (this.nextRand() - 0.45) * 0.15;
      slot.oz = (this.nextRand() - 0.45) * 0.14;
      slot.vx = (this.nextRand() - 0.5) * 0.14;
      slot.vy = 0.22 + this.nextRand() * 0.34;
      slot.vz = (this.nextRand() - 0.5) * 0.12;
      slot.baseScale = 0.056 + this.nextRand() * 0.054;
    } else if (isWrist) {
      slot.ox = (this.nextRand() - 0.5) * 0.14;
      slot.oy = (this.nextRand() - 0.42) * 0.13;
      slot.oz = -0.17 + this.nextRand() * 0.13;
      slot.vx = (this.nextRand() - 0.5) * 0.12;
      slot.vy = 0.26 + this.nextRand() * 0.32;
      slot.vz = (this.nextRand() - 0.5) * 0.1;
      slot.baseScale = 0.046 + this.nextRand() * 0.038;
    } else {
      slot.ox = (this.nextRand() - 0.5) * 0.22;
      slot.oy = (this.nextRand() - 0.3) * 0.16;
      slot.oz = (this.nextRand() - 0.55) * 0.2;
      slot.vx = (this.nextRand() - 0.5) * 0.28;
      slot.vy = 0.38 + this.nextRand() * 0.42;
      slot.vz = (this.nextRand() - 0.5) * 0.22;
      slot.baseScale = 0.024 + this.nextRand() * 0.024;
    }
    slot.rotX = this.nextRand() * Math.PI;
    slot.rotY = this.nextRand() * Math.PI;
    slot.rotZ = this.nextRand() * Math.PI;
    slot.angY = (this.nextRand() - 0.5) * 10;
    slot.lifetime = life;
    slot.age = initialProgress * life;
    slot.r = rgb[0];
    slot.g = rgb[1];
    slot.b = rgb[2];

    const knuckle = fromLeft ? SCRATCH_LEFT_KNUCKLE : SCRATCH_RIGHT_KNUCKLE;
    this.computeFpKnuckleLocalPos(fromLeft, knuckle);
    const ratio = 1 - clamp01(slot.age / slot.lifetime);
    const sc = slot.baseScale * (0.45 + ratio * 0.85);
    this.writeColor4(this.flameColors, slotIndex, slot.r, slot.g, slot.b, 0.88);
    SCRATCH_POS.set(
      knuckle.x + slot.ox + slot.vx * slot.age,
      knuckle.y + slot.oy + slot.vy * slot.age,
      knuckle.z + slot.oz + slot.vz * slot.age,
    );
    SCRATCH_SCALE.set(sc, sc, sc);
    Quaternion.RotationYawPitchRollToRef(slot.rotY, slot.rotX, slot.rotZ, SCRATCH_QUAT);
    Matrix.ComposeToRef(SCRATCH_SCALE, SCRATCH_QUAT, SCRATCH_POS, SCRATCH_MATRIX);
    SCRATCH_MATRIX.copyToArray(this.flameMatrices, slotIndex * 16);
  }

  private updateBerserkFlames(active: boolean, dtSec: number): void {
    if (active) {
      if (this.activeFlameCount < 52) {
        const needed = 60 - this.activeFlameCount;
        for (let k = 0; k < needed; k += 1) {
          this.emitSingleBerserkFlame(k % 2 === 0, this.nextRand() * 0.58);
        }
        this.flamesDirty = true;
      }
      this.flameEmitAccum += dtSec * 190;
      while (this.flameEmitAccum >= 1) {
        this.flameEmitAccum -= 1;
        this.emitSingleBerserkFlame(this.nextRand() < 0.5, 0);
        this.flamesDirty = true;
      }
    }

    if (this.activeFlameCount === 0 || dtSec <= 0) {
      return;
    }

    this.computeFpKnuckleLocalPos(true, SCRATCH_LEFT_KNUCKLE);
    this.computeFpKnuckleLocalPos(false, SCRATCH_RIGHT_KNUCKLE);

    for (let i = 0; i < MAX_FLAME_VOXELS; i += 1) {
      const slot = this.flameSlots[i];
      if (!slot || !slot.active) {
        continue;
      }
      slot.age += dtSec * (active ? 1.0 : 2.8);
      if (slot.age >= slot.lifetime) {
        slot.active = false;
        this.activeFlameCount = Math.max(0, this.activeFlameCount - 1);
        this.writeHiddenMatrix(this.flameMatrices, i);
        this.flamesDirty = true;
        continue;
      }
      slot.rotY += slot.angY * dtSec;

      const knuckle = slot.fromLeft ? SCRATCH_LEFT_KNUCKLE : SCRATCH_RIGHT_KNUCKLE;
      const ratio = 1 - clamp01(slot.age / slot.lifetime);
      const sc = slot.baseScale * (0.4 + ratio * 0.9);
      SCRATCH_POS.set(
        knuckle.x + slot.ox + slot.vx * slot.age,
        knuckle.y + slot.oy + slot.vy * slot.age,
        knuckle.z + slot.oz + slot.vz * slot.age,
      );
      SCRATCH_SCALE.set(sc, sc, sc);
      Quaternion.RotationYawPitchRollToRef(slot.rotY, slot.rotX, slot.rotZ, SCRATCH_QUAT);
      Matrix.ComposeToRef(SCRATCH_SCALE, SCRATCH_QUAT, SCRATCH_POS, SCRATCH_MATRIX);
      SCRATCH_MATRIX.copyToArray(this.flameMatrices, i * 16);
      this.flamesDirty = true;
    }
  }

  // ---- Voxel Particle Physics ----

  private updateVoxelParticles(dtSec: number): void {
    if (this.activeVoxelCount === 0 || dtSec <= 0) {
      return;
    }

    const b = this.sim.level.bounds;
    let anyUpdated = false;
    for (let i = 0; i < MAX_BLOOD_VOXELS; i += 1) {
      const slot = this.voxelSlots[i];
      if (!slot || !slot.active) {
        continue;
      }

      slot.age += dtSec;
      if (slot.age >= slot.lifetime) {
        slot.active = false;
        this.activeVoxelCount = Math.max(0, this.activeVoxelCount - 1);
        this.writeHiddenMatrix(this.voxelMatrices, i);
        anyUpdated = true;
        continue;
      }

      const fadeRatio =
        slot.age > slot.lifetime - 0.85 ? clamp01((slot.lifetime - slot.age) / 0.85) : 1.0;

      if (!slot.settled) {
        slot.vy -= VOXEL_GRAVITY * dtSec;
        slot.x += slot.vx * dtSec;
        slot.y += slot.vy * dtSec;
        slot.z += slot.vz * dtSec;
        slot.rotX += slot.angX * dtSec;
        slot.rotY += slot.angY * dtSec;
        slot.rotZ += slot.angZ * dtSec;

        // Bounce cleanly off room boundary walls
        const minX = slot.z > b.mainMaxZ ? b.backroomMinX + 0.08 : b.mainMinX + 0.08;
        const maxX = slot.z > b.mainMaxZ ? b.backroomMaxX - 0.08 : b.mainMaxX - 0.08;
        if (slot.x < minX) {
          slot.x = minX;
          slot.vx = Math.abs(slot.vx) * 0.35;
        } else if (slot.x > maxX) {
          slot.x = maxX;
          slot.vx = -Math.abs(slot.vx) * 0.35;
        }
        if (slot.z < b.mainMinZ + 0.08) {
          slot.z = b.mainMinZ + 0.08;
          slot.vz = Math.abs(slot.vz) * 0.35;
        } else if (slot.z > b.backroomMaxZ - 0.08) {
          slot.z = b.backroomMaxZ - 0.08;
          slot.vz = -Math.abs(slot.vz) * 0.35;
        }

        const floorY = getFloorHeightAt(slot.x, slot.z, slot.y + 0.12, this.sim.level);
        const minY = floorY + slot.scaleY * 0.5;
        if (slot.y <= minY) {
          slot.y = minY;
          if (Math.abs(slot.vy) > 1.25) {
            slot.vy = -slot.vy * VOXEL_RESTITUTION;
            slot.vx *= 0.62;
            slot.vz *= 0.62;
            slot.angX *= 0.5;
            slot.angY *= 0.5;
            slot.angZ *= 0.5;
          } else {
            slot.vy = 0;
            slot.vx = 0;
            slot.vz = 0;
            slot.settled = true;
          }
        }
        this.writeSlotMatrix(slot, i, fadeRatio);
        anyUpdated = true;
      } else if (fadeRatio < 1.0) {
        this.writeSlotMatrix(slot, i, fadeRatio);
        anyUpdated = true;
      }
    }

    if (anyUpdated) {
      this.voxelsMatrixDirty = true;
    }
  }

  // ---- Shockwave & Smite Visual Updates ----

  private triggerShockwaveVisual(x: number, y: number, z: number, radius: number): void {
    this.shockwaveTimer = SHOCKWAVE_DURATION_SEC;
    this.shockwaveMaxRadius = Math.max(2.0, radius);
    this.shockwaveMesh.position.set(x, y, z);
    this.shockwaveMesh.scaling.set(0.35, 1, 0.35);
    this.shockwaveMat.alpha = 0.92;
    this.shockwaveMesh.setEnabled(true);

    // Radial crimson/amber air-distortion debris burst
    for (let i = 0; i < 18; i += 1) {
      const alloc = this.allocateVoxelSlot();
      if (!alloc) continue;
      const { index: slotIndex, slot } = alloc;
      const ang = (i / 18) * Math.PI * 2 + this.nextRand() * 0.25;
      const spd = 6.2 + this.nextRand() * 4.5;
      slot.x = x + Math.cos(ang) * 0.6;
      slot.y = y + (this.nextRand() - 0.5) * 0.4;
      slot.z = z + Math.sin(ang) * 0.6;
      slot.vx = Math.cos(ang) * spd;
      slot.vy = 1.6 + this.nextRand() * 2.4;
      slot.vz = Math.sin(ang) * spd;
      slot.rotX = ang;
      slot.rotY = ang;
      slot.rotZ = 0;
      slot.angX = 12;
      slot.angY = 14;
      slot.angZ = 10;
      const sz = 0.065 + this.nextRand() * 0.04;
      slot.scaleX = sz;
      slot.scaleY = sz;
      slot.scaleZ = sz;
      slot.age = 0;
      slot.lifetime = 0.65 + this.nextRand() * 0.35;
      slot.r = 1.0;
      slot.g = i % 2 === 0 ? 0.22 : 0.68;
      slot.b = 0.14;
      this.writeColor4(this.voxelColors, slotIndex, slot.r, slot.g, slot.b, 1);
      this.writeSlotMatrix(slot, slotIndex, 1);
    }
    this.voxelsColorDirty = true;
    this.voxelsMatrixDirty = true;
  }

  private updateShockwave(dtSec: number): void {
    if (this.shockwaveTimer <= 0) {
      return;
    }
    this.shockwaveTimer = Math.max(0, this.shockwaveTimer - dtSec);
    if (this.shockwaveTimer <= 0) {
      this.shockwaveMesh.setEnabled(false);
      this.shockwaveMat.alpha = 0;
      return;
    }
    const progress = 1 - this.shockwaveTimer / SHOCKWAVE_DURATION_SEC;
    const radiusScale = 0.35 + progress * this.shockwaveMaxRadius;
    this.shockwaveMesh.scaling.set(radiusScale, 1 + progress * 1.5, radiusScale);
    this.shockwaveMat.alpha = (1 - progress) * 0.88;
  }

  private applySmitePose(progress: number): void {
    const p = clamp01(progress);
    const fade = 1 - smoothstep01(Math.max(0, (p - 0.14) / 0.86));
    const coreWidth = lerpNum(1.15, 0.2, p);
    const outerWidth = lerpNum(1.05, 1.65, p);

    this.smiteCoreMesh.scaling.set(coreWidth, 1, coreWidth);
    this.smiteCoreMat.alpha = 0.98 * fade;

    this.smiteOuterMesh.scaling.set(outerWidth, 1, outerWidth);
    this.smiteOuterMesh.rotation.y = p * 5.2;
    this.smiteOuterMat.alpha = 0.48 * fade;

    // 4 multi-strand jagged electric-cyan plasma arcs crackling along the blast column
    this.smiteArcMat.alpha = 0.94 * fade;
    const phase = Math.floor(p * 18) * 1.37 + p * 3.8;
    const colHeight = 9.6;
    const segStepY = colHeight / SMITE_ARC_SEGMENTS_PER_STRAND;
    let instanceIdx = 0;
    for (let strand = 0; strand < SMITE_ARC_STRANDS; strand += 1) {
      const baseAngle = strand * ((Math.PI * 2) / SMITE_ARC_STRANDS) + p * 4.2;
      let prevX = Math.cos(baseAngle) * 0.22;
      let prevY = 0.08;
      let prevZ = Math.sin(baseAngle) * 0.22;
      for (let seg = 0; seg < SMITE_ARC_SEGMENTS_PER_STRAND; seg += 1) {
        const nextY = 0.08 + (seg + 1) * segStepY;
        const twist = baseAngle + (seg + 1) * 0.58;
        const kink = Math.sin(phase * 3.1 + strand * 2.4 + seg * 1.9);
        const rad = (0.24 + 0.34 * Math.abs(kink)) * lerpNum(0.85, 1.45, p);
        const jitterAngle = twist + Math.cos(phase * 2.3 + seg * 2.7 + strand) * 0.55;
        const nextX = Math.cos(jitterAngle) * rad;
        const nextZ = Math.sin(jitterAngle) * rad;

        const dx = nextX - prevX;
        const dy = nextY - prevY;
        const dz = nextZ - prevZ;
        const segLen = Math.hypot(dx, dy, dz);
        const thickness = (0.048 + (strand % 2) * 0.022) * (0.45 + fade * 0.7);

        SCRATCH_POS.set((prevX + nextX) * 0.5, (prevY + nextY) * 0.5, (prevZ + nextZ) * 0.5);
        SCRATCH_SCALE.set(thickness, segLen * 1.06, thickness);
        orientUpToDirToRef(dx, dy, dz, SCRATCH_QUAT);
        Matrix.ComposeToRef(SCRATCH_SCALE, SCRATCH_QUAT, SCRATCH_POS, SCRATCH_MATRIX);
        SCRATCH_MATRIX.copyToArray(this.smiteArcMatrices, instanceIdx * 16);

        prevX = nextX;
        prevY = nextY;
        prevZ = nextZ;
        instanceIdx += 1;
      }
    }
    this.smiteArcProto.thinInstanceBufferUpdated("matrix");

    const ringRadius = 0.45 + p * this.smiteMaxRadius * 1.3;
    this.smiteGroundRing.scaling.set(ringRadius, 1 + (1 - p) * 0.9, ringRadius);
  }

  private updateSmiteVisual(dtSec: number): void {
    if (this.smiteTimer <= 0) {
      return;
    }
    this.smiteTimer = Math.max(0, this.smiteTimer - dtSec);
    if (this.smiteTimer <= 0) {
      this.smiteRoot.setEnabled(false);
      return;
    }
    const progress = 1 - this.smiteTimer / SMITE_DURATION_SEC;
    this.applySmitePose(progress);
  }

  private flushThinInstanceBuffers(): void {
    const hasVoxels = this.activeVoxelCount > 0;
    this.voxelProto.setEnabled(hasVoxels);
    if (this.voxelsColorDirty) {
      this.voxelProto.thinInstanceBufferUpdated("color");
      this.voxelsColorDirty = false;
    }
    if (this.voxelsMatrixDirty) {
      this.voxelProto.thinInstanceBufferUpdated("matrix");
      this.voxelsMatrixDirty = false;
    }

    const hasDecals = this.activeDecalCount > 0;
    this.decalProto.setEnabled(hasDecals);
    if (this.decalsDirty) {
      this.decalProto.thinInstanceBufferUpdated("matrix");
      this.decalProto.thinInstanceBufferUpdated("color");
      this.decalsDirty = false;
    }

    const hasFlames = this.activeFlameCount > 0;
    this.flameProto.setEnabled(hasFlames);
    if (this.flamesDirty) {
      this.flameProto.thinInstanceBufferUpdated("matrix");
      this.flameProto.thinInstanceBufferUpdated("color");
      this.flamesDirty = false;
    }
  }

  private flushBloodAndVfx(): void {
    for (let i = 0; i < MAX_BLOOD_VOXELS; i += 1) {
      const slot = this.voxelSlots[i];
      if (slot) {
        slot.active = false;
        slot.settled = false;
      }
      this.writeHiddenMatrix(this.voxelMatrices, i);
    }
    this.activeVoxelCount = 0;
    this.voxelWriteCursor = 0;
    this.voxelsMatrixDirty = false;
    this.voxelsColorDirty = false;
    this.voxelProto.thinInstanceBufferUpdated("matrix");
    this.voxelProto.setEnabled(false);

    for (let i = 0; i < MAX_BLOOD_DECALS; i += 1) {
      this.writeHiddenMatrix(this.decalMatrices, i);
    }
    this.activeDecalCount = 0;
    this.decalWriteCursor = 0;
    this.decalsDirty = false;
    this.decalProto.thinInstanceBufferUpdated("matrix");
    this.decalProto.setEnabled(false);

    for (let i = 0; i < MAX_FLAME_VOXELS; i += 1) {
      const slot = this.flameSlots[i];
      if (slot) {
        slot.active = false;
      }
      this.writeHiddenMatrix(this.flameMatrices, i);
    }
    this.activeFlameCount = 0;
    this.flameWriteCursor = 0;
    this.flameEmitAccum = 0;
    this.flamesDirty = false;
    this.flameProto.thinInstanceBufferUpdated("matrix");
    this.flameProto.setEnabled(false);

    for (const slot of this.severedLimbSlots) {
      slot.active = false;
      slot.settled = false;
      slot.root.setEnabled(false);
    }
    this.activeSeveredCount = 0;
    this.severedLimbCursor = 0;

    this.shockwaveTimer = 0;
    this.shockwaveMesh.setEnabled(false);
    this.smiteTimer = 0;
    this.smiteRoot.setEnabled(false);
    this.fxFlashTimer = 0;
    this.fxFlashLight.intensity = 0;
    this.fxFlashLight.setEnabled(false);
    this.berserkLight.intensity = 0;
    this.berserkLight.setEnabled(false);
    this.syncDynamicFxLightMaterials();
    this.contactShadowsDirty = true;
    this.lastContactShadowCount = -1;
    this.firearmRecoilTimer = 0;
    this.muzzleFlashTimer = 0;
    this.fpMuzzleFlashRoot.setEnabled(false);
    this.fpSlashArcMesh.setEnabled(false);
    this.fpSmiteTipMesh.setEnabled(false);
    this.hitPunchOffset = 0;
    this.shakeTrauma = 0;
    this.animTime = 0;
    this.rngState = 0x51a7c3d9;
  }

  private writeSlotMatrix(slot: VoxelParticleSlot, index: number, scaleMult: number): void {
    SCRATCH_POS.set(slot.x, slot.y, slot.z);
    SCRATCH_SCALE.set(slot.scaleX * scaleMult, slot.scaleY * scaleMult, slot.scaleZ * scaleMult);
    Quaternion.RotationYawPitchRollToRef(slot.rotY, slot.rotX, slot.rotZ, SCRATCH_QUAT);
    Matrix.ComposeToRef(SCRATCH_SCALE, SCRATCH_QUAT, SCRATCH_POS, SCRATCH_MATRIX);
    SCRATCH_MATRIX.copyToArray(this.voxelMatrices, index * 16);
  }

  private writeHiddenMatrix(buffer: Float32Array, index: number): void {
    SCRATCH_POS.set(0, -100, 0);
    Matrix.ComposeToRef(ZERO_SCALE_VEC, IDENTITY_QUAT, SCRATCH_POS, SCRATCH_MATRIX);
    SCRATCH_MATRIX.copyToArray(buffer, index * 16);
  }

  private writeColor4(
    buffer: Float32Array,
    index: number,
    r: number,
    g: number,
    b: number,
    a: number,
  ): void {
    const base = index * 4;
    buffer[base] = r;
    buffer[base + 1] = g;
    buffer[base + 2] = b;
    buffer[base + 3] = a;
  }

  // ============================================================================
  // Strict Zero-Leak Disposal
  // ============================================================================

  dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;

    this.clearFpWeapon();

    for (const [, rig] of this.fighters) {
      rig.dispose();
    }
    this.fighters.clear();
    if (this.fighterSharedAssets) {
      this.fighterSharedAssets.dispose();
      this.fighterSharedAssets = null;
    }

    for (const [, visual] of this.pickups) {
      this.disposePickupVisual(visual);
    }
    this.pickups.clear();

    for (const [, visual] of this.projectiles) {
      this.disposeProjectileVisual(visual);
    }
    this.projectiles.clear();

    for (const [, visual] of this.destructibles) {
      this.disposeDestructibleVisual(visual);
    }
    this.destructibles.clear();

    if (this.levelEnv) {
      this.levelEnv.dispose();
      this.levelEnv = null;
    }

    for (const slot of this.severedLimbSlots) {
      slot.mainBlock.dispose(false, false);
      slot.secondaryBlock.dispose(false, false);
      slot.stumpBlock.dispose(false, false);
      slot.root.dispose(false, false);
    }
    this.severedLimbSlots.length = 0;
    this.severedBoxProto.dispose(false, false);

    this.voxelProto.dispose(false, false);
    this.decalProto.dispose(false, false);
    this.flameProto.dispose(false, false);
    this.contactShadowProto.dispose(false, false);
    this.fallbackWeaponProto.dispose(false, false);
    this.destructibleWoodProto.dispose(false, false);
    this.destructibleDarkWoodProto.dispose(false, false);
    this.destructibleFrameProto.dispose(false, false);
    this.destructibleGlassProto.dispose(false, false);
    this.shockwaveMesh.dispose(false, false);
    this.smiteCoreMesh.dispose(false, false);
    this.smiteOuterMesh.dispose(false, false);
    this.smiteArcProto.dispose(false, false);
    this.smiteGroundRing.dispose(false, false);
    this.smiteRoot.dispose(false, false);

    this.targetHighlightRing.dispose(false, false);
    this.mooseGlintRing.dispose(false, false);

    this.fpSlashArcMesh.dispose(false, false);
    this.fpSmiteTipMesh.dispose(false, false);
    for (const mesh of this.fpMeshes) {
      mesh.dispose(false, false);
    }
    this.fpMeshes.length = 0;
    this.fpBloodKnuckleMeshes.length = 0;

    this.fpMuzzleFlashRoot.dispose(false, false);
    this.fpKickLegPivot.dispose(false, false);
    this.fpWeaponMount.dispose(false, false);
    this.fpRightFingersNode.dispose(false, false);
    this.fpRightArmPivot.dispose(false, false);
    this.fpLeftArmPivot.dispose(false, false);
    this.fpRoot.dispose(false, false);

    if (this.splatterTexture) {
      this.splatterTexture.dispose();
      this.splatterTexture = null;
    }
    if (this.slashArcTexture) {
      this.slashArcTexture.dispose();
      this.slashArcTexture = null;
    }
    if (this.smitePlasmaTexture) {
      this.smitePlasmaTexture.dispose();
      this.smitePlasmaTexture = null;
    }
    if (this.contactShadowTexture) {
      this.contactShadowTexture.dispose();
      this.contactShadowTexture = null;
    }
    if (this.envCubeTexture) {
      this.scene.environmentTexture = null;
      this.envCubeTexture.dispose();
      this.envCubeTexture = null;
    }

    for (const mat of this.materials) {
      mat.dispose(false, false);
    }
    this.materials.length = 0;

    if (this.shadowGenerator) {
      this.shadowGenerator.dispose();
    }
    if (this.renderPipeline) {
      this.renderPipeline.dispose();
    }

    this.catalog.dispose();
    this.hemiLight.dispose();
    this.keyLight.dispose();
    this.barWarmLight.dispose();
    this.zoneAccentLight.dispose();
    this.berserkLight.dispose();
    this.fxFlashLight.dispose();
    this.camera.dispose();
  }
}
