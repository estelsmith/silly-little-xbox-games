import "@babylonjs/core/Meshes/thinInstanceMesh";
import type { AnimationGroup } from "@babylonjs/core/Animations/animationGroup";
import { Constants } from "@babylonjs/core/Engines/constants";
import type { Light } from "@babylonjs/core/Lights/light";
import { InstancedMesh } from "@babylonjs/core/Meshes/instancedMesh";
import type { UniversalCamera } from "@babylonjs/core/Cameras/universalCamera";
import { Material } from "@babylonjs/core/Materials/material";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import type { BaseTexture } from "@babylonjs/core/Materials/Textures/baseTexture";
import { RawTexture } from "@babylonjs/core/Materials/Textures/rawTexture";
import { Texture } from "@babylonjs/core/Materials/Textures/texture";
import { Color3, Color4 } from "@babylonjs/core/Maths/math.color";
import type { AbstractMesh } from "@babylonjs/core/Meshes/abstractMesh";
import { CreateBox } from "@babylonjs/core/Meshes/Builders/boxBuilder";
import { CreateCapsule } from "@babylonjs/core/Meshes/Builders/capsuleBuilder";
import { CreateCylinder } from "@babylonjs/core/Meshes/Builders/cylinderBuilder";
import { CreateGround } from "@babylonjs/core/Meshes/Builders/groundBuilder";
import { CreateIcoSphere } from "@babylonjs/core/Meshes/Builders/icoSphereBuilder";
import { CreatePlane } from "@babylonjs/core/Meshes/Builders/planeBuilder";
import { CreateSphere } from "@babylonjs/core/Meshes/Builders/sphereBuilder";
import { CreateTorus } from "@babylonjs/core/Meshes/Builders/torusBuilder";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { VertexData } from "@babylonjs/core/Meshes/mesh.vertexData";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import type { Scene } from "@babylonjs/core/scene";
import type { ModelInstance } from "../../shared/modelAssets.ts";
import { VFX_CAMPFIRE_FLAME_ASSET, VFX_SKY_BEAM_ASSET } from "./assets/assets.generated.ts";
import { ALL_DINO_SPECIES, DINO_COLOR_PALETTES, DINO_SPECIES_SPECS, WATER_Y } from "./constants.ts";
import type { PrimalModelCatalog } from "./modelCatalog.ts";
import type {
  PrimalModelId,
  PrimalSnapshot,
  DinoSnapshot,
  DinoSpeciesId,
  DroppedSpearSnapshot,
  ProjectileKind,
  ProjectileSnapshot,
  SimEvent,
  StegoPlateMode,
  ToolTierId,
} from "./types.ts";

export interface PrimalEntities3DOptions {
  readonly onAddShadowCaster?: (mesh: AbstractMesh) => void;
  readonly onRemoveShadowCaster?: (mesh: AbstractMesh) => void;
  /** Default `false` (synchronous constructor). Pass `true` for staged progressive startup. */
  readonly deferBuild?: boolean;
  readonly sharedCampfireFlameTex?: Texture | null;
  readonly sharedSkyBeamTex?: Texture | null;
}

interface ArticulatedParts {
  body: TransformNode | null;
  head: TransformNode | null;
  jaw: TransformNode | null;
  tail: TransformNode | null;
  legL: TransformNode | null;
  legR: TransformNode | null;
  frontLegL: TransformNode | null;
  frontLegR: TransformNode | null;
  frillL: TransformNode | null;
  frillR: TransformNode | null;
  wingL: TransformNode | null;
  wingR: TransformNode | null;
  headBaseRotX: number;
  jawBaseRotX: number;
  tailBaseRotY: number;
  legLBaseRotX: number;
  legRBaseRotX: number;
  frontLegLBaseRotX: number;
  frontLegRBaseRotX: number;
  frillLBaseRotZ: number;
  frillRBaseRotZ: number;
  wingLBaseRotY: number;
  wingRBaseRotY: number;
  wingLBaseRotZ: number;
  wingRBaseRotZ: number;
}

type BurstKind =
  "hit" | "blood" | "torpor" | "wood" | "stone" | "leaf" | "venom" | "water" | "gold" | "cyan";

type RingEffectKind = "water" | "tame" | "level" | "ascension" | "venom" | "boss";

interface PbrClearCoatLike {
  isEnabled: boolean;
  intensity: number;
  roughness: number;
  indexOfRefraction: number;
}

interface TintableMaterial extends Material {
  albedoColor?: Color3;
  albedoTexture?: BaseTexture | null;
  diffuseColor?: Color3;
  diffuseTexture?: BaseTexture | null;
  emissiveColor?: Color3;
  metallicTexture?: BaseTexture | null;
  roughness?: number | null;
  metallic?: number | null;
  metallicF0Factor?: number;
  environmentIntensity?: number;
  clearCoat?: PbrClearCoatLike;
  disableLighting?: boolean;
  unlit?: boolean;
  maxSimultaneousLights?: number;
  usePhysicalLightFalloff?: boolean;
}

interface TorchFlameRig {
  readonly root: TransformNode;
  readonly flameMesh: Mesh;
  readonly embersMesh: Mesh;
  readonly emberMatrices: Float32Array;
  readonly emberCount: number;
}

interface ProceduralTexturePair {
  readonly albedo: RawTexture;
  readonly bump: RawTexture;
}

/** Which held food the single `food` hotbar slot shows. */
type FoodVariant = "meat" | "berries";

interface ToolPose {
  readonly pos: readonly [number, number, number];
  readonly rot: readonly [number, number, number];
  readonly scale: number;
}

interface CompiledToolSpec extends ToolPose {
  readonly toolId: ToolTierId;
  readonly modelId: PrimalModelId;
  readonly foodVariant?: FoodVariant;
  /** Pose of the same model under the third-person `Hand_R` tool anchor (tool-forward = +Z). */
  readonly hand: ToolPose;
}

interface ToolSlotVisual {
  readonly spec: CompiledToolSpec;
  readonly parent: TransformNode;
  instance: ModelInstance | null;
  compiledMeshes: AbstractMesh[];
  fallbacks: Mesh[];
  usingCompiled: boolean;
}

/** One compiled tool instance held by the third-person survivor. */
interface HandToolVisual {
  readonly spec: CompiledToolSpec;
  readonly instance: ModelInstance;
  readonly compiledMeshes: readonly AbstractMesh[];
}

/** Struct-of-arrays pool of breath bubbles drawn as one camera-facing thin-instance batch. */
interface BubbleSwarm {
  readonly mesh: Mesh;
  readonly matrices: Float32Array;
  readonly colors: Float32Array;
  readonly x: Float32Array;
  readonly y: Float32Array;
  readonly z: Float32Array;
  readonly vx: Float32Array;
  readonly vy: Float32Array;
  readonly vz: Float32Array;
  readonly age: Float32Array;
  /** `0` marks a free slot. */
  readonly lifetime: Float32Array;
  readonly radius: Float32Array;
}

interface RightHandMeshes {
  readonly palm: Mesh;
  readonly knuckles: Mesh;
  readonly fingers: Mesh;
  readonly fingersTip: Mesh;
  readonly thumbBase: Mesh;
  readonly thumb: Mesh;
}

interface DinoRig {
  readonly id: string;
  readonly species: DinoSpeciesId;
  readonly colorVariant: number;
  readonly phase: number;
  readonly root: TransformNode;
  readonly bodyPivot: TransformNode;
  readonly modelAnchor: TransformNode;
  tamedCollar: AbstractMesh | null;
  saddleRoot: TransformNode | null;
  riderRoot: TransformNode | null;
  riderInstance: ModelInstance | null;
  riderCompiledMeshes: AbstractMesh[];
  riderAnimRide: AnimationGroup | null;
  riderUsingCompiled: boolean;
  sleepStarsRoot: TransformNode | null;
  sleepStars: AbstractMesh[];
  sleepHalo: AbstractMesh | null;
  bolaSnareRoot: TransformNode | null;
  bossAuraRing: Mesh | null;
  shockwaveRing: Mesh | null;
  plateAccentMesh: Mesh | null;
  damageScuffMesh: AbstractMesh | null;
  instance: ModelInstance | null;
  compiledMeshes: AbstractMesh[];
  microDetailMeshes: AbstractMesh[];
  microDetailVisible: boolean;
  animGroup: AnimationGroup | null;
  animPlaying: boolean;
  hasSkeletalRig: boolean;
  animIdle: AnimationGroup | null;
  animWalk: AnimationGroup | null;
  animAttack: AnimationGroup | null;
  activeAnimClip: "none" | "idle" | "walk" | "attack";
  animPhaseSeeded: boolean;
  /** Playback speed chosen when the current swing or roar started. */
  attackSpeedRatio: number;
  lastAttackTimer: number;
  lastRoarPulse: number;
  /** Seconds left of the blend from the last live pose into the limp KO / carcass pose. */
  poseSettleTimer: number;
  variantHideMeshes: Mesh[];
  fallbackMeshes: Mesh[];
  shadowCasterMesh: AbstractMesh | null;
  isShadowCaster: boolean;
  culledByDistance: boolean;
  parts: ArticulatedParts;
  hasArticulatedSubparts: boolean;
  usingCompiled: boolean;
  isBoss: boolean;
  knockoutRoll: number;
  lastYaw: number;
  turnBank: number;
  bleedEmitTimer: number;
  lastPlateMode: StegoPlateMode;
  lastDamageTier: number;
  lastVisible: boolean;
  lastCarcass: boolean;
  lastTamed: boolean;
  lastSaddled: boolean;
  lastMounted: boolean;
  lastUnconscious: boolean;
  lastBolaSnared: boolean;
  lastBossActive: boolean;
  lastShockwaveActive: boolean;
  lastHp: number;
  lastTorpor: number;
  lastCarcassRemaining: number;
}

interface ProjectileVisual {
  readonly id: string;
  readonly kind: ProjectileKind;
  readonly root: TransformNode;
  readonly meshes: readonly AbstractMesh[];
}

interface ImpactParticle {
  active: boolean;
  readonly mesh: Mesh;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  gravity: number;
  age: number;
  lifetime: number;
  scale: number;
}

interface VfxRing {
  active: boolean;
  readonly mesh: Mesh;
  age: number;
  lifetime: number;
  startScale: number;
  endScale: number;
  riseSpeed: number;
  baseY: number;
}

type SurvivorAnimClip = "none" | "idle" | "walk" | "run" | "swim" | "attack";

interface ThirdPersonSurvivorRig {
  readonly root: TransformNode;
  readonly bodyPivot: TransformNode;
  readonly leftLeg: TransformNode;
  readonly rightLeg: TransformNode;
  readonly leftArm: TransformNode;
  readonly rightArm: TransformNode;
  readonly rightHandToolAnchor: TransformNode;
  readonly handToolNodes: Readonly<Record<ToolTierId, TransformNode>>;
  readonly fallbackBodyMeshes: AbstractMesh[];
  readonly foodNodes: Readonly<Record<FoodVariant, TransformNode>>;
  /** Procedural stand-ins, disposed per tool as its compiled model attaches. */
  readonly toolMeshes: AbstractMesh[];
  readonly handToolVisuals: HandToolVisual[];
  readonly shadowMesh: AbstractMesh;
  readonly nodes: readonly TransformNode[];
  instance: ModelInstance | null;
  compiledMeshes: AbstractMesh[];
  animIdle: AnimationGroup | null;
  animWalk: AnimationGroup | null;
  animRun: AnimationGroup | null;
  animSwim: AnimationGroup | null;
  animAttack: AnimationGroup | null;
  activeAnimClip: SurvivorAnimClip;
  shadowCasterMesh: AbstractMesh | null;
  isShadowCaster: boolean;
  usingCompiled: boolean;
}

interface DrawablePartRef {
  readonly node: TransformNode;
  readonly baseZ: number;
  readonly baseScaleZ: number;
  readonly isString: boolean;
}

const BOLA_ELIGIBLE_SPECIES = new Set<DinoSpeciesId>([
  "dodo",
  "parasaur",
  "dilophosaur",
  "raptor",
  "pteranodon",
]);

interface SpeciesMountAnchor {
  readonly collarY: number;
  readonly collarZ: number;
  readonly collarDiameter: number;
  readonly collarRotX?: number;
  readonly saddleY: number;
  readonly saddleZ: number;
  readonly saddleScale: number;
  readonly sleepY: number;
  readonly sleepZ: number;
  readonly roarColorHex: string;
}

const SPECIES_ANCHORS: Readonly<Record<DinoSpeciesId, SpeciesMountAnchor>> = {
  dodo: {
    collarY: 0.56,
    collarZ: 0.16,
    collarDiameter: 0.34,
    saddleY: 0.52,
    saddleZ: 0,
    saddleScale: 0.4,
    sleepY: 0.58,
    sleepZ: 0.22,
    roarColorHex: "#ffcb47",
  },
  dilophosaur: {
    collarY: 0.88,
    collarZ: 0.34,
    collarDiameter: 0.38,
    saddleY: 0.82,
    saddleZ: 0,
    saddleScale: 0.55,
    sleepY: 0.72,
    sleepZ: 0.34,
    roarColorHex: "#8cff38",
  },
  parasaur: {
    collarY: 1.54,
    collarZ: 0.96,
    collarDiameter: 0.42,
    collarRotX: 0.42,
    saddleY: 1.88,
    saddleZ: 0.42,
    saddleScale: 0.9,
    sleepY: 0.98,
    sleepZ: 0.52,
    roarColorHex: "#40d8ff",
  },
  trike: {
    collarY: 1.48,
    collarZ: 1.18,
    collarDiameter: 0.64,
    collarRotX: 0.35,
    saddleY: 2.15,
    saddleZ: 0.1,
    saddleScale: 1.12,
    sleepY: 1.24,
    sleepZ: 0.65,
    roarColorHex: "#ff9b40",
  },
  raptor: {
    collarY: 1.32,
    collarZ: 1.25,
    collarDiameter: 0.44,
    saddleY: 1.43,
    saddleZ: 0.78,
    saddleScale: 0.68,
    sleepY: 0.86,
    sleepZ: 0.46,
    roarColorHex: "#ff8636",
  },
  trex: {
    collarY: 3.12,
    collarZ: 3.15,
    collarDiameter: 1.35,
    saddleY: 4.1,
    saddleZ: 1.65,
    saddleScale: 1.5,
    sleepY: 1.78,
    sleepZ: 1.12,
    roarColorHex: "#ff5a2b",
  },
  pteranodon: {
    collarY: 0.95,
    collarZ: 0.32,
    collarDiameter: 0.36,
    saddleY: 0.86,
    saddleZ: -0.08,
    saddleScale: 0.68,
    sleepY: 0.78,
    sleepZ: 0.38,
    roarColorHex: "#7cd8ff",
  },
  stego: {
    collarY: 1.24,
    collarZ: 0.98,
    collarDiameter: 0.56,
    collarRotX: 0.28,
    saddleY: 2.02,
    saddleZ: 0.25,
    saddleScale: 1.0,
    sleepY: 1.18,
    sleepZ: 0.72,
    roarColorHex: "#e8a848",
  },
  anky: {
    collarY: 0.96,
    collarZ: 0.82,
    collarDiameter: 0.64,
    collarRotX: 0.24,
    saddleY: 1.72,
    saddleZ: 0.28,
    saddleScale: 0.98,
    sleepY: 0.92,
    sleepZ: 0.64,
    roarColorHex: "#d9b65c",
  },
  carno: {
    collarY: 2.08,
    collarZ: 1.95,
    collarDiameter: 0.76,
    saddleY: 2.66,
    saddleZ: 1.1,
    saddleScale: 1.05,
    sleepY: 1.25,
    sleepZ: 0.82,
    roarColorHex: "#ff4f38",
  },
  megalodon: {
    collarY: 1.12,
    collarZ: 0.98,
    collarDiameter: 0.88,
    collarRotX: 0.22,
    saddleY: 1.62,
    saddleZ: 0.88,
    saddleScale: 0.86,
    sleepY: 0.96,
    sleepZ: 0.85,
    roarColorHex: "#3bb8ff",
  },
};

const COMPILED_TOOL_SPECS: readonly CompiledToolSpec[] = [
  {
    toolId: "stone-pick",
    modelId: "stone-pick",
    pos: [-0.001, -0.1, 0.104],
    rot: [0.16, 0, 0],
    scale: 1.12,
    hand: { pos: [0, 0, 0], rot: [1.1, 0, 0], scale: 1 },
  },
  {
    toolId: "metal-pick",
    modelId: "metal-pick",
    pos: [-0.002, -0.02, 0.054],
    rot: [0.18, 0, 0],
    scale: 1.14,
    hand: { pos: [0, 0, 0], rot: [1.1, 0, 0], scale: 1 },
  },
  {
    toolId: "stone-hatchet",
    modelId: "stone-hatchet",
    pos: [-0.002, -0.02, 0.054],
    rot: [0.16, 0, 0],
    scale: 1.12,
    hand: { pos: [0, 0, 0], rot: [1.1, 0, 0], scale: 1 },
  },
  {
    toolId: "metal-hatchet",
    modelId: "metal-hatchet",
    pos: [-0.002, -0.02, 0.054],
    rot: [0.16, 0, 0],
    scale: 1.14,
    hand: { pos: [0, 0, 0], rot: [1.1, 0, 0], scale: 1 },
  },
  {
    toolId: "wooden-spear",
    modelId: "wooden-spear",
    pos: [-0.012, 0.01, 0.2],
    rot: [-0.08, -0.08, 0],
    scale: 1.05,
    hand: { pos: [0, 0, 0.03], rot: [-0.45, 0, 0], scale: 1 },
  },
  {
    toolId: "wooden-club",
    modelId: "wooden-club",
    pos: [-0.002, -0.02, 0.052],
    rot: [0.22, 0, 0],
    scale: 1.08,
    hand: { pos: [0, 0, 0], rot: [1.0, 0, 0], scale: 1 },
  },
  {
    toolId: "slingshot",
    modelId: "slingshot",
    pos: [-0.002, 0.03, 0.06],
    rot: [0.04, 0, 0],
    scale: 1.14,
    hand: { pos: [0, 0, 0], rot: [0.1, 0, 0], scale: 1 },
  },
  {
    toolId: "tranq-bow",
    modelId: "tranq-bow",
    pos: [-0.024, 0.02, 0.236],
    rot: [0.02, -0.04, -0.14],
    scale: 1.04,
    hand: { pos: [0, 0, 0], rot: [0.0, 0, 0], scale: 1 },
  },
  {
    toolId: "torch",
    modelId: "torch-item",
    pos: [0.001, 0.01, 0.058],
    rot: [0.14, 0, -0.04],
    scale: 0.76,
    hand: { pos: [0, 0, 0], rot: [0.3, 0, 0], scale: 0.9 },
  },
  {
    toolId: "bola",
    modelId: "bola-item",
    pos: [0.015, 0.03, 0.06],
    rot: [0.12, 0.2, 0],
    scale: 1.08,
    hand: { pos: [0, 0, 0], rot: [-0.4, 0, 0], scale: 1 },
  },
  {
    toolId: "pike",
    modelId: "metal-pike",
    pos: [-0.004, 0.01, 0.06],
    rot: [-0.08, -0.08, 0],
    scale: 1,
    hand: { pos: [0, 0, 0], rot: [-0.45, 0, 0], scale: 1 },
  },
  {
    toolId: "crossbow",
    modelId: "crossbow",
    pos: [-0.002, 0, 0.056],
    rot: [0, 0, 0],
    scale: 1,
    hand: { pos: [0, 0, 0], rot: [-0.5, 0, 0], scale: 1 },
  },
  {
    toolId: "food",
    modelId: "cooked-meat",
    foodVariant: "meat",
    pos: [-0.002, 0, 0.056],
    rot: [0.2, 0, 0],
    scale: 1,
    hand: { pos: [0, 0, 0], rot: [0.5, 0, 0], scale: 1 },
  },
  {
    toolId: "food",
    modelId: "berry-handful",
    foodVariant: "berries",
    pos: [-0.002, 0.08, 0.056],
    rot: [0, 0, 0],
    scale: 1,
    hand: { pos: [0, 0.06, 0], rot: [-0.3, 0, 0], scale: 1 },
  },
];

/** Carries metal parts that need the stronger IBL response to read as steel rather than grey paint. */
const METAL_TOOL_MODEL_IDS: ReadonlySet<PrimalModelId> = new Set([
  "metal-pick",
  "metal-hatchet",
  "metal-pike",
  "crossbow",
]);

/** Shooting or eating must not play the third-person overhead melee swing. */
const NO_MELEE_SWING_TOOLS: ReadonlySet<ToolTierId> = new Set([
  "slingshot",
  "tranq-bow",
  "crossbow",
  "food",
]);

const MAX_PARTICLES = 48;
/** Burst chips are culled inside this distance and never exceed ~30 px radius at 720p. */
const PARTICLE_NEAR_HIDE_DISTANCE = 0.4;
const PARTICLE_MAX_SCALE_PER_METRE = 0.41;
const MAX_BUBBLES = 24;
const BREATH_BUBBLE_INTERVAL = 0.8;
const BUBBLE_NEAR_FADE_START = 0.3;
const BUBBLE_NEAR_FADE_END = 0.6;
const MAX_VFX_RINGS = 6;
const BOSS_SCALE = 1.18;
const DINO_CULL_DIST_DEFAULT = 85;
const DINO_CULL_DIST_LARGE = 105;
const DINO_CULL_HYSTERESIS = 5;
const DINO_SHADOW_ADD_DIST = 38;
const DINO_SHADOW_REMOVE_DIST = 42;
const DINO_SHADOW_ADD_DIST_SQ = DINO_SHADOW_ADD_DIST * DINO_SHADOW_ADD_DIST;
const DINO_SHADOW_REMOVE_DIST_SQ = DINO_SHADOW_REMOVE_DIST * DINO_SHADOW_REMOVE_DIST;
const DINO_MICRO_DETAIL_SHOW_DIST = 26;
const DINO_MICRO_DETAIL_HIDE_DIST = 30;
const DINO_MICRO_DETAIL_SHOW_DIST_SQ = DINO_MICRO_DETAIL_SHOW_DIST * DINO_MICRO_DETAIL_SHOW_DIST;
const DINO_MICRO_DETAIL_HIDE_DIST_SQ = DINO_MICRO_DETAIL_HIDE_DIST * DINO_MICRO_DETAIL_HIDE_DIST;
const COLOR_BLACK = new Color3(0, 0, 0);
const COLOR_LOW_SPEC = new Color3(0.08, 0.08, 0.08);
const COLOR_DINO_FALLBACK_SPEC = new Color3(0.16, 0.15, 0.13);
const COLOR_STEEL_SPEC = new Color3(0.32, 0.36, 0.42);
const COLOR_SKIN_SPEC = new Color3(0.11, 0.085, 0.07);
const COLOR_LEATHER_SPEC = new Color3(0.14, 0.11, 0.08);
const COLOR_CLOTH_SPEC = new Color3(0.05, 0.05, 0.05);
const COLOR_GUNMETAL_SPEC = new Color3(0.36, 0.44, 0.52);
const COLOR4_WHITE = new Color4(1, 1, 1, 1);
const DINO_TINT_MIN = 0.65;
const DINO_TINT_MAX = 1.25;
const DINO_SINGLE_MESH_TINT_MIN = 0.86;
const DINO_SINGLE_MESH_TINT_MAX = 1.12;
// Dry reptile hide. The roughness factor multiplies the baked ORM map, whose smooth patches read as
// wet plastic in the sun, so it lifts the whole map (the shader saturates at 1) while keeping its
// variation. Reflectance sits below plastic's 4% and there is no clear coat.
const DINO_PBR_ENV_INTENSITY = 1.05;
const DINO_PBR_ROUGHNESS = 1.3;
const DINO_PBR_F0_FACTOR = 0.5;
/** Strike peak of every baked 1.0 s `Attack` clip (wind-up 0-0.36 s, jaw/horn contact at 0.5 s). */
const DINO_ATTACK_PEAK_SECONDS = 0.5;
/** Tail of `attackTimer` that the simulation leaves for the recoil after the hit lands. */
const DINO_ATTACK_FOLLOW_THROUGH_SECONDS = 0.16;
const DINO_ATTACK_SPEED_MIN = 0.85;
const DINO_ATTACK_SPEED_MAX = 1.8;
const DINO_POSE_SETTLE_SECONDS = 0.45;
const TOOL_METAL_PBR_ENV_INTENSITY = 1.32;
const TORCH_EMBER_COUNT = 6;
/** Height of the ember cup above the grip in `torch-item.glb`. */
const TORCH_CUP_HEIGHT = 0.295;
const MAX_DINO_SHADOWS = 48;
const PLASMA_PILLAR_MOTE_COUNT = 14;
const SKY_BEAM_V_SCALE = 3.0;
const SURVIVOR_TEX_SIZE = 128;
/**
 * Calibrated vertical offset for mounted `survivor.glb` under `riderRoot`:
 * in the baked `Ride` clip, seated glutes/crotch underside sits at `y = 0.312m`
 * above the survivor's bottom-center origin, so `-0.31m` seats the rider flush
 * inside the leather saddle pad.
 */
const COMPILED_RIDER_SEAT_OFFSET_Y = -0.31;
const DINO_VARIANT_TINT_CACHE = new Map<string, Color4>();

function writeYawTrsToBuffer(
  buf: Float32Array,
  index: number,
  x: number,
  y: number,
  z: number,
  yaw: number,
  sx: number,
  sy: number,
  sz: number,
): void {
  const o = index * 16;
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  buf[o] = sx * c;
  buf[o + 1] = 0;
  buf[o + 2] = -sx * s;
  buf[o + 3] = 0;
  buf[o + 4] = 0;
  buf[o + 5] = sy;
  buf[o + 6] = 0;
  buf[o + 7] = 0;
  buf[o + 8] = sz * s;
  buf[o + 9] = 0;
  buf[o + 10] = sz * c;
  buf[o + 11] = 0;
  buf[o + 12] = x;
  buf[o + 13] = y;
  buf[o + 14] = z;
  buf[o + 15] = 1;
}

function writeUniformScalePosToBuffer(
  buf: Float32Array,
  index: number,
  x: number,
  y: number,
  z: number,
  scale: number,
): void {
  const o = index * 16;
  buf[o] = scale;
  buf[o + 1] = 0;
  buf[o + 2] = 0;
  buf[o + 3] = 0;
  buf[o + 4] = 0;
  buf[o + 5] = scale;
  buf[o + 6] = 0;
  buf[o + 7] = 0;
  buf[o + 8] = 0;
  buf[o + 9] = 0;
  buf[o + 10] = scale;
  buf[o + 11] = 0;
  buf[o + 12] = x;
  buf[o + 13] = y;
  buf[o + 14] = z;
  buf[o + 15] = 1;
}

function createCrossedQuadMesh(
  name: string,
  width: number,
  height: number,
  planeCount: number,
  scene: Scene,
  cardScales?: readonly { readonly scaleX: number; readonly scaleY: number }[],
): Mesh {
  const count = Math.max(1, planeCount);
  const positions = new Float32Array(count * 12);
  const normals = new Float32Array(count * 12);
  const uvs = new Float32Array(count * 8);
  const indices = new Uint16Array(count * 6);

  for (let i = 0; i < count; i += 1) {
    const yaw = (i * Math.PI) / count;
    const scaleSpec = cardScales?.[i];
    const hw = width * (scaleSpec?.scaleX ?? 1) * 0.5;
    const hh = height * (scaleSpec?.scaleY ?? 1) * 0.5;
    const cy = Math.cos(yaw);
    const sy = Math.sin(yaw);

    const pOff = i * 12;
    positions[pOff] = -hw * cy;
    positions[pOff + 1] = -hh;
    positions[pOff + 2] = hw * sy;
    positions[pOff + 3] = hw * cy;
    positions[pOff + 4] = -hh;
    positions[pOff + 5] = -hw * sy;
    positions[pOff + 6] = hw * cy;
    positions[pOff + 7] = hh;
    positions[pOff + 8] = -hw * sy;
    positions[pOff + 9] = -hw * cy;
    positions[pOff + 10] = hh;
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

function canUseWebGlTexture(scene: Scene): boolean {
  const engine = scene.getEngine();
  if (!engine.getRenderingCanvas()) {
    return false;
  }
  return Boolean(Reflect.get(engine, "_gl"));
}

/**
 * Computes a subtle, natural linear-RGB instanced color multiplier for a dinosaur's
 * color variant so underlying baked PBR scales, feather streaks, and stripes stay
 * crisp and never wash out or turn muddy. Variant 0 strictly returns `(1, 1, 1, 1)`.
 * When `subtleSingleMesh` is true (single-mesh Hunyuan3D PBR dinos where eyes, teeth,
 * and scales share one atlas), non-zero variants stay in `[0.86..1.12]` so painted
 * eyes and ivory teeth remain natural while herd dinos keep subtle hue variety.
 */
export function computeDinoVariantTintColor4(
  species: DinoSpeciesId,
  colorVariant: number,
  subtleSingleMesh = false,
): Color4 {
  const idx = ((colorVariant % 4) + 4) % 4;
  if (idx === 0) {
    return COLOR4_WHITE;
  }
  const key = subtleSingleMesh ? `s:${species}:${String(idx)}` : `${species}:${String(idx)}`;
  const cached = DINO_VARIANT_TINT_CACHE.get(key);
  if (cached) {
    return cached;
  }
  const palette = DINO_COLOR_PALETTES[species];
  const base = Color3.FromHexString(palette[0]);
  const target = Color3.FromHexString(palette[idx] ?? palette[0]);
  const exponent = subtleSingleMesh ? 0.24 : 0.5;
  const minClamp = subtleSingleMesh ? DINO_SINGLE_MESH_TINT_MIN : DINO_TINT_MIN;
  const maxClamp = subtleSingleMesh ? DINO_SINGLE_MESH_TINT_MAX : DINO_TINT_MAX;
  const channelRatio = (t: number, b: number): number => {
    const bLin = Math.pow(Math.max(0.08, b), 2.2);
    const tLin = Math.pow(Math.max(0.02, t), 2.2);
    const softened = Math.pow(tLin / bLin, exponent);
    return Math.max(minClamp, Math.min(maxClamp, softened));
  };
  const tint = new Color4(
    channelRatio(target.r, base.r),
    channelRatio(target.g, base.g),
    channelRatio(target.b, base.b),
    1,
  );
  DINO_VARIANT_TINT_CACHE.set(key, tint);
  return tint;
}

function ensureLitMaterialReady(material: Material | null): void {
  if (!material) {
    return;
  }
  const mat = material as TintableMaterial;
  const em = mat.emissiveColor;
  const pureEmissive =
    mat.disableLighting === true ||
    mat.unlit === true ||
    (!mat.albedoTexture && Boolean(em && Math.max(em.r, em.g, em.b) > 0.35));
  if (pureEmissive) {
    return;
  }
  if (material.isFrozen) {
    material.unfreeze();
  }
  if ("usePhysicalLightFalloff" in mat && mat.usePhysicalLightFalloff !== false) {
    mat.usePhysicalLightFalloff = false;
  }
  if (typeof mat.maxSimultaneousLights === "number" && mat.maxSimultaneousLights < 4) {
    mat.maxSimultaneousLights = 4;
  }
}

/**
 * Gives dinosaur `PBRMaterial` surfaces a dry, leathery response: full use of the baked
 * roughness map, reduced dielectric reflectance and no clear coat, so scale relief comes from
 * the normal map instead of wet highlights. Idempotent across shared GPU-instanced rigs.
 */
export function applyDinoPbrScaleSheen(material: Material | null): void {
  if (!material) {
    return;
  }
  const mat = material as TintableMaterial;
  const em = mat.emissiveColor;
  const pureEmissive =
    mat.disableLighting === true ||
    mat.unlit === true ||
    (!mat.albedoTexture && Boolean(em && Math.max(em.r, em.g, em.b) > 0.35));
  if (pureEmissive) {
    return;
  }
  ensureLitMaterialReady(material);
  if (
    typeof mat.environmentIntensity === "number" &&
    mat.environmentIntensity !== DINO_PBR_ENV_INTENSITY
  ) {
    mat.environmentIntensity = DINO_PBR_ENV_INTENSITY;
  }
  if ("roughness" in mat && mat.roughness !== DINO_PBR_ROUGHNESS) {
    mat.roughness = DINO_PBR_ROUGHNESS;
  }
  if (typeof mat.metallicF0Factor === "number" && mat.metallicF0Factor !== DINO_PBR_F0_FACTOR) {
    mat.metallicF0Factor = DINO_PBR_F0_FACTOR;
  }
  if (mat.clearCoat?.isEnabled) {
    mat.clearCoat.isEnabled = false;
  }
}

/** Playback speed that puts the clip's strike peak on the hit for a freshly started `attackTimer`. */
export function computeDinoAttackSpeedRatio(attackTimer: number): number {
  const windUp = Math.max(0.05, attackTimer - DINO_ATTACK_FOLLOW_THROUGH_SECONDS);
  return Math.max(
    DINO_ATTACK_SPEED_MIN,
    Math.min(DINO_ATTACK_SPEED_MAX, DINO_ATTACK_PEAK_SECONDS / windUp),
  );
}

function applyMetallicToolPbrSheen(material: Material | null): void {
  if (!material) {
    return;
  }
  const mat = material as TintableMaterial;
  if (mat.disableLighting === true || mat.unlit === true) {
    return;
  }
  ensureLitMaterialReady(material);
  if (
    typeof mat.environmentIntensity === "number" &&
    mat.environmentIntensity < TOOL_METAL_PBR_ENV_INTENSITY
  ) {
    mat.environmentIntensity = TOOL_METAL_PBR_ENV_INTENSITY;
  }
}

/** Hollow bubble sprite: thin bright rim, almost clear middle and an off-centre glint. */
function createBubbleTexture(scene: Scene): RawTexture {
  const size = 64;
  const data = new Uint8Array(size * size * 4);
  for (let py = 0; py < size; py += 1) {
    for (let px = 0; px < size; px += 1) {
      const u = ((px + 0.5) / size) * 2 - 1;
      const v = ((py + 0.5) / size) * 2 - 1;
      const d = Math.hypot(u, v);
      const rim = Math.exp(-(((d - 0.84) / 0.085) ** 2));
      const body = d < 0.86 ? 0.05 + 0.16 * d * d * d : 0;
      // Light comes from the surface, so the upper rim is brighter than the lower one.
      const lit = 0.42 + 0.58 * Math.max(0, Math.min(1, 0.5 + v * 0.7 - u * 0.2));
      const glint = Math.exp(-((u + 0.34) ** 2 + (v - 0.4) ** 2) / 0.018);
      const alpha = Math.min(1, rim * lit * 0.85 + body + glint * 0.95);
      const o = (py * size + px) * 4;
      data[o] = 255;
      data[o + 1] = 255;
      data[o + 2] = 255;
      data[o + 3] = Math.round(alpha * 255);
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
  tex.name = "primal-bubble-tex";
  tex.hasAlpha = true;
  tex.wrapU = Texture.CLAMP_ADDRESSMODE;
  tex.wrapV = Texture.CLAMP_ADDRESSMODE;
  return tex;
}

function hasSameEnabledLights(mesh: AbstractMesh, sceneLights: readonly Light[]): boolean {
  const current = mesh.lightSources;
  let expectedCount = 0;
  for (let i = 0; i < sceneLights.length; i += 1) {
    const l = sceneLights[i];
    if (!l || !l.isEnabled() || !l.canAffectMesh(mesh)) {
      continue;
    }
    expectedCount += 1;
    if (current.indexOf(l) === -1) {
      return false;
    }
  }
  return expectedCount === current.length;
}

function ensureInstancedColorBuffer(sourceMesh: Mesh): boolean {
  if (typeof sourceMesh.registerInstancedBuffer !== "function") {
    return false;
  }
  ensureLitMaterialReady(sourceMesh.material);
  const existing = sourceMesh.instancedBuffers as Record<string, unknown> | undefined;
  if (existing && "color" in existing) {
    return true;
  }
  try {
    sourceMesh.registerInstancedBuffer("color", 4);
  } catch {
    return false;
  }
  sourceMesh.useVertexColors = true;
  const buffers = sourceMesh.instancedBuffers as Record<string, unknown> | undefined;
  if (buffers) {
    buffers["color"] = COLOR4_WHITE;
  }
  const instances = sourceMesh.instances;
  for (let i = 0; i < instances.length; i += 1) {
    const inst = instances[i];
    const instBuffers = inst?.instancedBuffers;
    if (instBuffers && !instBuffers["color"]) {
      instBuffers["color"] = COLOR4_WHITE;
    }
  }
  return true;
}

function clampByte(value: number): number {
  return value < 0 ? 0 : value > 255 ? 255 : Math.round(value);
}

function hash2D(ix: number, iy: number, seed: number): number {
  let n = Math.imul(ix, 374761393) + Math.imul(iy, 668265263) + Math.imul(seed, 1442695041);
  n = (n ^ (n >>> 13)) >>> 0;
  n = Math.imul(n, 1274126177) >>> 0;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

function tileableValueNoise(u: number, v: number, period: number, seed: number): number {
  const gx = u * period;
  const gy = v * period;
  const x0 = Math.floor(gx);
  const y0 = Math.floor(gy);
  const tx = gx - x0;
  const ty = gy - y0;
  const sx = tx * tx * (3 - 2 * tx);
  const sy = ty * ty * (3 - 2 * ty);
  const ix0 = ((x0 % period) + period) % period;
  const iy0 = ((y0 % period) + period) % period;
  const ix1 = (ix0 + 1) % period;
  const iy1 = (iy0 + 1) % period;
  const c00 = hash2D(ix0, iy0, seed);
  const c10 = hash2D(ix1, iy0, seed);
  const c01 = hash2D(ix0, iy1, seed);
  const c11 = hash2D(ix1, iy1, seed);
  const top = c00 + (c10 - c00) * sx;
  const bot = c01 + (c11 - c01) * sx;
  return top + (bot - top) * sy;
}

function tileableFbm(
  u: number,
  v: number,
  basePeriod: number,
  octaves: number,
  seed: number,
): number {
  let sum = 0;
  let amp = 1;
  let total = 0;
  let period = basePeriod;
  for (let o = 0; o < octaves; o += 1) {
    sum += tileableValueNoise(u, v, period, seed + o * 31) * amp;
    total += amp;
    amp *= 0.5;
    period *= 2;
  }
  return sum / total;
}

function createTiledRawTexture(
  scene: Scene,
  name: string,
  data: Uint8Array,
  size: number,
  uScale: number,
  vScale: number,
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
  tex.uScale = uScale;
  tex.vScale = vScale;
  return tex;
}

function createNormalMapFromHeight(
  scene: Scene,
  name: string,
  height: Float32Array,
  size: number,
  strength: number,
  uScale: number,
  vScale: number,
): RawTexture {
  const data = new Uint8Array(size * size * 4);
  const sample = (x: number, y: number): number => {
    const wx = ((x % size) + size) % size;
    const wy = ((y % size) + size) % size;
    return height[wy * size + wx] ?? 0.5;
  };
  let offset = 0;
  for (let py = 0; py < size; py += 1) {
    for (let px = 0; px < size; px += 1) {
      const gx =
        (sample(px + 1, py - 1) -
          sample(px - 1, py - 1) +
          2 * (sample(px + 1, py) - sample(px - 1, py)) +
          (sample(px + 1, py + 1) - sample(px - 1, py + 1))) *
        0.25 *
        strength;
      const gy =
        (sample(px - 1, py + 1) -
          sample(px - 1, py - 1) +
          2 * (sample(px, py + 1) - sample(px, py - 1)) +
          (sample(px + 1, py + 1) - sample(px + 1, py - 1))) *
        0.25 *
        strength;
      const invLen = 1 / Math.hypot(gx, gy, 1);
      data[offset] = clampByte((-gx * invLen * 0.5 + 0.5) * 255);
      data[offset + 1] = clampByte((-gy * invLen * 0.5 + 0.5) * 255);
      data[offset + 2] = clampByte((invLen * 0.5 + 0.5) * 255);
      data[offset + 3] = 255;
      offset += 4;
    }
  }
  return createTiledRawTexture(scene, name, data, size, uScale, vScale);
}

function createSurvivorSkinTextures(scene: Scene): ProceduralTexturePair {
  const size = SURVIVOR_TEX_SIZE;
  const height = new Float32Array(size * size);
  const albedo = new Uint8Array(size * size * 4);
  let offset = 0;
  for (let py = 0; py < size; py += 1) {
    const v = py / size;
    for (let px = 0; px < size; px += 1) {
      const u = px / size;
      const mottle = tileableFbm(u, v, 6, 3, 101);
      const pores = tileableFbm(u, v, 24, 2, 211);
      const crease = Math.sin((v * 8 + mottle * 0.35) * Math.PI * 2) * 0.5 + 0.5;
      const freckle = pores < 0.23 ? (0.23 - pores) * 0.85 : 0;
      const h = 0.5 + (pores - 0.5) * 0.42 + (mottle - 0.5) * 0.28 + (crease - 0.5) * 0.14;
      height[py * size + px] = h;
      const shade = 236 + (mottle - 0.5) * 22 + (pores - 0.5) * 14 - freckle * 26;
      albedo[offset] = clampByte(shade + 4);
      albedo[offset + 1] = clampByte(shade - 2 - freckle * 8);
      albedo[offset + 2] = clampByte(shade - 9 - freckle * 10);
      albedo[offset + 3] = 255;
      offset += 4;
    }
  }
  const texAlbedo = createTiledRawTexture(
    scene,
    "primal-survivor-skin-albedo-tex",
    albedo,
    size,
    2,
    2,
  );
  const texBump = createNormalMapFromHeight(
    scene,
    "primal-survivor-skin-bump-tex",
    height,
    size,
    1.8,
    2,
    2,
  );
  texBump.level = 0.52;
  return { albedo: texAlbedo, bump: texBump };
}

function createStitchedLeatherTextures(scene: Scene): ProceduralTexturePair {
  const size = SURVIVOR_TEX_SIZE;
  const height = new Float32Array(size * size);
  const albedo = new Uint8Array(size * size * 4);
  let offset = 0;
  for (let py = 0; py < size; py += 1) {
    const v = py / size;
    const seamDist = Math.min(Math.abs(v - 0.15), Math.abs(v - 0.85));
    const onSeamBand = seamDist < 0.032;
    const onSeamGroove = seamDist >= 0.032 && seamDist < 0.052;
    for (let px = 0; px < size; px += 1) {
      const u = px / size;
      const pebble = tileableFbm(u, v, 16, 3, 307);
      const wear = tileableFbm(u, v, 4, 2, 409);
      const cellRidge = 1 - Math.abs(pebble * 2 - 1);
      let h = 0.45 + cellRidge * 0.34 + (wear - 0.5) * 0.16;
      let r = 212 + cellRidge * 26 + (wear - 0.5) * 24;
      let g = 202 + cellRidge * 24 + (wear - 0.5) * 20;
      let b = 190 + cellRidge * 20 + (wear - 0.5) * 16;

      if (onSeamBand) {
        const stitchPhase = (u * 14) % 1;
        if (stitchPhase > 0.18 && stitchPhase < 0.74) {
          // Raised pale rawhide thread dash
          const arch = Math.sin(((stitchPhase - 0.18) / 0.56) * Math.PI);
          h = 0.72 + arch * 0.24;
          r = 244 + arch * 10;
          g = 232 + arch * 10;
          b = 210 + arch * 12;
        } else {
          // Recessed needle hole
          h = 0.16;
          r = 128;
          g = 112;
          b = 98;
        }
      } else if (onSeamGroove) {
        h -= 0.14;
        r -= 18;
        g -= 18;
        b -= 16;
      }

      height[py * size + px] = Math.max(0, Math.min(1, h));
      albedo[offset] = clampByte(r);
      albedo[offset + 1] = clampByte(g);
      albedo[offset + 2] = clampByte(b);
      albedo[offset + 3] = 255;
      offset += 4;
    }
  }
  const texAlbedo = createTiledRawTexture(
    scene,
    "primal-survivor-leather-albedo-tex",
    albedo,
    size,
    2,
    2,
  );
  const texBump = createNormalMapFromHeight(
    scene,
    "primal-survivor-leather-bump-tex",
    height,
    size,
    3.2,
    2,
    2,
  );
  texBump.level = 0.85;
  return { albedo: texAlbedo, bump: texBump };
}

function createWovenClothTextures(scene: Scene): ProceduralTexturePair {
  const size = SURVIVOR_TEX_SIZE;
  const height = new Float32Array(size * size);
  const albedo = new Uint8Array(size * size * 4);
  const threads = 16;
  let offset = 0;
  for (let py = 0; py < size; py += 1) {
    const v = py / size;
    const rowIdx = Math.floor(v * threads);
    const vThread = Math.sin((v * threads - rowIdx) * Math.PI);
    for (let px = 0; px < size; px += 1) {
      const u = px / size;
      const colIdx = Math.floor(u * threads);
      const uThread = Math.sin((u * threads - colIdx) * Math.PI);
      const slub = tileableFbm(u, v, 8, 3, 521);
      const warpOver = (rowIdx + colIdx) % 2 === 0;
      const weave = warpOver ? uThread * 0.72 + vThread * 0.28 : vThread * 0.72 + uThread * 0.28;
      const h = 0.22 + weave * 0.62 + (slub - 0.5) * 0.16;
      height[py * size + px] = Math.max(0, Math.min(1, h));
      const shade = 200 + weave * 46 + (slub - 0.5) * 20;
      albedo[offset] = clampByte(shade + (warpOver ? 4 : -2));
      albedo[offset + 1] = clampByte(shade + (warpOver ? 2 : -1));
      albedo[offset + 2] = clampByte(shade - 4);
      albedo[offset + 3] = 255;
      offset += 4;
    }
  }
  const texAlbedo = createTiledRawTexture(
    scene,
    "primal-survivor-cloth-albedo-tex",
    albedo,
    size,
    3,
    3,
  );
  const texBump = createNormalMapFromHeight(
    scene,
    "primal-survivor-cloth-bump-tex",
    height,
    size,
    2.8,
    3,
    3,
  );
  texBump.level = 0.78;
  return { albedo: texAlbedo, bump: texBump };
}

function createRadialSoftShadowTexture(
  scene: Scene,
  name: string,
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
      data[offset] = 7;
      data[offset + 1] = 11;
      data[offset + 2] = 15;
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

function createEmptyParts(): ArticulatedParts {
  return {
    body: null,
    head: null,
    jaw: null,
    tail: null,
    legL: null,
    legR: null,
    frontLegL: null,
    frontLegR: null,
    frillL: null,
    frillR: null,
    wingL: null,
    wingR: null,
    headBaseRotX: 0,
    jawBaseRotX: 0,
    tailBaseRotY: 0,
    legLBaseRotX: 0,
    legRBaseRotX: 0,
    frontLegLBaseRotX: 0,
    frontLegRBaseRotX: 0,
    frillLBaseRotZ: 0,
    frillRBaseRotZ: 0,
    wingLBaseRotY: 0,
    wingRBaseRotY: 0,
    wingLBaseRotZ: 0,
    wingRBaseRotZ: 0,
  };
}

function normalizeNodeForEuler(node: TransformNode): void {
  if (node.rotationQuaternion) {
    node.rotation.copyFrom(node.rotationQuaternion.toEulerAngles());
    node.rotationQuaternion = null;
  }
}

function matchesPartSuffix(name: string, suffix: string): boolean {
  return name === suffix || name.endsWith(`_${suffix}`);
}

function findNamedAnimationGroup(
  groups: readonly AnimationGroup[],
  targetName: "Idle" | "Walk" | "Run" | "Swim" | "Attack" | "Ride",
): AnimationGroup | null {
  const needle = targetName.toLowerCase();
  const suffixUnderscore = `_${needle}`;
  const suffixDash = `-${needle}`;
  const suffixSpace = ` ${needle}`;
  const suffixDot = `.${needle}`;
  let fallbackMatch: AnimationGroup | null = null;
  for (let i = 0; i < groups.length; i += 1) {
    const ag = groups[i];
    if (!ag) continue;
    const lower = ag.name.trim().toLowerCase();
    if (
      lower === needle ||
      lower.endsWith(suffixUnderscore) ||
      lower.endsWith(suffixDash) ||
      lower.endsWith(suffixSpace) ||
      lower.endsWith(suffixDot)
    ) {
      return ag;
    }
    if (!fallbackMatch && lower.includes(needle)) {
      fallbackMatch = ag;
    }
  }
  return fallbackMatch;
}

function copyNodeTransform(target: TransformNode, source: TransformNode): void {
  target.position.copyFrom(source.position);
  if (source.rotationQuaternion) {
    target.rotationQuaternion = source.rotationQuaternion.clone();
  } else {
    target.rotationQuaternion = null;
    target.rotation.copyFrom(source.rotation);
  }
  target.scaling.copyFrom(source.scaling);
}

function findMatchingNode(root: TransformNode, suffix: string): TransformNode | null {
  const transformNodes = root.getChildTransformNodes(false);
  for (let i = 0; i < transformNodes.length; i += 1) {
    const node = transformNodes[i];
    if (node && !node.name.includes("_primitive") && matchesPartSuffix(node.name, suffix)) {
      return node;
    }
  }
  const meshes = root.getChildMeshes(false);
  for (let i = 0; i < meshes.length; i += 1) {
    const mesh = meshes[i];
    if (mesh && !mesh.name.includes("_primitive") && matchesPartSuffix(mesh.name, suffix)) {
      return mesh;
    }
  }
  return null;
}

function ensureMeshLightCap(mesh: AbstractMesh, minLights: number): void {
  const rawMat = mesh instanceof InstancedMesh ? mesh.sourceMesh.material : mesh.material;
  const mat = rawMat as TintableMaterial | null;
  if (!mat || mat.unlit === true || mat.disableLighting === true) {
    return;
  }
  if (typeof mat.maxSimultaneousLights === "number" && mat.maxSimultaneousLights < minLights) {
    const wasFrozen = mat.isFrozen;
    if (wasFrozen) {
      mat.unfreeze();
    }
    mat.maxSimultaneousLights = minLights;
    if (wasFrozen) {
      mat.freeze();
    }
  }
}

function findArticulatedParts(root: TransformNode, hasAnimGroup: boolean): ArticulatedParts {
  const parts = createEmptyParts();
  const candidates: TransformNode[] = [
    ...root.getChildTransformNodes(false),
    ...root.getChildMeshes(false),
  ];

  // When a glTF AnimationGroup targets specific nodes (e.g. rotationQuaternion tracks),
  // preserve rotationQuaternion on animated rigs and read Euler bases safely.
  const prepNode = (node: TransformNode): void => {
    if (!hasAnimGroup) {
      normalizeNodeForEuler(node);
    }
  };

  for (const node of candidates) {
    if (node.name.includes("_primitive")) {
      continue;
    }
    if (!parts.body && matchesPartSuffix(node.name, "Dino_Body")) {
      prepNode(node);
      parts.body = node;
    } else if (!parts.head && matchesPartSuffix(node.name, "Dino_Head")) {
      prepNode(node);
      parts.head = node;
      parts.headBaseRotX = node.rotation.x;
    } else if (!parts.jaw && matchesPartSuffix(node.name, "Dino_Jaw")) {
      prepNode(node);
      parts.jaw = node;
      parts.jawBaseRotX = node.rotation.x;
    } else if (!parts.tail && matchesPartSuffix(node.name, "Dino_Tail")) {
      prepNode(node);
      parts.tail = node;
      parts.tailBaseRotY = node.rotation.y;
    } else if (!parts.legL && matchesPartSuffix(node.name, "Dino_LegL")) {
      prepNode(node);
      parts.legL = node;
      parts.legLBaseRotX = node.rotation.x;
    } else if (!parts.legR && matchesPartSuffix(node.name, "Dino_LegR")) {
      prepNode(node);
      parts.legR = node;
      parts.legRBaseRotX = node.rotation.x;
    } else if (!parts.frontLegL && matchesPartSuffix(node.name, "Dino_FrontLegL")) {
      prepNode(node);
      parts.frontLegL = node;
      parts.frontLegLBaseRotX = node.rotation.x;
    } else if (!parts.frontLegR && matchesPartSuffix(node.name, "Dino_FrontLegR")) {
      prepNode(node);
      parts.frontLegR = node;
      parts.frontLegRBaseRotX = node.rotation.x;
    } else if (!parts.frillL && matchesPartSuffix(node.name, "Dino_FrillL")) {
      prepNode(node);
      parts.frillL = node;
      parts.frillLBaseRotZ = node.rotation.z;
    } else if (!parts.frillR && matchesPartSuffix(node.name, "Dino_FrillR")) {
      prepNode(node);
      parts.frillR = node;
      parts.frillRBaseRotZ = node.rotation.z;
    } else if (!parts.wingL && matchesPartSuffix(node.name, "Dino_WingL")) {
      prepNode(node);
      parts.wingL = node;
      parts.wingLBaseRotY = node.rotation.y;
      parts.wingLBaseRotZ = node.rotation.z;
    } else if (!parts.wingR && matchesPartSuffix(node.name, "Dino_WingR")) {
      prepNode(node);
      parts.wingR = node;
      parts.wingRBaseRotY = node.rotation.y;
      parts.wingRBaseRotZ = node.rotation.z;
    }
  }

  return parts;
}

function computeHasArticulatedSubparts(parts: ArticulatedParts): boolean {
  return Boolean(
    parts.head ||
    parts.jaw ||
    parts.tail ||
    parts.legL ||
    parts.legR ||
    parts.frontLegL ||
    parts.frontLegR ||
    parts.frillL ||
    parts.frillR ||
    parts.wingL ||
    parts.wingR,
  );
}

const GENERIC_AI_MATERIAL_PATTERN = /^(?:material|hunyuan|pbr(?:_?material)?)(?:[_\s.-]*\d+)?$/i;

const NON_HIDE_MATERIAL_TOKENS: readonly string[] = [
  "eye",
  "claw",
  "teeth",
  "tooth",
  "membrane",
  "horn",
  "spike",
  "beak",
  "mouth",
  "gill",
  "hoof",
  "thagomizer",
  "flame",
  "glow",
  "emissive",
  "belly",
  "crest",
  "frill",
  "plate",
  "osteoderm",
  "stripe",
  "feet",
  "foot",
  "club",
  "carapace",
  "armor",
];

const PRIMARY_HIDE_MATERIAL_TOKENS: readonly string[] = [
  "hide",
  "feathers",
  "plumage",
  "skin",
  "scales",
  "dorsal",
  "body",
];

/**
 * Identifies primary dinosaur hide/body meshes across all 11 textured PBR and
 * StandardMaterial species — including single-mesh Hunyuan3D AI dinos (`Material_0`,
 * `material_0`, or a single-mesh rig with `isSingleMeshRig = true`) — while leaving
 * eyes, claws, teeth, horns, spikes, glowing membranes, and accent markings untinted.
 */
export function isDinoHideMesh(mesh: AbstractMesh, isSingleMeshRig = false): boolean {
  const mat = mesh.material as TintableMaterial | null;
  if (!mat) {
    return false;
  }
  if (mat.disableLighting === true || mat.unlit === true) {
    return false;
  }
  const em = mat.emissiveColor;
  if (em && Math.max(em.r, em.g, em.b) > 0.35) {
    return false;
  }
  const trimmed = mat.name.trim();
  const lower = trimmed.toLowerCase();
  for (let i = 0; i < NON_HIDE_MATERIAL_TOKENS.length; i += 1) {
    const token = NON_HIDE_MATERIAL_TOKENS[i];
    if (token && lower.includes(token)) {
      return false;
    }
  }
  for (let i = 0; i < PRIMARY_HIDE_MATERIAL_TOKENS.length; i += 1) {
    const token = PRIMARY_HIDE_MATERIAL_TOKENS[i];
    if (token && lower.includes(token)) {
      return true;
    }
  }
  if (isSingleMeshRig) {
    return true;
  }
  if (
    (trimmed === "" || GENERIC_AI_MATERIAL_PATTERN.test(trimmed)) &&
    !isDinoMicroDetailMesh(mesh)
  ) {
    return true;
  }
  return false;
}

const DINO_MICRO_DETAIL_TOKENS: readonly string[] = [
  "eye",
  "teeth",
  "tooth",
  "claw",
  "mouth",
  "tongue",
  "gill",
];

function isDinoMicroDetailMesh(mesh: AbstractMesh): boolean {
  const matLower = mesh.material?.name.toLowerCase() ?? "";
  const meshLower = mesh.name.toLowerCase();
  for (let i = 0; i < DINO_MICRO_DETAIL_TOKENS.length; i += 1) {
    const token = DINO_MICRO_DETAIL_TOKENS[i];
    if (token && (matLower.includes(token) || meshLower.includes(token))) {
      return true;
    }
  }
  return false;
}

function collectDinoMicroDetailMeshes(
  meshes: readonly AbstractMesh[],
  hasArticulatedSubparts: boolean,
): AbstractMesh[] {
  if (meshes.length <= 1 && !hasArticulatedSubparts) {
    return [];
  }
  const out: AbstractMesh[] = [];
  for (let i = 0; i < meshes.length; i += 1) {
    const m = meshes[i];
    if (m && !m.isDisposed() && isDinoMicroDetailMesh(m)) {
      out.push(m);
    }
  }
  return out;
}

function selectPrimaryShadowCaster(rig: DinoRig): AbstractMesh | null {
  if (rig.species === "dodo" || DINO_SPECIES_SPECS[rig.species].aquatic) {
    return null;
  }
  if (rig.instance) {
    let bestMesh: AbstractMesh | null = null;
    let bestTier = -1;
    let bestVerts = -1;
    const meshes = rig.compiledMeshes;
    const singleMeshRig = meshes.length === 1 && !rig.hasArticulatedSubparts;
    for (let i = 0; i < meshes.length; i += 1) {
      const m = meshes[i];
      if (!m || m.isDisposed() || (!singleMeshRig && isDinoMicroDetailMesh(m))) {
        continue;
      }
      const isHide = isDinoHideMesh(m, singleMeshRig);
      const isBody = m.name.includes("Dino_Body");
      const tier = isHide && isBody ? 3 : isHide ? 2 : isBody ? 1 : 0;
      const verts = m.getTotalVertices();
      if (tier > bestTier || (tier === bestTier && verts > bestVerts)) {
        bestMesh = m;
        bestTier = tier;
        bestVerts = verts;
      }
    }
    return bestMesh;
  }
  return rig.fallbackMeshes[0] ?? null;
}

function findNearestDinoForEvent(
  snapshot: PrimalSnapshot,
  species: DinoSpeciesId | null,
  predicate?: (d: DinoSnapshot) => boolean,
): DinoSnapshot | null {
  if (snapshot.focusedDinoId) {
    for (const d of snapshot.dinos) {
      if (
        d.id === snapshot.focusedDinoId &&
        (species === null || d.species === species) &&
        (!predicate || predicate(d))
      ) {
        return d;
      }
    }
  }
  const px = snapshot.player.x;
  const pz = snapshot.player.z;
  let best: DinoSnapshot | null = null;
  let bestDist = Infinity;
  for (const d of snapshot.dinos) {
    if (species !== null && d.species !== species) {
      continue;
    }
    if (predicate && !predicate(d)) {
      continue;
    }
    const dist = Math.hypot(d.x - px, d.z - pz);
    if (dist < bestDist) {
      bestDist = dist;
      best = d;
    }
  }
  return best;
}

/**
 * Renders articulated dinosaurs (PBR color-region variants, grounded contact shadows,
 * unconscious lavender torpor motes, Bola rope snares, harvestable carcasses, Alpha Rex
 * Guardian boss aura), all 8 compiled `.glb` 1st-person tools with sculpted forearms &
 * cyan diamond Wrist Codex, upgraded mounted rider + 3rd-person survivor avatar,
 * flying projectiles (including spinning Bola), and pooled VFX bursts/rings/pillars.
 */
export class PrimalEntities3D {
  private readonly scene: Scene;
  private readonly camera: UniversalCamera;
  private readonly catalog: PrimalModelCatalog;
  private readonly onAddShadowCaster: ((mesh: AbstractMesh) => void) | undefined;
  private readonly onRemoveShadowCaster: ((mesh: AbstractMesh) => void) | undefined;
  private readonly entitiesRoot: TransformNode;
  private readonly materials: StandardMaterial[] = [];
  private readonly dinoFallbackMats = new Map<string, StandardMaterial>();
  private readonly dinoPbrVariantMats = new Map<string, Material>();
  private readonly resyncedMeshes = new Set<AbstractMesh>();

  // Shared entity materials & cached procedural micro-detail / soft contact shadow / additive VFX textures
  private readonly proceduralTextures: RawTexture[] = [];
  private readonly vfxTextures: Texture[] = [];
  private sharedCampfireFlameTex: Texture | null = null;
  private sharedSkyBeamTex: Texture | null = null;
  private ownsCampfireFlameTex = false;
  private ownsSkyBeamTex = false;
  private ownedCampfireFlameTex: Texture | null = null;
  private ownedSkyBeamTex: Texture | null = null;
  private skyBeamTex: Texture | null = null;
  private contactShadowTex!: RawTexture;
  private contactShadowMat!: StandardMaterial;
  private collarMat!: StandardMaterial;
  private sleepStarMat!: StandardMaterial;
  private bossAuraMat!: StandardMaterial;
  private damageScuffMat!: StandardMaterial;
  private stegoPlateMats!: Readonly<Record<StegoPlateMode, StandardMaterial>>;
  private saddleLeatherMat!: StandardMaterial;
  private saddleBuckleMat!: StandardMaterial;
  private skinMat!: StandardMaterial;
  private clothMat!: StandardMaterial;
  private tunicMat!: StandardMaterial;
  private hairMat!: StandardMaterial;
  private bootMat!: StandardMaterial;
  private codexCyanMat!: StandardMaterial;
  private codexCoreMat!: StandardMaterial;
  private codexBezelMat!: StandardMaterial;
  private woodMat!: StandardMaterial;
  private flintMat!: StandardMaterial;
  private steelMat!: StandardMaterial;
  private rawhideMat!: StandardMaterial;
  private tranqTipMat!: StandardMaterial;
  private venomMat!: StandardMaterial;
  private torchFlameVolumetricMat!: StandardMaterial;
  private torchEmberMat!: StandardMaterial;
  private foodMeatMat!: StandardMaterial;
  private levelPillarMat!: StandardMaterial;
  private ascensionPillarCoreMat!: StandardMaterial;
  private levelBeamRibbonMat!: StandardMaterial;
  private ascensionBeamRibbonMat!: StandardMaterial;
  private levelBeamMoteMat!: StandardMaterial;
  private ascensionBeamMoteMat!: StandardMaterial;
  private burstMats!: Readonly<Record<BurstKind, StandardMaterial>>;
  private shockwaveMats!: Readonly<Record<DinoSpeciesId, StandardMaterial>>;
  private ringEffectMats!: Readonly<Record<RingEffectKind, StandardMaterial>>;

  // Shared hidden prototype meshes for instanced dino accessories, survivor, projectiles & particles
  private readonly prototypeMeshes: Mesh[] = [];
  private contactShadowProto!: Mesh;
  private dinoContactShadowMesh!: Mesh;
  private readonly dinoContactShadowMatrices = new Float32Array(MAX_DINO_SHADOWS * 16);
  private collarProto!: Mesh;
  private damageScuffProto!: Mesh;
  private stegoPlateAccentProto!: Mesh;
  private saddleSeatProto!: Mesh;
  private saddleBolsterProto!: Mesh;
  private saddleBackProto!: Mesh;
  private saddlePommelProto!: Mesh;
  private saddleHornProto!: Mesh;
  private saddleStrapProto!: Mesh;
  private saddleBagProto!: Mesh;
  private riderTorsoProto!: Mesh;
  private survivorWaistProto!: Mesh;
  private riderHeadProto!: Mesh;
  private riderHairProto!: Mesh;
  private survivorBandanaProto!: Mesh;
  private survivorHairTailProto!: Mesh;
  private riderArmProto!: Mesh;
  private riderLegProto!: Mesh;
  private riderCodexProto!: Mesh;
  private survivorNeckProto!: Mesh;
  private survivorHipProto!: Mesh;
  private survivorBeltProto!: Mesh;
  private survivorBeltBuckleProto!: Mesh;
  private survivorPackProto!: Mesh;
  private survivorPackPouchProto!: Mesh;
  private survivorPackRollProto!: Mesh;
  private survivorStrapProto!: Mesh;
  private survivorShoulderProto!: Mesh;
  private survivorUpperArmProto!: Mesh;
  private survivorForearmProto!: Mesh;
  private survivorHandProto!: Mesh;
  private survivorThighProto!: Mesh;
  private survivorBootShaftProto!: Mesh;
  private survivorBootFootProto!: Mesh;
  private sleepStarProto!: Mesh;
  private sleepHaloProto!: Mesh;
  private bolaRopeProto!: Mesh;
  private bolaWeightProto!: Mesh;
  private shockwaveProto!: Mesh;
  private projSpearShaftProto!: Mesh;
  private projSpearTipProto!: Mesh;
  private projArrowShaftProto!: Mesh;
  private projArrowTipProto!: Mesh;
  private projVenomProto!: Mesh;
  private projStoneProto!: Mesh;
  private projBolaCordProto!: Mesh;
  private particleProto!: Mesh;

  // Dynamic maps
  private readonly dinoRigs = new Map<string, DinoRig>();
  private readonly projectileVisuals = new Map<string, ProjectileVisual>();
  private readonly activeProjectileIds = new Set<string>();
  private readonly droppedSpearVisuals = new Map<string, ProjectileVisual>();
  private readonly activeDroppedSpearIds = new Set<string>();
  private readonly nodeLastShake = new Map<string, number>();
  private lastNodesRef: readonly PrimalSnapshot["nodes"][number][] | null = null;
  private hadActiveNodeShake = false;

  // First-person viewmodel rig (parented to camera)
  private viewmodelRoot!: TransformNode;
  private leftArmPivot!: TransformNode;
  private rightArmPivot!: TransformNode;
  private rightArmVisuals!: TransformNode;
  private rightHandMeshes!: RightHandMeshes;
  private rightHandInBowDrawPose = false;
  private codexCrystalMesh!: TransformNode;
  private toolAnchors!: Readonly<Record<ToolTierId, TransformNode>>;
  private toolVisuals: readonly ToolSlotVisual[] = [];
  private readonly fallbackHandMeshes: Mesh[] = [];
  private compiledHandsInstance: ModelInstance | null = null;
  private compiledHandsLeftFlip: TransformNode | null = null;
  private compiledHandsRightFlip: TransformNode | null = null;
  private compiledRightHandGrip: TransformNode | null = null;
  private compiledRightHandBow: TransformNode | null = null;
  private compiledCodexCrystal: TransformNode | null = null;
  private compiledHandMeshes: AbstractMesh[] = [];
  private compiledHandsLoaded = false;
  private readonly drawablePartsByTool = new Map<ToolTierId, DrawablePartRef[]>();
  private torchFlameRig: TorchFlameRig | null = null;
  private torchFlameLit = true;
  private foodNodes!: Readonly<Record<FoodVariant, TransformNode>>;
  private activeFoodVariant: FoodVariant = "berries";
  private readonly crossbowBoltMeshes: AbstractMesh[] = [];
  private crossbowBoltLoaded = true;

  // Third-person on-foot survivor avatar
  private thirdPersonSurvivor!: ThirdPersonSurvivorRig;
  private thirdPersonTorchFlameMesh: Mesh | null = null;
  private activeThirdPersonTool: ToolTierId = "fists";
  private lastThirdPersonVisible = false;
  private thirdPersonStridePhase = 0;
  private prevThirdPersonX = 0;
  private prevThirdPersonZ = 0;

  // Fixed-capacity pooled impact burst particles, celebration/splash rings & plasma level-up/ascension pillar
  private readonly particles: ImpactParticle[] = [];
  private particleCursor = 0;
  private readonly vfxRings: VfxRing[] = [];
  private ringCursor = 0;
  private levelUpPillar!: Mesh;
  private readonly levelUpPillarRibbons: Mesh[] = [];
  private readonly levelUpPillarMotes: Mesh[] = [];
  private levelUpPillarAge = 0;
  private levelUpPillarLifetime = 0;
  private breathBubbleTimer = 0;
  private bubbles!: BubbleSwarm;
  private bubbleCursor = 0;
  private bubbleSequence = 0;
  private prevPlayerX = 0;
  private prevPlayerZ = 0;
  private playerVelX = 0;
  private playerVelZ = 0;

  private lastWorldRevision = -1;
  private lastElapsed = 0;
  private lastViewmodelVisible = true;
  private shaderWarmupViewmodelActive = false;
  private preWarmupViewmodelVisible = false;
  private preWarmupThirdPersonVisible = false;
  private activeTool: ToolTierId = "fists";
  private baseResourcesBuilt = false;
  private modelsUpgraded = false;
  private disposed = false;

  constructor(
    scene: Scene,
    camera: UniversalCamera,
    catalog: PrimalModelCatalog,
    options?: PrimalEntities3DOptions,
  ) {
    this.scene = scene;
    this.camera = camera;
    this.catalog = catalog;
    this.onAddShadowCaster = options?.onAddShadowCaster;
    this.onRemoveShadowCaster = options?.onRemoveShadowCaster;
    this.sharedCampfireFlameTex = options?.sharedCampfireFlameTex ?? null;
    this.sharedSkyBeamTex = options?.sharedSkyBeamTex ?? null;
    this.entitiesRoot = new TransformNode("primal-entities-root", scene);

    if (options?.deferBuild !== true) {
      this.buildBaseResources();
    }
  }

  /**
   * Injects externally owned shared VFX textures (e.g. from `PrimalWorldBuilder`) so
   * `PrimalEntities3D` avoids duplicate URL loads and never double-disposes them.
   */
  setSharedVfxTextures(campfireFlameTex: Texture | null, skyBeamTex: Texture | null): void {
    if (this.disposed) {
      return;
    }
    this.sharedCampfireFlameTex = campfireFlameTex;
    this.sharedSkyBeamTex = skyBeamTex;
    if (!this.baseResourcesBuilt) {
      return;
    }
    if (campfireFlameTex) {
      if (
        this.ownsCampfireFlameTex &&
        this.ownedCampfireFlameTex &&
        this.ownedCampfireFlameTex !== campfireFlameTex
      ) {
        const idx = this.vfxTextures.indexOf(this.ownedCampfireFlameTex);
        if (idx >= 0) {
          this.vfxTextures.splice(idx, 1);
        }
        this.ownedCampfireFlameTex.dispose();
        this.ownedCampfireFlameTex = null;
        this.ownsCampfireFlameTex = false;
      }
      if (this.torchFlameVolumetricMat.isFrozen) {
        this.torchFlameVolumetricMat.unfreeze();
      }
      this.torchFlameVolumetricMat.diffuseTexture = campfireFlameTex;
      this.torchFlameVolumetricMat.freeze();
    }
    if (skyBeamTex) {
      if (this.ownsSkyBeamTex && this.ownedSkyBeamTex && this.ownedSkyBeamTex !== skyBeamTex) {
        const idx = this.vfxTextures.indexOf(this.ownedSkyBeamTex);
        if (idx >= 0) {
          this.vfxTextures.splice(idx, 1);
        }
        this.ownedSkyBeamTex.dispose();
        this.ownedSkyBeamTex = null;
        this.ownsSkyBeamTex = false;
      }
      this.skyBeamTex = skyBeamTex;
      if (this.levelBeamRibbonMat.isFrozen) {
        this.levelBeamRibbonMat.unfreeze();
      }
      this.levelBeamRibbonMat.diffuseTexture = skyBeamTex;
      this.levelBeamRibbonMat.freeze();
      if (this.ascensionBeamRibbonMat.isFrozen) {
        this.ascensionBeamRibbonMat.unfreeze();
      }
      this.ascensionBeamRibbonMat.diffuseTexture = skyBeamTex;
      this.ascensionBeamRibbonMat.freeze();
    }
  }

  /**
   * Builds procedural survivor textures, shared entity materials, hidden prototype meshes,
   * 1P viewmodel, 3P survivor avatar, and pooled VFX rigs. Idempotent; invoked synchronously
   * in the constructor unless `{ deferBuild: true }` is passed for progressive startup.
   */
  buildBaseResources(): void {
    if (this.disposed || this.baseResourcesBuilt) {
      return;
    }
    const scene = this.scene;
    const camera = this.camera;

    // Shared soft radial-alpha dino contact shadow texture & material (disposed cleanly in dispose())
    this.contactShadowTex = createRadialSoftShadowTexture(
      scene,
      "primal-dino-contact-shadow-tex",
      0.44,
      1.85,
    );
    const contactMat = new StandardMaterial("primal-dino-contact-shadow-mat", scene);
    contactMat.disableLighting = true;
    contactMat.diffuseColor = COLOR_BLACK.clone();
    contactMat.specularColor = COLOR_BLACK.clone();
    contactMat.emissiveColor = Color3.FromHexString("#070b0f");
    contactMat.alpha = 0.92;
    contactMat.opacityTexture = this.contactShadowTex;
    contactMat.disableDepthWrite = true;
    contactMat.zOffset = -1;
    contactMat.backFaceCulling = false;
    contactMat.freeze();
    this.materials.push(contactMat);
    this.contactShadowMat = contactMat;

    // Shared materials (strict light caps & frozen emissives)
    this.collarMat = this.makeEmissiveMat("primal-tamed-collar-mat", "#40d8ff", true);
    this.sleepStarMat = this.makeTranslucentEmissiveMat("primal-sleep-star-mat", "#c892ff", 0.45);
    this.bossAuraMat = this.makeTranslucentEmissiveMat("primal-boss-aura-mat", "#e04a26", 0.26, {
      backFaceCulling: true,
      disableDepthWrite: true,
    });
    this.damageScuffMat = this.makeTranslucentEmissiveMat("primal-dino-scuff-mat", "#7d1414", 0.58);
    this.stegoPlateMats = {
      hardened: this.makeTranslucentEmissiveMat("primal-stego-plate-hardened-mat", "#e8a848", 0.42),
      heavy: this.makeTranslucentEmissiveMat("primal-stego-plate-heavy-mat", "#e04c3a", 0.46),
      sharpened: this.makeTranslucentEmissiveMat(
        "primal-stego-plate-sharpened-mat",
        "#4fe8ff",
        0.46,
      ),
    };
    // Cached 128x128 procedural albedo + normal micro-detail maps for 1P & 3P survivor surfaces
    const skinTex = createSurvivorSkinTextures(scene);
    const leatherTex = createStitchedLeatherTextures(scene);
    const clothTex = createWovenClothTextures(scene);
    this.proceduralTextures.push(
      skinTex.albedo,
      skinTex.bump,
      leatherTex.albedo,
      leatherTex.bump,
      clothTex.albedo,
      clothTex.bump,
    );

    this.saddleLeatherMat = this.makeTexturedLitMat(
      "primal-saddle-leather-mat",
      "#7a4c2d",
      leatherTex,
      COLOR_LEATHER_SPEC,
      28,
      4,
    );
    this.saddleBuckleMat = this.makeLitMat("primal-saddle-buckle-mat", "#d9a441", 4);
    this.skinMat = this.makeTexturedLitMat(
      "primal-survivor-skin-mat",
      "#d49f78",
      skinTex,
      COLOR_SKIN_SPEC,
      24,
      4,
    );
    this.clothMat = this.makeTexturedLitMat(
      "primal-survivor-cloth-mat",
      "#c2b196",
      clothTex,
      COLOR_CLOTH_SPEC,
      12,
      4,
    );
    this.tunicMat = this.makeTexturedLitMat(
      "primal-survivor-tunic-mat",
      "#68785a",
      clothTex,
      COLOR_CLOTH_SPEC,
      12,
      4,
    );
    this.hairMat = this.makeLitMat("primal-survivor-hair-mat", "#3b2c22", 4);
    this.bootMat = this.makeTexturedLitMat(
      "primal-survivor-boot-mat",
      "#593f2d",
      leatherTex,
      COLOR_LEATHER_SPEC,
      28,
      4,
    );
    this.codexCyanMat = this.makeEmissiveMat("primal-codex-cyan-mat", "#4fe8ff", true);
    this.codexCoreMat = this.makeEmissiveMat("primal-codex-core-mat", "#b5faff", true);
    this.codexBezelMat = this.makeLitMat("primal-codex-bezel-mat", "#2b3b46", 4);
    this.codexBezelMat.specularColor = COLOR_GUNMETAL_SPEC.clone();
    this.codexBezelMat.specularPower = 58;
    this.woodMat = this.makeLitMat("primal-tool-wood-mat", "#6e4b2f", 4);
    this.flintMat = this.makeLitMat("primal-tool-flint-mat", "#737d85", 4);
    this.steelMat = this.makeSteelMat("primal-tool-steel-mat", "#adb9c4");
    this.rawhideMat = this.makeTexturedLitMat(
      "primal-tool-rawhide-mat",
      "#d1b27e",
      leatherTex,
      COLOR_LEATHER_SPEC,
      26,
      4,
    );
    // All 4 scene lights stay permanently enabled (intensity=0 when off), so static 1P/3P & saddle
    // StandardMaterials stay frozen for zero per-frame isReadyForSubMesh() overhead.
    for (const staticMat of [
      this.skinMat,
      this.clothMat,
      this.tunicMat,
      this.hairMat,
      this.bootMat,
      this.rawhideMat,
      this.codexBezelMat,
      this.saddleLeatherMat,
      this.saddleBuckleMat,
      this.woodMat,
      this.flintMat,
      this.steelMat,
    ]) {
      staticMat.freeze();
    }
    this.tranqTipMat = this.makeEmissiveMat("primal-tranq-tip-mat", "#4ef064", true);
    this.venomMat = this.makeEmissiveMat("primal-venom-mat", "#8cff38", true);

    const isWebGl = canUseWebGlTexture(scene);

    // Photorealistic additive volumetric 1P/3P torch flame & rising ember materials (NullEngine-safe)
    const torchVolMat = new StandardMaterial("primal-vm-torch-flame-mat", scene);
    torchVolMat.disableLighting = true;
    torchVolMat.diffuseColor = COLOR_BLACK.clone();
    torchVolMat.specularColor = COLOR_BLACK.clone();
    torchVolMat.emissiveColor = new Color3(1.0, 0.88, 0.72);
    torchVolMat.backFaceCulling = false;
    torchVolMat.transparencyMode = Material.MATERIAL_ALPHABLEND;
    torchVolMat.alpha = 0.96;
    torchVolMat.alphaMode = Constants.ALPHA_ADD;
    torchVolMat.needDepthPrePass = false;
    torchVolMat.disableDepthWrite = true;
    if (this.sharedCampfireFlameTex) {
      torchVolMat.diffuseTexture = this.sharedCampfireFlameTex;
      this.ownsCampfireFlameTex = false;
    } else if (isWebGl) {
      const flameTex = new Texture(
        VFX_CAMPFIRE_FLAME_ASSET.url,
        scene,
        false,
        true,
        Texture.TRILINEAR_SAMPLINGMODE,
      );
      flameTex.name = "primal-vfx-torch-flame-tex";
      flameTex.wrapU = Texture.CLAMP_ADDRESSMODE;
      flameTex.wrapV = Texture.CLAMP_ADDRESSMODE;
      flameTex.level = 1.95;
      torchVolMat.diffuseTexture = flameTex;
      this.vfxTextures.push(flameTex);
      this.ownedCampfireFlameTex = flameTex;
      this.ownsCampfireFlameTex = true;
    }
    torchVolMat.freeze();
    this.materials.push(torchVolMat);
    this.torchFlameVolumetricMat = torchVolMat;

    const torchEmberMat = new StandardMaterial("primal-vm-torch-ember-mat", scene);
    torchEmberMat.disableLighting = true;
    torchEmberMat.diffuseColor = COLOR_BLACK.clone();
    torchEmberMat.specularColor = COLOR_BLACK.clone();
    torchEmberMat.emissiveColor = new Color3(1.0, 0.56, 0.14);
    torchEmberMat.transparencyMode = Material.MATERIAL_ALPHABLEND;
    torchEmberMat.alpha = 0.92;
    torchEmberMat.alphaMode = Constants.ALPHA_ADD;
    torchEmberMat.needDepthPrePass = false;
    torchEmberMat.disableDepthWrite = true;
    torchEmberMat.freeze();
    this.materials.push(torchEmberMat);
    this.torchEmberMat = torchEmberMat;

    this.foodMeatMat = this.makeLitMat("primal-food-meat-mat", "#b85c32", 4);

    // Volumetric scrolling plasma beam texture & HDR additive materials for Level-Up / Ascension pillars
    let skyBeamTex: Texture | null = this.sharedSkyBeamTex;
    if (skyBeamTex) {
      this.ownsSkyBeamTex = false;
    } else if (isWebGl) {
      skyBeamTex = new Texture(
        VFX_SKY_BEAM_ASSET.url,
        scene,
        false,
        true,
        Texture.TRILINEAR_SAMPLINGMODE,
      );
      skyBeamTex.name = "primal-vfx-sky-beam-tex";
      skyBeamTex.wrapU = Texture.CLAMP_ADDRESSMODE;
      skyBeamTex.wrapV = Texture.WRAP_ADDRESSMODE;
      skyBeamTex.vScale = SKY_BEAM_V_SCALE;
      skyBeamTex.level = 2.15;
      this.vfxTextures.push(skyBeamTex);
      this.ownedSkyBeamTex = skyBeamTex;
      this.ownsSkyBeamTex = true;
    }
    this.skyBeamTex = skyBeamTex;

    const makeAdditiveBeamMat = (
      name: string,
      emissive: Color3,
      beamTex: Texture | null,
      backFaceCulling: boolean,
    ): StandardMaterial => {
      const mat = new StandardMaterial(name, scene);
      mat.disableLighting = true;
      mat.diffuseColor = COLOR_BLACK.clone();
      mat.specularColor = COLOR_BLACK.clone();
      mat.emissiveColor = emissive;
      if (beamTex) {
        mat.diffuseTexture = beamTex;
      }
      mat.transparencyMode = Material.MATERIAL_ALPHABLEND;
      mat.alpha = 0.92;
      mat.alphaMode = Constants.ALPHA_ADD;
      mat.needDepthPrePass = false;
      mat.disableDepthWrite = true;
      mat.backFaceCulling = backFaceCulling;
      mat.freeze();
      this.materials.push(mat);
      return mat;
    };

    this.levelPillarMat = makeAdditiveBeamMat(
      "primal-level-pillar-mat",
      new Color3(2.3, 1.85, 0.92),
      null,
      true,
    );
    this.ascensionPillarCoreMat = makeAdditiveBeamMat(
      "primal-ascension-pillar-core-mat",
      new Color3(1.15, 2.35, 2.6),
      null,
      true,
    );
    this.levelBeamRibbonMat = makeAdditiveBeamMat(
      "primal-level-beam-ribbon-mat",
      new Color3(2.05, 1.55, 0.68),
      skyBeamTex,
      false,
    );
    this.ascensionBeamRibbonMat = makeAdditiveBeamMat(
      "primal-ascension-beam-ribbon-mat",
      new Color3(0.82, 2.05, 2.45),
      skyBeamTex,
      false,
    );
    this.levelBeamMoteMat = makeAdditiveBeamMat(
      "primal-level-beam-mote-mat",
      new Color3(2.4, 1.9, 0.72),
      null,
      true,
    );
    this.ascensionBeamMoteMat = makeAdditiveBeamMat(
      "primal-ascension-beam-mote-mat",
      new Color3(0.9, 2.3, 2.6),
      null,
      true,
    );

    // Frozen shared materials for pooled impact, underwater bubble & celebration particles.
    // Harvest burst chips (wood, stone, leaf, gold) use lit shaded StandardMaterials with
    // subtle emissive lift so close-range splinters read naturally instead of flat neon blobs.
    this.burstMats = {
      hit: this.makeEmissiveMat("primal-burst-hit-mat", "#ff7a45", true),
      blood: this.makeEmissiveMat("primal-burst-blood-mat", "#e03632", true),
      torpor: this.makeTranslucentEmissiveMat("primal-burst-torpor-mat", "#c678ff", 0.45),
      wood: this.makeLitBurstMat("primal-burst-wood-mat", "#c49456", 0.18),
      stone: this.makeLitBurstMat("primal-burst-stone-mat", "#9aa5b0", 0.16),
      leaf: this.makeLitBurstMat("primal-burst-leaf-mat", "#4eb44e", 0.18),
      venom: this.makeEmissiveMat("primal-burst-venom-mat", "#72ff36", true),
      water: this.makeEmissiveMat("primal-burst-water-mat", "#a6f0ff", true),
      gold: this.makeLitBurstMat("primal-burst-gold-mat", "#f0cb54", 0.2),
      cyan: this.makeEmissiveMat("primal-burst-cyan-mat", "#54eeff", true),
    };

    // 11 frozen shared materials for all species shockwave rings
    this.shockwaveMats = {
      dodo: this.makeShockwaveMat("dodo", SPECIES_ANCHORS.dodo.roarColorHex),
      dilophosaur: this.makeShockwaveMat("dilophosaur", SPECIES_ANCHORS.dilophosaur.roarColorHex),
      parasaur: this.makeShockwaveMat("parasaur", SPECIES_ANCHORS.parasaur.roarColorHex),
      trike: this.makeShockwaveMat("trike", SPECIES_ANCHORS.trike.roarColorHex),
      raptor: this.makeShockwaveMat("raptor", SPECIES_ANCHORS.raptor.roarColorHex),
      trex: this.makeShockwaveMat("trex", SPECIES_ANCHORS.trex.roarColorHex),
      pteranodon: this.makeShockwaveMat("pteranodon", SPECIES_ANCHORS.pteranodon.roarColorHex),
      stego: this.makeShockwaveMat("stego", SPECIES_ANCHORS.stego.roarColorHex),
      anky: this.makeShockwaveMat("anky", SPECIES_ANCHORS.anky.roarColorHex),
      carno: this.makeShockwaveMat("carno", SPECIES_ANCHORS.carno.roarColorHex),
      megalodon: this.makeShockwaveMat("megalodon", SPECIES_ANCHORS.megalodon.roarColorHex),
    };

    // 6 frozen shared materials for pooled celebration/splash VFX rings
    this.ringEffectMats = {
      water: this.makeTranslucentEmissiveMat("primal-ring-water-mat", "#b4f2ff", 0.62),
      tame: this.makeTranslucentEmissiveMat("primal-ring-tame-mat", "#48f59a", 0.75),
      level: this.makeTranslucentEmissiveMat("primal-ring-level-mat", "#ffe066", 0.78),
      ascension: this.makeTranslucentEmissiveMat("primal-ring-ascension-mat", "#74f2ff", 0.82),
      venom: this.makeTranslucentEmissiveMat("primal-ring-venom-mat", "#78ff38", 0.7),
      boss: this.makeTranslucentEmissiveMat("primal-ring-boss-mat", "#e85028", 0.38, {
        backFaceCulling: true,
        disableDepthWrite: true,
      }),
    };

    // Hidden prototype meshes shared via createInstance() / geometry-sharing clone()
    this.contactShadowProto = this.registerPrototype(
      CreatePlane("primal-proto-dino-shadow", { size: 2 }, scene),
      this.contactShadowMat,
    );
    // Single batched ThinInstance mesh for all visible grounded dinosaur contact shadows (1 draw call, frozen world matrix)
    const dinoShadowsMesh = CreateGround(
      "primal-dino-contact-shadows",
      { width: 2, height: 2, subdivisions: 1, updatable: false },
      scene,
    );
    dinoShadowsMesh.material = this.contactShadowMat;
    dinoShadowsMesh.isPickable = false;
    dinoShadowsMesh.doNotSyncBoundingInfo = true;
    dinoShadowsMesh.alwaysSelectAsActiveMesh = true;
    dinoShadowsMesh.parent = this.entitiesRoot;
    dinoShadowsMesh.thinInstanceCount = 0;
    dinoShadowsMesh.thinInstanceSetBuffer("matrix", this.dinoContactShadowMatrices, 16, false);
    dinoShadowsMesh.thinInstanceCount = 0;
    dinoShadowsMesh.isVisible = false;
    dinoShadowsMesh.computeWorldMatrix(true);
    dinoShadowsMesh.freezeWorldMatrix();
    this.dinoContactShadowMesh = dinoShadowsMesh;
    this.collarProto = this.registerPrototype(
      CreateTorus("primal-proto-collar", { diameter: 1, thickness: 0.06, tessellation: 12 }, scene),
      this.collarMat,
    );
    this.damageScuffProto = this.registerPrototype(
      CreateIcoSphere(
        "primal-proto-dino-scuff",
        { radius: 0.18, subdivisions: 0, flat: true },
        scene,
      ),
      this.damageScuffMat,
    );
    this.stegoPlateAccentProto = this.registerPrototype(
      CreateBox("primal-proto-stego-plate", { width: 0.36, height: 0.56, depth: 1.8 }, scene),
      this.stegoPlateMats.hardened,
    );
    // Contoured stitched-leather mounted saddle prototypes (recessed seat trough, arched cantle, pommel & saddlebags)
    this.saddleSeatProto = this.registerPrototype(
      CreateCapsule(
        "primal-proto-saddle-seat",
        { height: 0.88, radiusTop: 0.34, radiusBottom: 0.36, tessellation: 14, capSubdivisions: 4 },
        scene,
      ),
      this.saddleLeatherMat,
    );
    this.saddleBolsterProto = this.registerPrototype(
      CreateCapsule(
        "primal-proto-saddle-bolster",
        {
          height: 0.72,
          radiusTop: 0.085,
          radiusBottom: 0.095,
          tessellation: 10,
          capSubdivisions: 3,
        },
        scene,
      ),
      this.bootMat,
    );
    this.saddleBackProto = this.registerPrototype(
      CreateTorus(
        "primal-proto-saddle-back",
        { diameter: 0.68, thickness: 0.13, tessellation: 18 },
        scene,
      ),
      this.saddleLeatherMat,
    );
    this.saddlePommelProto = this.registerPrototype(
      CreateCapsule(
        "primal-proto-saddle-pommel",
        {
          height: 0.44,
          radiusTop: 0.08,
          radiusBottom: 0.095,
          tessellation: 12,
          capSubdivisions: 4,
        },
        scene,
      ),
      this.saddleLeatherMat,
    );
    this.saddleHornProto = this.registerPrototype(
      CreateCapsule(
        "primal-proto-saddle-horn",
        {
          height: 0.16,
          radiusTop: 0.048,
          radiusBottom: 0.036,
          tessellation: 10,
          capSubdivisions: 3,
        },
        scene,
      ),
      this.saddleBuckleMat,
    );
    this.saddleStrapProto = this.registerPrototype(
      CreateCapsule(
        "primal-proto-saddle-strap",
        { height: 0.58, radius: 0.044, tessellation: 8, capSubdivisions: 3 },
        scene,
      ),
      this.rawhideMat,
    );
    this.saddleBagProto = this.registerPrototype(
      CreateCapsule(
        "primal-proto-saddle-bag",
        {
          height: 0.32,
          radiusTop: 0.11,
          radiusBottom: 0.125,
          tessellation: 10,
          capSubdivisions: 3,
        },
        scene,
      ),
      this.bootMat,
    );
    // Organic contoured 3P survivor & mounted rider prototypes (tapered chest/waist, bandana, rounded field pack)
    this.riderTorsoProto = this.registerPrototype(
      CreateCapsule(
        "primal-proto-rider-torso",
        {
          height: 0.44,
          radiusTop: 0.21,
          radiusBottom: 0.155,
          tessellation: 14,
          capSubdivisions: 4,
        },
        scene,
      ),
      this.tunicMat,
    );
    this.survivorWaistProto = this.registerPrototype(
      CreateCapsule(
        "primal-proto-survivor-waist",
        {
          height: 0.26,
          radiusTop: 0.152,
          radiusBottom: 0.162,
          tessellation: 12,
          capSubdivisions: 3,
        },
        scene,
      ),
      this.tunicMat,
    );
    this.riderHeadProto = this.registerPrototype(
      CreateSphere("primal-proto-rider-head", { diameter: 0.275, segments: 12 }, scene),
      this.skinMat,
    );
    this.riderHairProto = this.registerPrototype(
      CreateSphere("primal-proto-rider-hair", { diameter: 0.295, segments: 10 }, scene),
      this.hairMat,
    );
    this.survivorBandanaProto = this.registerPrototype(
      CreateTorus(
        "primal-proto-survivor-bandana",
        { diameter: 0.268, thickness: 0.034, tessellation: 16 },
        scene,
      ),
      this.rawhideMat,
    );
    this.survivorHairTailProto = this.registerPrototype(
      CreateCapsule(
        "primal-proto-survivor-hair-tail",
        {
          height: 0.16,
          radiusTop: 0.042,
          radiusBottom: 0.022,
          tessellation: 8,
          capSubdivisions: 3,
        },
        scene,
      ),
      this.hairMat,
    );
    this.riderArmProto = this.registerPrototype(
      CreateCapsule(
        "primal-proto-rider-arm",
        {
          height: 0.46,
          radiusTop: 0.06,
          radiusBottom: 0.045,
          tessellation: 10,
          capSubdivisions: 3,
        },
        scene,
      ),
      this.clothMat,
    );
    this.riderLegProto = this.registerPrototype(
      CreateCapsule(
        "primal-proto-rider-leg",
        {
          height: 0.62,
          radiusTop: 0.075,
          radiusBottom: 0.055,
          tessellation: 10,
          capSubdivisions: 3,
        },
        scene,
      ),
      this.bootMat,
    );
    this.riderCodexProto = this.registerPrototype(
      CreateCylinder(
        "primal-proto-rider-codex",
        { height: 0.014, diameter: 0.062, tessellation: 4 },
        scene,
      ),
      this.codexCyanMat,
    );
    this.survivorNeckProto = this.registerPrototype(
      CreateCylinder(
        "primal-proto-survivor-neck",
        { height: 0.13, diameterTop: 0.118, diameterBottom: 0.136, tessellation: 10 },
        scene,
      ),
      this.skinMat,
    );
    this.survivorHipProto = this.registerPrototype(
      CreateCapsule(
        "primal-proto-survivor-hip",
        { height: 0.22, radiusTop: 0.17, radiusBottom: 0.16, tessellation: 14, capSubdivisions: 4 },
        scene,
      ),
      this.saddleLeatherMat,
    );
    this.survivorBeltProto = this.registerPrototype(
      CreateTorus(
        "primal-proto-survivor-belt",
        { diameter: 0.34, thickness: 0.042, tessellation: 16 },
        scene,
      ),
      this.saddleLeatherMat,
    );
    this.survivorBeltBuckleProto = this.registerPrototype(
      CreateBox(
        "primal-proto-survivor-buckle",
        { width: 0.088, height: 0.064, depth: 0.032 },
        scene,
      ),
      this.saddleBuckleMat,
    );
    this.survivorPackProto = this.registerPrototype(
      CreateCapsule(
        "primal-proto-survivor-pack",
        {
          height: 0.36,
          radiusTop: 0.135,
          radiusBottom: 0.15,
          tessellation: 12,
          capSubdivisions: 4,
        },
        scene,
      ),
      this.saddleLeatherMat,
    );
    this.survivorPackPouchProto = this.registerPrototype(
      CreateCapsule(
        "primal-proto-survivor-pack-pouch",
        { height: 0.18, radius: 0.055, tessellation: 10, capSubdivisions: 3 },
        scene,
      ),
      this.bootMat,
    );
    this.survivorPackRollProto = this.registerPrototype(
      CreateCapsule(
        "primal-proto-survivor-pack-roll",
        { height: 0.33, radius: 0.052, tessellation: 10, capSubdivisions: 3 },
        scene,
      ),
      this.rawhideMat,
    );
    this.survivorStrapProto = this.registerPrototype(
      CreateTorus(
        "primal-proto-survivor-strap",
        { diameter: 0.34, thickness: 0.026, tessellation: 16 },
        scene,
      ),
      this.saddleLeatherMat,
    );
    this.survivorShoulderProto = this.registerPrototype(
      CreateCapsule(
        "primal-proto-survivor-shoulder",
        {
          height: 0.19,
          radiusTop: 0.072,
          radiusBottom: 0.066,
          tessellation: 14,
          capSubdivisions: 4,
        },
        scene,
      ),
      this.tunicMat,
    );
    this.survivorUpperArmProto = this.registerPrototype(
      CreateCapsule(
        "primal-proto-survivor-upper-arm",
        {
          height: 0.28,
          radiusTop: 0.062,
          radiusBottom: 0.05,
          tessellation: 10,
          capSubdivisions: 3,
        },
        scene,
      ),
      this.clothMat,
    );
    this.survivorForearmProto = this.registerPrototype(
      CreateCapsule(
        "primal-proto-survivor-forearm",
        {
          height: 0.27,
          radiusTop: 0.05,
          radiusBottom: 0.038,
          tessellation: 10,
          capSubdivisions: 3,
        },
        scene,
      ),
      this.skinMat,
    );
    this.survivorHandProto = this.registerPrototype(
      CreateCapsule(
        "primal-proto-survivor-hand",
        { height: 0.1, radiusTop: 0.038, radiusBottom: 0.032, tessellation: 8, capSubdivisions: 3 },
        scene,
      ),
      this.skinMat,
    );
    this.survivorThighProto = this.registerPrototype(
      CreateCapsule(
        "primal-proto-survivor-thigh",
        {
          height: 0.44,
          radiusTop: 0.082,
          radiusBottom: 0.062,
          tessellation: 10,
          capSubdivisions: 3,
        },
        scene,
      ),
      this.clothMat,
    );
    this.survivorBootShaftProto = this.registerPrototype(
      CreateCapsule(
        "primal-proto-survivor-boot-shaft",
        {
          height: 0.34,
          radiusTop: 0.066,
          radiusBottom: 0.052,
          tessellation: 10,
          capSubdivisions: 3,
        },
        scene,
      ),
      this.bootMat,
    );
    this.survivorBootFootProto = this.registerPrototype(
      CreateCapsule(
        "primal-proto-survivor-boot-foot",
        {
          height: 0.23,
          radiusTop: 0.048,
          radiusBottom: 0.042,
          tessellation: 10,
          capSubdivisions: 3,
        },
        scene,
      ),
      this.bootMat,
    );
    this.sleepStarProto = this.registerPrototype(
      CreateIcoSphere(
        "primal-proto-sleep-star",
        { radius: 0.05, subdivisions: 0, flat: true },
        scene,
      ),
      this.sleepStarMat,
    );
    this.sleepHaloProto = this.registerPrototype(
      CreateTorus(
        "primal-proto-sleep-halo",
        { diameter: 0.46, thickness: 0.016, tessellation: 18 },
        scene,
      ),
      this.sleepStarMat,
    );
    this.bolaRopeProto = this.registerPrototype(
      CreateTorus(
        "primal-proto-bola-rope",
        { diameter: 1.0, thickness: 0.085, tessellation: 14 },
        scene,
      ),
      this.rawhideMat,
    );
    this.bolaWeightProto = this.registerPrototype(
      CreateIcoSphere(
        "primal-proto-bola-weight",
        { radius: 0.11, subdivisions: 0, flat: true },
        scene,
      ),
      this.flintMat,
    );
    this.shockwaveProto = this.registerPrototype(
      CreateTorus(
        "primal-proto-shockwave",
        { diameter: 2.2, thickness: 0.095, tessellation: 28 },
        scene,
      ),
      this.shockwaveMats.trex,
    );
    this.projSpearShaftProto = this.registerPrototype(
      CreateCylinder(
        "primal-proto-proj-spear-shaft",
        { height: 1.5, diameter: 0.045, tessellation: 6 },
        scene,
      ),
      this.woodMat,
    );
    this.projSpearTipProto = this.registerPrototype(
      CreateCylinder(
        "primal-proto-proj-spear-tip",
        { height: 0.26, diameterTop: 0.005, diameterBottom: 0.065, tessellation: 4 },
        scene,
      ),
      this.flintMat,
    );
    this.projArrowShaftProto = this.registerPrototype(
      CreateCylinder(
        "primal-proto-proj-arrow-shaft",
        { height: 0.72, diameter: 0.025, tessellation: 5 },
        scene,
      ),
      this.rawhideMat,
    );
    this.projArrowTipProto = this.registerPrototype(
      CreateCylinder(
        "primal-proto-proj-arrow-tip",
        { height: 0.14, diameterTop: 0.005, diameterBottom: 0.05, tessellation: 5 },
        scene,
      ),
      this.tranqTipMat,
    );
    this.projVenomProto = this.registerPrototype(
      CreateIcoSphere(
        "primal-proto-proj-venom",
        { radius: 0.2, subdivisions: 1, flat: true },
        scene,
      ),
      this.venomMat,
    );
    this.projStoneProto = this.registerPrototype(
      CreateIcoSphere(
        "primal-proto-proj-stone",
        { radius: 0.13, subdivisions: 0, flat: true },
        scene,
      ),
      this.flintMat,
    );
    this.projBolaCordProto = this.registerPrototype(
      CreateCylinder(
        "primal-proto-proj-bola-cord",
        { height: 0.72, diameter: 0.032, tessellation: 6 },
        scene,
      ),
      this.rawhideMat,
    );
    this.particleProto = this.registerPrototype(
      CreateIcoSphere(
        "primal-proto-particle",
        { radius: 0.11, subdivisions: 0, flat: true },
        scene,
      ),
      this.burstMats.hit,
    );

    // Build first-person viewmodel parented to camera
    const vm = this.buildViewmodel(camera);
    this.viewmodelRoot = vm.root;
    this.leftArmPivot = vm.leftArmPivot;
    this.rightArmPivot = vm.rightArmPivot;
    this.rightArmVisuals = vm.rightArmVisuals;
    this.rightHandMeshes = vm.rightHandMeshes;
    this.codexCrystalMesh = vm.codexCrystal;
    this.toolAnchors = vm.toolAnchors;
    this.toolVisuals = vm.toolVisuals;
    this.setActiveFoodVariant(this.activeFoodVariant);
    if (this.catalog.isLoaded("survivor-hands")) {
      this.attachCompiledHandsModel();
    }

    // Build articulated 3rd-person survivor avatar (shown when cameraView === "third-person" on foot)
    this.thirdPersonSurvivor = this.buildThirdPersonSurvivor();
    this.thirdPersonSurvivor.root.setEnabled(false);
    this.attachCompiledHandTools();
    if (this.catalog.isLoaded("survivor")) {
      this.attachCompiledThirdPersonSurvivor();
    }

    this.bubbles = this.buildBubbleSwarm();

    // Pre-allocate 48 pooled impact & celebration particles sharing 1 geometry & frozen burst materials
    for (let i = 0; i < MAX_PARTICLES; i += 1) {
      const mesh = this.particleProto.clone(`primal-particle-${String(i)}`, this.entitiesRoot);
      mesh.material = this.burstMats.hit;
      mesh.isPickable = false;
      mesh.setEnabled(false);

      this.particles.push({
        active: false,
        mesh,
        x: 0,
        y: -50,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        gravity: 11,
        age: 0,
        lifetime: 0.4,
        scale: 1,
      });
    }

    // Pre-allocate 6 pooled expanding splash / celebration rings sharing shockwaveProto geometry
    for (let i = 0; i < MAX_VFX_RINGS; i += 1) {
      const mesh = this.shockwaveProto.clone(`primal-vfx-ring-${String(i)}`, this.entitiesRoot);
      mesh.material = this.ringEffectMats.water;
      mesh.isPickable = false;
      mesh.setEnabled(false);
      this.vfxRings.push({
        active: false,
        mesh,
        age: 0,
        lifetime: 0.5,
        startScale: 0.4,
        endScale: 2.2,
        riseSpeed: 0,
        baseY: 0,
      });
    }

    // Razor-bright incandescent core + crossed scrolling volumetric plasma ribbons & rising motes
    this.levelUpPillar = CreateCylinder(
      "primal-level-up-pillar",
      { height: 15, diameterTop: 0.22, diameterBottom: 0.42, tessellation: 12 },
      scene,
    );
    this.levelUpPillar.material = this.levelPillarMat;
    this.levelUpPillar.isPickable = false;
    this.levelUpPillar.setEnabled(false);
    this.levelUpPillar.parent = this.entitiesRoot;

    const ribbonConfigs: readonly { readonly width: number; readonly rotY: number }[] = [
      { width: 2.6, rotY: 0 },
      { width: 2.6, rotY: Math.PI * 0.5 },
      { width: 1.5, rotY: Math.PI * 0.25 },
      { width: 1.5, rotY: Math.PI * 0.75 },
    ];
    for (let i = 0; i < ribbonConfigs.length; i += 1) {
      const cfg = ribbonConfigs[i];
      if (!cfg) continue;
      const ribbon = CreatePlane(
        `primal-level-up-ribbon-${String(i)}`,
        { width: cfg.width, height: 16 },
        scene,
      );
      ribbon.rotation.y = cfg.rotY;
      ribbon.material = this.levelBeamRibbonMat;
      ribbon.isPickable = false;
      ribbon.parent = this.levelUpPillar;
      this.levelUpPillarRibbons.push(ribbon);
    }

    for (let i = 0; i < PLASMA_PILLAR_MOTE_COUNT; i += 1) {
      const mote = CreateIcoSphere(
        `primal-level-up-mote-${String(i)}`,
        { radius: 0.095, subdivisions: 0, flat: true },
        scene,
      );
      mote.material = this.levelBeamMoteMat;
      mote.isPickable = false;
      mote.parent = this.levelUpPillar;
      this.levelUpPillarMotes.push(mote);
    }

    this.baseResourcesBuilt = true;
    if (this.shaderWarmupViewmodelActive) {
      this.applyShaderWarmupViewmodelVisibility(true);
    }
  }

  getDinoCount(): number {
    return this.dinoRigs.size;
  }

  getRiggedDinoCount(): number {
    let count = 0;
    for (const rig of this.dinoRigs.values()) {
      if (rig.hasSkeletalRig) {
        count += 1;
      }
    }
    return count;
  }

  getActiveProjectileCount(): number {
    return this.projectileVisuals.size;
  }

  getDroppedSpearCount(): number {
    return this.droppedSpearVisuals.size;
  }

  getActiveAnimationCount(): number {
    let count = 0;
    for (const rig of this.dinoRigs.values()) {
      if (rig.animPlaying || rig.activeAnimClip !== "none") {
        count += 1;
      }
    }
    return count;
  }

  /**
   * Resynchronizes dynamic light lists on cloned variant dinosaur hides, fallback
   * meshes, and 1P viewmodel surfaces only when a mesh's enabled light set has
   * actually changed (avoiding redundant LightDirtyFlag shader recompilations when
   * continuous scene lights modulate intensity without toggling enabled state).
   */
  resyncVariantLights(light?: Light): void {
    if (this.disposed || !this.baseResourcesBuilt || this.scene.isDisposed) {
      return;
    }
    const sceneLights = this.scene.lights;
    const syncMesh = (mesh: AbstractMesh): void => {
      if (mesh.isDisposed()) {
        return;
      }
      const mat = mesh.material as TintableMaterial | null;
      if (mat && (mat.disableLighting === true || mat.unlit === true)) {
        return;
      }
      const wasFrozen = Boolean(mesh.material?.isFrozen);
      ensureLitMaterialReady(mesh.material);
      if (light) {
        if (typeof mesh._resyncLightSource === "function") {
          mesh._resyncLightSource(light);
        }
      } else if (
        typeof mesh._resyncLightSources === "function" &&
        !hasSameEnabledLights(mesh, sceneLights)
      ) {
        mesh._resyncLightSources();
      }
      if (wasFrozen && mesh.material && !mesh.material.isFrozen) {
        mesh.material.freeze();
      }
    };

    this.resyncedMeshes.clear();
    const syncMeshWithSource = (m: AbstractMesh): void => {
      if (m instanceof InstancedMesh) {
        const src = m.sourceMesh;
        if (this.resyncedMeshes.has(src)) {
          return;
        }
        this.resyncedMeshes.add(src);
        syncMesh(src);
        return;
      }
      if (this.resyncedMeshes.has(m)) {
        return;
      }
      this.resyncedMeshes.add(m);
      syncMesh(m);
    };

    for (const rig of this.dinoRigs.values()) {
      for (let i = 0; i < rig.variantHideMeshes.length; i += 1) {
        const m = rig.variantHideMeshes[i];
        if (m) syncMeshWithSource(m);
      }
      for (let i = 0; i < rig.fallbackMeshes.length; i += 1) {
        const m = rig.fallbackMeshes[i];
        if (m) syncMeshWithSource(m);
      }
      for (let i = 0; i < rig.compiledMeshes.length; i += 1) {
        const m = rig.compiledMeshes[i];
        if (m) syncMeshWithSource(m);
      }
      for (let i = 0; i < rig.riderCompiledMeshes.length; i += 1) {
        const m = rig.riderCompiledMeshes[i];
        if (m) syncMeshWithSource(m);
      }
    }

    for (let i = 0; i < this.toolVisuals.length; i += 1) {
      const tv = this.toolVisuals[i];
      if (!tv) continue;
      for (let j = 0; j < tv.fallbacks.length; j += 1) {
        const fb = tv.fallbacks[j];
        if (fb) syncMeshWithSource(fb);
      }
      for (let j = 0; j < tv.compiledMeshes.length; j += 1) {
        const m = tv.compiledMeshes[j];
        if (m) syncMeshWithSource(m);
      }
    }

    for (let i = 0; i < this.fallbackHandMeshes.length; i += 1) {
      const m = this.fallbackHandMeshes[i];
      if (m) syncMeshWithSource(m);
    }

    for (let i = 0; i < this.compiledHandMeshes.length; i += 1) {
      const m = this.compiledHandMeshes[i];
      if (m) syncMeshWithSource(m);
    }

    for (let i = 0; i < this.thirdPersonSurvivor.fallbackBodyMeshes.length; i += 1) {
      const m = this.thirdPersonSurvivor.fallbackBodyMeshes[i];
      if (m) syncMeshWithSource(m);
    }
    for (let i = 0; i < this.thirdPersonSurvivor.toolMeshes.length; i += 1) {
      const m = this.thirdPersonSurvivor.toolMeshes[i];
      if (m) syncMeshWithSource(m);
    }
    for (let i = 0; i < this.thirdPersonSurvivor.handToolVisuals.length; i += 1) {
      const visual = this.thirdPersonSurvivor.handToolVisuals[i];
      if (!visual) continue;
      for (let j = 0; j < visual.compiledMeshes.length; j += 1) {
        const m = visual.compiledMeshes[j];
        if (m) syncMeshWithSource(m);
      }
    }
    for (let i = 0; i < this.thirdPersonSurvivor.compiledMeshes.length; i += 1) {
      const m = this.thirdPersonSurvivor.compiledMeshes[i];
      if (m) syncMeshWithSource(m);
    }
    syncMeshWithSource(this.thirdPersonSurvivor.shadowMesh);
    this.resyncedMeshes.clear();
  }

  getActiveViewmodelTool(): ToolTierId {
    return this.activeTool;
  }

  getCompiledToolCount(): number {
    let count = 0;
    for (const tv of this.toolVisuals) {
      if (tv.usingCompiled) {
        count += 1;
      }
    }
    return count;
  }

  /** Compiled tool models held by the third-person survivor. */
  getCompiledHandToolCount(): number {
    return this.baseResourcesBuilt ? this.thirdPersonSurvivor.handToolVisuals.length : 0;
  }

  getActiveBubbleCount(): number {
    return this.baseResourcesBuilt && this.bubbles.mesh.isVisible
      ? this.bubbles.mesh.thinInstanceCount
      : 0;
  }

  isViewmodelVisible(): boolean {
    return this.baseResourcesBuilt && !this.disposed && this.viewmodelRoot.isEnabled();
  }

  isThirdPersonSurvivorVisible(): boolean {
    return this.baseResourcesBuilt && !this.disposed && this.thirdPersonSurvivor.root.isEnabled();
  }

  /**
   * Temporarily exposes the 1P viewmodel and all equipped tool anchors during Stage 5
   * shader warmup behind the opaque loading overlay, then restores normal visibility.
   */
  setShaderWarmupViewmodelVisible(active: boolean): void {
    if (this.disposed) {
      return;
    }
    const prevActive = this.shaderWarmupViewmodelActive;
    this.shaderWarmupViewmodelActive = active;
    if (!this.baseResourcesBuilt || prevActive === active) {
      return;
    }
    this.applyShaderWarmupViewmodelVisibility(active);
  }

  private applyShaderWarmupViewmodelVisibility(active: boolean): void {
    if (active) {
      this.preWarmupViewmodelVisible = this.viewmodelRoot.isEnabled();
      this.viewmodelRoot.setEnabled(true);
      this.lastViewmodelVisible = true;
      for (const anchor of Object.values(this.toolAnchors)) {
        anchor.setEnabled(true);
      }
      this.foodNodes.meat.setEnabled(true);
      this.foodNodes.berries.setEnabled(true);
      this.bubbles.mesh.thinInstanceCount = 1;
      this.bubbles.mesh.isVisible = true;
      if (this.compiledHandsLoaded) {
        this.compiledRightHandGrip?.setEnabled(true);
        this.compiledRightHandBow?.setEnabled(true);
      }
      this.preWarmupThirdPersonVisible = this.thirdPersonSurvivor.root.isEnabled();
      this.thirdPersonSurvivor.root.setEnabled(true);
      this.lastThirdPersonVisible = true;
      for (let i = 0; i < this.thirdPersonSurvivor.compiledMeshes.length; i += 1) {
        const mesh = this.thirdPersonSurvivor.compiledMeshes[i];
        if (mesh && !mesh.isDisposed()) {
          mesh.alwaysSelectAsActiveMesh = true;
        }
      }
      return;
    }
    for (const [toolId, anchor] of Object.entries(this.toolAnchors) as [
      ToolTierId,
      TransformNode,
    ][]) {
      anchor.setEnabled(toolId === this.activeTool);
    }
    this.setActiveFoodVariant(this.activeFoodVariant);
    this.bubbles.mesh.thinInstanceCount = 0;
    this.bubbles.mesh.isVisible = false;
    if (this.compiledHandsLoaded) {
      this.compiledRightHandGrip?.setEnabled(!this.rightHandInBowDrawPose);
      this.compiledRightHandBow?.setEnabled(this.rightHandInBowDrawPose);
    }
    this.viewmodelRoot.setEnabled(this.preWarmupViewmodelVisible);
    this.lastViewmodelVisible = this.preWarmupViewmodelVisible;
    for (let i = 0; i < this.thirdPersonSurvivor.compiledMeshes.length; i += 1) {
      const mesh = this.thirdPersonSurvivor.compiledMeshes[i];
      if (mesh && !mesh.isDisposed()) {
        mesh.alwaysSelectAsActiveMesh = false;
      }
    }
    this.thirdPersonSurvivor.root.setEnabled(this.preWarmupThirdPersonVisible);
    this.lastThirdPersonVisible = this.preWarmupThirdPersonVisible;
  }

  /**
   * Stage 4A: Upgrades all live dinosaur rigs, 3P on-foot survivor, and any active
   * mounted riders to compiled `.glb` instances.
   */
  rebuildDinoModelsFromCatalog(): void {
    if (this.disposed || !this.baseResourcesBuilt) {
      return;
    }
    const survivorLoaded = this.catalog.isLoaded("survivor");
    for (const rig of this.dinoRigs.values()) {
      if (!rig.usingCompiled && this.catalog.isLoaded(rig.species)) {
        this.attachCompiledDinoModel(rig);
      }
      if (survivorLoaded && rig.riderRoot && !rig.riderUsingCompiled) {
        this.attachCompiledRiderModel(rig, rig.riderRoot);
      }
    }
    if (survivorLoaded && !this.thirdPersonSurvivor.usingCompiled) {
      this.attachCompiledThirdPersonSurvivor();
    }
  }

  /**
   * Stage 4B: Upgrades all compiled first-person survival tools and sculpted PBR hands.
   */
  rebuildToolModelsFromCatalog(): void {
    if (this.disposed || !this.baseResourcesBuilt) {
      return;
    }
    if (!this.compiledHandsLoaded && this.catalog.isLoaded("survivor-hands")) {
      this.attachCompiledHandsModel();
    }
    for (const tv of this.toolVisuals) {
      if (tv.usingCompiled || !this.catalog.isLoaded(tv.spec.modelId)) {
        continue;
      }
      this.attachCompiledToolModel(tv);
    }
    this.attachCompiledHandTools();
  }

  /**
   * Stage 4C: Purges unused procedural dino fallback materials and marks model upgrade complete.
   */
  finalizeModelRebuild(): void {
    if (this.disposed || !this.baseResourcesBuilt) {
      return;
    }
    this.purgeUnusedDinoFallbackMaterials();
    if (this.catalog.areModelsReady() && this.catalog.getLoadedCount() > 0) {
      this.modelsUpgraded = true;
    }
  }

  /**
   * Upgrades procedural dinosaur & all first-person tool fallbacks to compiled `.glb`
   * instances once `PrimalModelCatalog` finishes loading.
   */
  rebuildFromModels(): void {
    if (this.disposed || !this.baseResourcesBuilt) {
      return;
    }
    this.rebuildDinoModelsFromCatalog();
    this.rebuildToolModelsFromCatalog();
    this.finalizeModelRebuild();
  }

  /**
   * Incrementally upgrades only the entity/tool rigs matching a single newly loaded Tier-2 model ID.
   * Returns `true` if any live entity or viewmodel mesh was upgraded.
   */
  upgradeLoadedModel(id: PrimalModelId): boolean {
    if (this.disposed || !this.baseResourcesBuilt || !this.catalog.isLoaded(id)) {
      return false;
    }
    let upgraded = false;
    if (id === "survivor-hands") {
      if (!this.compiledHandsLoaded) {
        upgraded = this.attachCompiledHandsModel();
      }
      return upgraded;
    }
    if (id === "survivor") {
      if (!this.thirdPersonSurvivor.usingCompiled) {
        this.attachCompiledThirdPersonSurvivor();
        upgraded = true;
      }
      for (const rig of this.dinoRigs.values()) {
        if (rig.riderRoot && !rig.riderUsingCompiled) {
          this.attachCompiledRiderModel(rig, rig.riderRoot);
          upgraded = true;
        }
      }
      return upgraded;
    }
    for (const rig of this.dinoRigs.values()) {
      if (!rig.usingCompiled && rig.species === id) {
        this.attachCompiledDinoModel(rig);
        upgraded = true;
      }
    }
    let toolUpgraded = false;
    for (const tv of this.toolVisuals) {
      if (!tv.usingCompiled && tv.spec.modelId === id) {
        this.attachCompiledToolModel(tv);
        toolUpgraded = true;
        upgraded = true;
      }
    }
    if (toolUpgraded) {
      this.attachCompiledHandTools();
    }
    return upgraded;
  }

  private purgeUnusedDinoFallbackMaterials(): void {
    if (this.dinoFallbackMats.size === 0) {
      return;
    }
    for (let i = 0; i < ALL_DINO_SPECIES.length; i += 1) {
      const sp = ALL_DINO_SPECIES[i];
      if (sp && !this.catalog.isLoaded(sp)) {
        return;
      }
    }
    for (const rig of this.dinoRigs.values()) {
      if (rig.fallbackMeshes.length > 0) {
        return;
      }
    }
    for (const mat of this.dinoFallbackMats.values()) {
      mat.dispose();
    }
    this.dinoFallbackMats.clear();
  }

  /**
   * Triggers pooled directional harvest/combat/torpor/venom/water/celebration VFX for
   * simulation events drained during the current frame.
   */
  triggerEventVfx(events: readonly SimEvent[], snapshot: PrimalSnapshot): void {
    if (this.disposed || !this.baseResourcesBuilt || events.length === 0) {
      return;
    }
    const px = snapshot.player.x;
    const py = snapshot.player.y;
    const pz = snapshot.player.z;
    const fx = Math.sin(snapshot.player.yaw);
    const fz = Math.cos(snapshot.player.yaw);

    for (let i = 0; i < events.length; i += 1) {
      const ev = events[i];
      if (!ev) continue;

      switch (ev.type) {
        case "carcass-harvest": {
          const carcass = findNearestDinoForEvent(
            snapshot,
            ev.species,
            (d) => d.aiState === "dead",
          );
          const cx = carcass ? carcass.x : px + fx * 1.6;
          const cy = carcass ? carcass.y + 0.45 : py + 0.5;
          const cz = carcass ? carcass.z : pz + fz * 1.6;
          this.spawnBurst(cx, cy, cz, "blood", ev.depleted ? 8 : 5, 11);
          break;
        }
        case "dino-hit": {
          const target = findNearestDinoForEvent(snapshot, ev.species);
          const spec = DINO_SPECIES_SPECS[ev.species];
          const tx = ev.worldX ?? (target ? target.x : px + fx * 2.4);
          const ty =
            ev.worldY ??
            (target
              ? target.y + (ev.torporHit ? Math.min(0.68, spec.height * 0.4) : spec.height * 0.58)
              : py + (ev.torporHit ? 0.85 : 1.2));
          const tz = ev.worldZ ?? (target ? target.z : pz + fz * 2.4);
          this.spawnBurst(
            tx,
            ty,
            tz,
            ev.torporHit ? "torpor" : "blood",
            ev.torporHit ? 5 : 6,
            ev.torporHit ? 4 : 11,
          );
          break;
        }
        case "dino-ko": {
          const target = findNearestDinoForEvent(
            snapshot,
            ev.species,
            (d) => d.aiState === "unconscious",
          );
          const spec = DINO_SPECIES_SPECS[ev.species];
          const tx = target ? target.x : px + fx * 2.8;
          const ty = target ? target.y + Math.min(0.65, spec.height * 0.36) : py + 0.8;
          const tz = target ? target.z : pz + fz * 2.8;
          this.spawnBurst(tx, ty, tz, "torpor", 6, 3.5);
          break;
        }
        case "bola-trap": {
          const target = findNearestDinoForEvent(snapshot, ev.species, (d) => d.bolaTimer > 0);
          const tx = target ? target.x : px + fx * 3.5;
          const ty = target ? target.y + 0.35 : py + 0.4;
          const tz = target ? target.z : pz + fz * 3.5;
          this.spawnBurst(tx, ty, tz, "wood", 6, 9);
          this.spawnRing(tx, ty, tz, "level", 0.35, 1.65, 0.36, 0.3);
          break;
        }
        case "player-hurt": {
          if (ev.venom) {
            this.spawnBurst(px + fx * 0.8, py + 1.2, pz + fz * 0.8, "venom", 8, 6);
            this.spawnRing(px, py + 0.25, pz, "venom", 0.4, 2.0, 0.4, 0.5);
          }
          break;
        }
        case "footstep": {
          if (ev.surface === "water") {
            const wy = WATER_Y + 0.06;
            this.spawnRing(px, wy, pz, "water", 0.28, ev.mounted ? 2.4 : 1.35, 0.45, 0.04);
            this.spawnBurst(px, wy + 0.08, pz, "water", ev.mounted ? 5 : 3, 12);
          } else if (ev.surface === "swim") {
            this.spawnBubbles(snapshot, 2);
          }
          break;
        }
        case "water-submerge": {
          const wy = WATER_Y + 0.06;
          this.spawnRing(px, wy, pz, "water", 0.35, 2.6, 0.55, 0.05);
          if (ev.submerged) {
            this.spawnBubbles(snapshot, 9);
          }
          break;
        }
        case "spear-break": {
          this.spawnBurst(px + fx * 1.1, py + 1.25, pz + fz * 1.1, "wood", 6, 11);
          break;
        }
        case "field-journal": {
          this.spawnRing(px, py + 0.35, pz, "ascension", 0.5, 5.2, 1.05, 1.4);
          this.spawnBurst(px, py + 1.2, pz, "cyan", 8, -2.8);
          this.spawnBurst(px, py + 1.25, pz, "gold", 8, -2.4);
          break;
        }
        case "stego-plate-swap": {
          const stego = findNearestDinoForEvent(snapshot, "stego");
          const sx = stego ? stego.x : px;
          const sy = stego ? stego.y + 1.9 : py + 1.5;
          const sz = stego ? stego.z : pz;
          const burstKind: BurstKind =
            ev.mode === "sharpened" ? "cyan" : ev.mode === "heavy" ? "hit" : "gold";
          this.spawnBurst(sx, sy, sz, burstKind, 6, -1.8);
          break;
        }
        case "level-up": {
          this.levelUpPillarAge = 0;
          this.levelUpPillarLifetime = 1.65;
          this.levelUpPillar.material = this.levelPillarMat;
          for (let r = 0; r < this.levelUpPillarRibbons.length; r += 1) {
            const rib = this.levelUpPillarRibbons[r];
            if (rib) rib.material = this.levelBeamRibbonMat;
          }
          for (let m = 0; m < this.levelUpPillarMotes.length; m += 1) {
            const mote = this.levelUpPillarMotes[m];
            if (mote) mote.material = this.levelBeamMoteMat;
          }
          this.levelUpPillar.position.set(px, py + 6.8, pz);
          this.levelUpPillar.scaling.set(1, 1, 1);
          this.levelUpPillar.visibility = 0.85;
          this.levelUpPillar.setEnabled(true);
          this.spawnRing(px, py + 0.25, pz, "level", 0.5, 4.2, 0.9, 1.4);
          this.spawnBurst(px, py + 1.1, pz, "gold", 10, -2.5);
          break;
        }
        case "dino-tamed": {
          const tamed = findNearestDinoForEvent(snapshot, ev.species, (d) => d.tamed);
          // Skip celebration ring if the dino is already mounted in the same frame
          if (tamed && snapshot.player.mountedDinoId === tamed.id) {
            break;
          }
          const tx = tamed ? tamed.x : px + fx * 3.0;
          const ty = tamed ? tamed.y + 0.4 : py + 0.4;
          const tz = tamed ? tamed.z : pz + fz * 3.0;
          this.spawnRing(tx, ty, tz, "tame", 0.55, 4.2, 0.72, 1.35);
          this.spawnBurst(tx, ty + 0.8, tz, "cyan", 6, -2.2);
          this.spawnBurst(tx, ty + 0.9, tz, "gold", 6, -2.6);
          break;
        }
        case "boss-summon": {
          const bossDino = snapshot.dinos.find((d) => d.isBoss);
          const bx = bossDino ? bossDino.x : px + fx * 10;
          const by = bossDino ? bossDino.y + 0.5 : py + 0.5;
          const bz = bossDino ? bossDino.z : pz + fz * 10;
          this.spawnRing(bx, by, bz, "boss", 1.2, 9.6, 0.9, 0.8);
          this.spawnBurst(bx, by + 2.2, bz, "hit", 12, 3.5);
          break;
        }
        case "boss-defeated": {
          this.spawnRing(px, py + 0.4, pz, "level", 0.9, 9.0, 1.35, 1.8);
          this.spawnBurst(px, py + 1.6, pz, "gold", 10, -3.0);
          this.spawnBurst(px, py + 1.6, pz, "cyan", 8, -3.2);
          break;
        }
        case "ascension": {
          this.levelUpPillarAge = 0;
          this.levelUpPillarLifetime = 2.4;
          this.levelUpPillar.material = this.ascensionPillarCoreMat;
          for (let r = 0; r < this.levelUpPillarRibbons.length; r += 1) {
            const rib = this.levelUpPillarRibbons[r];
            if (rib) rib.material = this.ascensionBeamRibbonMat;
          }
          for (let m = 0; m < this.levelUpPillarMotes.length; m += 1) {
            const mote = this.levelUpPillarMotes[m];
            if (mote) mote.material = this.ascensionBeamMoteMat;
          }
          this.levelUpPillar.position.set(px, py + 7.2, pz);
          this.levelUpPillar.scaling.set(1.5, 1.3, 1.5);
          this.levelUpPillar.visibility = 0.95;
          this.levelUpPillar.setEnabled(true);
          this.spawnRing(px, py + 0.4, pz, "ascension", 0.8, 12.0, 1.6, 2.2);
          this.spawnRing(px, py + 1.4, pz, "level", 0.6, 8.5, 1.4, 2.8);
          this.spawnBurst(px, py + 1.6, pz, "cyan", 12, -3.8);
          this.spawnBurst(px, py + 1.6, pz, "gold", 10, -3.2);
          break;
        }
        default:
          break;
      }
    }
  }

  /**
   * Synchronizes all dinosaurs, first-person viewmodel, 3rd-person survivor avatar,
   * projectiles, dropped spears, and pooled VFX with the current `PrimalSnapshot`.
   */
  sync(
    snapshot: PrimalSnapshot,
    elapsedSeconds: number,
    hideViewmodel: boolean,
    aimDrawProgress = 0,
  ): void {
    if (this.disposed || !this.baseResourcesBuilt) {
      return;
    }

    const dt = Math.max(0, Math.min(0.1, elapsedSeconds - this.lastElapsed));
    this.lastElapsed = elapsedSeconds;
    if (dt > 0) {
      this.playerVelX = (snapshot.player.x - this.prevPlayerX) / dt;
      this.playerVelZ = (snapshot.player.z - this.prevPlayerZ) / dt;
    }
    this.prevPlayerX = snapshot.player.x;
    this.prevPlayerZ = snapshot.player.z;

    if (snapshot.worldRevision !== this.lastWorldRevision) {
      this.resetDynamicEntities(snapshot.worldRevision);
      this.prevThirdPersonX = snapshot.player.x;
      this.prevThirdPersonZ = snapshot.player.z;
    }

    if (
      !this.modelsUpgraded &&
      this.catalog.areModelsReady() &&
      this.catalog.getLoadedCount() > 0
    ) {
      this.rebuildFromModels();
    }

    // 1. Sync articulated dinosaurs (contact shadows, PBR variants, glTF anims, KO, bola, carcass, boss)
    this.syncDinos(snapshot, elapsedSeconds, dt);

    // 2. Sync held-tool state, then the first-person viewmodel (hidden on title, when mounted, or in 3rd-person view)
    this.syncHeldToolState(snapshot);
    this.syncViewmodel(snapshot, elapsedSeconds, hideViewmodel, aimDrawProgress);

    // 3. Sync 3rd-person on-foot survivor avatar + right-hand equipped tool
    this.syncThirdPersonSurvivor(snapshot, elapsedSeconds, dt);

    // 4. Sync flying projectiles (including spinning Bola) & retrievable stuck dropped spears
    this.syncProjectiles(snapshot.projectiles, elapsedSeconds);
    this.syncDroppedSpears(snapshot.droppedSpears);

    // 5. Emit ambient underwater breath bubbles when submerged
    if (snapshot.mode === "playing" && snapshot.player.underwater && dt > 0) {
      this.breathBubbleTimer += dt;
      if (this.breathBubbleTimer >= BREATH_BUBBLE_INTERVAL) {
        this.breathBubbleTimer = 0;
        this.spawnBubbles(snapshot, 3);
      }
    } else {
      this.breathBubbleTimer = 0;
    }
    this.stepBubbles(dt);

    // 6. Detect resource node hits for wood/stone/leaf/metal-ore sparks & step pooled VFX
    this.detectNodeImpactBursts(snapshot);
    this.stepParticles(dt);
    this.stepVfxRings(dt);
    this.stepLevelUpPillar(dt, snapshot);
  }

  private makeSteelMat(name: string, hex: string): StandardMaterial {
    const mat = new StandardMaterial(name, this.scene);
    mat.diffuseColor = Color3.FromHexString(hex);
    mat.specularColor = COLOR_STEEL_SPEC.clone();
    mat.specularPower = 48;
    mat.maxSimultaneousLights = 4;
    this.materials.push(mat);
    return mat;
  }

  private makeLitMat(name: string, hex: string, maxLights: number): StandardMaterial {
    const mat = new StandardMaterial(name, this.scene);
    mat.diffuseColor = Color3.FromHexString(hex);
    mat.specularColor = COLOR_LOW_SPEC.clone();
    mat.specularPower = 20;
    mat.maxSimultaneousLights = maxLights;
    // Keep dynamic-light materials (maxLights > 2) unfrozen so 1P hands, wraps, and survivor gear
    // catch warm campfire & torchlight naturally when dynamic point lights enable at night.
    if (maxLights <= 2) {
      mat.freeze();
    }
    this.materials.push(mat);
    return mat;
  }

  private makeTexturedLitMat(
    name: string,
    hex: string,
    textures: ProceduralTexturePair,
    specular: Color3,
    specularPower: number,
    maxLights: number,
  ): StandardMaterial {
    const mat = new StandardMaterial(name, this.scene);
    mat.diffuseColor = Color3.FromHexString(hex);
    mat.diffuseTexture = textures.albedo;
    mat.bumpTexture = textures.bump;
    mat.specularColor = specular.clone();
    mat.specularPower = specularPower;
    mat.maxSimultaneousLights = maxLights;
    if (maxLights <= 2) {
      mat.freeze();
    }
    this.materials.push(mat);
    return mat;
  }

  private makeEmissiveMat(name: string, hex: string, freeze = true): StandardMaterial {
    const mat = new StandardMaterial(name, this.scene);
    mat.disableLighting = true;
    mat.diffuseColor = COLOR_BLACK.clone();
    mat.specularColor = COLOR_BLACK.clone();
    mat.emissiveColor = Color3.FromHexString(hex);
    if (freeze) {
      mat.freeze();
    }
    this.materials.push(mat);
    return mat;
  }

  private makeLitBurstMat(name: string, hex: string, emissiveScale = 0.18): StandardMaterial {
    const mat = new StandardMaterial(name, this.scene);
    const color = Color3.FromHexString(hex);
    mat.disableLighting = false;
    mat.diffuseColor = color;
    mat.emissiveColor = color.scale(emissiveScale);
    mat.specularColor = COLOR_BLACK.clone();
    mat.maxSimultaneousLights = 2;
    mat.freeze();
    this.materials.push(mat);
    return mat;
  }

  private makeTranslucentEmissiveMat(
    name: string,
    hex: string,
    alpha: number,
    options?: { readonly backFaceCulling?: boolean; readonly disableDepthWrite?: boolean },
  ): StandardMaterial {
    const mat = new StandardMaterial(name, this.scene);
    mat.disableLighting = true;
    mat.diffuseColor = COLOR_BLACK.clone();
    mat.specularColor = COLOR_BLACK.clone();
    mat.emissiveColor = Color3.FromHexString(hex);
    mat.alpha = alpha;
    mat.backFaceCulling = options?.backFaceCulling ?? false;
    if (options?.disableDepthWrite) {
      mat.disableDepthWrite = true;
    }
    mat.freeze();
    this.materials.push(mat);
    return mat;
  }

  private makeShockwaveMat(species: DinoSpeciesId, hex: string): StandardMaterial {
    return this.makeTranslucentEmissiveMat(`primal-shockwave-mat-${species}`, hex, 0.34, {
      backFaceCulling: true,
      disableDepthWrite: true,
    });
  }

  private registerPrototype(mesh: Mesh, material: StandardMaterial): Mesh {
    mesh.material = material;
    mesh.isPickable = false;
    mesh.setEnabled(false);
    mesh.parent = this.entitiesRoot;
    this.prototypeMeshes.push(mesh);
    return mesh;
  }

  private getDinoFallbackHideMaterial(
    species: DinoSpeciesId,
    colorVariant: number,
    isBoss: boolean,
  ): StandardMaterial {
    const idx = ((colorVariant % 4) + 4) % 4;
    const key = isBoss ? `boss:${species}` : `${species}:${String(idx)}`;
    const existing = this.dinoFallbackMats.get(key);
    if (existing) {
      return existing;
    }
    const palette = DINO_COLOR_PALETTES[species];
    const hex = isBoss ? "#7d2214" : (palette[idx] ?? palette[0]);
    const mat = new StandardMaterial(`primal-dino-hide-${key}`, this.scene);
    mat.diffuseColor = Color3.FromHexString(hex);
    if (isBoss) {
      mat.emissiveColor = Color3.FromHexString("#380a02");
    }
    mat.specularColor = COLOR_DINO_FALLBACK_SPEC.clone();
    mat.specularPower = 26;
    mat.maxSimultaneousLights = 4;
    // Keep unfrozen so dynamic campfire/torch night point lights bind cleanly
    this.dinoFallbackMats.set(key, mat);
    return mat;
  }

  /**
   * Clones and tints a compiled dinosaur hide material in-place (preserving `PBRMaterial`
   * IBL/roughness/metallic shading instead of downgrading to `StandardMaterial`), cached
   * per `(species, colorVariant, baseMatName)` for zero per-frame allocations. Kept unfrozen
   * so dynamic campfire/torch point lights illuminate every wild & tamed variant cleanly!
   */
  private getClonedDinoVariantMaterial(
    baseMat: Material,
    species: DinoSpeciesId,
    colorVariant: number,
    isBoss: boolean,
    subtleSingleMesh = false,
  ): Material {
    const idx = ((colorVariant % 4) + 4) % 4;
    const key = isBoss
      ? `boss:${species}:${baseMat.name}`
      : subtleSingleMesh
        ? `s:${species}:${String(idx)}:${baseMat.name}`
        : `${species}:${String(idx)}:${baseMat.name}`;
    const existing = this.dinoPbrVariantMats.get(key);
    if (existing) {
      return existing;
    }

    const palette = DINO_COLOR_PALETTES[species];
    const hex = isBoss ? "#7d2214" : (palette[idx] ?? palette[0]);
    const cloned = baseMat.clone(`primal-dino-pbr-${key}`);
    if (!cloned) {
      return this.getDinoFallbackHideMaterial(species, colorVariant, isBoss);
    }

    cloned.unfreeze();
    const tintable = cloned as TintableMaterial;
    const targetColor = Color3.FromHexString(hex);
    if (tintable.albedoColor instanceof Color3) {
      if (tintable.albedoTexture) {
        if (isBoss) {
          tintable.albedoColor = new Color3(1.18, 0.44, 0.36);
          tintable.emissiveColor = Color3.FromHexString("#480e04");
        } else {
          const subtle = computeDinoVariantTintColor4(species, colorVariant, subtleSingleMesh);
          tintable.albedoColor = new Color3(subtle.r, subtle.g, subtle.b);
        }
      } else {
        tintable.albedoColor = targetColor;
        if (isBoss) {
          tintable.emissiveColor = Color3.FromHexString("#380a02");
        }
      }
      if ("usePhysicalLightFalloff" in tintable) {
        tintable.usePhysicalLightFalloff = false;
      }
    } else if (tintable.diffuseColor instanceof Color3) {
      if (tintable.diffuseTexture) {
        if (isBoss) {
          tintable.diffuseColor = new Color3(1.18, 0.44, 0.36);
          tintable.emissiveColor = Color3.FromHexString("#480e04");
        } else {
          const subtle = computeDinoVariantTintColor4(species, colorVariant, subtleSingleMesh);
          tintable.diffuseColor = new Color3(subtle.r, subtle.g, subtle.b);
        }
      } else {
        tintable.diffuseColor = targetColor;
        if (isBoss) {
          tintable.emissiveColor = Color3.FromHexString("#380a02");
        }
      }
    }
    if ("maxSimultaneousLights" in tintable) {
      tintable.maxSimultaneousLights = 4;
    }
    applyDinoPbrScaleSheen(cloned);
    this.dinoPbrVariantMats.set(key, cloned);
    return cloned;
  }

  private resetDynamicEntities(worldRevision: number): void {
    this.lastWorldRevision = worldRevision;
    if (!this.baseResourcesBuilt) {
      return;
    }

    for (const rig of this.dinoRigs.values()) {
      this.disposeDinoRig(rig);
    }
    this.dinoRigs.clear();
    this.dinoContactShadowMesh.thinInstanceCount = 0;
    this.dinoContactShadowMesh.isVisible = false;

    for (const proj of this.projectileVisuals.values()) {
      for (const m of proj.meshes) {
        m.dispose();
      }
      proj.root.dispose();
    }
    this.projectileVisuals.clear();

    for (const spear of this.droppedSpearVisuals.values()) {
      for (const m of spear.meshes) {
        m.dispose();
      }
      spear.root.dispose();
    }
    this.droppedSpearVisuals.clear();

    this.nodeLastShake.clear();
    this.lastNodesRef = null;
    this.hadActiveNodeShake = false;
    this.breathBubbleTimer = 0;
    this.bubbles.lifetime.fill(0);
    this.bubbles.mesh.thinInstanceCount = 0;
    this.bubbles.mesh.isVisible = false;

    for (const p of this.particles) {
      p.active = false;
      p.mesh.setEnabled(false);
    }
    for (const r of this.vfxRings) {
      r.active = false;
      r.mesh.setEnabled(false);
    }
    this.levelUpPillarAge = 0;
    this.levelUpPillarLifetime = 0;
    this.levelUpPillar.setEnabled(false);
  }

  private unregisterRigShadowCasters(rig: DinoRig): void {
    const caster = rig.shadowCasterMesh;
    if (!caster) {
      rig.isShadowCaster = false;
      return;
    }
    if (this.onRemoveShadowCaster) {
      this.onRemoveShadowCaster(caster);
    }
    rig.shadowCasterMesh = null;
    rig.isShadowCaster = false;
  }

  private registerRigShadowCasters(rig: DinoRig): void {
    this.unregisterRigShadowCasters(rig);
    if (!this.onAddShadowCaster) {
      return;
    }
    // Register ONLY the single primary silhouette mesh for nearby (<= 38m) non-dodo,
    // non-aquatic dinosaurs; tiny dodos rely on their grounded contact-shadow discs.
    const caster = selectPrimaryShadowCaster(rig);
    if (caster) {
      rig.shadowCasterMesh = caster;
      rig.isShadowCaster = true;
      this.onAddShadowCaster(caster);
    }
  }

  private stopAllDinoAnimations(rig: DinoRig): void {
    if (!rig.animPlaying && rig.activeAnimClip === "none") {
      return;
    }
    const stopAndReset = (ag: AnimationGroup | null): void => {
      if (!ag) {
        return;
      }
      const wasPlaying = ag.isPlaying;
      ag.stop();
      if (wasPlaying && typeof ag.goToFrame === "function" && Number.isFinite(ag.from)) {
        const prevBlending = ag.enableBlending;
        ag.enableBlending = false;
        ag.start(false, 1, ag.from, ag.from, false);
        ag.goToFrame(ag.from);
        ag.stop();
        ag.enableBlending = prevBlending;
      }
    };
    stopAndReset(rig.animGroup);
    if (rig.animIdle !== rig.animGroup) {
      stopAndReset(rig.animIdle);
    }
    if (rig.animWalk !== rig.animGroup && rig.animWalk !== rig.animIdle) {
      stopAndReset(rig.animWalk);
    }
    if (
      rig.animAttack !== rig.animGroup &&
      rig.animAttack !== rig.animIdle &&
      rig.animAttack !== rig.animWalk
    ) {
      stopAndReset(rig.animAttack);
    }
    rig.animPlaying = false;
    rig.activeAnimClip = "none";
  }

  /** Starts blending from whatever clip was playing into the neutral pose, so a KO never snaps. */
  private beginLimpPose(rig: DinoRig): void {
    rig.lastAttackTimer = 0;
    rig.lastRoarPulse = 0;
    const idle = rig.animIdle;
    if (!rig.hasSkeletalRig || !idle || rig.activeAnimClip === "none") {
      this.stopAllDinoAnimations(rig);
      return;
    }
    rig.animWalk?.stop();
    rig.animAttack?.stop();
    if (rig.activeAnimClip !== "idle") {
      idle.start(true, 0.02);
      rig.activeAnimClip = "idle";
    }
    idle.speedRatio = 0.02;
    rig.poseSettleTimer = DINO_POSE_SETTLE_SECONDS;
  }

  private stepLimpPose(rig: DinoRig, dt: number): void {
    if (rig.poseSettleTimer > 0) {
      rig.poseSettleTimer -= dt;
      return;
    }
    if (rig.activeAnimClip === "idle" && rig.hasSkeletalRig) {
      // Pause in place: resetting to the first frame here would be the very pop we just avoided.
      rig.animIdle?.stop();
      rig.animPlaying = false;
      rig.activeAnimClip = "none";
      return;
    }
    this.stopAllDinoAnimations(rig);
  }

  private disposeDinoRig(rig: DinoRig): void {
    this.unregisterRigShadowCasters(rig);
    this.stopAllDinoAnimations(rig);
    rig.animGroup = null;
    rig.animIdle = null;
    rig.animWalk = null;
    rig.animAttack = null;
    rig.hasSkeletalRig = false;
    for (const m of rig.variantHideMeshes) {
      if (!m.isDisposed()) {
        m.dispose(true, false);
      }
    }
    rig.variantHideMeshes = [];
    rig.compiledMeshes = [];
    rig.microDetailMeshes = [];
    rig.microDetailVisible = false;
    rig.instance?.dispose();
    for (const fb of rig.fallbackMeshes) {
      fb.dispose();
    }
    for (const star of rig.sleepStars) {
      star.dispose();
    }
    rig.sleepStars = [];
    if (rig.saddleRoot) {
      for (const m of rig.saddleRoot.getChildMeshes(false)) {
        m.dispose();
      }
      rig.saddleRoot.dispose();
      rig.saddleRoot = null;
    }
    if (rig.riderAnimRide) {
      rig.riderAnimRide.stop();
      rig.riderAnimRide = null;
    }
    if (rig.riderInstance) {
      rig.riderInstance.dispose();
      rig.riderInstance = null;
    }
    rig.riderCompiledMeshes = [];
    rig.riderUsingCompiled = false;
    if (rig.riderRoot) {
      for (const m of rig.riderRoot.getChildMeshes(false)) {
        if (!m.isDisposed()) {
          m.dispose();
        }
      }
      if (!rig.riderRoot.isDisposed()) {
        rig.riderRoot.dispose();
      }
      rig.riderRoot = null;
    }
    if (rig.bolaSnareRoot) {
      for (const m of rig.bolaSnareRoot.getChildMeshes(false)) {
        m.dispose();
      }
      rig.bolaSnareRoot.dispose();
      rig.bolaSnareRoot = null;
    }
    rig.tamedCollar?.dispose();
    rig.sleepHalo?.dispose();
    rig.bossAuraRing?.dispose();
    rig.shockwaveRing?.dispose();
    rig.plateAccentMesh?.dispose();
    rig.damageScuffMesh?.dispose();
    rig.sleepStarsRoot?.dispose();
    rig.modelAnchor.dispose();
    rig.bodyPivot.dispose();
    rig.root.dispose();
  }

  private applyDinoTintToCompiled(rig: DinoRig): void {
    if (!rig.instance) {
      return;
    }
    const childMeshes = rig.instance.root.getChildMeshes(false);
    const isSingleMeshRig = childMeshes.length === 1;

    // Enhance every lit dinosaur PBR material (scales, horns, beaks, claws) with sunlit
    // specular relief, non-plastic roughness clamping (0.48–0.68), and reptile clearCoat sheen.
    for (let i = 0; i < childMeshes.length; i += 1) {
      const mesh = childMeshes[i];
      if (!mesh) continue;
      if (mesh instanceof InstancedMesh) {
        const srcMat = mesh.sourceMesh.material;
        applyDinoPbrScaleSheen(srcMat);
        // Freeze shared GPU-instanced dino PBR materials (all 4 lights stay permanently enabled)
        if (srcMat && !srcMat.isFrozen) {
          srcMat.freeze();
        }
      } else {
        applyDinoPbrScaleSheen(mesh.material);
      }
    }

    // Normal wild/tamed color variants stay 100% GPU-instanced via Babylon's hardware
    // instanced "color" vertex buffer (zero cloned hide meshes, zero cloned materials).
    if (!rig.isBoss) {
      const tintColor = computeDinoVariantTintColor4(
        rig.species,
        rig.colorVariant,
        isSingleMeshRig,
      );
      const isNonDefaultVariant = rig.colorVariant % 4 !== 0;
      for (let i = 0; i < childMeshes.length; i += 1) {
        const mesh = childMeshes[i];
        if (!mesh || !isDinoHideMesh(mesh, isSingleMeshRig)) {
          continue;
        }
        if (mesh instanceof InstancedMesh) {
          if (ensureInstancedColorBuffer(mesh.sourceMesh)) {
            const buffers = mesh.instancedBuffers as Record<string, unknown> | undefined;
            if (buffers) {
              buffers["color"] = tintColor;
              continue;
            }
          }
          if (!isNonDefaultVariant || !mesh.material) {
            continue;
          }
          const variantMat = this.getClonedDinoVariantMaterial(
            mesh.material,
            rig.species,
            rig.colorVariant,
            false,
            isSingleMeshRig,
          );
          const cloned = mesh.sourceMesh.clone(mesh.name, mesh.parent, true);
          cloned.position.copyFrom(mesh.position);
          if (mesh.rotationQuaternion) {
            cloned.rotationQuaternion = mesh.rotationQuaternion.clone();
          } else {
            cloned.rotationQuaternion = null;
            cloned.rotation.copyFrom(mesh.rotation);
          }
          cloned.scaling.copyFrom(mesh.scaling);
          cloned.isVisible = mesh.isVisible;
          cloned.visibility = mesh.visibility;
          cloned.setEnabled(mesh.isEnabled());
          cloned.isPickable = false;
          cloned.material = variantMat;
          const directChildren = mesh.getChildren(undefined, true);
          for (let c = 0; c < directChildren.length; c += 1) {
            const child = directChildren[c];
            if (child) {
              child.parent = cloned;
            }
          }
          mesh.dispose(true, false);
          rig.variantHideMeshes.push(cloned);
        } else if (isNonDefaultVariant && mesh.material) {
          mesh.material = this.getClonedDinoVariantMaterial(
            mesh.material,
            rig.species,
            rig.colorVariant,
            false,
            isSingleMeshRig,
          );
        }
      }
      return;
    }

    // Single Alpha Rex Guardian boss: unregister any old instanced shadow casters BEFORE
    // swapping primary hide meshes to the crimson emissive boss material (zero stale casters).
    this.unregisterRigShadowCasters(rig);
    for (let i = 0; i < childMeshes.length; i += 1) {
      const mesh = childMeshes[i];
      if (!mesh || !mesh.material || !isDinoHideMesh(mesh, isSingleMeshRig)) {
        continue;
      }
      const variantMat = this.getClonedDinoVariantMaterial(
        mesh.material,
        rig.species,
        rig.colorVariant,
        true,
        isSingleMeshRig,
      );
      if (mesh instanceof InstancedMesh) {
        const cloned = mesh.sourceMesh.clone(mesh.name, mesh.parent, true);
        cloned.position.copyFrom(mesh.position);
        if (mesh.rotationQuaternion) {
          cloned.rotationQuaternion = mesh.rotationQuaternion.clone();
        } else {
          cloned.rotationQuaternion = null;
          cloned.rotation.copyFrom(mesh.rotation);
        }
        cloned.scaling.copyFrom(mesh.scaling);
        cloned.isVisible = mesh.isVisible;
        cloned.visibility = mesh.visibility;
        cloned.setEnabled(mesh.isEnabled());
        cloned.isPickable = false;
        cloned.material = variantMat;
        const directChildren = mesh.getChildren(undefined, true);
        for (let c = 0; c < directChildren.length; c += 1) {
          const child = directChildren[c];
          if (child) {
            child.parent = cloned;
          }
        }
        mesh.dispose(true, false);
        rig.variantHideMeshes.push(cloned);
      } else {
        mesh.material = variantMat;
      }
    }
  }

  private attachCompiledDinoModel(rig: DinoRig): void {
    // Keep 100% of normal wild & tamed dinos GPU-instanced (per-instance "color" buffer for
    // color-variant hides); only the single Alpha Rex boss clones primary hide for emissive glow.
    const inst = this.catalog.instantiate(rig.species, {
      namePrefix: `primal-${rig.id}`,
    });
    if (!inst) {
      return;
    }

    const wasCasting = rig.isShadowCaster;
    this.unregisterRigShadowCasters(rig);
    for (const fb of rig.fallbackMeshes) {
      fb.dispose();
    }
    rig.fallbackMeshes = [];

    inst.root.parent = rig.modelAnchor;
    inst.root.position.set(0, 0, 0);

    // Stop any auto-started glTF AnimationGroups so gameplay state drives playback deterministically
    let primaryAnim: AnimationGroup | null = null;
    for (let i = 0; i < inst.animationGroups.length; i += 1) {
      const ag = inst.animationGroups[i];
      if (!ag) continue;
      ag.stop();
      if (!primaryAnim) {
        primaryAnim = ag;
      }
    }

    const hasSkeleton = inst.skeletons.length > 0;
    const animIdle = findNamedAnimationGroup(inst.animationGroups, "Idle");
    const animWalk = findNamedAnimationGroup(inst.animationGroups, "Walk");
    const animAttack = findNamedAnimationGroup(inst.animationGroups, "Attack");
    if (animIdle) {
      animIdle.enableBlending = true;
      animIdle.blendingSpeed = 0.14;
    }
    if (animWalk) {
      animWalk.enableBlending = true;
      animWalk.blendingSpeed = 0.14;
    }
    if (animAttack) {
      animAttack.enableBlending = true;
      animAttack.blendingSpeed = 0.14;
    }

    rig.instance = inst;
    rig.animGroup = primaryAnim;
    rig.animPlaying = false;
    rig.animIdle = animIdle;
    rig.animWalk = animWalk;
    rig.animAttack = animAttack;
    rig.hasSkeletalRig =
      hasSkeleton && (animIdle !== null || animWalk !== null || animAttack !== null);
    rig.activeAnimClip = "none";
    rig.animPhaseSeeded = false;
    this.applyDinoTintToCompiled(rig);
    rig.compiledMeshes = inst.root.getChildMeshes(false);
    rig.parts = findArticulatedParts(inst.root, primaryAnim !== null);
    rig.hasArticulatedSubparts = computeHasArticulatedSubparts(rig.parts);
    rig.microDetailMeshes = collectDinoMicroDetailMeshes(
      rig.compiledMeshes,
      rig.hasArticulatedSubparts,
    );
    rig.microDetailVisible = true;
    rig.usingCompiled = true;
    if (wasCasting) {
      this.registerRigShadowCasters(rig);
    }
  }

  private buildFallbackDinoSilhouette(rig: DinoRig): void {
    const spec = DINO_SPECIES_SPECS[rig.species];
    const hideMat = this.getDinoFallbackHideMaterial(rig.species, rig.colorVariant, rig.isBoss);
    const h = spec.height;
    const r = spec.radius;

    const body = CreateBox(
      `primal-fb-${rig.id}-body`,
      { width: r * 1.05, height: h * 0.42, depth: r * 1.9 },
      this.scene,
    );
    body.position.set(0, h * 0.56, 0);
    body.material = hideMat;
    body.isPickable = false;
    body.parent = rig.modelAnchor;

    const head = CreateBox(
      `primal-fb-${rig.id}-head`,
      { width: r * 0.62, height: h * 0.28, depth: r * 0.9 },
      this.scene,
    );
    head.position.set(0, h * 0.78, r * 1.15);
    head.material = hideMat;
    head.isPickable = false;
    head.parent = rig.modelAnchor;

    const tail = CreateCylinder(
      `primal-fb-${rig.id}-tail`,
      { height: r * 1.6, diameterTop: r * 0.08, diameterBottom: r * 0.42, tessellation: 6 },
      this.scene,
    );
    tail.position.set(0, h * 0.52, -r * 1.45);
    tail.rotation.x = Math.PI * 0.5;
    tail.material = hideMat;
    tail.isPickable = false;
    tail.parent = rig.modelAnchor;

    const legL = CreateBox(
      `primal-fb-${rig.id}-legL`,
      { width: r * 0.28, height: h * 0.46, depth: r * 0.34 },
      this.scene,
    );
    legL.position.set(-r * 0.34, h * 0.23, 0);
    legL.material = hideMat;
    legL.isPickable = false;
    legL.parent = rig.modelAnchor;

    const legR = CreateBox(
      `primal-fb-${rig.id}-legR`,
      { width: r * 0.28, height: h * 0.46, depth: r * 0.34 },
      this.scene,
    );
    legR.position.set(r * 0.34, h * 0.23, 0);
    legR.material = hideMat;
    legR.isPickable = false;
    legR.parent = rig.modelAnchor;

    rig.fallbackMeshes.push(body, head, tail, legL, legR);

    let wingL: TransformNode | null = null;
    let wingR: TransformNode | null = null;
    if (rig.species === "pteranodon") {
      const wl = CreateBox(
        `primal-fb-${rig.id}-wingL`,
        { width: r * 2.2, height: 0.08, depth: r * 0.85 },
        this.scene,
      );
      wl.position.set(-r * 1.25, h * 0.62, 0.05);
      wl.material = hideMat;
      wl.isPickable = false;
      wl.parent = rig.modelAnchor;

      const wr = CreateBox(
        `primal-fb-${rig.id}-wingR`,
        { width: r * 2.2, height: 0.08, depth: r * 0.85 },
        this.scene,
      );
      wr.position.set(r * 1.25, h * 0.62, 0.05);
      wr.material = hideMat;
      wr.isPickable = false;
      wr.parent = rig.modelAnchor;

      rig.fallbackMeshes.push(wl, wr);
      wingL = wl;
      wingR = wr;
    }

    rig.parts = {
      body,
      head,
      jaw: null,
      tail,
      legL,
      legR,
      frontLegL: null,
      frontLegR: null,
      frillL: null,
      frillR: null,
      wingL,
      wingR,
      headBaseRotX: 0,
      jawBaseRotX: 0,
      tailBaseRotY: 0,
      legLBaseRotX: 0,
      legRBaseRotX: 0,
      frontLegLBaseRotX: 0,
      frontLegRBaseRotX: 0,
      frillLBaseRotZ: 0,
      frillRBaseRotZ: 0,
      wingLBaseRotY: 0,
      wingRBaseRotY: 0,
      wingLBaseRotZ: 0,
      wingRBaseRotZ: 0,
    };
    rig.hasArticulatedSubparts = true;
  }

  private ensureTamedCollar(rig: DinoRig): AbstractMesh {
    if (rig.tamedCollar) {
      return rig.tamedCollar;
    }
    const anchor = SPECIES_ANCHORS[rig.species];
    const tamedCollar = this.collarProto.createInstance(`primal-dino-collar-${rig.id}`);
    tamedCollar.position.set(0, anchor.collarY, anchor.collarZ);
    tamedCollar.rotation.x = anchor.collarRotX ?? Math.PI * 0.45;
    tamedCollar.scaling.set(anchor.collarDiameter, anchor.collarDiameter, anchor.collarDiameter);
    tamedCollar.isPickable = false;
    tamedCollar.parent = rig.bodyPivot;
    rig.tamedCollar = tamedCollar;
    return tamedCollar;
  }

  private ensureStegoPlateAccent(rig: DinoRig, mode: StegoPlateMode): Mesh {
    if (rig.plateAccentMesh) {
      return rig.plateAccentMesh;
    }
    const accent = this.stegoPlateAccentProto.clone(`primal-stego-plate-${rig.id}`, rig.bodyPivot);
    accent.position.set(0, 2.24, -0.05);
    accent.material = this.stegoPlateMats[mode];
    accent.isPickable = false;
    rig.plateAccentMesh = accent;
    return accent;
  }

  private ensureDamageScuff(rig: DinoRig): AbstractMesh {
    if (rig.damageScuffMesh) {
      return rig.damageScuffMesh;
    }
    const spec = DINO_SPECIES_SPECS[rig.species];
    const scuff = this.damageScuffProto.createInstance(`primal-dino-scuff-${rig.id}`);
    scuff.position.set(spec.radius * 0.42, spec.height * 0.56, 0.12);
    scuff.scaling.set(spec.radius * 0.55, spec.height * 0.22, spec.radius * 0.72);
    scuff.isPickable = false;
    scuff.parent = rig.bodyPivot;
    rig.damageScuffMesh = scuff;
    return scuff;
  }

  private ensureSaddleRoot(rig: DinoRig): TransformNode | null {
    if (!DINO_SPECIES_SPECS[rig.species].rideable) {
      return null;
    }
    if (rig.saddleRoot) {
      return rig.saddleRoot;
    }
    const anchor = SPECIES_ANCHORS[rig.species];
    const saddleRoot = new TransformNode(`primal-dino-saddle-${rig.id}`, this.scene);
    saddleRoot.position.set(0, anchor.saddleY, anchor.saddleZ);
    saddleRoot.scaling.set(anchor.saddleScale, anchor.saddleScale, anchor.saddleScale);
    saddleRoot.parent = rig.bodyPivot;

    // Curved stitched-leather saddle pad hugging the mount's spine
    const saddleSeat = this.saddleSeatProto.createInstance(`primal-saddle-seat-${rig.id}`);
    saddleSeat.position.set(0, -0.02, -0.02);
    saddleSeat.rotation.x = Math.PI * 0.5;
    saddleSeat.scaling.set(1.18, 1.0, 0.34);
    saddleSeat.isPickable = false;
    saddleSeat.parent = saddleRoot;

    const isAquaticMount = rig.species === "megalodon";

    // Raised curved rear cantle rim cradling the lower back
    const saddleBack = this.saddleBackProto.createInstance(`primal-saddle-back-${rig.id}`);
    saddleBack.position.set(0, 0.11, isAquaticMount ? -0.26 : -0.34);
    saddleBack.rotation.x = 0.42;
    saddleBack.scaling.set(1.06, 0.62, 0.72);
    saddleBack.isPickable = false;
    saddleBack.parent = saddleRoot;

    // Sculpted front pommel arch + rounded brass pommel horn
    const saddlePommel = this.saddlePommelProto.createInstance(`primal-saddle-pommel-${rig.id}`);
    saddlePommel.position.set(0, 0.14, 0.34);
    saddlePommel.rotation.z = Math.PI * 0.5;
    saddlePommel.isPickable = false;
    saddlePommel.parent = saddleRoot;

    const saddleHorn = this.saddleHornProto.createInstance(`primal-saddle-horn-${rig.id}`);
    saddleHorn.position.set(0, 0.23, 0.37);
    saddleHorn.rotation.x = 0.26;
    saddleHorn.isPickable = false;
    saddleHorn.parent = saddleRoot;

    for (const sx of [-1, 1] as const) {
      const side = sx < 0 ? "l" : "r";
      // Left/right thigh bolsters forming a contoured recessed seat trough
      const bolster = this.saddleBolsterProto.createInstance(
        `primal-saddle-bolster-${rig.id}-${side}`,
      );
      bolster.position.set(sx * 0.34, 0.06, -0.02);
      bolster.rotation.x = Math.PI * 0.5;
      bolster.rotation.y = sx * 0.06;
      bolster.isPickable = false;
      bolster.parent = saddleRoot;

      // Contoured rawhide girth/cinch straps curving down the flanks (tucked high on aquatic
      // torpedo hulls so straps hug the broad shoulders with zero underside chin/belly protrusion)
      const strap = this.saddleStrapProto.createInstance(`primal-saddle-strap-${rig.id}-${side}`);
      if (isAquaticMount) {
        strap.position.set(sx * 0.37, -0.08, 0.04);
        strap.rotation.z = sx * 0.26;
        strap.scaling.set(0.66, 0.42, 1.1);
      } else {
        strap.position.set(sx * 0.43, -0.2, 0.06);
        strap.rotation.z = sx * 0.18;
        strap.scaling.set(0.75, 1.0, 1.35);
      }
      strap.isPickable = false;
      strap.parent = saddleRoot;

      // Rounded stitched-leather side saddlebags + brass clasp
      const bag = this.saddleBagProto.createInstance(`primal-saddle-bag-${rig.id}-${side}`);
      if (isAquaticMount) {
        bag.position.set(sx * 0.37, -0.04, -0.18);
        bag.rotation.set(Math.PI * 0.5, 0, sx * 0.26);
        bag.scaling.set(0.62, 0.88, 0.82);
      } else {
        bag.position.set(sx * 0.43, -0.06, -0.24);
        bag.rotation.set(Math.PI * 0.5, 0, sx * 0.22);
        bag.scaling.set(0.72, 1.0, 0.92);
      }
      bag.isPickable = false;
      bag.parent = saddleRoot;

      const clasp = this.survivorBeltBuckleProto.createInstance(
        `primal-saddle-clasp-${rig.id}-${side}`,
      );
      clasp.position.set(
        sx * (isAquaticMount ? 0.42 : 0.49),
        -0.03,
        isAquaticMount ? -0.18 : -0.24,
      );
      clasp.rotation.y = sx * Math.PI * 0.5;
      clasp.scaling.set(0.85, 0.85, 0.85);
      clasp.isPickable = false;
      clasp.parent = saddleRoot;
    }

    rig.saddleRoot = saddleRoot;
    return saddleRoot;
  }

  private attachCompiledRiderModel(rig: DinoRig, riderRoot: TransformNode): boolean {
    const inst = this.catalog.instantiate("survivor", {
      namePrefix: `primal-rider-${rig.id}`,
    });
    if (!inst) {
      return false;
    }

    const animRide =
      findNamedAnimationGroup(inst.animationGroups, "Ride") ??
      findNamedAnimationGroup(inst.animationGroups, "Idle");
    const survivorNode =
      findMatchingNode(inst.root, "Survivor_Body") ??
      findMatchingNode(inst.root, "Survivor_Armature");
    if (!survivorNode && !animRide) {
      inst.dispose();
      return false;
    }

    for (const m of riderRoot.getChildMeshes(false)) {
      if (!m.isDisposed()) {
        m.dispose();
      }
    }

    for (let i = 0; i < inst.animationGroups.length; i += 1) {
      inst.animationGroups[i]?.stop();
    }
    if (animRide) {
      animRide.enableBlending = true;
      animRide.blendingSpeed = 0.16;
    }

    inst.root.parent = riderRoot;
    inst.root.position.set(0, COMPILED_RIDER_SEAT_OFFSET_Y, 0);
    inst.root.rotation.set(0, 0, 0);
    inst.root.scaling.set(1, 1, 1);

    const compiledMeshes = inst.root.getChildMeshes(false);
    for (let i = 0; i < compiledMeshes.length; i += 1) {
      const m = compiledMeshes[i];
      if (!m) continue;
      m.isPickable = false;
      ensureMeshLightCap(m, 4);
    }

    rig.riderInstance = inst;
    rig.riderCompiledMeshes = compiledMeshes;
    rig.riderAnimRide = animRide;
    rig.riderUsingCompiled = true;
    if (animRide && (rig.lastMounted || riderRoot.isEnabled())) {
      animRide.start(true, 1.0);
    }
    return true;
  }

  private ensureRiderRoot(rig: DinoRig): TransformNode | null {
    if (!DINO_SPECIES_SPECS[rig.species].rideable) {
      return null;
    }
    if (rig.riderRoot) {
      return rig.riderRoot;
    }
    const anchor = SPECIES_ANCHORS[rig.species];
    const riderRoot = new TransformNode(`primal-dino-rider-${rig.id}`, this.scene);
    riderRoot.position.set(0, anchor.saddleY + 0.08 * anchor.saddleScale, anchor.saddleZ);
    riderRoot.parent = rig.bodyPivot;
    rig.riderRoot = riderRoot;

    if (this.catalog.isLoaded("survivor") && this.attachCompiledRiderModel(rig, riderRoot)) {
      return riderRoot;
    }

    // Tapered athletic chest + waist + leather belt
    const riderTorso = this.riderTorsoProto.createInstance(`primal-rider-torso-${rig.id}`);
    riderTorso.position.set(0, 0.51, 0);
    riderTorso.scaling.set(1.06, 1.0, 0.68);
    riderTorso.isPickable = false;
    riderTorso.parent = riderRoot;

    const riderWaist = this.survivorWaistProto.createInstance(`primal-rider-waist-${rig.id}`);
    riderWaist.position.set(0, 0.3, 0);
    riderWaist.scaling.set(0.98, 1.0, 0.68);
    riderWaist.isPickable = false;
    riderWaist.parent = riderRoot;

    const riderBelt = this.survivorBeltProto.createInstance(`primal-rider-belt-${rig.id}`);
    riderBelt.position.set(0, 0.22, 0);
    riderBelt.scaling.set(1.04, 1.0, 0.74);
    riderBelt.isPickable = false;
    riderBelt.parent = riderRoot;

    // Compact field rucksack + shoulder straps on the rider's back
    const riderPack = this.survivorPackProto.createInstance(`primal-rider-pack-${rig.id}`);
    riderPack.position.set(0, 0.46, -0.17);
    riderPack.scaling.set(0.96, 0.88, 0.54);
    riderPack.isPickable = false;
    riderPack.parent = riderRoot;

    const riderPackRoll = this.survivorPackRollProto.createInstance(
      `primal-rider-pack-roll-${rig.id}`,
    );
    riderPackRoll.position.set(0, 0.63, -0.17);
    riderPackRoll.rotation.z = Math.PI * 0.5;
    riderPackRoll.scaling.set(0.88, 0.88, 0.88);
    riderPackRoll.isPickable = false;
    riderPackRoll.parent = riderRoot;

    const riderNeck = this.survivorNeckProto.createInstance(`primal-rider-neck-${rig.id}`);
    riderNeck.position.y = 0.74;
    riderNeck.isPickable = false;
    riderNeck.parent = riderRoot;

    const riderHead = this.riderHeadProto.createInstance(`primal-rider-head-${rig.id}`);
    riderHead.position.set(0, 0.88, 0.01);
    riderHead.scaling.set(0.92, 1.06, 0.98);
    riderHead.isPickable = false;
    riderHead.parent = riderRoot;

    const riderHair = this.riderHairProto.createInstance(`primal-rider-hair-${rig.id}`);
    riderHair.position.set(0, 0.93, -0.018);
    riderHair.scaling.set(0.98, 0.78, 1.06);
    riderHair.isPickable = false;
    riderHair.parent = riderRoot;

    const riderBandana = this.survivorBandanaProto.createInstance(`primal-rider-bandana-${rig.id}`);
    riderBandana.position.set(0, 0.91, 0.005);
    riderBandana.rotation.x = 0.14;
    riderBandana.scaling.set(0.98, 1.0, 1.04);
    riderBandana.isPickable = false;
    riderBandana.parent = riderRoot;

    const riderHairTail = this.survivorHairTailProto.createInstance(
      `primal-rider-hair-tail-${rig.id}`,
    );
    riderHairTail.position.set(0, 0.86, -0.14);
    riderHairTail.rotation.x = -0.68;
    riderHairTail.isPickable = false;
    riderHairTail.parent = riderRoot;

    for (const sx of [-1, 1] as const) {
      const side = sx < 0 ? "l" : "r";
      const shoulder = this.survivorShoulderProto.createInstance(
        `primal-rider-shoulder-${rig.id}-${side}`,
      );
      shoulder.position.set(sx * 0.195, 0.605, 0.025);
      shoulder.rotation.set(0.42, 0, sx * 0.18);
      shoulder.scaling.set(0.98, 1.0, 0.96);
      shoulder.isPickable = false;
      shoulder.parent = riderRoot;

      const strap = this.survivorStrapProto.createInstance(`primal-rider-strap-${rig.id}-${side}`);
      strap.position.set(sx * 0.125, 0.52, -0.02);
      strap.scaling.set(0.24, 1.05, 0.84);
      strap.isPickable = false;
      strap.parent = riderRoot;

      const arm = this.riderArmProto.createInstance(`primal-rider-arm-${rig.id}-${side}`);
      arm.position.set(sx * 0.22, 0.52, 0.16);
      arm.rotation.x = 0.85;
      arm.rotation.z = -sx * 0.12;
      arm.isPickable = false;
      arm.parent = riderRoot;

      const leg = this.riderLegProto.createInstance(`primal-rider-leg-${rig.id}-${side}`);
      leg.position.set(sx * (0.24 + anchor.saddleScale * 0.11), -0.02, 0.08);
      leg.rotation.z = sx * 0.4;
      leg.rotation.x = 0.25;
      leg.isPickable = false;
      leg.parent = riderRoot;
    }

    const riderCodex = this.riderCodexProto.createInstance(`primal-rider-codex-${rig.id}`);
    riderCodex.position.set(-0.24, 0.44, 0.32);
    riderCodex.rotation.x = Math.PI * 0.35;
    riderCodex.isPickable = false;
    riderCodex.parent = riderRoot;

    rig.riderRoot = riderRoot;
    return riderRoot;
  }

  private ensureSleepVfx(rig: DinoRig): TransformNode {
    if (rig.sleepStarsRoot) {
      return rig.sleepStarsRoot;
    }
    const anchor = SPECIES_ANCHORS[rig.species];
    const spec = DINO_SPECIES_SPECS[rig.species];
    const sleepStarsRoot = new TransformNode(`primal-dino-sleep-${rig.id}`, this.scene);
    sleepStarsRoot.position.set(0, anchor.sleepY, anchor.sleepZ);
    sleepStarsRoot.parent = rig.root;

    const sleepStars: AbstractMesh[] = [];
    for (let s = 0; s < 3; s += 1) {
      const star = this.sleepStarProto.createInstance(`primal-sleep-star-${rig.id}-${String(s)}`);
      star.isPickable = false;
      star.parent = sleepStarsRoot;
      sleepStars.push(star);
    }

    const sleepHalo = this.sleepHaloProto.createInstance(`primal-sleep-halo-${rig.id}`);
    const haloScale = Math.max(0.45, Math.min(0.95, spec.radius * 0.48));
    sleepHalo.scaling.set(haloScale, haloScale, haloScale);
    sleepHalo.isPickable = false;
    sleepHalo.parent = sleepStarsRoot;

    rig.sleepStarsRoot = sleepStarsRoot;
    rig.sleepStars = sleepStars;
    rig.sleepHalo = sleepHalo;
    return sleepStarsRoot;
  }

  private ensureBolaSnareRoot(rig: DinoRig): TransformNode | null {
    if (!BOLA_ELIGIBLE_SPECIES.has(rig.species)) {
      return null;
    }
    if (rig.bolaSnareRoot) {
      return rig.bolaSnareRoot;
    }
    const spec = DINO_SPECIES_SPECS[rig.species];
    const bolaSnareRoot = new TransformNode(`primal-dino-bola-${rig.id}`, this.scene);
    bolaSnareRoot.position.set(0, Math.max(0.22, spec.height * 0.24), 0);
    bolaSnareRoot.parent = rig.root;

    const ropeDiam = Math.max(0.75, spec.radius * 1.38);
    for (let c = 0; c < 2; c += 1) {
      const rope = this.bolaRopeProto.createInstance(`primal-bola-rope-${rig.id}-${String(c)}`);
      rope.position.y = c === 0 ? -0.06 : 0.08;
      rope.rotation.z = c === 0 ? 0.14 : -0.18;
      rope.scaling.set(ropeDiam, ropeDiam, ropeDiam);
      rope.isPickable = false;
      rope.parent = bolaSnareRoot;
    }
    for (const sx of [-1, 1] as const) {
      const weight = this.bolaWeightProto.createInstance(
        `primal-bola-weight-${rig.id}-${sx < 0 ? "l" : "r"}`,
      );
      weight.position.set(sx * ropeDiam * 0.52, -0.02, sx * 0.14);
      weight.isPickable = false;
      weight.parent = bolaSnareRoot;
    }

    rig.bolaSnareRoot = bolaSnareRoot;
    return bolaSnareRoot;
  }

  private ensureBossAuraRing(rig: DinoRig): Mesh {
    if (rig.bossAuraRing) {
      return rig.bossAuraRing;
    }
    // Subtle translucent outer perimeter ground ring framing apex predators without arcade red disc glare
    const bossAuraRing = CreateTorus(
      `primal-boss-aura-${rig.id}`,
      { diameter: 4.2, thickness: 0.055, tessellation: 32 },
      this.scene,
    );
    bossAuraRing.position.set(0, 0.04, 0);
    bossAuraRing.material = this.bossAuraMat;
    bossAuraRing.isPickable = false;
    bossAuraRing.parent = rig.root;
    rig.bossAuraRing = bossAuraRing;
    return bossAuraRing;
  }

  private ensureShockwaveRing(rig: DinoRig): Mesh {
    if (rig.shockwaveRing) {
      return rig.shockwaveRing;
    }
    const shockwaveRing = this.shockwaveProto.clone(`primal-shockwave-${rig.id}`, rig.root);
    shockwaveRing.position.set(0, 0.6, 0);
    shockwaveRing.material = this.shockwaveMats[rig.species];
    shockwaveRing.isPickable = false;
    rig.shockwaveRing = shockwaveRing;
    return shockwaveRing;
  }

  private createDinoRig(dino: DinoSnapshot, index: number): DinoRig {
    const spec = DINO_SPECIES_SPECS[dino.species];
    const root = new TransformNode(`primal-dino-${dino.id}`, this.scene);
    root.position.set(dino.x, dino.y, dino.z);
    root.rotation.y = dino.yaw;
    if (dino.isBoss) {
      root.scaling.set(BOSS_SCALE, BOSS_SCALE, BOSS_SCALE);
    }
    root.parent = this.entitiesRoot;

    const bodyPivot = new TransformNode(`primal-dino-pivot-${dino.id}`, this.scene);
    bodyPivot.parent = root;

    const modelAnchor = new TransformNode(`primal-dino-model-${dino.id}`, this.scene);
    modelAnchor.parent = bodyPivot;

    const isCarcass = dino.aiState === "dead" && dino.carcassRemaining > 0;
    const rig: DinoRig = {
      id: dino.id,
      species: dino.species,
      colorVariant: dino.colorVariant,
      phase: index * 1.37,
      root,
      bodyPivot,
      modelAnchor,
      tamedCollar: null,
      saddleRoot: null,
      riderRoot: null,
      riderInstance: null,
      riderCompiledMeshes: [],
      riderAnimRide: null,
      riderUsingCompiled: false,
      sleepStarsRoot: null,
      sleepStars: [],
      sleepHalo: null,
      bolaSnareRoot: null,
      bossAuraRing: null,
      shockwaveRing: null,
      plateAccentMesh: null,
      damageScuffMesh: null,
      instance: null,
      compiledMeshes: [],
      microDetailMeshes: [],
      microDetailVisible: true,
      animGroup: null,
      animPlaying: false,
      hasSkeletalRig: false,
      animIdle: null,
      animWalk: null,
      animAttack: null,
      activeAnimClip: "none",
      animPhaseSeeded: false,
      attackSpeedRatio: 1,
      lastAttackTimer: 0,
      lastRoarPulse: 0,
      poseSettleTimer: 0,
      variantHideMeshes: [],
      fallbackMeshes: [],
      shadowCasterMesh: null,
      isShadowCaster: false,
      culledByDistance: true,
      parts: createEmptyParts(),
      hasArticulatedSubparts: false,
      usingCompiled: false,
      isBoss: dino.isBoss,
      knockoutRoll: dino.aiState === "unconscious" || isCarcass ? 1 : 0,
      lastYaw: dino.yaw,
      turnBank: 0,
      bleedEmitTimer: 0,
      lastPlateMode: dino.plateMode,
      lastDamageTier: 0,
      lastVisible: false,
      lastCarcass: isCarcass,
      lastTamed: false,
      lastSaddled: false,
      lastMounted: false,
      lastUnconscious: false,
      lastBolaSnared: false,
      lastBossActive: false,
      lastShockwaveActive: false,
      lastHp: dino.hp,
      lastTorpor: dino.torpor,
      lastCarcassRemaining: dino.carcassRemaining,
    };

    if (dino.tamed && !isCarcass) {
      this.ensureTamedCollar(rig);
      rig.lastTamed = true;
    }
    if (dino.saddled && dino.rideable && spec.rideable && !isCarcass) {
      this.ensureSaddleRoot(rig);
      rig.lastSaddled = true;
    }
    if (dino.aiState === "unconscious") {
      this.ensureSleepVfx(rig);
      rig.lastUnconscious = true;
    }
    if (dino.bolaTimer > 0 && !isCarcass && dino.aiState !== "unconscious") {
      const bola = this.ensureBolaSnareRoot(rig);
      if (bola) {
        rig.lastBolaSnared = true;
      }
    }
    if (dino.isBoss && !isCarcass) {
      this.ensureBossAuraRing(rig);
      rig.lastBossActive = true;
    }

    if (this.catalog.isLoaded(dino.species)) {
      this.attachCompiledDinoModel(rig);
    } else {
      this.buildFallbackDinoSilhouette(rig);
    }

    root.setEnabled(rig.lastVisible);
    return rig;
  }

  private syncDinos(snapshot: PrimalSnapshot, elapsedSeconds: number, dt: number): void {
    const mountedId = snapshot.player.mountedDinoId;
    const dinos = snapshot.dinos;
    const refX = this.camera.position.x;
    const refZ = this.camera.position.z;
    let contactShadowCount = 0;

    for (let i = 0; i < dinos.length; i += 1) {
      const dino = dinos[i];
      if (!dino) continue;

      let rig = this.dinoRigs.get(dino.id);
      if (!rig) {
        rig = this.createDinoRig(dino, i);
        this.dinoRigs.set(dino.id, rig);
      }

      const spec = DINO_SPECIES_SPECS[dino.species];

      // Trigger impact burst particles on HP, Torpor, or Carcass harvest delta
      if (dino.hp < rig.lastHp - 0.5) {
        this.spawnBurst(dino.x, dino.y + spec.height * 0.55, dino.z, "blood", 5, 11);
      } else if (dino.torpor > rig.lastTorpor + 0.5) {
        this.spawnBurst(dino.x, dino.y + Math.min(0.68, spec.height * 0.4), dino.z, "torpor", 4, 4);
      } else if (
        dino.aiState === "dead" &&
        dino.carcassRemaining < rig.lastCarcassRemaining - 0.02
      ) {
        this.spawnBurst(dino.x, dino.y + spec.radius * 0.5, dino.z, "blood", 5, 11);
      }
      rig.lastHp = dino.hp;
      rig.lastTorpor = dino.torpor;
      rig.lastCarcassRemaining = dino.carcassRemaining;

      const isCarcass = dino.aiState === "dead" && dino.carcassRemaining > 0;
      const aliveOrCarcass = dino.aiState !== "dead" || isCarcass;
      const isMountedDino = mountedId === dino.id;
      const dxCam = dino.x - refX;
      const dzCam = dino.z - refZ;
      const distSq = dxCam * dxCam + dzCam * dzCam;
      // Never distance-cull tamed dinos, boss guardians, or the currently mounted dino.
      const neverCull = isMountedDino || dino.tamed || dino.isBoss;
      const baseCullDist =
        dino.species === "trex" || (dino.species === "pteranodon" && dino.flying)
          ? DINO_CULL_DIST_LARGE
          : DINO_CULL_DIST_DEFAULT;
      const cullThreshold = rig.culledByDistance
        ? baseCullDist
        : baseCullDist + DINO_CULL_HYSTERESIS;
      const nextCulledByDistance = !neverCull && distSq > cullThreshold * cullThreshold;
      rig.culledByDistance = nextCulledByDistance;
      const visible = aliveOrCarcass && !nextCulledByDistance;

      if (visible !== rig.lastVisible) {
        rig.root.setEnabled(visible);
        rig.lastVisible = visible;
        if (!visible) {
          this.stopAllDinoAnimations(rig);
        }
      }

      const shadowEligible = visible && !spec.aquatic && rig.species !== "dodo";
      const wantShadow =
        shadowEligible &&
        (isMountedDino ||
          (rig.isShadowCaster
            ? distSq <= DINO_SHADOW_REMOVE_DIST_SQ
            : distSq <= DINO_SHADOW_ADD_DIST_SQ));

      if (!visible) {
        this.stopAllDinoAnimations(rig);
        rig.lastYaw = dino.yaw;
        rig.turnBank = 0;
        if (rig.isShadowCaster) {
          this.unregisterRigShadowCasters(rig);
        }
        continue;
      }

      rig.root.position.set(dino.x, dino.y, dino.z);
      rig.root.rotation.y = dino.yaw;

      if (!dino.flying && !dino.aquatic && contactShadowCount < MAX_DINO_SHADOWS) {
        const bossScale = dino.isBoss ? BOSS_SCALE : 1;
        writeYawTrsToBuffer(
          this.dinoContactShadowMatrices,
          contactShadowCount,
          dino.x,
          dino.y + 0.04 * bossScale,
          dino.z,
          dino.yaw,
          spec.radius * 1.15 * bossScale,
          1,
          spec.radius * 1.48 * bossScale,
        );
        contactShadowCount += 1;
      }

      // Alpha Rex Obelisk Guardian scale + slim glowing crimson-amber ground ring
      const bossActive = dino.isBoss && !isCarcass;
      if (dino.isBoss !== rig.isBoss) {
        rig.isBoss = dino.isBoss;
        const s = dino.isBoss ? BOSS_SCALE : 1;
        rig.root.scaling.set(s, s, s);
        if (rig.usingCompiled && rig.instance) {
          this.applyDinoTintToCompiled(rig);
          rig.compiledMeshes = rig.instance.root.getChildMeshes(false);
          rig.parts = findArticulatedParts(rig.instance.root, rig.animGroup !== null);
          rig.hasArticulatedSubparts = computeHasArticulatedSubparts(rig.parts);
          rig.microDetailMeshes = collectDinoMicroDetailMeshes(
            rig.compiledMeshes,
            rig.hasArticulatedSubparts,
          );
        } else {
          const hideMat = this.getDinoFallbackHideMaterial(
            rig.species,
            rig.colorVariant,
            rig.isBoss,
          );
          for (const fb of rig.fallbackMeshes) {
            fb.material = hideMat;
          }
        }
        if (wantShadow) {
          this.registerRigShadowCasters(rig);
        } else if (rig.isShadowCaster) {
          this.unregisterRigShadowCasters(rig);
        }
      } else if (wantShadow !== rig.isShadowCaster) {
        if (wantShadow) {
          this.registerRigShadowCasters(rig);
        } else {
          this.unregisterRigShadowCasters(rig);
        }
      }

      // Cull sub-pixel close-up details (eyes, teeth, claws, mouths, gills) beyond 26m/30m
      if (rig.microDetailMeshes.length > 0) {
        const wantMicroDetail =
          isMountedDino ||
          (rig.microDetailVisible
            ? distSq <= DINO_MICRO_DETAIL_HIDE_DIST_SQ
            : distSq <= DINO_MICRO_DETAIL_SHOW_DIST_SQ);
        if (wantMicroDetail !== rig.microDetailVisible) {
          for (let mIdx = 0; mIdx < rig.microDetailMeshes.length; mIdx += 1) {
            const detailMesh = rig.microDetailMeshes[mIdx];
            if (detailMesh && !detailMesh.isDisposed()) {
              detailMesh.setEnabled(wantMicroDetail);
            }
          }
          rig.microDetailVisible = wantMicroDetail;
        }
      }
      if (bossActive !== rig.lastBossActive) {
        if (bossActive) {
          const ring = this.ensureBossAuraRing(rig);
          ring.setEnabled(true);
        } else if (rig.bossAuraRing) {
          rig.bossAuraRing.setEnabled(false);
        }
        rig.lastBossActive = bossActive;
      }
      if (bossActive && rig.bossAuraRing) {
        const pulse = 1.0 + Math.sin(elapsedSeconds * 3.2) * 0.04;
        rig.bossAuraRing.scaling.set(pulse, 0.28, pulse);
        rig.bossAuraRing.rotation.y = elapsedSeconds * 0.7;
        rig.bossAuraRing.visibility = 0.42 + Math.sin(elapsedSeconds * 4.2) * 0.1;
      }

      // Toggle tamed collar, leather saddle, seated rider & Bola snare lazily on state changes.
      // Hide tamedCollar whenever the dino is saddled, mounted, or dead (saddle already marks tamed status).
      const saddled = dino.saddled && dino.rideable && spec.rideable && !isCarcass;
      const isMounted = mountedId === dino.id && spec.rideable && !isCarcass;
      const showTamed =
        dino.tamed && !isCarcass && dino.aiState !== "dead" && !saddled && !isMounted;
      if (showTamed !== rig.lastTamed) {
        if (showTamed) {
          this.ensureTamedCollar(rig).setEnabled(true);
        } else if (rig.tamedCollar) {
          rig.tamedCollar.setEnabled(false);
        }
        rig.lastTamed = showTamed;
      }
      if (saddled !== rig.lastSaddled) {
        if (saddled) {
          this.ensureSaddleRoot(rig)?.setEnabled(true);
        } else if (rig.saddleRoot) {
          rig.saddleRoot.setEnabled(false);
        }
        rig.lastSaddled = saddled;
      }
      if (isMounted !== rig.lastMounted) {
        if (isMounted) {
          this.ensureRiderRoot(rig)?.setEnabled(true);
          if (rig.riderAnimRide && !rig.riderAnimRide.isPlaying) {
            rig.riderAnimRide.start(true, 1.0);
          }
        } else {
          if (rig.riderRoot) {
            rig.riderRoot.setEnabled(false);
          }
          rig.riderAnimRide?.stop();
        }
        rig.lastMounted = isMounted;
      }
      const bolaSnared =
        dino.bolaTimer > 0 &&
        BOLA_ELIGIBLE_SPECIES.has(dino.species) &&
        !isCarcass &&
        dino.aiState !== "unconscious";
      if (bolaSnared !== rig.lastBolaSnared) {
        if (bolaSnared) {
          this.ensureBolaSnareRoot(rig)?.setEnabled(true);
        } else if (rig.bolaSnareRoot) {
          rig.bolaSnareRoot.setEnabled(false);
        }
        rig.lastBolaSnared = bolaSnared;
      }
      if (bolaSnared && rig.bolaSnareRoot) {
        rig.bolaSnareRoot.rotation.y = Math.sin(elapsedSeconds * 9 + rig.phase) * 0.08;
      }

      // Progressive <50% / <25% dino damage scuffs (hidden on healthy dinos & carcasses)
      const hpRatio = dino.maxHp > 0 ? dino.hp / dino.maxHp : 1;
      const damageTier = isCarcass ? 0 : hpRatio < 0.25 ? 2 : hpRatio < 0.5 ? 1 : 0;
      if (damageTier !== rig.lastDamageTier) {
        if (damageTier > 0) {
          const scuff = this.ensureDamageScuff(rig);
          scuff.setEnabled(true);
          const mult = damageTier === 2 ? 1.45 : 1.0;
          scuff.scaling.set(
            spec.radius * 0.55 * mult,
            spec.height * 0.22 * mult,
            spec.radius * 0.72 * mult,
          );
        } else if (rig.damageScuffMesh) {
          rig.damageScuffMesh.setEnabled(false);
        }
        rig.lastDamageTier = damageTier;
      }

      // Stego plate-mode emissive dorsal shimmer (hardened / heavy / sharpened)
      if (dino.species === "stego") {
        const showPlateGlow = !isCarcass && (dino.tamed || dino.plateMode !== "hardened");
        if (showPlateGlow) {
          const accent = this.ensureStegoPlateAccent(rig, dino.plateMode);
          if (dino.plateMode !== rig.lastPlateMode) {
            accent.material = this.stegoPlateMats[dino.plateMode];
            rig.lastPlateMode = dino.plateMode;
          }
          accent.setEnabled(true);
          accent.visibility = 0.28 + Math.sin(elapsedSeconds * 3.4 + rig.phase) * 0.1;
        } else if (rig.plateAccentMesh) {
          rig.plateAccentMesh.setEnabled(false);
        }
      }

      // Carno bleed droplets over time when bleeding
      if (!isCarcass && dino.bleedTimer > 0 && dt > 0) {
        rig.bleedEmitTimer += dt;
        if (rig.bleedEmitTimer >= 0.28) {
          rig.bleedEmitTimer = 0;
          this.spawnBurst(dino.x, dino.y + spec.height * 0.5, dino.z, "blood", 2, 12);
        }
      } else {
        rig.bleedEmitTimer = 0;
      }

      const rollSign = i % 2 === 0 ? 1 : -1;

      // Harvestable Carcass slumped pose (shrinks gently as harvested)
      if (isCarcass) {
        if (!rig.lastCarcass) {
          rig.lastCarcass = true;
          rig.sleepStarsRoot?.setEnabled(false);
          rig.shockwaveRing?.setEnabled(false);
          rig.lastShockwaveActive = false;
          // A dinosaur killed on its feet topples over; one killed while KO'd already lies down.
          if (!rig.lastUnconscious) {
            this.beginLimpPose(rig);
          }
          rig.lastUnconscious = false;
        }
        this.stepLimpPose(rig, dt);
        const rem = Math.max(0.15, Math.min(1, dino.carcassRemaining));
        rig.knockoutRoll += (1 - rig.knockoutRoll) * (dt > 0 ? Math.min(1, dt * 5.5) : 1);
        const slump = rig.knockoutRoll;
        const carcassScale = 1 - slump * 0.38 * (1 - rem);
        rig.lastYaw = dino.yaw;
        rig.turnBank = 0;
        rig.bodyPivot.rotation.z = 1.48 * slump * rollSign;
        rig.bodyPivot.rotation.x = 0.08 * slump;
        rig.bodyPivot.rotation.y = 0;
        rig.bodyPivot.position.y = spec.radius * 0.3 * carcassScale * slump;
        rig.bodyPivot.scaling.set(1, 1, 1);
        rig.modelAnchor.scaling.set(carcassScale, carcassScale * (1 - 0.14 * slump), carcassScale);
        continue;
      }

      if (rig.lastCarcass) {
        rig.lastCarcass = false;
        rig.modelAnchor.scaling.set(1, 1, 1);
      }

      // Unconscious side-roll (~81-82 deg = 1.42-1.43 rad) + gentle breathing + elevated lavender sparkles
      const unconscious = dino.aiState === "unconscious";
      const targetRoll = unconscious ? 1 : 0;
      const rollStep = dt > 0 ? Math.min(1, dt * 5.5) : 1;
      rig.knockoutRoll += (targetRoll - rig.knockoutRoll) * rollStep;

      const snareStruggle = bolaSnared ? Math.sin(elapsedSeconds * 16 + rig.phase) * 0.045 : 0;
      const koRollAngle = rig.hasArticulatedSubparts ? 1.43 : 1.42;
      rig.bodyPivot.rotation.z = rig.knockoutRoll * koRollAngle * rollSign + snareStruggle;

      if (unconscious !== rig.lastUnconscious) {
        if (unconscious) {
          this.ensureSleepVfx(rig).setEnabled(true);
          this.beginLimpPose(rig);
        } else if (rig.sleepStarsRoot) {
          rig.sleepStarsRoot.setEnabled(false);
        }
        rig.lastUnconscious = unconscious;
      }

      if (unconscious) {
        this.stepLimpPose(rig, dt);
        rig.lastYaw = dino.yaw;
        rig.turnBank = 0;
        if (!rig.hasArticulatedSubparts) {
          const heavyBreath = Math.sin(elapsedSeconds * 1.45 + rig.phase);
          rig.bodyPivot.position.y = spec.radius * 0.34 * rig.knockoutRoll;
          rig.bodyPivot.rotation.x = 0.04 * rig.knockoutRoll;
          rig.bodyPivot.rotation.y = 0;
          rig.bodyPivot.scaling.set(
            1 + heavyBreath * 0.032,
            1 - heavyBreath * 0.016,
            1 + heavyBreath * 0.024,
          );
        } else {
          const sleepBreath = 1 + Math.sin(elapsedSeconds * 1.85 + rig.phase) * 0.028;
          rig.bodyPivot.position.y = spec.radius * 0.4 * rig.knockoutRoll;
          rig.bodyPivot.rotation.x = 0;
          rig.bodyPivot.scaling.set(sleepBreath, 1, sleepBreath);
        }

        const orbitRadius = Math.max(0.16, Math.min(0.32, spec.radius * 0.24));
        for (let s = 0; s < rig.sleepStars.length; s += 1) {
          const star = rig.sleepStars[s];
          if (!star) continue;
          const cycle = (elapsedSeconds * 0.52 + s * 0.333) % 1;
          const angle = elapsedSeconds * 1.65 + (s * Math.PI * 2) / 3;
          const rCur = orbitRadius * (0.76 + cycle * 0.24);
          const fade = Math.sin(cycle * Math.PI);
          star.position.set(Math.cos(angle) * rCur, cycle * 0.22, Math.sin(angle) * rCur);
          star.rotation.y = elapsedSeconds * 2.6;
          star.rotation.z = Math.PI * 0.25;
          const moteScale = 0.17 + fade * 0.1;
          star.scaling.set(moteScale, moteScale * 1.15, moteScale);
        }
        if (rig.sleepHalo) {
          const haloBase = Math.max(0.45, Math.min(0.95, spec.radius * 0.48));
          const haloPulse = haloBase * (0.94 + Math.sin(elapsedSeconds * 2.6) * 0.08);
          rig.sleepHalo.scaling.set(haloPulse, haloPulse, haloPulse);
          rig.sleepHalo.rotation.y = elapsedSeconds * 1.1;
          rig.sleepHalo.position.y = 0.04 + Math.sin(elapsedSeconds * 2.2) * 0.02;
        }
      } else if (rig.hasSkeletalRig) {
        this.animateSkeletalDino(
          rig,
          dino,
          spec.radius,
          spec.walkSpeed,
          elapsedSeconds,
          dt,
          rollSign,
          snareStruggle,
          bolaSnared,
        );
      } else if (!rig.hasArticulatedSubparts) {
        this.animateSingleMeshDino(
          rig,
          dino,
          spec.height,
          spec.radius,
          spec.walkSpeed,
          elapsedSeconds,
          dt,
          rollSign,
          snareStruggle,
          bolaSnared,
        );
      } else {
        rig.lastYaw = dino.yaw;
        rig.turnBank = 0;
        rig.bodyPivot.scaling.set(1, 1, 1);

        // Articulated idle / walk / sprint / flight / aquatic / attack animation
        const moveRatio = bolaSnared
          ? 0.2
          : Math.min(1.25, dino.speed / Math.max(1, spec.walkSpeed));

        // Drive compiled glTF AnimationGroups (Roar, FrillFlare, WingFlap, Stride, Charge) cleanly
        const animActive = this.syncDinoGltfAnimation(rig, dino, moveRatio, bolaSnared);

        const strideFreq = 4.5 + moveRatio * 4.2;
        const stridePhase = elapsedSeconds * strideFreq + rig.phase;
        const legSwing = Math.sin(stridePhase) * 0.44 * Math.min(1, moveRatio);
        const walkBob =
          dino.flying || dino.aquatic
            ? 0
            : Math.abs(Math.sin(stridePhase)) * 0.09 * Math.min(1, moveRatio);
        const breathe = Math.sin(elapsedSeconds * 2.1 + rig.phase) * 0.025;
        const attackLunge = dino.attackTimer > 0 ? Math.sin(dino.attackTimer * 12) * 0.26 : 0;

        const parts = rig.parts;

        if (dino.species === "pteranodon") {
          const flapFreq = dino.flying ? 7.2 + moveRatio * 2.6 : 2.2;
          const flapPhase = elapsedSeconds * flapFreq + rig.phase;
          const hoverBob = dino.flying ? Math.sin(flapPhase) * 0.16 : breathe;
          const barrelRoll =
            dino.roarPulse > 0.01 ? (1 - Math.min(1, dino.roarPulse)) * Math.PI * 2 : 0;
          const bankAngle = dino.flying
            ? Math.sin(elapsedSeconds * 1.4 + rig.phase) * 0.14 * Math.min(1, moveRatio)
            : 0;
          rig.bodyPivot.position.y = hoverBob + spec.radius * 0.4 * rig.knockoutRoll;
          rig.bodyPivot.rotation.x = dino.flying
            ? -0.08 + Math.min(0.22, moveRatio * 0.14)
            : attackLunge * 0.5;
          rig.bodyPivot.rotation.z =
            rig.knockoutRoll * 1.43 * rollSign + snareStruggle + bankAngle + barrelRoll;

          if (!animActive) {
            const wingAmp = dino.flying ? 0.52 : 0.08;
            const wingAngle = Math.sin(flapPhase) * wingAmp;
            if (parts.wingL && !parts.wingL.rotationQuaternion) {
              parts.wingL.rotation.z = parts.wingLBaseRotZ + wingAngle;
            }
            if (parts.wingR && !parts.wingR.rotationQuaternion) {
              parts.wingR.rotation.z = parts.wingRBaseRotZ - wingAngle;
            }
          }
        } else if (dino.species === "megalodon") {
          // Smooth aquatic caudal undulation + aggressive jaw snap
          const swimFreq = 3.6 + moveRatio * 3.8;
          const swimPhase = elapsedSeconds * swimFreq + rig.phase;
          rig.bodyPivot.position.y =
            Math.sin(elapsedSeconds * 1.8 + rig.phase) * 0.08 +
            spec.radius * 0.4 * rig.knockoutRoll;
          rig.bodyPivot.rotation.x = attackLunge * 0.35;
          rig.bodyPivot.rotation.y = Math.sin(swimPhase) * (0.06 + moveRatio * 0.06);
          if (parts.tail && !parts.tail.rotationQuaternion) {
            parts.tail.rotation.y =
              parts.tailBaseRotY + Math.sin(swimPhase - 0.8) * (0.34 + moveRatio * 0.24);
          }
          if (parts.jaw && !parts.jaw.rotationQuaternion) {
            const biteOpen =
              dino.attackTimer > 0
                ? Math.abs(Math.sin(dino.attackTimer * 14)) * 0.48
                : dino.roarPulse > 0.01
                  ? dino.roarPulse * 0.42
                  : 0.04;
            parts.jaw.rotation.x = parts.jawBaseRotX + biteOpen;
          }
        } else {
          rig.bodyPivot.position.y = walkBob + breathe + spec.radius * 0.4 * rig.knockoutRoll;
          rig.bodyPivot.rotation.x = attackLunge * 0.65;
          rig.bodyPivot.rotation.y = 0;

          if (!animActive) {
            if (parts.legL && !parts.legL.rotationQuaternion) {
              parts.legL.rotation.x = parts.legLBaseRotX + legSwing;
            }
            if (parts.legR && !parts.legR.rotationQuaternion) {
              parts.legR.rotation.x = parts.legRBaseRotX - legSwing;
            }
            if (parts.frontLegL && !parts.frontLegL.rotationQuaternion) {
              parts.frontLegL.rotation.x = parts.frontLegLBaseRotX - legSwing * 0.85;
            }
            if (parts.frontLegR && !parts.frontLegR.rotationQuaternion) {
              parts.frontLegR.rotation.x = parts.frontLegRBaseRotX + legSwing * 0.85;
            }
            if (parts.head && !parts.head.rotationQuaternion) {
              parts.head.rotation.x =
                parts.headBaseRotX +
                Math.sin(elapsedSeconds * 1.9 + rig.phase) * 0.06 +
                attackLunge;
              parts.head.rotation.y = Math.sin(elapsedSeconds * 1.3 + rig.phase) * 0.09;
            }
            if (parts.jaw && !parts.jaw.rotationQuaternion) {
              const jawSnap =
                dino.roarPulse > 0.01
                  ? Math.sin(dino.roarPulse * Math.PI) * 0.52
                  : dino.attackTimer > 0
                    ? Math.abs(Math.sin(dino.attackTimer * 14)) * 0.44
                    : 0;
              parts.jaw.rotation.x = parts.jawBaseRotX + jawSnap;
            }
            if (parts.frillL && parts.frillR) {
              const flare =
                dino.aiState === "chase" || dino.aiState === "attack" || dino.attackTimer > 0
                  ? 0.34 + Math.sin(elapsedSeconds * 18) * 0.08
                  : 0;
              if (!parts.frillL.rotationQuaternion) {
                parts.frillL.rotation.z = parts.frillLBaseRotZ + flare;
              }
              if (!parts.frillR.rotationQuaternion) {
                parts.frillR.rotation.z = parts.frillRBaseRotZ - flare;
              }
            }
          }

          if (parts.tail && !parts.tail.rotationQuaternion) {
            const isTailStriker = dino.species === "anky" || dino.species === "stego";
            const tailStrike =
              isTailStriker && (dino.attackTimer > 0 || dino.roarPulse > 0.01)
                ? Math.sin((dino.attackTimer + dino.roarPulse) * 14) * 0.72
                : 0;
            const tailAmp = 0.14 + Math.min(1, moveRatio) * 0.14;
            parts.tail.rotation.y =
              parts.tailBaseRotY + Math.sin(stridePhase * 0.7) * tailAmp + tailStrike;
          }
        }
      }

      // Expanding roar / charge / sonar-ping shockwave torus (lazy-created on first roar)
      const hasRoar = dino.roarPulse > 0.04;
      if (hasRoar !== rig.lastShockwaveActive) {
        if (hasRoar) {
          this.ensureShockwaveRing(rig).setEnabled(true);
        } else if (rig.shockwaveRing) {
          rig.shockwaveRing.setEnabled(false);
        }
        rig.lastShockwaveActive = hasRoar;
      }
      if (hasRoar && rig.shockwaveRing) {
        const pulseNorm = Math.max(0, Math.min(1, dino.roarPulse));
        const progress = 1 - pulseNorm;
        const ringScale = 0.8 + progress * (dino.species === "trex" ? 10.5 : 6.8);
        rig.shockwaveRing.scaling.set(ringScale, 0.45, ringScale);
        rig.shockwaveRing.visibility = Math.max(0.03, pulseNorm * pulseNorm * 0.58);
      }
    }

    if (contactShadowCount > 0) {
      this.dinoContactShadowMesh.thinInstanceCount = contactShadowCount;
      this.dinoContactShadowMesh.thinInstanceBufferUpdated("matrix");
      if (!this.dinoContactShadowMesh.isVisible) {
        this.dinoContactShadowMesh.isVisible = true;
      }
    } else {
      if (this.dinoContactShadowMesh.thinInstanceCount !== 0) {
        this.dinoContactShadowMesh.thinInstanceCount = 0;
      }
      if (this.dinoContactShadowMesh.isVisible) {
        this.dinoContactShadowMesh.isVisible = false;
      }
    }
  }

  private animateSkeletalDino(
    rig: DinoRig,
    dino: DinoSnapshot,
    specRadius: number,
    specWalkSpeed: number,
    elapsedSeconds: number,
    dt: number,
    rollSign: number,
    snareStruggle: number,
    bolaSnared: boolean,
  ): void {
    // Smooth angular turn banking (zero per-frame allocations)
    let yawDelta = dino.yaw - rig.lastYaw;
    while (yawDelta > Math.PI) yawDelta -= Math.PI * 2;
    while (yawDelta < -Math.PI) yawDelta += Math.PI * 2;
    rig.lastYaw = dino.yaw;
    const yawRate = dt > 0.0001 ? yawDelta / dt : 0;
    const targetTurnBank = Math.max(-0.14, Math.min(0.14, -yawRate * 0.08));
    const bankLerp = dt > 0 ? Math.min(1, dt * 8) : 1;
    rig.turnBank += (targetTurnBank - rig.turnBank) * bankLerp;

    const moveRatio = bolaSnared ? 0.2 : Math.min(2.0, dino.speed / Math.max(1, specWalkSpeed));
    const isMoving = !bolaSnared && (dino.speed > 0.15 || dino.flying || dino.aquatic);
    // A new swing or roar restarts the clip; its speed puts the strike on the damage moment.
    const attackClip = rig.animAttack;
    const freshSwing = attackClip !== null && dino.attackTimer > rig.lastAttackTimer + 0.02;
    const freshRoar = attackClip !== null && dino.roarPulse > rig.lastRoarPulse + 0.02;
    rig.lastAttackTimer = dino.attackTimer;
    rig.lastRoarPulse = dino.roarPulse;
    if (freshRoar) {
      rig.attackSpeedRatio = 1;
    } else if (freshSwing) {
      rig.attackSpeedRatio = computeDinoAttackSpeedRatio(dino.attackTimer);
    }
    // Let the recoil play out after the hit unless the dinosaur is already running again.
    const recoiling =
      attackClip !== null &&
      rig.activeAnimClip === "attack" &&
      attackClip.isPlaying &&
      dino.speed <= specWalkSpeed * 0.5;
    const wantAttack =
      attackClip !== null && (dino.attackTimer > 0.02 || dino.roarPulse > 0.04 || recoiling);

    let desired: "idle" | "walk" | "attack";
    if (wantAttack) {
      desired = "attack";
    } else if (isMoving && rig.animWalk !== null) {
      desired = "walk";
    } else if (rig.animIdle !== null) {
      desired = "idle";
    } else if (rig.animWalk !== null) {
      desired = "walk";
    } else {
      desired = "attack";
    }

    let targetSpeedRatio = 1.0;
    if (desired === "walk") {
      if (dino.species === "pteranodon") {
        targetSpeedRatio = dino.flying
          ? Math.max(0.9, Math.min(1.8, 0.95 + moveRatio * 0.45))
          : 0.75;
      } else if (dino.species === "megalodon") {
        targetSpeedRatio = Math.max(0.75, Math.min(1.75, 0.75 + moveRatio * 0.5));
      } else {
        targetSpeedRatio = Math.max(0.65, Math.min(2.0, 0.65 + moveRatio * 0.65));
      }
    } else if (desired === "attack") {
      targetSpeedRatio = rig.attackSpeedRatio;
    }

    const targetClip =
      desired === "attack" ? rig.animAttack : desired === "walk" ? rig.animWalk : rig.animIdle;
    if (targetClip) {
      if (desired !== rig.activeAnimClip) {
        const prevClip =
          rig.activeAnimClip === "attack"
            ? rig.animAttack
            : rig.activeAnimClip === "walk"
              ? rig.animWalk
              : rig.activeAnimClip === "idle"
                ? rig.animIdle
                : null;
        if (prevClip && prevClip !== targetClip) {
          prevClip.stop();
        }
        targetClip.speedRatio = targetSpeedRatio;
        targetClip.start(desired !== "attack", targetSpeedRatio);
        // Deterministically stagger initial Idle/Walk frame by rig.phase so herds never step in lockstep
        if (!rig.animPhaseSeeded && desired !== "attack") {
          const from = Number.isFinite(targetClip.from) ? targetClip.from : 0;
          const to = Number.isFinite(targetClip.to) ? targetClip.to : 0;
          const span = to - from;
          if (span > 0 && typeof targetClip.goToFrame === "function") {
            const phaseFrac = (((rig.phase / (Math.PI * 2)) % 1) + 1) % 1;
            targetClip.goToFrame(from + span * phaseFrac);
          }
          rig.animPhaseSeeded = true;
        }
        rig.activeAnimClip = desired;
        rig.animPlaying = true;
      } else {
        targetClip.speedRatio = targetSpeedRatio;
        const restart =
          desired === "attack" &&
          (freshSwing || freshRoar || (!targetClip.isPlaying && dino.attackTimer > 0.02));
        if (restart) {
          if (targetClip.isPlaying) {
            targetClip.stop();
          }
          targetClip.start(false, targetSpeedRatio);
          rig.animPlaying = true;
        }
      }
    }

    // Keep terrestrial feet strictly grounded (ZERO rigid-mesh walkBounce hopping!).
    // Airborne pteranodon & aquatic megalodon preserve gentle thermal/buoyancy float while
    // baked skeletal animations drive real wings & tail propulsion.
    if (dino.species === "pteranodon" && dino.flying) {
      const hoverBob = Math.sin(elapsedSeconds * 3.2 + rig.phase) * 0.1;
      const barrelRoll =
        dino.roarPulse > 0.01 ? (1 - Math.min(1, dino.roarPulse)) * Math.PI * 2 : 0;
      const soarBank =
        Math.sin(elapsedSeconds * 1.35 + rig.phase) *
          0.12 *
          (0.45 + 0.55 * Math.min(1, moveRatio)) +
        rig.turnBank * 1.4;
      rig.bodyPivot.position.y = hoverBob + specRadius * 0.34 * rig.knockoutRoll;
      rig.bodyPivot.rotation.x = -0.05 + Math.min(0.16, moveRatio * 0.1);
      rig.bodyPivot.rotation.y = rig.turnBank * 0.2;
      rig.bodyPivot.rotation.z =
        rig.knockoutRoll * 1.42 * rollSign + snareStruggle + soarBank + barrelRoll;
      rig.bodyPivot.scaling.set(1, 1, 1);
      return;
    }

    if (dino.species === "megalodon" || dino.aquatic) {
      rig.bodyPivot.position.y =
        Math.sin(elapsedSeconds * 1.8 + rig.phase) * 0.06 + specRadius * 0.34 * rig.knockoutRoll;
      rig.bodyPivot.rotation.x = 0;
      rig.bodyPivot.rotation.y = 0;
      rig.bodyPivot.rotation.z = rig.knockoutRoll * 1.42 * rollSign + rig.turnBank * 1.1;
      rig.bodyPivot.scaling.set(1, 1, 1);
      return;
    }

    rig.bodyPivot.position.y = specRadius * 0.34 * rig.knockoutRoll;
    rig.bodyPivot.rotation.x = 0;
    rig.bodyPivot.rotation.y = 0;
    rig.bodyPivot.rotation.z =
      rig.knockoutRoll * 1.42 * rollSign +
      snareStruggle +
      rig.turnBank * (dino.speed > 0.15 ? 1 : 0);
    rig.bodyPivot.scaling.set(1, 1, 1);
  }

  private animateSingleMeshDino(
    rig: DinoRig,
    dino: DinoSnapshot,
    specHeight: number,
    specRadius: number,
    specWalkSpeed: number,
    elapsedSeconds: number,
    dt: number,
    rollSign: number,
    snareStruggle: number,
    bolaSnared: boolean,
  ): void {
    // Smooth angular turn bank lean (zero allocations)
    let yawDelta = dino.yaw - rig.lastYaw;
    while (yawDelta > Math.PI) yawDelta -= Math.PI * 2;
    while (yawDelta < -Math.PI) yawDelta += Math.PI * 2;
    rig.lastYaw = dino.yaw;
    const yawRate = dt > 0.0001 ? yawDelta / dt : 0;
    const targetTurnBank = Math.max(-0.14, Math.min(0.14, -yawRate * 0.08));
    const bankLerp = dt > 0 ? Math.min(1, dt * 8) : 1;
    rig.turnBank += (targetTurnBank - rig.turnBank) * bankLerp;

    const isMoving = dino.speed > 0.15;
    const moveRatio = bolaSnared ? 0.2 : Math.min(1.4, dino.speed / Math.max(1, specWalkSpeed));
    const moveBlend = isMoving ? Math.min(1, moveRatio) : 0;
    const strideFreq = 4.6 + moveRatio * 4.4;
    const stridePhase = elapsedSeconds * strideFreq + rig.phase;

    // Idle breathing torso pulse (1 ± 0.014 Y / 1 ∓ 0.008 X) + attentive head-scan yaw sway (±0.05 rad)
    const breathWave = Math.sin(elapsedSeconds * 2.0 + rig.phase);
    const idleScaleY = 1 + breathWave * 0.014;
    const idleScaleX = 1 - breathWave * 0.008;
    const idleScaleZ = 1 + breathWave * 0.005;
    const idleYawSway = Math.sin(elapsedSeconds * 1.15 + rig.phase) * 0.05 * (1 - moveBlend);

    // Attack / Bite / Roar: dramatic upward head-rear (-0.18 rad) -> snappy forward strike lunge (+0.22 rad) + scale recoil
    let strikePitch = 0;
    let strikeRecoilY = 0;
    let strikeRecoilZ = 0;
    if (dino.attackTimer > 0) {
      const atkProg = 1 - Math.min(1, dino.attackTimer / 0.45);
      if (atkProg < 0.35) {
        const t = Math.sin((atkProg / 0.35) * Math.PI * 0.5);
        strikePitch = -0.18 * t;
        strikeRecoilY = 0.028 * t;
        strikeRecoilZ = -0.024 * t;
      } else if (atkProg < 0.65) {
        const t = (atkProg - 0.35) / 0.3;
        const smooth = t * t * (3 - 2 * t);
        strikePitch = -0.18 + 0.4 * smooth;
        strikeRecoilY = 0.028 - 0.052 * smooth;
        strikeRecoilZ = -0.024 + 0.064 * smooth;
      } else {
        const t = 1 - (atkProg - 0.65) / 0.35;
        const smooth = t * t * (3 - 2 * t);
        strikePitch = 0.22 * smooth;
        strikeRecoilY = -0.024 * smooth;
        strikeRecoilZ = 0.04 * smooth;
      }
    } else if (dino.roarPulse > 0.01) {
      const roarProg = 1 - Math.min(1, dino.roarPulse);
      if (roarProg < 0.45) {
        const t = Math.sin((roarProg / 0.45) * Math.PI * 0.5);
        strikePitch = -0.18 * t;
        strikeRecoilY = 0.03 * t;
        strikeRecoilZ = 0.018 * t;
      } else {
        const t = (roarProg - 0.45) / 0.55;
        const settle = Math.sin(t * Math.PI);
        strikePitch = -0.18 * (1 - t) + 0.1 * settle;
        strikeRecoilY = 0.03 * (1 - t);
        strikeRecoilZ = 0.018 * (1 - t);
      }
    }

    if (dino.species === "pteranodon") {
      const flapFreq = dino.flying ? 5.8 + moveRatio * 2.4 : 2.2;
      const flapPhase = elapsedSeconds * flapFreq + rig.phase;
      const hoverBob = dino.flying
        ? Math.sin(flapPhase) * 0.18
        : (isMoving ? Math.abs(Math.sin(stridePhase)) * 0.06 * moveBlend : 0) + breathWave * 0.012;
      const barrelRoll =
        dino.roarPulse > 0.01 ? (1 - Math.min(1, dino.roarPulse)) * Math.PI * 2 : 0;
      const soarBank = dino.flying
        ? Math.sin(elapsedSeconds * 1.35 + rig.phase) * 0.18 * (0.45 + 0.55 * moveBlend) +
          rig.turnBank * 1.6
        : Math.sin(stridePhase) * 0.045 * moveBlend + rig.turnBank * moveBlend;
      const flightPitch = dino.flying
        ? -0.06 + Math.min(0.18, moveRatio * 0.14) + Math.cos(flapPhase) * 0.035
        : (isMoving ? 0.06 * moveBlend : 0) + strikePitch;
      const wingLift = dino.flying ? Math.sin(flapPhase) * 0.032 : 0;

      rig.bodyPivot.position.y = hoverBob + specRadius * 0.34 * rig.knockoutRoll;
      rig.bodyPivot.rotation.x = flightPitch;
      rig.bodyPivot.rotation.y = dino.flying ? rig.turnBank * 0.25 : idleYawSway;
      rig.bodyPivot.rotation.z =
        rig.knockoutRoll * 1.42 * rollSign + snareStruggle + soarBank + barrelRoll;
      rig.bodyPivot.scaling.set(
        idleScaleX + wingLift * 0.5,
        idleScaleY - wingLift + strikeRecoilY,
        idleScaleZ + strikeRecoilZ,
      );
      return;
    }

    if (dino.species === "megalodon") {
      const swimFreq = 3.4 + moveRatio * 3.6;
      const swimPhase = elapsedSeconds * swimFreq + rig.phase;
      rig.bodyPivot.position.y =
        Math.sin(elapsedSeconds * 1.8 + rig.phase) * 0.08 + specRadius * 0.34 * rig.knockoutRoll;
      rig.bodyPivot.rotation.x =
        strikePitch * 0.75 + Math.sin(elapsedSeconds * 1.4 + rig.phase) * 0.04;
      rig.bodyPivot.rotation.y = Math.sin(swimPhase) * (0.07 + moveBlend * 0.09);
      rig.bodyPivot.rotation.z =
        rig.knockoutRoll * 1.42 * rollSign +
        rig.turnBank * 1.2 +
        Math.cos(swimPhase) * 0.04 * moveBlend;
      rig.bodyPivot.scaling.set(
        idleScaleX - strikeRecoilZ * 0.3,
        idleScaleY + strikeRecoilY,
        idleScaleZ + strikeRecoilZ,
      );
      return;
    }

    // Terrestrial single-mesh Hunyuan3D locomotion: bounce, hip weight-shift roll, forward predator lean & banked turn
    const strideAmp = Math.min(0.18, Math.max(0.055, specHeight * 0.045));
    const walkBounce = isMoving ? Math.abs(Math.sin(stridePhase)) * strideAmp * moveBlend : 0;
    const hipRoll = isMoving ? Math.sin(stridePhase) * 0.055 * moveBlend : 0;
    const isPredator =
      dino.species === "trex" ||
      dino.species === "raptor" ||
      dino.species === "carno" ||
      dino.species === "dilophosaur";
    const forwardLean = isMoving
      ? (isPredator ? 0.11 : 0.075) * Math.min(1.2, moveRatio) +
        Math.cos(stridePhase * 2) * 0.018 * moveBlend
      : 0;
    const bankRoll = isMoving ? rig.turnBank * moveBlend : 0;

    rig.bodyPivot.position.y =
      walkBounce + breathWave * 0.01 * (1 - moveBlend) + specRadius * 0.34 * rig.knockoutRoll;
    rig.bodyPivot.rotation.x = forwardLean + strikePitch;
    rig.bodyPivot.rotation.y =
      idleYawSway + (isMoving ? Math.sin(stridePhase) * 0.025 * moveBlend : 0);
    rig.bodyPivot.rotation.z =
      rig.knockoutRoll * 1.42 * rollSign + snareStruggle + hipRoll + bankRoll;
    rig.bodyPivot.scaling.set(
      idleScaleX - strikeRecoilZ * 0.35,
      idleScaleY + strikeRecoilY,
      idleScaleZ + strikeRecoilZ,
    );
  }

  private syncDinoGltfAnimation(
    rig: DinoRig,
    dino: DinoSnapshot,
    moveRatio: number,
    bolaSnared: boolean,
  ): boolean {
    const ag = rig.animGroup;
    if (!ag) {
      return false;
    }

    let shouldPlay: boolean;
    let speedRatio = 1.0;

    switch (dino.species) {
      case "trex":
        shouldPlay = dino.roarPulse > 0.04 || dino.attackTimer > 0.04;
        speedRatio = dino.roarPulse > 0.04 ? 1.0 : 1.35;
        break;
      case "dilophosaur":
        shouldPlay =
          dino.aiState === "chase" ||
          dino.aiState === "attack" ||
          dino.attackTimer > 0.04 ||
          dino.roarPulse > 0.04;
        speedRatio = 1.15;
        break;
      case "pteranodon":
        shouldPlay = dino.flying || dino.speed > 0.6;
        speedRatio = dino.flying ? 1.0 + Math.min(0.7, moveRatio * 0.45) : 0.75;
        break;
      case "raptor":
        shouldPlay = !bolaSnared && dino.speed > 1.8;
        speedRatio = 0.85 + Math.min(0.8, moveRatio * 0.55);
        break;
      case "trike":
        shouldPlay = !bolaSnared && (dino.speed > 4.2 || dino.roarPulse > 0.04);
        speedRatio = 0.9 + Math.min(0.75, moveRatio * 0.45);
        break;
      default:
        shouldPlay = false;
        break;
    }

    if (shouldPlay) {
      ag.speedRatio = speedRatio;
      if (!rig.animPlaying) {
        ag.start(true, speedRatio);
        rig.animPlaying = true;
      }
      return true;
    }

    if (rig.animPlaying) {
      ag.stop();
      rig.animPlaying = false;
    }
    return false;
  }

  private disposeTorchFlameRig(): void {
    const rig = this.torchFlameRig;
    if (!rig) {
      return;
    }
    rig.flameMesh.dispose();
    rig.embersMesh.dispose();
    rig.root.dispose();
    this.torchFlameRig = null;
  }

  private buildVolumetricTorchFlameRig(
    parent: TransformNode,
    pos: readonly [number, number, number],
    width: number,
    height: number,
    namePrefix: string,
    emberCount: number,
  ): TorchFlameRig {
    const root = new TransformNode(`${namePrefix}-flame-root`, this.scene);
    root.position.set(pos[0], pos[1], pos[2]);
    root.parent = parent;
    root.setEnabled(this.torchFlameLit);

    const cardScales: readonly { readonly scaleX: number; readonly scaleY: number }[] = [
      { scaleX: 1, scaleY: 1 },
      { scaleX: 0.94, scaleY: 1.06 },
      { scaleX: 0.88, scaleY: 0.96 },
    ];
    const flameMesh = createCrossedQuadMesh(
      `${namePrefix}-flame-cards`,
      width,
      height,
      3,
      this.scene,
      cardScales,
    );
    flameMesh.position.set(0, height * 0.42, 0);
    flameMesh.material = this.torchFlameVolumetricMat;
    flameMesh.isPickable = false;
    flameMesh.doNotSyncBoundingInfo = true;
    // Without a synced bounding box the frustum test would cull a flame that moves with the hand.
    flameMesh.alwaysSelectAsActiveMesh = true;
    flameMesh.parent = root;

    const embersMesh = CreateIcoSphere(
      `${namePrefix}-embers`,
      { radius: 0.0055, subdivisions: 0, flat: true },
      this.scene,
    );
    embersMesh.material = this.torchEmberMat;
    embersMesh.isPickable = false;
    embersMesh.doNotSyncBoundingInfo = true;
    embersMesh.alwaysSelectAsActiveMesh = true;
    embersMesh.parent = root;

    const emberMatrices = new Float32Array(emberCount * 16);
    for (let i = 0; i < emberCount; i += 1) {
      const t = (i * 0.173) % 1;
      const angle = i * 1.35;
      const radius = 0.012 + t * 0.042;
      const fadeScale = Math.sin(t * Math.PI);
      const s = Math.max(0.05, fadeScale * (0.75 + (i % 3) * 0.2));
      writeUniformScalePosToBuffer(
        emberMatrices,
        i,
        Math.cos(angle) * radius,
        0.045 + t * 0.34,
        Math.sin(angle) * radius,
        s,
      );
    }
    embersMesh.thinInstanceSetBuffer("matrix", emberMatrices, 16, false);
    embersMesh.thinInstanceCount = emberCount;

    return { root, flameMesh, embersMesh, emberMatrices, emberCount };
  }

  private applyToolPose(root: TransformNode, pose: ToolPose): void {
    root.position.set(pose.pos[0], pose.pos[1], pose.pos[2]);
    root.rotation.set(pose.rot[0], pose.rot[1], pose.rot[2]);
    root.scaling.set(pose.scale, pose.scale, pose.scale);
  }

  /** Material and part fix-ups every held copy of a tool needs, in first and third person. */
  private prepareCompiledToolMeshes(modelId: PrimalModelId, meshes: readonly AbstractMesh[]): void {
    for (let i = 0; i < meshes.length; i += 1) {
      const mesh = meshes[i];
      if (!mesh) continue;
      if (METAL_TOOL_MODEL_IDS.has(modelId)) {
        applyMetallicToolPbrSheen(
          mesh instanceof InstancedMesh ? mesh.sourceMesh.material : mesh.material,
        );
      }
      // The geometric flame cones are replaced by the volumetric additive flame cards.
      if (mesh.name.includes("TorchFlame")) {
        mesh.isVisible = false;
        mesh.setEnabled(false);
      }
      if (modelId === "crossbow" && mesh.name.includes("CrossbowBolt")) {
        this.crossbowBoltMeshes.push(mesh);
        mesh.setEnabled(this.crossbowBoltLoaded);
      }
    }
  }

  /** Puts the same compiled models the first-person view uses into the survivor's right hand. */
  private attachCompiledHandTools(): void {
    const rig = this.thirdPersonSurvivor;
    for (const spec of COMPILED_TOOL_SPECS) {
      if (
        !this.catalog.isLoaded(spec.modelId) ||
        rig.handToolVisuals.some((v) => v.spec === spec)
      ) {
        continue;
      }
      const instance = this.catalog.instantiate(spec.modelId, {
        namePrefix: `primal-3p-${spec.modelId}`,
      });
      if (!instance) {
        continue;
      }
      const parent = spec.foodVariant
        ? rig.foodNodes[spec.foodVariant]
        : rig.handToolNodes[spec.toolId];
      const flame = spec.toolId === "torch" ? this.thirdPersonTorchFlameMesh : null;
      for (let i = rig.toolMeshes.length - 1; i >= 0; i -= 1) {
        const mesh = rig.toolMeshes[i];
        if (mesh && mesh !== flame && mesh.parent === parent) {
          mesh.dispose();
          rig.toolMeshes.splice(i, 1);
        }
      }
      instance.root.parent = parent;
      this.applyToolPose(instance.root, spec.hand);
      const compiledMeshes = instance.root.getChildMeshes(false);
      this.prepareCompiledToolMeshes(spec.modelId, compiledMeshes);
      if (flame) {
        flame.parent = instance.root;
        flame.position.set(0, TORCH_CUP_HEIGHT + 0.11, 0);
      }
      rig.handToolVisuals.push({ spec, instance, compiledMeshes });
    }
  }

  private setActiveFoodVariant(variant: FoodVariant): void {
    this.activeFoodVariant = variant;
    this.foodNodes.meat.setEnabled(variant === "meat");
    this.foodNodes.berries.setEnabled(variant === "berries");
  }

  /** Per-frame state shared by both views; every branch only writes on change. */
  private syncHeldToolState(snapshot: PrimalSnapshot): void {
    const p = snapshot.player;
    const variant: FoodVariant = snapshot.resources.cookedMeat > 0 ? "meat" : "berries";
    if (variant !== this.activeFoodVariant && !this.shaderWarmupViewmodelActive) {
      this.setActiveFoodVariant(variant);
    }
    const thirdPersonFood = this.thirdPersonSurvivor.foodNodes;
    if (thirdPersonFood.meat.isEnabled(false) !== (variant === "meat")) {
      thirdPersonFood.meat.setEnabled(variant === "meat");
      thirdPersonFood.berries.setEnabled(variant === "berries");
    }

    const slot = snapshot.hotbar[p.selectedSlot];
    const boltLoaded = slot?.itemId !== "crossbow" || (slot.count !== 0 && p.swingProgress <= 0.01);
    if (boltLoaded !== this.crossbowBoltLoaded) {
      this.crossbowBoltLoaded = boltLoaded;
      for (let i = 0; i < this.crossbowBoltMeshes.length; i += 1) {
        this.crossbowBoltMeshes[i]?.setEnabled(boltLoaded);
      }
    }

    const lit = !p.underwater;
    if (lit !== this.torchFlameLit) {
      this.torchFlameLit = lit;
      this.torchFlameRig?.root.setEnabled(lit);
      this.thirdPersonTorchFlameMesh?.setEnabled(lit);
    }
  }

  private attachCompiledToolModel(tv: ToolSlotVisual): boolean {
    const inst = this.catalog.instantiate(tv.spec.modelId, {
      namePrefix: `primal-vm-${tv.spec.modelId}`,
    });
    if (!inst) {
      return false;
    }

    for (const fb of tv.fallbacks) {
      fb.dispose();
    }
    tv.fallbacks = [];
    if (tv.spec.modelId === "torch-item") {
      this.disposeTorchFlameRig();
    }

    inst.root.parent = tv.parent;
    this.applyToolPose(inst.root, tv.spec);

    const childMeshes = inst.root.getChildMeshes(false);
    tv.compiledMeshes = childMeshes;

    this.prepareCompiledToolMeshes(tv.spec.modelId, childMeshes);
    if (tv.spec.modelId === "crossbow") {
      // The model is cocked with a bolt on the rail, so nothing slides while aiming.
      this.drawablePartsByTool.delete("crossbow");
    }

    if (tv.spec.modelId === "torch-item") {
      // 3 crossed volumetric additive flame cards + rising glowing embers at the ember cup.
      this.torchFlameRig = this.buildVolumetricTorchFlameRig(
        inst.root,
        [0, TORCH_CUP_HEIGHT, 0],
        0.24,
        0.3,
        "primal-vm-torch",
        TORCH_EMBER_COUNT,
      );
    }

    if (tv.spec.toolId === "tranq-bow" || tv.spec.toolId === "slingshot") {
      const drawParts: DrawablePartRef[] = [];
      for (let i = 0; i < childMeshes.length; i += 1) {
        const child = childMeshes[i];
        if (!child) continue;
        const isString = child.name.includes("BowString") || child.name.includes("SlingshotBands");
        const isAmmo =
          child.name.includes("BowFletching") ||
          child.name.includes("BowTranqTip") ||
          child.name.includes("SlingshotStone");
        if (isString || isAmmo) {
          drawParts.push({
            node: child,
            baseZ: child.position.z,
            baseScaleZ: child.scaling.z,
            isString,
          });
        }
      }
      this.drawablePartsByTool.set(tv.spec.toolId, drawParts);
    }

    tv.instance = inst;
    tv.usingCompiled = true;
    return true;
  }

  private buildFallbackToolMeshes(toolId: ToolTierId, anchor: TransformNode): Mesh[] {
    const created: Mesh[] = [];
    const add = (m: Mesh, mat: StandardMaterial): Mesh => {
      m.material = mat;
      m.isPickable = false;
      m.parent = anchor;
      created.push(m);
      return m;
    };

    switch (toolId) {
      case "stone-pick":
      case "metal-pick": {
        const isMetal = toolId === "metal-pick";
        const handle = add(
          CreateCylinder(
            `primal-vm-${toolId}-fb-handle`,
            { height: 0.56, diameter: 0.042, tessellation: 6 },
            this.scene,
          ),
          this.woodMat,
        );
        handle.position.set(0, 0.18, 0.05);
        const blade = add(
          CreateBox(
            `primal-vm-${toolId}-fb-blade`,
            { width: isMetal ? 0.048 : 0.055, height: 0.078, depth: isMetal ? 0.42 : 0.34 },
            this.scene,
          ),
          isMetal ? this.steelMat : this.flintMat,
        );
        blade.position.set(0, 0.39, 0.14);
        blade.rotation.x = 0.16;
        break;
      }
      case "stone-hatchet":
      case "metal-hatchet": {
        const isMetal = toolId === "metal-hatchet";
        const handle = add(
          CreateCylinder(
            `primal-vm-${toolId}-fb-handle`,
            { height: 0.52, diameter: 0.044, tessellation: 6 },
            this.scene,
          ),
          this.woodMat,
        );
        handle.position.set(0, 0.16, 0.05);
        const head = add(
          CreateBox(
            `primal-vm-${toolId}-fb-head`,
            { width: isMetal ? 0.036 : 0.045, height: isMetal ? 0.19 : 0.17, depth: 0.24 },
            this.scene,
          ),
          isMetal ? this.steelMat : this.flintMat,
        );
        head.position.set(0, 0.35, 0.12);
        const lash = add(
          CreateBox(
            `primal-vm-${toolId}-fb-lash`,
            { width: 0.068, height: 0.12, depth: 0.08 },
            this.scene,
          ),
          isMetal ? this.saddleLeatherMat : this.rawhideMat,
        );
        lash.position.set(0, 0.35, 0.05);
        break;
      }
      case "wooden-spear":
      case "pike": {
        const isPike = toolId === "pike";
        const shaft = add(
          CreateCylinder(
            `primal-vm-${toolId}-fb-shaft`,
            {
              height: isPike ? 1.56 : 1.45,
              diameterTop: 0.032,
              diameterBottom: 0.038,
              tessellation: 6,
            },
            this.scene,
          ),
          isPike ? this.steelMat : this.woodMat,
        );
        shaft.position.set(0.02, 0.08, 0.32);
        shaft.rotation.x = Math.PI * 0.44;
        const tip = add(
          CreateCylinder(
            `primal-vm-${toolId}-fb-tip`,
            {
              height: isPike ? 0.36 : 0.24,
              diameterTop: 0.005,
              diameterBottom: isPike ? 0.065 : 0.052,
              tessellation: 4,
            },
            this.scene,
          ),
          isPike ? this.steelMat : this.flintMat,
        );
        tip.position.set(0.02, 0.22, isPike ? 1.16 : 1.08);
        tip.rotation.x = Math.PI * 0.44;
        if (isPike) {
          const guard = add(
            CreateBox(
              "primal-vm-pike-fb-guard",
              { width: 0.18, height: 0.032, depth: 0.04 },
              this.scene,
            ),
            this.saddleBuckleMat,
          );
          guard.position.set(0.02, 0.19, 0.96);
        }
        break;
      }
      case "wooden-club": {
        const body = add(
          CreateCylinder(
            "primal-vm-club-fb-body",
            { height: 0.56, diameterTop: 0.12, diameterBottom: 0.042, tessellation: 7 },
            this.scene,
          ),
          this.woodMat,
        );
        body.position.set(0, 0.2, 0.08);
        body.rotation.x = 0.24;
        break;
      }
      case "slingshot": {
        const stem = add(
          CreateCylinder(
            "primal-vm-sling-fb-stem",
            { height: 0.18, diameter: 0.036, tessellation: 6 },
            this.scene,
          ),
          this.woodMat,
        );
        stem.position.set(-0.08, 0.08, 0.14);
        for (const sx of [-1, 1] as const) {
          const fork = add(
            CreateCylinder(
              `primal-vm-sling-fb-fork-${sx < 0 ? "l" : "r"}`,
              { height: 0.16, diameter: 0.028, tessellation: 6 },
              this.scene,
            ),
            this.woodMat,
          );
          fork.position.set(-0.08 + sx * 0.055, 0.21, 0.14);
          fork.rotation.z = -sx * 0.42;
        }
        const band = add(
          CreateBox(
            "primal-vm-sling-fb-band",
            { width: 0.16, height: 0.014, depth: 0.016 },
            this.scene,
          ),
          this.rawhideMat,
        );
        band.position.set(-0.08, 0.26, 0.14);
        this.drawablePartsByTool.set("slingshot", [
          { node: band, baseZ: band.position.z, baseScaleZ: 1, isString: true },
        ]);
        break;
      }
      case "tranq-bow": {
        const upper = add(
          CreateCylinder(
            "primal-vm-bow-fb-upper",
            { height: 0.36, diameterTop: 0.022, diameterBottom: 0.04, tessellation: 7 },
            this.scene,
          ),
          this.woodMat,
        );
        upper.position.set(0.01, 0.3, 0.2);
        upper.rotation.x = -0.36;
        const lower = add(
          CreateCylinder(
            "primal-vm-bow-fb-lower",
            { height: 0.36, diameterTop: 0.04, diameterBottom: 0.022, tessellation: 7 },
            this.scene,
          ),
          this.woodMat,
        );
        lower.position.set(0.01, -0.02, 0.2);
        lower.rotation.x = 0.36;
        const str = add(
          CreateCylinder(
            "primal-vm-bow-fb-string",
            { height: 0.62, diameter: 0.008, tessellation: 5 },
            this.scene,
          ),
          this.rawhideMat,
        );
        str.position.set(0.01, 0.14, 0.13);
        const arrow = add(
          CreateCylinder(
            "primal-vm-bow-fb-arrow",
            { height: 0.56, diameter: 0.016, tessellation: 6 },
            this.scene,
          ),
          this.rawhideMat,
        );
        arrow.position.set(-0.04, 0.15, 0.28);
        arrow.rotation.x = Math.PI * 0.5;
        const tip = add(
          CreateCylinder(
            "primal-vm-bow-fb-tip",
            { height: 0.1, diameterTop: 0.004, diameterBottom: 0.034, tessellation: 5 },
            this.scene,
          ),
          this.tranqTipMat,
        );
        tip.position.set(-0.04, 0.15, 0.58);
        tip.rotation.x = Math.PI * 0.5;
        this.drawablePartsByTool.set("tranq-bow", [
          { node: str, baseZ: str.position.z, baseScaleZ: 1, isString: true },
          { node: arrow, baseZ: arrow.position.z, baseScaleZ: 1, isString: false },
          { node: tip, baseZ: tip.position.z, baseScaleZ: 1, isString: false },
        ]);
        break;
      }
      case "crossbow": {
        const stock = add(
          CreateBox(
            "primal-vm-xbow-fb-stock",
            { width: 0.068, height: 0.072, depth: 0.58 },
            this.scene,
          ),
          this.woodMat,
        );
        stock.position.set(-0.04, 0.08, 0.22);
        const prod = add(
          CreateBox(
            "primal-vm-xbow-fb-prod",
            { width: 0.56, height: 0.032, depth: 0.055 },
            this.scene,
          ),
          this.steelMat,
        );
        prod.position.set(-0.04, 0.1, 0.48);
        const str = add(
          CreateCylinder(
            "primal-vm-xbow-fb-string",
            { height: 0.54, diameter: 0.009, tessellation: 5 },
            this.scene,
          ),
          this.rawhideMat,
        );
        str.position.set(-0.04, 0.115, 0.32);
        str.rotation.z = Math.PI * 0.5;
        const bolt = add(
          CreateCylinder(
            "primal-vm-xbow-fb-bolt",
            { height: 0.44, diameter: 0.017, tessellation: 6 },
            this.scene,
          ),
          this.steelMat,
        );
        bolt.position.set(-0.04, 0.125, 0.42);
        bolt.rotation.x = Math.PI * 0.5;
        const boltTip = add(
          CreateCylinder(
            "primal-vm-xbow-fb-tip",
            { height: 0.09, diameterTop: 0.004, diameterBottom: 0.036, tessellation: 5 },
            this.scene,
          ),
          this.tranqTipMat,
        );
        boltTip.position.set(-0.04, 0.125, 0.66);
        boltTip.rotation.x = Math.PI * 0.5;
        this.drawablePartsByTool.set("crossbow", [
          { node: str, baseZ: str.position.z, baseScaleZ: 1, isString: true },
          { node: bolt, baseZ: bolt.position.z, baseScaleZ: 1, isString: false },
          { node: boltTip, baseZ: boltTip.position.z, baseScaleZ: 1, isString: false },
        ]);
        break;
      }
      case "torch": {
        const stick = add(
          CreateCylinder(
            "primal-vm-torch-fb-stick",
            { height: 0.36, diameterTop: 0.044, diameterBottom: 0.032, tessellation: 6 },
            this.scene,
          ),
          this.woodMat,
        );
        stick.position.set(0, 0.05, 0.06);
        stick.rotation.set(0.14, 0, -0.04);
        const wrap = add(
          CreateCylinder(
            "primal-vm-torch-fb-wrap",
            { height: 0.09, diameter: 0.058, tessellation: 6 },
            this.scene,
          ),
          this.rawhideMat,
        );
        wrap.position.set(0.008, 0.21, 0.08);
        this.disposeTorchFlameRig();
        this.torchFlameRig = this.buildVolumetricTorchFlameRig(
          anchor,
          [0.01, 0.245, 0.09],
          0.16,
          0.21,
          "primal-vm-torch-fb",
          TORCH_EMBER_COUNT,
        );
        break;
      }
      case "bola": {
        const cord = add(
          CreateCylinder(
            "primal-vm-bola-fb-cord",
            { height: 0.28, diameter: 0.018, tessellation: 6 },
            this.scene,
          ),
          this.rawhideMat,
        );
        cord.position.set(0, -0.04, 0.08);
        cord.rotation.z = Math.PI * 0.5;
        for (const sx of [-1, 1] as const) {
          const stone = add(
            CreateIcoSphere(
              `primal-vm-bola-fb-stone-${sx < 0 ? "l" : "r"}`,
              { radius: 0.062, subdivisions: 1, flat: true },
              this.scene,
            ),
            this.flintMat,
          );
          stone.position.set(sx * 0.14, -0.08, 0.08);
        }
        break;
      }
      case "food": {
        const ration = add(
          CreateIcoSphere(
            `${anchor.name}-fb`,
            { radius: 0.092, subdivisions: 1, flat: true },
            this.scene,
          ),
          this.foodMeatMat,
        );
        ration.position.set(-0.02, 0.07, 0.08);
        ration.scaling.set(1.2, 0.78, 0.92);
        break;
      }
      default:
        break;
    }

    return created;
  }

  private buildViewmodel(camera: UniversalCamera): {
    readonly root: TransformNode;
    readonly leftArmPivot: TransformNode;
    readonly rightArmPivot: TransformNode;
    readonly rightArmVisuals: TransformNode;
    readonly rightHandMeshes: RightHandMeshes;
    readonly codexCrystal: Mesh;
    readonly toolAnchors: Readonly<Record<ToolTierId, TransformNode>>;
    readonly toolVisuals: readonly ToolSlotVisual[];
  } {
    const root = new TransformNode("primal-viewmodel-root", this.scene);
    root.parent = camera;

    const addVmHandMesh = (mesh: Mesh, mat: StandardMaterial, parent: TransformNode): Mesh => {
      mesh.material = mat;
      mesh.isPickable = false;
      mesh.doNotSyncBoundingInfo = true;
      mesh.alwaysSelectAsActiveMesh = true;
      mesh.parent = parent;
      this.fallbackHandMeshes.push(mesh);
      return mesh;
    };

    // --- Sculpted Left Forearm, Cloth Wrist Wraps, Rounded Hand & Cyan Diamond Wrist Codex ---
    const leftArmPivot = new TransformNode("primal-vm-left-arm", this.scene);
    leftArmPivot.position.set(-0.34, -0.34, 0.56);
    leftArmPivot.parent = root;

    const leftForearm = addVmHandMesh(
      CreateCylinder(
        "primal-vm-left-forearm",
        { height: 0.46, diameterTop: 0.078, diameterBottom: 0.112, tessellation: 12 },
        this.scene,
      ),
      this.skinMat,
      leftArmPivot,
    );
    leftForearm.rotation.x = Math.PI * 0.46;
    leftForearm.rotation.z = -0.22;

    const leftWrapLower = addVmHandMesh(
      CreateCylinder(
        "primal-vm-left-cloth-lower",
        { height: 0.11, diameterTop: 0.094, diameterBottom: 0.104, tessellation: 12 },
        this.scene,
      ),
      this.clothMat,
      leftArmPivot,
    );
    leftWrapLower.position.set(0.015, 0.005, 0.02);
    leftWrapLower.rotation.x = Math.PI * 0.46;
    leftWrapLower.rotation.z = -0.22;

    const leftWrapUpper = addVmHandMesh(
      CreateCylinder(
        "primal-vm-left-cloth-upper",
        { height: 0.07, diameterTop: 0.09, diameterBottom: 0.096, tessellation: 12 },
        this.scene,
      ),
      this.rawhideMat,
      leftArmPivot,
    );
    leftWrapUpper.position.set(0.032, 0.018, 0.08);
    leftWrapUpper.rotation.x = Math.PI * 0.48;
    leftWrapUpper.rotation.z = -0.18;

    // Anatomically sculpted curled left hand: flattened tapered palm, curved knuckle/finger wrap & tucked opposing thumb
    const leftPalm = addVmHandMesh(
      CreateCapsule(
        "primal-vm-left-palm",
        {
          height: 0.095,
          radiusBottom: 0.04,
          radiusTop: 0.046,
          tessellation: 12,
          capSubdivisions: 4,
        },
        this.scene,
      ),
      this.skinMat,
      leftArmPivot,
    );
    leftPalm.position.set(0.052, 0.028, 0.238);
    leftPalm.rotation.set(Math.PI * 0.46, 0.05, -0.2);
    leftPalm.scaling.set(1.12, 1.0, 0.62);

    const leftKnuckles = addVmHandMesh(
      CreateCapsule(
        "primal-vm-left-knuckles",
        { height: 0.088, radius: 0.022, tessellation: 10, capSubdivisions: 3 },
        this.scene,
      ),
      this.skinMat,
      leftArmPivot,
    );
    leftKnuckles.position.set(0.06, 0.024, 0.282);
    leftKnuckles.rotation.set(0.08, -0.16, Math.PI * 0.5 - 0.14);
    leftKnuckles.scaling.set(0.95, 1.0, 1.08);

    const leftFingers = addVmHandMesh(
      CreateCapsule(
        "primal-vm-left-fingers",
        { height: 0.084, radius: 0.02, tessellation: 10, capSubdivisions: 3 },
        this.scene,
      ),
      this.skinMat,
      leftArmPivot,
    );
    leftFingers.position.set(0.062, 0.004, 0.296);
    leftFingers.rotation.set(0.12, -0.18, Math.PI * 0.5 - 0.16);

    const leftFingersTip = addVmHandMesh(
      CreateCapsule(
        "primal-vm-left-fingers-tip",
        { height: 0.076, radius: 0.017, tessellation: 10, capSubdivisions: 3 },
        this.scene,
      ),
      this.skinMat,
      leftArmPivot,
    );
    leftFingersTip.position.set(0.058, -0.014, 0.278);
    leftFingersTip.rotation.set(0.14, -0.18, Math.PI * 0.5 - 0.16);

    const leftThumbBase = addVmHandMesh(
      CreateCapsule(
        "primal-vm-left-thumb-base",
        {
          height: 0.062,
          radiusBottom: 0.021,
          radiusTop: 0.017,
          tessellation: 10,
          capSubdivisions: 3,
        },
        this.scene,
      ),
      this.skinMat,
      leftArmPivot,
    );
    leftThumbBase.position.set(0.084, 0.024, 0.238);
    leftThumbBase.rotation.set(Math.PI * 0.48, 0.26, -0.18);

    const leftThumb = addVmHandMesh(
      CreateCapsule(
        "primal-vm-left-thumb",
        {
          height: 0.052,
          radiusBottom: 0.016,
          radiusTop: 0.013,
          tessellation: 10,
          capSubdivisions: 3,
        },
        this.scene,
      ),
      this.skinMat,
      leftArmPivot,
    );
    leftThumb.position.set(0.092, 0.014, 0.274);
    leftThumb.rotation.set(Math.PI * 0.58, -0.22, 0.12);

    // Sleek dermal-flush Wrist Codex recessed tightly into the inner left wrist (~43% height)
    const codexBezel = addVmHandMesh(
      CreateCylinder(
        "primal-vm-codex-bezel",
        { height: 0.009, diameterTop: 0.056, diameterBottom: 0.07, tessellation: 4 },
        this.scene,
      ),
      this.codexBezelMat,
      leftArmPivot,
    );
    codexBezel.position.set(0.042, 0.041, 0.152);
    codexBezel.rotation.set(0.06, 0, -Math.PI * 0.28);
    codexBezel.scaling.set(0.74, 1.0, 1.46);

    const codexRim = addVmHandMesh(
      CreateCylinder(
        "primal-vm-codex-rim",
        { height: 0.011, diameterTop: 0.046, diameterBottom: 0.054, tessellation: 4 },
        this.scene,
      ),
      this.steelMat,
      leftArmPivot,
    );
    codexRim.position.set(0.0435, 0.042, 0.152);
    codexRim.rotation.set(0.06, 0, -Math.PI * 0.28);
    codexRim.scaling.set(0.7, 1.0, 1.4);

    const codexCrystal = addVmHandMesh(
      CreateCylinder(
        "primal-vm-codex-crystal",
        { height: 0.013, diameterTop: 0.032, diameterBottom: 0.044, tessellation: 4 },
        this.scene,
      ),
      this.codexCyanMat,
      leftArmPivot,
    );
    codexCrystal.position.set(0.045, 0.043, 0.152);
    codexCrystal.rotation.set(0.06, 0, -Math.PI * 0.28);
    codexCrystal.scaling.set(0.64, 1.0, 1.32);

    const codexInnerCore = addVmHandMesh(
      CreateIcoSphere(
        "primal-vm-codex-core",
        { radius: 0.014, subdivisions: 0, flat: true },
        this.scene,
      ),
      this.codexCoreMat,
      leftArmPivot,
    );
    codexInnerCore.position.set(0.047, 0.0445, 0.152);
    codexInnerCore.rotation.set(0.06, 0, -Math.PI * 0.28);
    codexInnerCore.scaling.set(0.52, 0.24, 1.12);

    // --- Sculpted Right Forearm, Cloth Wraps, Rounded Fist & Active Tool/Weapon Anchor ---
    const rightArmPivot = new TransformNode("primal-vm-right-arm", this.scene);
    rightArmPivot.position.set(0.34, -0.32, 0.62);
    rightArmPivot.parent = root;

    const rightArmVisuals = new TransformNode("primal-vm-right-arm-visuals", this.scene);
    rightArmVisuals.parent = rightArmPivot;

    const rightForearm = addVmHandMesh(
      CreateCylinder(
        "primal-vm-right-forearm",
        { height: 0.44, diameterTop: 0.08, diameterBottom: 0.114, tessellation: 12 },
        this.scene,
      ),
      this.skinMat,
      rightArmVisuals,
    );
    rightForearm.position.set(0.06, -0.08, -0.14);
    rightForearm.rotation.x = Math.PI * 0.44;
    rightForearm.rotation.z = 0.22;

    const rightWrap = addVmHandMesh(
      CreateCylinder(
        "primal-vm-right-cloth",
        { height: 0.13, diameterTop: 0.094, diameterBottom: 0.104, tessellation: 12 },
        this.scene,
      ),
      this.clothMat,
      rightArmVisuals,
    );
    rightWrap.position.set(0.03, -0.04, -0.025);
    rightWrap.rotation.x = Math.PI * 0.44;
    rightWrap.rotation.z = 0.22;

    const rightBracer = addVmHandMesh(
      CreateCylinder(
        "primal-vm-right-bracer",
        { height: 0.068, diameterTop: 0.092, diameterBottom: 0.098, tessellation: 12 },
        this.scene,
      ),
      this.rawhideMat,
      rightArmVisuals,
    );
    rightBracer.position.set(0.044, -0.056, -0.088);
    rightBracer.rotation.x = Math.PI * 0.44;
    rightBracer.rotation.z = 0.22;

    // Sculpted curled right grip hand wrapping naturally around tool handles (reposed cleanly
    // into an archery string-pinch draw pose when holding the 2H Tranq Bow)
    const rightPalm = addVmHandMesh(
      CreateCapsule(
        "primal-vm-right-palm",
        {
          height: 0.094,
          radiusBottom: 0.04,
          radiusTop: 0.045,
          tessellation: 12,
          capSubdivisions: 4,
        },
        this.scene,
      ),
      this.skinMat,
      rightArmVisuals,
    );

    const rightKnuckles = addVmHandMesh(
      CreateCapsule(
        "primal-vm-right-knuckles",
        { height: 0.088, radius: 0.021, tessellation: 10, capSubdivisions: 3 },
        this.scene,
      ),
      this.skinMat,
      rightArmVisuals,
    );

    const rightFingers = addVmHandMesh(
      CreateCapsule(
        "primal-vm-right-fingers",
        { height: 0.084, radius: 0.019, tessellation: 10, capSubdivisions: 3 },
        this.scene,
      ),
      this.skinMat,
      rightArmVisuals,
    );

    const rightFingersTip = addVmHandMesh(
      CreateCapsule(
        "primal-vm-right-fingers-tip",
        { height: 0.078, radius: 0.016, tessellation: 10, capSubdivisions: 3 },
        this.scene,
      ),
      this.skinMat,
      rightArmVisuals,
    );

    const rightThumbBase = addVmHandMesh(
      CreateCapsule(
        "primal-vm-right-thumb-base",
        {
          height: 0.056,
          radiusBottom: 0.02,
          radiusTop: 0.016,
          tessellation: 10,
          capSubdivisions: 3,
        },
        this.scene,
      ),
      this.skinMat,
      rightArmVisuals,
    );

    const rightThumb = addVmHandMesh(
      CreateCapsule(
        "primal-vm-right-thumb",
        {
          height: 0.048,
          radiusBottom: 0.015,
          radiusTop: 0.012,
          tessellation: 10,
          capSubdivisions: 3,
        },
        this.scene,
      ),
      this.skinMat,
      rightArmVisuals,
    );

    const rightHandMeshes: RightHandMeshes = {
      palm: rightPalm,
      knuckles: rightKnuckles,
      fingers: rightFingers,
      fingersTip: rightFingersTip,
      thumbBase: rightThumbBase,
      thumb: rightThumb,
    };
    this.applyRightHandPose(rightHandMeshes, false);

    const makeAnchor = (id: ToolTierId): TransformNode => {
      const node = new TransformNode(`primal-vm-tool-${id}`, this.scene);
      node.parent = rightArmPivot;
      node.setEnabled(id === "fists");
      return node;
    };

    const toolAnchors: Record<ToolTierId, TransformNode> = {
      fists: makeAnchor("fists"),
      "stone-pick": makeAnchor("stone-pick"),
      "metal-pick": makeAnchor("metal-pick"),
      "stone-hatchet": makeAnchor("stone-hatchet"),
      "metal-hatchet": makeAnchor("metal-hatchet"),
      "wooden-spear": makeAnchor("wooden-spear"),
      pike: makeAnchor("pike"),
      "wooden-club": makeAnchor("wooden-club"),
      slingshot: makeAnchor("slingshot"),
      "tranq-bow": makeAnchor("tranq-bow"),
      crossbow: makeAnchor("crossbow"),
      torch: makeAnchor("torch"),
      food: makeAnchor("food"),
      bola: makeAnchor("bola"),
    };

    const makeFoodNode = (variant: FoodVariant): TransformNode => {
      const n = new TransformNode(`primal-vm-food-${variant}`, this.scene);
      n.parent = toolAnchors.food;
      return n;
    };
    this.foodNodes = { meat: makeFoodNode("meat"), berries: makeFoodNode("berries") };

    // Mount all 14 compiled .glb tools & foods (with lightweight fallbacks when headless/loading)
    const toolVisuals: ToolSlotVisual[] = [];
    for (const spec of COMPILED_TOOL_SPECS) {
      const tv: ToolSlotVisual = {
        spec,
        parent: spec.foodVariant ? this.foodNodes[spec.foodVariant] : toolAnchors[spec.toolId],
        instance: null,
        compiledMeshes: [],
        fallbacks: [],
        usingCompiled: false,
      };
      if (!this.catalog.isLoaded(spec.modelId) || !this.attachCompiledToolModel(tv)) {
        tv.fallbacks = this.buildFallbackToolMeshes(spec.toolId, tv.parent);
      }
      toolVisuals.push(tv);
    }

    return {
      root,
      leftArmPivot,
      rightArmPivot,
      rightArmVisuals,
      rightHandMeshes,
      codexCrystal,
      toolAnchors,
      toolVisuals,
    };
  }

  private attachCompiledHandsModel(): boolean {
    if (this.compiledHandsLoaded) {
      return true;
    }
    const inst = this.catalog.instantiate("survivor-hands", {
      namePrefix: "primal-vm-hands",
    });
    if (!inst) {
      return false;
    }

    const handLeft = findMatchingNode(inst.root, "SurvivorHandLeft");
    const handRightGrip = findMatchingNode(inst.root, "SurvivorHandRightGrip");
    const handRightBow = findMatchingNode(inst.root, "SurvivorHandRightBow");
    if (!handLeft || !handRightGrip || !handRightBow) {
      inst.dispose();
      return false;
    }
    const codexCrystal = findMatchingNode(handLeft, "CodexCrystal");

    const gltfRoot =
      inst.rootNodes.find((n): n is TransformNode => n instanceof TransformNode) ?? null;

    // Preserve glTF __root__ handedness/Z-forward flip (rotY = pi, scale = (1, 1, -1))
    // under both leftArmPivot and rightArmVisuals so each hand maps 1:1 to viewmodel space.
    const leftFlip = new TransformNode("primal-vm-hands-left-flip", this.scene);
    leftFlip.parent = this.leftArmPivot;
    const rightFlip = new TransformNode("primal-vm-hands-right-flip", this.scene);
    rightFlip.parent = this.rightArmVisuals;
    if (gltfRoot) {
      copyNodeTransform(leftFlip, gltfRoot);
      copyNodeTransform(rightFlip, gltfRoot);
    }

    inst.root.parent = this.viewmodelRoot;
    handLeft.parent = leftFlip;
    handLeft.position.set(0, 0, 0);
    handRightGrip.parent = rightFlip;
    handRightGrip.position.set(0, 0, 0);
    handRightBow.parent = rightFlip;
    handRightBow.position.set(0, 0, 0);

    const compiledMeshes = [...leftFlip.getChildMeshes(false), ...rightFlip.getChildMeshes(false)];
    for (let i = 0; i < compiledMeshes.length; i += 1) {
      const m = compiledMeshes[i];
      if (!m) continue;
      m.isPickable = false;
      m.doNotSyncBoundingInfo = true;
      m.alwaysSelectAsActiveMesh = true;
      m.renderingGroupId = 0;
      ensureMeshLightCap(m, 4);
    }

    for (let i = 0; i < this.fallbackHandMeshes.length; i += 1) {
      const fb = this.fallbackHandMeshes[i];
      if (fb && !fb.isDisposed()) {
        fb.dispose();
      }
    }
    this.fallbackHandMeshes.length = 0;

    this.compiledHandsInstance = inst;
    this.compiledHandsLeftFlip = leftFlip;
    this.compiledHandsRightFlip = rightFlip;
    this.compiledRightHandGrip = handRightGrip;
    this.compiledRightHandBow = handRightBow;
    this.compiledCodexCrystal = codexCrystal;
    this.compiledHandMeshes = compiledMeshes;
    this.compiledHandsLoaded = true;
    if (codexCrystal) {
      this.codexCrystalMesh = codexCrystal;
    }

    if (this.shaderWarmupViewmodelActive) {
      handRightGrip.setEnabled(true);
      handRightBow.setEnabled(true);
    } else {
      handRightGrip.setEnabled(!this.rightHandInBowDrawPose);
      handRightBow.setEnabled(this.rightHandInBowDrawPose);
    }
    return true;
  }

  private applyRightHandPose(hand: RightHandMeshes, bowDraw: boolean): void {
    if (this.compiledHandsLoaded && this.compiledRightHandGrip && this.compiledRightHandBow) {
      if (!this.shaderWarmupViewmodelActive) {
        this.compiledRightHandGrip.setEnabled(!bowDraw);
        this.compiledRightHandBow.setEnabled(bowDraw);
      }
      return;
    }
    if (bowDraw) {
      // Sleek archery string-hook / nock-pinch draw pose aligned directly behind the bowstring
      // and arrow nock (vertical palm, parallel stacked finger hooks, thumb anchor above nock)
      hand.palm.position.set(0.008, -0.01, 0.048);
      hand.palm.rotation.set(Math.PI * 0.44, -0.14, 0.22);
      hand.palm.scaling.set(0.76, 0.96, 0.86);

      hand.knuckles.position.set(-0.002, -0.004, 0.078);
      hand.knuckles.rotation.set(0.06, -0.12, 0.14);
      hand.knuckles.scaling.set(0.8, 0.8, 0.82);

      hand.fingers.position.set(-0.014, 0.009, 0.077);
      hand.fingers.rotation.set(Math.PI * 0.48, -1.18, 0.08);
      hand.fingers.scaling.set(0.76, 0.58, 0.74);

      hand.fingersTip.position.set(-0.013, -0.016, 0.075);
      hand.fingersTip.rotation.set(Math.PI * 0.48, -1.12, 0.1);
      hand.fingersTip.scaling.set(0.74, 0.56, 0.72);

      hand.thumbBase.position.set(-0.004, 0.018, 0.052);
      hand.thumbBase.rotation.set(Math.PI * 0.42, -0.32, 0.24);
      hand.thumbBase.scaling.set(0.86, 0.9, 0.84);

      hand.thumb.position.set(-0.015, 0.024, 0.073);
      hand.thumb.rotation.set(Math.PI * 0.46, -0.82, 0.08);
      hand.thumb.scaling.set(0.8, 0.74, 0.78);
      return;
    }

    // Default curled tool/weapon handle grip
    hand.palm.position.set(0.008, -0.018, 0.042);
    hand.palm.rotation.set(Math.PI * 0.45, -0.1, 0.18);
    hand.palm.scaling.set(1.06, 1.0, 0.66);

    hand.knuckles.position.set(0.022, -0.004, 0.082);
    hand.knuckles.rotation.set(0.12, 0.14, 0.08);
    hand.knuckles.scaling.set(1, 1, 1);

    hand.fingers.position.set(-0.014, -0.004, 0.094);
    hand.fingers.rotation.set(0.1, -0.22, 0.06);
    hand.fingers.scaling.set(1, 1, 1);

    hand.fingersTip.position.set(-0.036, -0.006, 0.068);
    hand.fingersTip.rotation.set(0.08, -0.18, 0.04);
    hand.fingersTip.scaling.set(1, 1, 1);

    hand.thumbBase.position.set(-0.024, 0.026, 0.046);
    hand.thumbBase.rotation.set(Math.PI * 0.42, -0.35, 0.32);
    hand.thumbBase.scaling.set(1, 1, 1);

    hand.thumb.position.set(-0.024, 0.034, 0.078);
    hand.thumb.rotation.set(Math.PI * 0.36, 0.42, -0.68);
    hand.thumb.scaling.set(1, 1, 1);
  }

  private buildThirdPersonSurvivor(): ThirdPersonSurvivorRig {
    const root = new TransformNode("primal-3p-survivor-root", this.scene);
    root.parent = this.entitiesRoot;

    const bodyPivot = new TransformNode("primal-3p-survivor-body", this.scene);
    bodyPivot.parent = root;

    const fallbackBodyMeshes: AbstractMesh[] = [];
    const toolMeshes: AbstractMesh[] = [];
    const nodes: TransformNode[] = [bodyPivot];

    const attach = (inst: AbstractMesh, parent: TransformNode): AbstractMesh => {
      inst.isPickable = false;
      inst.parent = parent;
      fallbackBodyMeshes.push(inst);
      return inst;
    };

    // Tapered athletic chest + sculpted waist bridging smoothly into shoulders & belted pelvis
    const torso = attach(this.riderTorsoProto.createInstance("primal-3p-torso"), bodyPivot);
    torso.position.set(0, 1.14, 0);
    torso.scaling.set(1.08, 1.0, 0.68);

    const waist = attach(this.survivorWaistProto.createInstance("primal-3p-waist"), bodyPivot);
    waist.position.set(0, 0.92, 0);
    waist.scaling.set(0.98, 1.0, 0.66);

    const neck = attach(this.survivorNeckProto.createInstance("primal-3p-neck"), bodyPivot);
    neck.position.set(0, 1.38, 0);

    const head = attach(this.riderHeadProto.createInstance("primal-3p-head"), bodyPivot);
    head.position.set(0, 1.52, 0.01);
    head.scaling.set(0.92, 1.08, 0.98);

    const hair = attach(this.riderHairProto.createInstance("primal-3p-hair"), bodyPivot);
    hair.position.set(0, 1.57, -0.018);
    hair.scaling.set(0.98, 0.78, 1.06);

    const bandana = attach(
      this.survivorBandanaProto.createInstance("primal-3p-bandana"),
      bodyPivot,
    );
    bandana.position.set(0, 1.55, 0.005);
    bandana.rotation.x = 0.14;
    bandana.scaling.set(0.98, 1.0, 1.04);

    const hairTail = attach(
      this.survivorHairTailProto.createInstance("primal-3p-hair-tail"),
      bodyPivot,
    );
    hairTail.position.set(0, 1.5, -0.14);
    hairTail.rotation.x = -0.68;

    // Contoured rounded pelvis + stitched leather utility belt + brass buckle
    const hips = attach(this.survivorHipProto.createInstance("primal-3p-hips"), bodyPivot);
    hips.position.set(0, 0.78, 0);
    hips.scaling.set(1.12, 0.85, 0.72);

    const belt = attach(this.survivorBeltProto.createInstance("primal-3p-belt"), bodyPivot);
    belt.position.set(0, 0.84, 0);
    belt.scaling.set(1.06, 1.0, 0.72);

    const buckle = attach(
      this.survivorBeltBuckleProto.createInstance("primal-3p-buckle"),
      bodyPivot,
    );
    buckle.position.set(0, 0.84, 0.13);

    // Sculpted rounded stitched-leather field pack + lower pouch + bedroll + leather shoulder straps
    const pack = attach(this.survivorPackProto.createInstance("primal-3p-backpack"), bodyPivot);
    pack.position.set(0, 1.09, -0.175);
    pack.scaling.set(1.12, 1.0, 0.62);

    const packPouch = attach(
      this.survivorPackPouchProto.createInstance("primal-3p-pack-pouch"),
      bodyPivot,
    );
    packPouch.position.set(0, 0.99, -0.255);
    packPouch.rotation.z = Math.PI * 0.5;
    packPouch.scaling.set(0.9, 1.0, 0.74);

    const packClasp = attach(
      this.survivorBeltBuckleProto.createInstance("primal-3p-pack-clasp"),
      bodyPivot,
    );
    packClasp.position.set(0, 1.12, -0.268);
    packClasp.scaling.set(0.75, 0.75, 0.75);

    const packRoll = attach(
      this.survivorPackRollProto.createInstance("primal-3p-pack-roll"),
      bodyPivot,
    );
    packRoll.position.set(0, 1.29, -0.175);
    packRoll.rotation.z = Math.PI * 0.5;

    for (const sx of [-1, 1] as const) {
      const strap = attach(
        this.survivorStrapProto.createInstance(`primal-3p-pack-strap-${sx < 0 ? "l" : "r"}`),
        bodyPivot,
      );
      strap.position.set(sx * 0.135, 1.14, -0.02);
      strap.scaling.set(0.26, 1.15, 0.88);
    }

    // Articulated connected legs (contoured capsule thighs + leather boot shaft + rounded hiking boot)
    const buildLeg = (side: "l" | "r", sx: -1 | 1): TransformNode => {
      const pivot = new TransformNode(`primal-3p-leg-${side}-pivot`, this.scene);
      pivot.position.set(sx * 0.112, 0.74, 0);
      pivot.parent = bodyPivot;
      nodes.push(pivot);

      const thigh = attach(
        this.survivorThighProto.createInstance(`primal-3p-thigh-${side}`),
        pivot,
      );
      thigh.position.set(0, -0.2, 0);

      const bootShaft = attach(
        this.survivorBootShaftProto.createInstance(`primal-3p-boot-shaft-${side}`),
        pivot,
      );
      bootShaft.position.set(0, -0.52, 0);

      const bootFoot = attach(
        this.survivorBootFootProto.createInstance(`primal-3p-boot-foot-${side}`),
        pivot,
      );
      bootFoot.position.set(0, -0.695, 0.045);
      bootFoot.rotation.x = Math.PI * 0.5;
      bootFoot.scaling.set(1.12, 1.0, 0.85);

      return pivot;
    };

    const leftLeg = buildLeg("l", -1);
    const rightLeg = buildLeg("r", 1);

    // Articulated connected arms (tapered deltoid tunic sleeve-cap flowing cleanly into upper arm)
    const buildArm = (side: "l" | "r", sx: -1 | 1): TransformNode => {
      const pivot = new TransformNode(`primal-3p-arm-${side}-pivot`, this.scene);
      pivot.position.set(sx * 0.205, 1.245, 0);
      pivot.parent = bodyPivot;
      nodes.push(pivot);

      const shoulder = attach(
        this.survivorShoulderProto.createInstance(`primal-3p-shoulder-${side}`),
        pivot,
      );
      shoulder.position.set(-sx * 0.008, -0.025, 0);
      shoulder.rotation.z = sx * 0.2;
      shoulder.scaling.set(0.98, 1.0, 0.96);

      const upperArm = attach(
        this.survivorUpperArmProto.createInstance(`primal-3p-upper-arm-${side}`),
        pivot,
      );
      upperArm.position.set(sx * 0.022, -0.145, 0);
      upperArm.rotation.z = sx * 0.08;

      const forearm = attach(
        this.survivorForearmProto.createInstance(`primal-3p-forearm-${side}`),
        pivot,
      );
      forearm.position.set(sx * 0.032, -0.37, 0.03);
      forearm.rotation.x = -0.18;

      const hand = attach(this.survivorHandProto.createInstance(`primal-3p-hand-${side}`), pivot);
      hand.position.set(sx * 0.034, -0.5, 0.06);

      if (side === "l") {
        const leftCodex = attach(this.riderCodexProto.createInstance("primal-3p-codex"), pivot);
        leftCodex.position.set(-0.048, -0.43, 0.055);
        leftCodex.rotation.x = Math.PI * 0.4;
      }

      return pivot;
    };

    const leftArm = buildArm("l", -1);
    const rightArm = buildArm("r", 1);

    // Right-hand tool anchor for 3rd-person survivor (lazily shows currently equipped hotbar tool)
    const rightHandToolAnchor = new TransformNode("primal-3p-hand-tool-anchor", this.scene);
    rightHandToolAnchor.position.set(0.034, -0.5, 0.08);
    rightHandToolAnchor.parent = rightArm;
    nodes.push(rightHandToolAnchor);

    const make3pToolNode = (id: ToolTierId): TransformNode => {
      const n = new TransformNode(`primal-3p-tool-${id}`, this.scene);
      n.parent = rightHandToolAnchor;
      n.setEnabled(false);
      nodes.push(n);
      return n;
    };

    const handToolNodes: Record<ToolTierId, TransformNode> = {
      fists: make3pToolNode("fists"),
      "stone-pick": make3pToolNode("stone-pick"),
      "metal-pick": make3pToolNode("metal-pick"),
      "stone-hatchet": make3pToolNode("stone-hatchet"),
      "metal-hatchet": make3pToolNode("metal-hatchet"),
      "wooden-spear": make3pToolNode("wooden-spear"),
      pike: make3pToolNode("pike"),
      "wooden-club": make3pToolNode("wooden-club"),
      slingshot: make3pToolNode("slingshot"),
      "tranq-bow": make3pToolNode("tranq-bow"),
      crossbow: make3pToolNode("crossbow"),
      torch: make3pToolNode("torch"),
      food: make3pToolNode("food"),
      bola: make3pToolNode("bola"),
    };

    const add3pMesh = (mesh: Mesh, mat: StandardMaterial, parent: TransformNode): Mesh => {
      mesh.material = mat;
      mesh.isPickable = false;
      mesh.parent = parent;
      toolMeshes.push(mesh);
      return mesh;
    };

    for (const tid of ["stone-pick", "metal-pick", "stone-hatchet", "metal-hatchet"] as const) {
      const isMetal = tid === "metal-pick" || tid === "metal-hatchet";
      const isPick = tid === "stone-pick" || tid === "metal-pick";
      const parent = handToolNodes[tid];
      const handle = add3pMesh(
        CreateCylinder(
          `primal-3p-${tid}-handle`,
          { height: 0.52, diameter: 0.04, tessellation: 6 },
          this.scene,
        ),
        this.woodMat,
        parent,
      );
      handle.position.set(0, 0.02, 0.2);
      handle.rotation.x = Math.PI * 0.45;
      const head = add3pMesh(
        CreateBox(
          `primal-3p-${tid}-head`,
          {
            width: isPick ? 0.048 : 0.04,
            height: isPick ? 0.3 : 0.18,
            depth: isPick ? 0.075 : 0.18,
          },
          this.scene,
        ),
        isMetal ? this.steelMat : this.flintMat,
        parent,
      );
      head.position.set(0, isPick ? 0.04 : 0.08, isPick ? 0.43 : 0.42);
      head.rotation.x = isPick ? -0.14 : 0;
    }

    for (const tid of ["wooden-spear", "pike"] as const) {
      const isPike = tid === "pike";
      const parent = handToolNodes[tid];
      const shaft = add3pMesh(
        CreateCylinder(
          `primal-3p-${tid}-shaft`,
          { height: 1.4, diameter: 0.036, tessellation: 6 },
          this.scene,
        ),
        isPike ? this.steelMat : this.woodMat,
        parent,
      );
      shaft.position.set(0, 0.02, 0.44);
      shaft.rotation.x = Math.PI * 0.48;
      const tip = add3pMesh(
        CreateCylinder(
          `primal-3p-${tid}-tip`,
          { height: 0.28, diameterTop: 0.004, diameterBottom: 0.056, tessellation: 4 },
          this.scene,
        ),
        isPike ? this.steelMat : this.flintMat,
        parent,
      );
      tip.position.set(0, 0.06, 1.18);
      tip.rotation.x = Math.PI * 0.48;
    }

    const club3p = add3pMesh(
      CreateCylinder(
        "primal-3p-club-body",
        { height: 0.54, diameterTop: 0.11, diameterBottom: 0.04, tessellation: 6 },
        this.scene,
      ),
      this.woodMat,
      handToolNodes["wooden-club"],
    );
    club3p.position.set(0, 0.04, 0.22);
    club3p.rotation.x = Math.PI * 0.45;

    for (const tid of ["slingshot", "tranq-bow", "crossbow"] as const) {
      const parent = handToolNodes[tid];
      const isXbow = tid === "crossbow";
      const frame = add3pMesh(
        CreateBox(
          `primal-3p-${tid}-frame`,
          {
            width: isXbow ? 0.5 : 0.06,
            height: isXbow ? 0.06 : tid === "tranq-bow" ? 0.72 : 0.3,
            depth: isXbow ? 0.48 : 0.14,
          },
          this.scene,
        ),
        isXbow ? this.steelMat : this.woodMat,
        parent,
      );
      frame.position.set(0, 0.06, 0.22);
    }

    const torchStick3p = add3pMesh(
      CreateCylinder(
        "primal-3p-torch-stick",
        { height: 0.44, diameter: 0.042, tessellation: 6 },
        this.scene,
      ),
      this.woodMat,
      handToolNodes.torch,
    );
    torchStick3p.position.set(0, 0.16, 0.12);
    torchStick3p.rotation.x = 0.35;
    const torchFlame3p = add3pMesh(
      createCrossedQuadMesh("primal-3p-torch-flame", 0.2, 0.26, 2, this.scene),
      this.torchFlameVolumetricMat,
      handToolNodes.torch,
    );
    torchFlame3p.position.set(0, 0.44, 0.2);
    this.thirdPersonTorchFlameMesh = torchFlame3p;

    const bola3p = add3pMesh(
      CreateTorus(
        "primal-3p-bola",
        { diameter: 0.24, thickness: 0.03, tessellation: 8 },
        this.scene,
      ),
      this.rawhideMat,
      handToolNodes.bola,
    );
    bola3p.position.set(0, -0.04, 0.12);

    const make3pFoodNode = (variant: FoodVariant): TransformNode => {
      const n = new TransformNode(`primal-3p-food-${variant}`, this.scene);
      n.parent = handToolNodes.food;
      n.setEnabled(variant === this.activeFoodVariant);
      nodes.push(n);
      const food3p = add3pMesh(
        CreateIcoSphere(
          `primal-3p-food-${variant}-fb`,
          { radius: 0.08, subdivisions: 0, flat: true },
          this.scene,
        ),
        this.foodMeatMat,
        n,
      );
      food3p.position.set(0, 0.02, 0.1);
      return n;
    };
    const foodNodes: Record<FoodVariant, TransformNode> = {
      meat: make3pFoodNode("meat"),
      berries: make3pFoodNode("berries"),
    };

    const shadow = this.contactShadowProto.createInstance("primal-3p-shadow");
    shadow.isPickable = false;
    shadow.parent = root;
    shadow.position.set(0, 0.04, 0);
    shadow.rotation.x = Math.PI * 0.5;
    shadow.scaling.set(0.45, 0.45, 1);

    return {
      root,
      bodyPivot,
      leftLeg,
      rightLeg,
      leftArm,
      rightArm,
      rightHandToolAnchor,
      handToolNodes,
      fallbackBodyMeshes,
      foodNodes,
      toolMeshes,
      handToolVisuals: [],
      shadowMesh: shadow,
      nodes,
      instance: null,
      compiledMeshes: [],
      animIdle: null,
      animWalk: null,
      animRun: null,
      animSwim: null,
      animAttack: null,
      activeAnimClip: "none",
      shadowCasterMesh: null,
      isShadowCaster: false,
      usingCompiled: false,
    };
  }

  private setThirdPersonShadowCaster(wantShadow: boolean): void {
    const rig = this.thirdPersonSurvivor;
    if (wantShadow === rig.isShadowCaster) {
      return;
    }
    const caster = rig.shadowCasterMesh;
    if (!caster || caster.isDisposed()) {
      rig.isShadowCaster = false;
      return;
    }
    if (wantShadow) {
      this.onAddShadowCaster?.(caster);
      rig.isShadowCaster = true;
    } else {
      this.onRemoveShadowCaster?.(caster);
      rig.isShadowCaster = false;
    }
  }

  private stopThirdPersonSurvivorAnimations(): void {
    const rig = this.thirdPersonSurvivor;
    if (rig.activeAnimClip === "none") {
      return;
    }
    rig.animIdle?.stop();
    rig.animWalk?.stop();
    rig.animRun?.stop();
    rig.animSwim?.stop();
    rig.animAttack?.stop();
    rig.activeAnimClip = "none";
  }

  private attachCompiledThirdPersonSurvivor(): boolean {
    const rig = this.thirdPersonSurvivor;
    if (rig.usingCompiled) {
      return true;
    }
    const inst = this.catalog.instantiate("survivor", {
      namePrefix: "primal-3p-survivor",
    });
    if (!inst) {
      return false;
    }

    const animIdle = findNamedAnimationGroup(inst.animationGroups, "Idle");
    const animWalk = findNamedAnimationGroup(inst.animationGroups, "Walk");
    const animRun = findNamedAnimationGroup(inst.animationGroups, "Run");
    const animSwim = findNamedAnimationGroup(inst.animationGroups, "Swim");
    const animAttack = findNamedAnimationGroup(inst.animationGroups, "Attack");
    const survivorNode =
      findMatchingNode(inst.root, "Survivor_Body") ??
      findMatchingNode(inst.root, "Survivor_Armature");
    if (!survivorNode && !animIdle && !animWalk && !animRun && !animSwim && !animAttack) {
      inst.dispose();
      return false;
    }

    for (let i = 0; i < inst.animationGroups.length; i += 1) {
      inst.animationGroups[i]?.stop();
    }
    for (const clip of [animIdle, animWalk, animRun, animSwim, animAttack]) {
      if (clip) {
        clip.enableBlending = true;
        clip.blendingSpeed = 0.16;
      }
    }

    inst.root.parent = rig.bodyPivot;
    inst.root.position.set(0, 0, 0);
    inst.root.rotation.set(0, 0, 0);
    inst.root.scaling.set(1, 1, 1);

    const compiledMeshes = inst.root.getChildMeshes(false);
    for (let i = 0; i < compiledMeshes.length; i += 1) {
      const m = compiledMeshes[i];
      if (!m) continue;
      m.isPickable = false;
      ensureMeshLightCap(m, 4);
      if (this.shaderWarmupViewmodelActive) {
        m.alwaysSelectAsActiveMesh = true;
      }
    }

    // Dispose procedural capsule/sphere fallback body meshes while keeping shadow & tool anchor
    for (let i = 0; i < rig.fallbackBodyMeshes.length; i += 1) {
      const fb = rig.fallbackBodyMeshes[i];
      if (fb && !fb.isDisposed()) {
        fb.dispose();
      }
    }
    rig.fallbackBodyMeshes.length = 0;

    // Attach 3P tool anchor to rigged Hand_R bone TransformNode (falls back to rightArm if absent)
    let handRNode = findMatchingNode(inst.root, "Hand_R");
    if (!handRNode) {
      const skeleton = inst.skeletons[0];
      if (skeleton && Array.isArray(skeleton.bones)) {
        for (let i = 0; i < skeleton.bones.length; i += 1) {
          const bone = skeleton.bones[i];
          if (bone && matchesPartSuffix(bone.name, "Hand_R")) {
            handRNode = bone.getTransformNode();
            break;
          }
        }
      }
    }
    if (handRNode) {
      const gltfRoot =
        inst.rootNodes.find((n): n is TransformNode => n instanceof TransformNode) ?? null;
      const isFlippedGltf = gltfRoot ? gltfRoot.scaling.z < 0 : false;
      rig.rightHandToolAnchor.parent = handRNode;
      rig.rightHandToolAnchor.position.set(0.025, 0.068, 0.015);
      rig.rightHandToolAnchor.rotation.set(-0.68, 0.22, Math.PI);
      rig.rightHandToolAnchor.scaling.set(isFlippedGltf ? -1 : 1, 1, 1);
    }

    const primaryMesh =
      compiledMeshes.find((m) => m.name.includes("Survivor_Body")) ?? compiledMeshes[0] ?? null;

    rig.instance = inst;
    rig.compiledMeshes = compiledMeshes;
    rig.animIdle = animIdle;
    rig.animWalk = animWalk;
    rig.animRun = animRun;
    rig.animSwim = animSwim;
    rig.animAttack = animAttack;
    rig.activeAnimClip = "none";
    rig.shadowCasterMesh = primaryMesh;
    rig.usingCompiled = true;
    if (this.lastThirdPersonVisible && !this.shaderWarmupViewmodelActive) {
      this.setThirdPersonShadowCaster(true);
    }
    return true;
  }

  private getThirdPersonAnimGroup(clip: SurvivorAnimClip): AnimationGroup | null {
    const rig = this.thirdPersonSurvivor;
    switch (clip) {
      case "idle":
        return rig.animIdle;
      case "walk":
        return rig.animWalk ?? rig.animIdle;
      case "run":
        return rig.animRun ?? rig.animWalk ?? rig.animIdle;
      case "swim":
        return rig.animSwim ?? rig.animWalk ?? rig.animIdle;
      case "attack":
        return rig.animAttack ?? rig.animIdle;
      case "none":
        return null;
    }
  }

  private syncThirdPersonSurvivor(
    snapshot: PrimalSnapshot,
    elapsedSeconds: number,
    dt: number,
  ): void {
    const gameplayShow =
      snapshot.mode !== "title" &&
      snapshot.player.mountedDinoId === null &&
      snapshot.player.cameraView === "third-person";
    const show = this.shaderWarmupViewmodelActive || gameplayShow;

    if (show !== this.lastThirdPersonVisible) {
      this.thirdPersonSurvivor.root.setEnabled(show);
      this.lastThirdPersonVisible = show;
    }
    if (!gameplayShow) {
      this.setThirdPersonShadowCaster(false);
      if (!show) {
        this.stopThirdPersonSurvivorAnimations();
      }
      return;
    }
    if (this.thirdPersonSurvivor.usingCompiled) {
      this.setThirdPersonShadowCaster(true);
    }

    const p = snapshot.player;
    const slot = snapshot.hotbar[p.selectedSlot];
    const nextTool: ToolTierId = slot && slot.unlocked ? slot.itemId : "fists";
    if (nextTool !== this.activeThirdPersonTool) {
      this.thirdPersonSurvivor.handToolNodes[this.activeThirdPersonTool].setEnabled(false);
      this.thirdPersonSurvivor.handToolNodes[nextTool].setEnabled(nextTool !== "fists");
      this.activeThirdPersonTool = nextTool;
    }

    const moved = Math.hypot(p.x - this.prevThirdPersonX, p.z - this.prevThirdPersonZ);
    this.prevThirdPersonX = p.x;
    this.prevThirdPersonZ = p.z;

    const speedEst = dt > 0 ? moved / dt : 0;
    const moving = speedEst > 0.25;

    this.thirdPersonSurvivor.root.position.set(p.x, p.y, p.z);
    this.thirdPersonSurvivor.root.rotation.y = p.yaw;

    if (this.thirdPersonSurvivor.usingCompiled) {
      const rig = this.thirdPersonSurvivor;
      const crouchDrop = p.crouching && !p.underwater ? -0.22 : 0;
      rig.bodyPivot.position.y =
        crouchDrop + (p.inWater ? Math.sin(elapsedSeconds * 3.2) * 0.04 : 0);
      rig.bodyPivot.rotation.x = p.crouching && !p.underwater && !p.inWater ? 0.18 : 0;

      const desiredClip: SurvivorAnimClip =
        p.underwater || p.inWater
          ? "swim"
          : p.swingProgress > 0.02 && !NO_MELEE_SWING_TOOLS.has(nextTool)
            ? "attack"
            : moving && p.sprinting
              ? "run"
              : moving
                ? "walk"
                : "idle";

      if (desiredClip !== rig.activeAnimClip) {
        const prevGroup = this.getThirdPersonAnimGroup(rig.activeAnimClip);
        const nextGroup = this.getThirdPersonAnimGroup(desiredClip);
        if (prevGroup && prevGroup !== nextGroup) {
          prevGroup.stop();
        }
        if (nextGroup) {
          const speedRatio =
            desiredClip === "attack"
              ? 1.25
              : desiredClip === "run"
                ? 1.15
                : desiredClip === "walk"
                  ? 1.05
                  : 1.0;
          nextGroup.start(true, speedRatio);
        }
        rig.activeAnimClip = desiredClip;
      }
    } else {
      if (moving && dt > 0) {
        const freq = p.sprinting ? 11.5 : 7.5;
        this.thirdPersonStridePhase = (this.thirdPersonStridePhase + dt * freq) % (Math.PI * 200);
      }

      const stride = moving ? Math.sin(this.thirdPersonStridePhase) * 0.52 : 0;
      const bob = moving ? Math.abs(Math.sin(this.thirdPersonStridePhase)) * 0.06 : 0;
      const swing = Math.sin(p.swingProgress * Math.PI);
      const crouchDrop = p.crouching && !p.underwater ? -0.34 : 0;

      this.thirdPersonSurvivor.bodyPivot.position.y =
        bob + crouchDrop + (p.inWater ? Math.sin(elapsedSeconds * 3.2) * 0.04 : 0);
      this.thirdPersonSurvivor.bodyPivot.rotation.x = p.underwater ? 0.55 : p.crouching ? 0.22 : 0;

      this.thirdPersonSurvivor.leftLeg.rotation.x = stride;
      this.thirdPersonSurvivor.rightLeg.rotation.x = -stride;
      this.thirdPersonSurvivor.leftArm.rotation.x = -stride * 0.7;
      this.thirdPersonSurvivor.rightArm.rotation.x = stride * 0.7 - swing * 1.15;
    }

    if (nextTool === "torch" && this.torchFlameLit && this.thirdPersonTorchFlameMesh) {
      const phase = elapsedSeconds * 15.5;
      const sx = 0.94 + Math.cos(phase * 0.8) * 0.09;
      const sy = 0.96 + Math.sin(phase) * 0.14;
      this.thirdPersonTorchFlameMesh.scaling.set(sx, sy, sx);
    }
  }

  private syncViewmodel(
    snapshot: PrimalSnapshot,
    elapsedSeconds: number,
    hideViewmodel: boolean,
    aimDrawProgress: number,
  ): void {
    const shouldShow =
      this.shaderWarmupViewmodelActive ||
      (!hideViewmodel &&
        snapshot.mode !== "title" &&
        snapshot.player.mountedDinoId === null &&
        snapshot.player.cameraView !== "third-person");

    if (shouldShow !== this.lastViewmodelVisible) {
      this.viewmodelRoot.setEnabled(shouldShow);
      this.lastViewmodelVisible = shouldShow;
    }
    if (!shouldShow) {
      return;
    }

    const slot = snapshot.hotbar[snapshot.player.selectedSlot];
    const nextTool: ToolTierId = slot && slot.unlocked ? slot.itemId : "fists";
    if (nextTool !== this.activeTool) {
      const prevAnchor = this.toolAnchors[this.activeTool];
      prevAnchor.position.set(0, 0, 0);
      prevAnchor.rotation.set(0, 0, 0);
      prevAnchor.scaling.set(1, 1, 1);
      if (!this.shaderWarmupViewmodelActive) {
        prevAnchor.setEnabled(false);
      }
      this.toolAnchors[nextTool].setEnabled(true);
      this.activeTool = nextTool;
    }

    // Smooth walk / sprint bob
    const bobSpeed = snapshot.player.sprinting ? 11.5 : 6.2;
    const bobAmp = snapshot.player.sprinting ? 0.022 : 0.011;
    const bobY = Math.sin(elapsedSeconds * bobSpeed) * bobAmp;
    const bobX = Math.cos(elapsedSeconds * bobSpeed * 0.5) * bobAmp * 0.7;

    // Swing / Bow+Crossbow+Slingshot Draw Pullback / Spear+Pike thrust / Bola whirl animation
    const swing = Math.sin(snapshot.player.swingProgress * Math.PI);
    const isBow = nextTool === "tranq-bow";
    const isRanged = isBow || nextTool === "crossbow" || nextTool === "slingshot";
    const isSpear = nextTool === "wooden-spear" || nextTool === "pike";
    const isBola = nextTool === "bola";
    const draw = isRanged ? Math.max(0, Math.min(1, aimDrawProgress)) : 0;
    const fullDrawTremor =
      draw > 0.9 ? Math.sin(elapsedSeconds * 34) * 0.0022 * ((draw - 0.9) / 0.1) : 0;

    // Beach wake-up / level-up Wrist Codex wrist inspect animation
    const awake = Math.sin(Math.max(0, Math.min(1, snapshot.player.awakeningProgress)) * Math.PI);

    const rightX =
      0.34 +
      bobX * (1 - draw * 0.65) -
      (isBow ? 0.1 + draw * 0.08 : isRanged ? 0.06 + draw * 0.1 : 0) -
      swing * (isRanged ? 0.02 : 0.12) +
      fullDrawTremor;
    const rightY =
      -0.31 +
      bobY * (1 - draw * 0.65) +
      (isBow ? 0.08 + draw * 0.05 : isRanged ? 0.05 + draw * 0.05 : 0) -
      swing * (isRanged ? 0.02 : 0.05) -
      awake * 0.14;
    const rightZ =
      0.62 -
      (isBow ? swing * 0.08 + draw * 0.12 : isRanged ? swing * 0.1 + draw * 0.14 : -swing * 0.14);

    this.rightArmPivot.position.set(rightX, rightY, rightZ);
    this.rightArmPivot.rotation.set(
      isRanged ? -swing * 0.18 - draw * 0.06 : isSpear ? -swing * 0.35 : swing * 0.92,
      -swing * (isRanged ? 0.08 : 0.45) + draw * 0.08,
      swing * (isRanged ? 0.04 : 0.25) - draw * 0.05,
    );

    // Repose right hand cleanly for 2H Tranq Bow string-pinch draw vs default handle grip (zero allocs)
    if (isBow !== this.rightHandInBowDrawPose) {
      this.rightHandInBowDrawPose = isBow;
      this.applyRightHandPose(this.rightHandMeshes, isBow);
      if (!isBow) {
        this.rightArmVisuals.position.set(0, 0, 0);
        this.rightArmVisuals.rotation.set(0, 0, 0);
      } else {
        this.rightArmVisuals.rotation.set(0.04, -0.1, 0.08);
      }
    }
    if (isBow) {
      this.rightArmVisuals.position.set(0.004, 0.042, -0.058 - draw * 0.132);
    }

    // Drive bowstring flex & arrow/bolt/band pullback smoothly on Tranq Bow, Crossbow & Slingshot.
    // Single-mesh AI tools (0 named BowString/SlingshotBands children) use subtle whole-anchor tension flex.
    if (isRanged) {
      const drawParts = this.drawablePartsByTool.get(nextTool);
      if (drawParts && drawParts.length > 0) {
        const pullOffset = draw * 0.16;
        for (let i = 0; i < drawParts.length; i += 1) {
          const ref = drawParts[i];
          if (!ref || ref.node.isDisposed()) continue;
          ref.node.position.z = ref.baseZ - (ref.isString ? pullOffset * 0.85 : pullOffset);
          if (ref.isString) {
            ref.node.scaling.z = ref.baseScaleZ * (1 + draw * 0.18);
          }
        }
      } else {
        const rangedAnchor = this.toolAnchors[nextTool];
        rangedAnchor.position.set(0, 0, -draw * 0.025);
        rangedAnchor.rotation.set(-draw * 0.04, 0, 0);
        // A crossbow is rigid while shouldered; only bow limbs flex.
        if (isBow) {
          rangedAnchor.scaling.set(1 + draw * 0.028, 1 - draw * 0.024, 1 + draw * 0.055);
        }
      }
    }

    // Spin held Bola smoothly during idle sway & fast whirl when throwing
    if (isBola) {
      const bolaAnchor = this.toolAnchors.bola;
      bolaAnchor.rotation.z =
        swing > 0.01 ? elapsedSeconds * 16 : Math.sin(elapsedSeconds * 3.1) * 0.22;
    }

    // Left Forearm: two-handed bow riser grip for Tranq Bow, support grip for ranged, or balanced off-hand / Codex inspect
    if (isBow) {
      const gripBlend = 1 - awake;
      const bowLeftX = rightX - 0.233;
      const bowLeftY = rightY - 0.032;
      const bowLeftZ = rightZ + 0.016;
      const inspectX = -0.34 - bobX + awake * 0.27;
      const inspectY = -0.34 + bobY * 0.8 + awake * 0.25;
      const inspectZ = 0.56 - awake * 0.08;
      this.leftArmPivot.position.set(
        inspectX + (bowLeftX - inspectX) * gripBlend,
        inspectY + (bowLeftY - inspectY) * gripBlend,
        inspectZ + (bowLeftZ - inspectZ) * gripBlend,
      );
      this.leftArmPivot.rotation.set(
        awake * -0.5 + (-0.08 - draw * 0.04) * gripBlend,
        awake * 0.72 + (0.54 + draw * 0.06) * gripBlend,
        awake * -0.4 + 0.14 * gripBlend,
      );
    } else {
      const bowLift = isRanged ? 0.1 + draw * 0.06 : 0;
      this.leftArmPivot.position.set(
        -0.34 - bobX + awake * 0.27 + (isRanged ? 0.18 + draw * 0.12 : 0),
        -0.34 + bobY * 0.8 + awake * 0.25 + bowLift,
        0.56 - awake * 0.08 + (isRanged ? 0.08 - draw * 0.14 : 0),
      );
      this.leftArmPivot.rotation.set(
        awake * -0.5 + (isRanged ? -0.16 - draw * 0.06 : 0),
        awake * 0.72 + (isRanged ? 0.36 + draw * 0.16 : 0),
        awake * -0.4,
      );
    }

    // Subtle Wrist Codex pulse when inspecting or leveling up
    const codexPulse = 1 + awake * 0.18 + Math.sin(elapsedSeconds * 3.6) * 0.04;
    if (this.compiledHandsLoaded && this.compiledCodexCrystal) {
      this.compiledCodexCrystal.scaling.setAll(codexPulse);
    } else if (!this.codexCrystalMesh.isDisposed()) {
      this.codexCrystalMesh.scaling.set(0.64 * codexPulse, 1.0, 1.32 * codexPulse);
    }

    // Flicker & sway merged 3-quad additive 1P torch flame + batched ThinInstance rising orange-gold embers
    if (nextTool === "torch" && this.torchFlameLit && this.torchFlameRig) {
      const flameMesh = this.torchFlameRig.flameMesh;
      const scaleY =
        0.92 + Math.sin(elapsedSeconds * 14.5) * 0.12 + Math.sin(elapsedSeconds * 21.2) * 0.04;
      const scaleX = 0.94 + Math.cos(elapsedSeconds * 11.2) * 0.08;
      flameMesh.scaling.set(scaleX, scaleY, scaleX);
      flameMesh.rotation.z = Math.sin(elapsedSeconds * 7.5) * 0.055;
      flameMesh.rotation.x = Math.cos(elapsedSeconds * 6.2) * 0.04;

      const emberMatrices = this.torchFlameRig.emberMatrices;
      const emberCount = this.torchFlameRig.emberCount;
      for (let i = 0; i < emberCount; i += 1) {
        const speed = 0.72 + (i % 3) * 0.24;
        const t = (elapsedSeconds * speed + i * 0.173) % 1;
        const angle = elapsedSeconds * (2.6 + (i % 2) * 1.1) + i * 1.35;
        const radius = 0.012 + t * 0.042;
        const fadeScale = Math.sin(t * Math.PI);
        const s = Math.max(0.05, fadeScale * (0.75 + (i % 3) * 0.2));
        writeUniformScalePosToBuffer(
          emberMatrices,
          i,
          Math.cos(angle) * radius,
          0.045 + t * 0.34,
          Math.sin(angle) * radius,
          s,
        );
      }
      this.torchFlameRig.embersMesh.thinInstanceBufferUpdated("matrix");
    }
  }

  private createProjectileVisual(proj: ProjectileSnapshot): ProjectileVisual {
    const root = new TransformNode(`primal-proj-${proj.id}`, this.scene);
    root.parent = this.entitiesRoot;
    const meshes: AbstractMesh[] = [];

    if (proj.kind === "spear") {
      const shaft = this.projSpearShaftProto.createInstance(`primal-proj-spear-shaft-${proj.id}`);
      shaft.rotation.x = Math.PI * 0.5;
      shaft.isPickable = false;
      shaft.parent = root;

      const tip = this.projSpearTipProto.createInstance(`primal-proj-spear-tip-${proj.id}`);
      tip.position.z = 0.82;
      tip.rotation.x = Math.PI * 0.5;
      tip.isPickable = false;
      tip.parent = root;
      meshes.push(shaft, tip);
    } else if (proj.kind === "tranq-arrow") {
      const shaft = this.projArrowShaftProto.createInstance(`primal-proj-arrow-shaft-${proj.id}`);
      shaft.rotation.x = Math.PI * 0.5;
      shaft.isPickable = false;
      shaft.parent = root;

      const tip = this.projArrowTipProto.createInstance(`primal-proj-arrow-tip-${proj.id}`);
      tip.position.z = 0.4;
      tip.rotation.x = Math.PI * 0.5;
      tip.isPickable = false;
      tip.parent = root;
      meshes.push(shaft, tip);
    } else if (proj.kind === "venom") {
      const glob = this.projVenomProto.createInstance(`primal-proj-venom-${proj.id}`);
      glob.isPickable = false;
      glob.parent = root;
      meshes.push(glob);
    } else if (proj.kind === "bola") {
      const cord = this.projBolaCordProto.createInstance(`primal-proj-bola-cord-${proj.id}`);
      cord.rotation.z = Math.PI * 0.5;
      cord.isPickable = false;
      cord.parent = root;
      meshes.push(cord);

      for (const sx of [-1, 1] as const) {
        const weight = this.bolaWeightProto.createInstance(
          `primal-proj-bola-weight-${proj.id}-${sx < 0 ? "l" : "r"}`,
        );
        weight.position.set(sx * 0.36, 0, 0);
        weight.isPickable = false;
        weight.parent = root;
        meshes.push(weight);
      }
    } else {
      const stone = this.projStoneProto.createInstance(`primal-proj-stone-${proj.id}`);
      stone.isPickable = false;
      stone.parent = root;
      meshes.push(stone);
    }

    return { id: proj.id, kind: proj.kind, root, meshes };
  }

  private syncProjectiles(
    projectiles: readonly ProjectileSnapshot[],
    elapsedSeconds: number,
  ): void {
    if (projectiles.length === 0 && this.projectileVisuals.size === 0) {
      return;
    }

    this.activeProjectileIds.clear();

    for (let i = 0; i < projectiles.length; i += 1) {
      const p = projectiles[i];
      if (!p) continue;
      this.activeProjectileIds.add(p.id);

      let visual = this.projectileVisuals.get(p.id);
      if (!visual) {
        visual = this.createProjectileVisual(p);
        this.projectileVisuals.set(p.id, visual);
      }

      visual.root.position.set(p.x, p.y, p.z);
      if (p.kind === "spear" || p.kind === "tranq-arrow") {
        const horiz = Math.hypot(p.vx, p.vz) || 0.001;
        visual.root.rotation.y = Math.atan2(p.vx, p.vz);
        visual.root.rotation.x = -Math.atan2(p.vy, horiz);
      } else if (p.kind === "bola") {
        visual.root.rotation.y = elapsedSeconds * 18;
        visual.root.rotation.x = 0.22;
      } else {
        visual.root.rotation.x = elapsedSeconds * 8;
        visual.root.rotation.y = elapsedSeconds * 6;
      }
    }

    for (const [id, visual] of this.projectileVisuals) {
      if (!this.activeProjectileIds.has(id)) {
        for (const m of visual.meshes) {
          m.dispose();
        }
        visual.root.dispose();
        this.projectileVisuals.delete(id);
      }
    }
  }

  private syncDroppedSpears(droppedSpears: readonly DroppedSpearSnapshot[]): void {
    if (droppedSpears.length === 0 && this.droppedSpearVisuals.size === 0) {
      return;
    }

    this.activeDroppedSpearIds.clear();

    for (let i = 0; i < droppedSpears.length; i += 1) {
      const s = droppedSpears[i];
      if (!s) continue;
      this.activeDroppedSpearIds.add(s.id);

      let visual = this.droppedSpearVisuals.get(s.id);
      if (!visual) {
        const root = new TransformNode(`primal-dropped-spear-${s.id}`, this.scene);
        root.parent = this.entitiesRoot;
        const shaft = this.projSpearShaftProto.createInstance(`primal-dropped-spear-shaft-${s.id}`);
        shaft.rotation.x = Math.PI * 0.5;
        shaft.isPickable = false;
        shaft.parent = root;

        const tip = this.projSpearTipProto.createInstance(`primal-dropped-spear-tip-${s.id}`);
        tip.position.z = 0.82;
        tip.rotation.x = Math.PI * 0.5;
        tip.isPickable = false;
        tip.parent = root;

        visual = { id: s.id, kind: "spear", root, meshes: [shaft, tip] };
        this.droppedSpearVisuals.set(s.id, visual);
      }

      visual.root.position.set(s.x, s.y, s.z);
      visual.root.rotation.y = s.yaw;
      visual.root.rotation.x = s.pitch;
    }

    for (const [id, visual] of this.droppedSpearVisuals) {
      if (!this.activeDroppedSpearIds.has(id)) {
        for (const m of visual.meshes) {
          m.dispose();
        }
        visual.root.dispose();
        this.droppedSpearVisuals.delete(id);
      }
    }
  }

  private detectNodeImpactBursts(snapshot: PrimalSnapshot): void {
    const nodes = snapshot.nodes;
    if (nodes === this.lastNodesRef && !this.hadActiveNodeShake) {
      return;
    }
    this.lastNodesRef = nodes;
    let anyShake = false;
    for (let i = 0; i < nodes.length; i += 1) {
      const node = nodes[i];
      if (!node) continue;
      if (node.hitShake > 0) {
        anyShake = true;
        const prev = this.nodeLastShake.get(node.id) ?? 0;
        if (node.hitShake > prev + 0.18) {
          const kind: BurstKind =
            node.kind === "palm-tree"
              ? "wood"
              : node.kind === "berry-bush"
                ? "leaf"
                : node.kind === "metal-node"
                  ? "gold"
                  : node.kind === "silica-pearl"
                    ? "cyan"
                    : "stone";
          this.spawnBurst(
            node.x,
            node.y + (node.kind === "palm-tree" ? 1.35 : 0.7),
            node.z,
            kind,
            node.kind === "metal-node" ? 7 : 5,
            node.kind === "silica-pearl" ? -1.8 : 10,
          );
        }
        if (node.hitShake !== prev) {
          this.nodeLastShake.set(node.id, node.hitShake);
        }
      } else if (this.nodeLastShake.size > 0 && this.nodeLastShake.has(node.id)) {
        this.nodeLastShake.delete(node.id);
      }
    }
    this.hadActiveNodeShake = anyShake;
  }

  private spawnBurst(
    x: number,
    y: number,
    z: number,
    kind: BurstKind,
    count: number,
    gravity = 11,
  ): void {
    const mat = this.burstMats[kind];
    const isTorpor = kind === "torpor";
    const isHarvest = kind === "wood" || kind === "stone" || kind === "leaf" || kind === "gold";
    let awayX = 0;
    let awayZ = 1;
    let latX = -1;
    let latZ = 0;
    if (isTorpor || isHarvest) {
      const toBurstX = x - this.camera.position.x;
      const toBurstZ = z - this.camera.position.z;
      const distXZ = Math.hypot(toBurstX, toBurstZ);
      if (distXZ > 0.01) {
        awayX = toBurstX / distXZ;
        awayZ = toBurstZ / distXZ;
        latX = -awayZ;
        latZ = awayX;
      }
    }

    for (let i = 0; i < count; i += 1) {
      const slot = this.particles[this.particleCursor];
      this.particleCursor = (this.particleCursor + 1) % MAX_PARTICLES;
      if (!slot) continue;

      slot.active = true;
      slot.gravity = gravity;
      slot.age = 0;
      if (isTorpor) {
        // Fan compact translucent torpor motes laterally/upward away from the camera ray
        // so close-range KO bursts never fly into the camera lens or obstruct the reticle.
        const frac = count > 1 ? i / (count - 1) - 0.5 : 0;
        const spreadAngle = frac * Math.PI * 0.92;
        const cosA = Math.cos(spreadAngle);
        const sinA = Math.sin(spreadAngle);
        const speed = 0.75 + (this.particleCursor % 3) * 0.28;
        slot.x = x + awayX * 0.16;
        slot.y = y;
        slot.z = z + awayZ * 0.16;
        slot.vx = (awayX * cosA + latX * sinA) * speed;
        slot.vy = 0.95 + (i % 3) * 0.35;
        slot.vz = (awayZ * cosA + latZ * sinA) * speed;
        slot.lifetime = 0.32 + (i % 3) * 0.08;
        slot.scale = 0.22 + (i % 3) * 0.08;
      } else if (isHarvest) {
        // Bias harvest splinters/chips toward the left/right flanks of the node surface and
        // fan velocities laterally + upward perpendicular to the camera-to-burst ray so chips
        // never fly straight into the 1P camera lens or cover the crosshair at close range.
        const sideSign = i % 2 === 0 ? 1 : -1;
        const latOffset = sideSign * (0.26 + (i % 3) * 0.08);
        const latSpeed = sideSign * (1.35 + (this.particleCursor % 3) * 0.45);
        const awaySpeed = 0.24 + (i % 3) * 0.16;
        slot.x = x + latX * latOffset + awayX * 0.06;
        slot.y = y + ((i % 3) - 1) * 0.12;
        slot.z = z + latZ * latOffset + awayZ * 0.06;
        slot.vx = latX * latSpeed + awayX * awaySpeed;
        slot.vy = (gravity < 0 ? 1.55 : 1.95) + (i % 3) * 0.55;
        slot.vz = latZ * latSpeed + awayZ * awaySpeed;
        slot.lifetime = (gravity < 0 ? 0.68 : 0.36) + (i % 3) * 0.08;
        slot.scale = 0.24 + (i % 3) * 0.08;
      } else {
        const angle = (i / Math.max(1, count)) * Math.PI * 2 + this.particleCursor * 0.45;
        const speed = 1.5 + (this.particleCursor % 4) * 0.65;
        slot.x = x;
        slot.y = y;
        slot.z = z;
        slot.vx = Math.cos(angle) * speed;
        slot.vy = (gravity < 0 ? 1.6 : 2.2) + (i % 3) * 0.8;
        slot.vz = Math.sin(angle) * speed;
        slot.lifetime = (gravity < 0 ? 0.75 : 0.4) + (i % 3) * 0.1;
        slot.scale = 0.8 + (i % 2) * 0.35;
      }
      slot.mesh.material = mat;
      slot.mesh.position.set(slot.x, slot.y, slot.z);
      this.applyParticleScale(slot, slot.scale);
      slot.mesh.setEnabled(true);
    }
  }

  private spawnRing(
    x: number,
    y: number,
    z: number,
    kind: RingEffectKind,
    startScale: number,
    endScale: number,
    lifetime: number,
    riseSpeed: number,
  ): void {
    const ring = this.vfxRings[this.ringCursor];
    this.ringCursor = (this.ringCursor + 1) % MAX_VFX_RINGS;
    if (!ring) return;

    ring.active = true;
    ring.age = 0;
    ring.lifetime = lifetime;
    ring.startScale = startScale;
    ring.endScale = endScale;
    ring.riseSpeed = riseSpeed;
    ring.baseY = y;
    ring.mesh.material = this.ringEffectMats[kind];
    ring.mesh.position.set(x, y, z);
    ring.mesh.scaling.set(startScale, 0.5, startScale);
    ring.mesh.visibility = 0.85;
    ring.mesh.setEnabled(true);
  }

  private stepParticles(dt: number): void {
    if (dt <= 0) {
      return;
    }
    for (let i = 0; i < this.particles.length; i += 1) {
      const p = this.particles[i];
      if (!p || !p.active) continue;
      p.age += dt;
      if (p.age >= p.lifetime) {
        p.active = false;
        p.mesh.setEnabled(false);
        continue;
      }
      p.vy -= p.gravity * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      const remain = 1 - p.age / p.lifetime;
      p.mesh.position.set(p.x, p.y, p.z);
      this.applyParticleScale(p, p.scale * remain);
      p.mesh.rotation.y += dt * 5;
    }
  }

  /** Caps the on-screen size of a chip near the camera and hides it right in front of the lens. */
  private applyParticleScale(p: ImpactParticle, scale: number): void {
    const cam = this.camera.position;
    const dist = Math.hypot(p.x - cam.x, p.y - cam.y, p.z - cam.z);
    const s =
      dist < PARTICLE_NEAR_HIDE_DISTANCE
        ? 0
        : Math.min(
            scale,
            (dist - PARTICLE_NEAR_HIDE_DISTANCE * 0.5) * PARTICLE_MAX_SCALE_PER_METRE,
          );
    p.mesh.scaling.set(s, s, s);
  }

  private buildBubbleSwarm(): BubbleSwarm {
    const tex = createBubbleTexture(this.scene);
    this.vfxTextures.push(tex);
    const mat = new StandardMaterial("primal-bubble-mat", this.scene);
    mat.disableLighting = true;
    mat.diffuseColor = COLOR_BLACK.clone();
    mat.specularColor = COLOR_BLACK.clone();
    mat.emissiveColor = new Color3(0.78, 0.95, 1);
    mat.diffuseTexture = tex;
    mat.useAlphaFromDiffuseTexture = true;
    mat.backFaceCulling = false;
    mat.disableDepthWrite = true;
    mat.freeze();
    this.materials.push(mat);

    const mesh = CreatePlane("primal-breath-bubbles", { size: 2 }, this.scene);
    mesh.material = mat;
    mesh.isPickable = false;
    mesh.applyFog = false;
    mesh.doNotSyncBoundingInfo = true;
    mesh.alwaysSelectAsActiveMesh = true;
    mesh.parent = this.entitiesRoot;
    const matrices = new Float32Array(MAX_BUBBLES * 16);
    const colors = new Float32Array(MAX_BUBBLES * 4);
    mesh.thinInstanceSetBuffer("matrix", matrices, 16, false);
    mesh.thinInstanceSetBuffer("color", colors, 4, false);
    mesh.thinInstanceCount = 0;
    mesh.isVisible = false;
    return {
      mesh,
      matrices,
      colors,
      x: new Float32Array(MAX_BUBBLES),
      y: new Float32Array(MAX_BUBBLES),
      z: new Float32Array(MAX_BUBBLES),
      vx: new Float32Array(MAX_BUBBLES),
      vy: new Float32Array(MAX_BUBBLES),
      vz: new Float32Array(MAX_BUBBLES),
      age: new Float32Array(MAX_BUBBLES),
      lifetime: new Float32Array(MAX_BUBBLES),
      radius: new Float32Array(MAX_BUBBLES),
    };
  }

  /**
   * Releases small bubbles from the mouth. In first person they start low on the left and right
   * edges of the view, clear of the reticle; in third person they leave the survivor's face.
   */
  private spawnBubbles(snapshot: PrimalSnapshot, count: number): void {
    const p = snapshot.player;
    const firstPerson = p.cameraView !== "third-person" && p.mountedDinoId === null;
    const b = this.bubbles;
    const fx = Math.sin(p.yaw);
    const fz = Math.cos(p.yaw);
    const cam = this.camera.position;
    for (let i = 0; i < count; i += 1) {
      const slot = this.bubbleCursor;
      this.bubbleCursor = (this.bubbleCursor + 1) % MAX_BUBBLES;
      this.bubbleSequence = (this.bubbleSequence + 1) % 4096;
      const seq = this.bubbleSequence;
      const r1 = (seq * 0.618034) % 1;
      const r2 = (seq * 0.754878) % 1;
      const r3 = (seq * 0.569841) % 1;
      const side = seq % 2 === 0 ? 1 : -1;
      const lateral = firstPerson ? side * (0.46 + r1 * 0.34) : side * r1 * 0.12;
      const ahead = firstPerson ? 0.78 + r2 * 0.4 : 0.42 + r2 * 0.12;
      const originX = firstPerson ? cam.x : p.x;
      const originY = firstPerson ? cam.y - 0.34 - r3 * 0.16 : p.y + 1.02 + r3 * 0.1;
      const originZ = firstPerson ? cam.z : p.z;
      b.x[slot] = originX + fx * ahead + fz * lateral;
      b.y[slot] = originY;
      b.z[slot] = originZ + fz * ahead - fx * lateral;
      b.vx[slot] = this.playerVelX * 0.9 + fz * side * 0.06;
      b.vy[slot] = 0.34 + r2 * 0.26;
      b.vz[slot] = this.playerVelZ * 0.9 - fx * side * 0.06;
      b.age[slot] = -r3 * 0.35;
      b.lifetime[slot] = 1.1 + r1 * 0.6;
      b.radius[slot] = 0.006 + r2 * r2 * 0.013;
    }
  }

  private stepBubbles(dt: number): void {
    if (dt <= 0 || this.shaderWarmupViewmodelActive) {
      return;
    }
    const b = this.bubbles;
    const view = this.camera.getWorldMatrix().m;
    const cam = this.camera.position;
    const drag = Math.max(0, 1 - dt * 0.7);
    let drawn = 0;
    for (let i = 0; i < MAX_BUBBLES; i += 1) {
      const lifetime = b.lifetime[i] ?? 0;
      if (lifetime <= 0) continue;
      const age = (b.age[i] ?? 0) + dt;
      b.age[i] = age;
      const vx = (b.vx[i] ?? 0) * drag;
      const vz = (b.vz[i] ?? 0) * drag;
      const vy = Math.min(0.9, (b.vy[i] ?? 0) + dt * 0.35);
      b.vx[i] = vx;
      b.vy[i] = vy;
      b.vz[i] = vz;
      const wobble = Math.sin(age * 7 + i * 1.7) * 0.05;
      const x = (b.x[i] ?? 0) + (vx + wobble) * dt;
      const y = (b.y[i] ?? 0) + (age > 0 ? vy * dt : 0);
      const z = (b.z[i] ?? 0) + (vz - wobble) * dt;
      b.x[i] = x;
      b.y[i] = y;
      b.z[i] = z;
      if (age >= lifetime || y >= WATER_Y) {
        b.lifetime[i] = 0;
        continue;
      }
      if (age <= 0) continue;

      const dist = Math.hypot(x - cam.x, y - cam.y, z - cam.z);
      const near = Math.max(
        0,
        Math.min(
          1,
          (dist - BUBBLE_NEAR_FADE_START) / (BUBBLE_NEAR_FADE_END - BUBBLE_NEAR_FADE_START),
        ),
      );
      const fade = near * Math.min(1, age * 8) * Math.min(1, (lifetime - age) * 3);
      if (fade <= 0.01) continue;
      const size = (b.radius[i] ?? 0) * (1 + age * 0.25);
      const m = drawn * 16;
      for (let axis = 0; axis < 3; axis += 1) {
        for (let c = 0; c < 3; c += 1) {
          b.matrices[m + axis * 4 + c] = (view[axis * 4 + c] ?? 0) * size;
        }
        b.matrices[m + axis * 4 + 3] = 0;
      }
      b.matrices[m + 12] = x;
      b.matrices[m + 13] = y;
      b.matrices[m + 14] = z;
      b.matrices[m + 15] = 1;
      const col = drawn * 4;
      b.colors[col] = 1;
      b.colors[col + 1] = 1;
      b.colors[col + 2] = 1;
      b.colors[col + 3] = fade;
      drawn += 1;
    }
    if (drawn > 0) {
      b.mesh.thinInstanceCount = drawn;
      b.mesh.thinInstanceBufferUpdated("matrix");
      b.mesh.thinInstanceBufferUpdated("color");
    }
    const visible = drawn > 0;
    if (visible !== b.mesh.isVisible) {
      b.mesh.isVisible = visible;
      if (!visible) {
        b.mesh.thinInstanceCount = 0;
      }
    }
  }

  private stepVfxRings(dt: number): void {
    if (dt <= 0) {
      return;
    }
    for (let i = 0; i < this.vfxRings.length; i += 1) {
      const r = this.vfxRings[i];
      if (!r || !r.active) continue;
      r.age += dt;
      if (r.age >= r.lifetime) {
        r.active = false;
        r.mesh.setEnabled(false);
        continue;
      }
      const t = r.age / r.lifetime;
      const scale = r.startScale + (r.endScale - r.startScale) * t;
      const fade = (1 - t) * (1 - t);
      r.mesh.position.y = r.baseY + r.riseSpeed * r.age;
      r.mesh.scaling.set(scale, 0.5, scale);
      r.mesh.visibility = Math.max(0.02, 0.78 * fade);
    }
  }

  private stepLevelUpPillar(dt: number, snapshot: PrimalSnapshot): void {
    if (this.levelUpPillarLifetime <= 0 || dt <= 0) {
      return;
    }
    this.levelUpPillarAge += dt;
    if (this.levelUpPillarAge >= this.levelUpPillarLifetime) {
      this.levelUpPillarLifetime = 0;
      this.levelUpPillar.setEnabled(false);
      return;
    }
    const t = this.levelUpPillarAge / this.levelUpPillarLifetime;
    const widthScale = 1 + t * 0.85;
    const fade = Math.max(0.05, 0.85 * (1 - t));
    this.levelUpPillar.position.set(snapshot.player.x, snapshot.player.y + 6.8, snapshot.player.z);
    this.levelUpPillar.scaling.set(widthScale, 1 + t * 0.25, widthScale);
    this.levelUpPillar.rotation.y += dt * 1.4;
    this.levelUpPillar.visibility = fade;

    if (this.skyBeamTex && this.ownsSkyBeamTex) {
      this.skyBeamTex.vOffset = (this.skyBeamTex.vOffset - dt * 1.35) % 1;
    }
    for (let i = 0; i < this.levelUpPillarRibbons.length; i += 1) {
      const rib = this.levelUpPillarRibbons[i];
      if (!rib) continue;
      rib.visibility = fade * (i < 2 ? 0.9 : 1.0);
    }
    for (let i = 0; i < this.levelUpPillarMotes.length; i += 1) {
      const mote = this.levelUpPillarMotes[i];
      if (!mote) continue;
      const phase =
        (this.levelUpPillarAge * (0.55 + (i % 4) * 0.14) + i / PLASMA_PILLAR_MOTE_COUNT) % 1;
      const swirl = this.levelUpPillarAge * 2.2 + i * 1.15;
      const radius = 0.52 + (i % 3) * 0.28;
      const s = Math.max(0.05, Math.sin(phase * Math.PI) * (1 - t * 0.5));
      mote.position.set(Math.cos(swirl) * radius, -6.5 + phase * 13.5, Math.sin(swirl) * radius);
      mote.scaling.set(s, s, s);
      mote.visibility = fade;
    }
  }

  dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;

    if (this.baseResourcesBuilt) {
      this.resetDynamicEntities(-1);

      for (const tv of this.toolVisuals) {
        tv.instance?.dispose();
        tv.instance = null;
        tv.compiledMeshes = [];
        for (const fb of tv.fallbacks) {
          fb.dispose();
        }
        tv.fallbacks = [];
      }
      this.crossbowBoltMeshes.length = 0;
      this.foodNodes.meat.dispose();
      this.foodNodes.berries.dispose();
      this.bubbles.mesh.dispose();
      this.disposeTorchFlameRig();
      this.thirdPersonTorchFlameMesh = null;
      this.dinoContactShadowMesh.dispose();

      for (const m of this.fallbackHandMeshes) {
        if (!m.isDisposed()) {
          m.dispose();
        }
      }
      this.fallbackHandMeshes.length = 0;

      this.compiledHandsInstance?.dispose();
      this.compiledHandsInstance = null;
      for (const m of this.compiledHandMeshes) {
        if (!m.isDisposed()) {
          m.dispose();
        }
      }
      this.compiledHandMeshes = [];
      if (this.compiledHandsLeftFlip && !this.compiledHandsLeftFlip.isDisposed()) {
        this.compiledHandsLeftFlip.dispose();
      }
      this.compiledHandsLeftFlip = null;
      if (this.compiledHandsRightFlip && !this.compiledHandsRightFlip.isDisposed()) {
        this.compiledHandsRightFlip.dispose();
      }
      this.compiledHandsRightFlip = null;
      this.compiledRightHandGrip = null;
      this.compiledRightHandBow = null;
      this.compiledCodexCrystal = null;
      this.compiledHandsLoaded = false;

      this.setThirdPersonShadowCaster(false);
      this.stopThirdPersonSurvivorAnimations();
      this.thirdPersonSurvivor.instance?.dispose();
      this.thirdPersonSurvivor.instance = null;
      this.thirdPersonSurvivor.compiledMeshes = [];
      this.thirdPersonSurvivor.animIdle = null;
      this.thirdPersonSurvivor.animWalk = null;
      this.thirdPersonSurvivor.animRun = null;
      this.thirdPersonSurvivor.animSwim = null;
      this.thirdPersonSurvivor.animAttack = null;
      this.thirdPersonSurvivor.shadowCasterMesh = null;
      this.thirdPersonSurvivor.usingCompiled = false;
      for (const m of this.thirdPersonSurvivor.fallbackBodyMeshes) {
        if (!m.isDisposed()) {
          m.dispose();
        }
      }
      this.thirdPersonSurvivor.fallbackBodyMeshes.length = 0;
      for (const m of this.thirdPersonSurvivor.toolMeshes) {
        if (!m.isDisposed()) {
          m.dispose();
        }
      }
      this.thirdPersonSurvivor.toolMeshes.length = 0;
      for (const visual of this.thirdPersonSurvivor.handToolVisuals) {
        visual.instance.dispose();
      }
      this.thirdPersonSurvivor.handToolVisuals.length = 0;
      if (!this.thirdPersonSurvivor.shadowMesh.isDisposed()) {
        this.thirdPersonSurvivor.shadowMesh.dispose();
      }
      for (const n of this.thirdPersonSurvivor.nodes) {
        if (!n.isDisposed()) {
          n.dispose();
        }
      }
      if (!this.thirdPersonSurvivor.root.isDisposed()) {
        this.thirdPersonSurvivor.root.dispose();
      }

      for (const p of this.particles) {
        p.mesh.dispose();
      }
      this.particles.length = 0;

      for (const r of this.vfxRings) {
        r.mesh.dispose();
      }
      this.vfxRings.length = 0;

      for (const rib of this.levelUpPillarRibbons) {
        rib.dispose();
      }
      this.levelUpPillarRibbons.length = 0;

      for (const mote of this.levelUpPillarMotes) {
        mote.dispose();
      }
      this.levelUpPillarMotes.length = 0;

      this.levelUpPillar.dispose();

      for (const proto of this.prototypeMeshes) {
        proto.dispose();
      }
      this.prototypeMeshes.length = 0;

      for (const mat of this.dinoPbrVariantMats.values()) {
        mat.dispose(true, true);
      }
      this.dinoPbrVariantMats.clear();
      this.resyncedMeshes.clear();

      for (const mat of this.dinoFallbackMats.values()) {
        mat.dispose();
      }
      this.dinoFallbackMats.clear();

      // Detach externally owned shared VFX textures before disposing our materials
      if (
        !this.ownsCampfireFlameTex &&
        this.torchFlameVolumetricMat.diffuseTexture === this.sharedCampfireFlameTex
      ) {
        if (this.torchFlameVolumetricMat.isFrozen) {
          this.torchFlameVolumetricMat.unfreeze();
        }
        this.torchFlameVolumetricMat.diffuseTexture = null;
      }
      if (!this.ownsSkyBeamTex) {
        if (this.levelBeamRibbonMat.diffuseTexture === this.sharedSkyBeamTex) {
          if (this.levelBeamRibbonMat.isFrozen) {
            this.levelBeamRibbonMat.unfreeze();
          }
          this.levelBeamRibbonMat.diffuseTexture = null;
        }
        if (this.ascensionBeamRibbonMat.diffuseTexture === this.sharedSkyBeamTex) {
          if (this.ascensionBeamRibbonMat.isFrozen) {
            this.ascensionBeamRibbonMat.unfreeze();
          }
          this.ascensionBeamRibbonMat.diffuseTexture = null;
        }
      }

      for (const mat of this.materials) {
        mat.dispose();
      }
      this.materials.length = 0;

      for (let i = 0; i < this.proceduralTextures.length; i += 1) {
        this.proceduralTextures[i]?.dispose();
      }
      this.proceduralTextures.length = 0;

      for (let i = 0; i < this.vfxTextures.length; i += 1) {
        this.vfxTextures[i]?.dispose();
      }
      this.vfxTextures.length = 0;

      this.contactShadowTex.dispose();
      this.drawablePartsByTool.clear();

      for (const anchor of Object.values(this.toolAnchors)) {
        anchor.dispose();
      }
      this.leftArmPivot.dispose();
      this.rightArmVisuals.dispose();
      this.rightArmPivot.dispose();
      this.viewmodelRoot.dispose();
    }

    this.sharedCampfireFlameTex = null;
    this.sharedSkyBeamTex = null;
    this.skyBeamTex = null;
    this.ownedCampfireFlameTex = null;
    this.ownedSkyBeamTex = null;
    this.ownsCampfireFlameTex = false;
    this.ownsSkyBeamTex = false;
    this.entitiesRoot.dispose();
  }
}
