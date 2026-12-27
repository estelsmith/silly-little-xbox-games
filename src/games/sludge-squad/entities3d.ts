import "@babylonjs/core/Meshes/instancedMesh";
import { VertexBuffer } from "@babylonjs/core/Buffers/buffer";
import { Constants } from "@babylonjs/core/Engines/constants";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { DynamicTexture } from "@babylonjs/core/Materials/Textures/dynamicTexture";
import { Texture } from "@babylonjs/core/Materials/Textures/texture";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { Quaternion, Vector3 } from "@babylonjs/core/Maths/math.vector";
import { AbstractMesh } from "@babylonjs/core/Meshes/abstractMesh";
import { CreateBox } from "@babylonjs/core/Meshes/Builders/boxBuilder";
import { CreateCylinder } from "@babylonjs/core/Meshes/Builders/cylinderBuilder";
import { CreateGround } from "@babylonjs/core/Meshes/Builders/groundBuilder";
import { CreatePlane } from "@babylonjs/core/Meshes/Builders/planeBuilder";
import { CreateSphere } from "@babylonjs/core/Meshes/Builders/sphereBuilder";
import { CreateTorus } from "@babylonjs/core/Meshes/Builders/torusBuilder";
import type { InstancedMesh } from "@babylonjs/core/Meshes/instancedMesh";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import type { Observer } from "@babylonjs/core/Misc/observable";
import type { Scene } from "@babylonjs/core/scene";
import type { ModelInstance } from "../../shared/modelAssets.ts";
import { MAX_ACID_PUDDLES, MAX_ACTIVE_ZOMBIES, MAX_ZOMBIE_CORPSES } from "./constants.ts";
import { includeMeshInGlow, type ShadowCasterRegistrar } from "./environmentIbl.ts";
import { createGoreTexturePack, type GoreTexturePack } from "./goreTextures.ts";
import type { ToxicModelCatalog } from "./modelCatalog.ts";
import { createMuzzleFlashRig, type MuzzleFlashRig } from "./muzzleFlash.ts";
import type { SludgeSquadSimulation } from "./simulation.ts";
import type {
  BloodBurstVfxState,
  BloodKind,
  EnemyKind,
  EnemySimState,
  FortificationKind,
  FortificationSlotDef,
  ToxicModelId,
} from "./types.ts";
import { createToxicWorldLayout, sampleTerrainHeight, sampleTerrainNormal } from "./worldData.ts";
import { canCreateProceduralTexture } from "./worldTextures.ts";

const MAX_POOLED_ZOMBIES = MAX_ACTIVE_ZOMBIES + MAX_ZOMBIE_CORPSES;
const MAX_CONTACT_SHADOWS = MAX_POOLED_ZOMBIES + 1;
const CORPSE_SINK_SEC = 1.8;
const MAX_POOLED_TRACERS = 24;
const MAX_POOLED_EXPLOSIONS = 12;
const EXPLOSION_FIRE_PUFF_COUNT = 6;
const EXPLOSION_SMOKE_PUFF_COUNT = 5;
const EXPLOSION_SPARK_COUNT = 12;
const MAX_POOLED_BLAST_SCORCHES = 12;
const BLAST_SCORCH_LIFETIME_SEC = 14;
const BLAST_SCORCH_FADE_SEC = 2.5;
const EXPLOSION_CAMERA_CLAMP_DIST = 2.5;
const HEADLIGHT_BASE_ALPHA = 0.055;
const EXPLOSION_CORE_COLOR = Color3.FromHexString("#FFF8D6");
const EXPLOSION_HOT_GOLD_COLOR = Color3.FromHexString("#FFE47A");
const EXPLOSION_ROAR_ORANGE_COLOR = Color3.FromHexString("#FF7A14");
const EXPLOSION_EMBER_COLOR = Color3.FromHexString("#A82208");
const EXPLOSION_SMOKE_WARM_COLOR = Color3.FromHexString("#B84A14");
const EXPLOSION_SMOKE_CHARCOAL_COLOR = Color3.FromHexString("#424A58");
const EXPLOSION_RING_COLOR = Color3.FromHexString("#FFAC48");
const GRENADE_BEACON_DIM_COLOR = Color3.FromHexString("#FF2B1F");
const GRENADE_BEACON_HOT_COLOR = Color3.FromHexString("#FFE08A");
const GRENADE_MODEL_SCALE = 2.05;
const MAX_GRENADE_SLOTS = 10;
const GRENADE_TRAIL_WISPS = 12;
const GRENADE_TRAIL_LIFE_SEC = 0.36;
const GRENADE_TRAIL_EMIT_INTERVAL_SEC = 0.022;
const GOLDEN_ANGLE_RAD = 2.399963229728653;
const MAX_ACID_SPIT_SLOTS = 12;
const ACID_SATELLITE_COUNT = 3;
const ACID_TRAIL_FLECKS = 6;
const ACID_TRAIL_LIFE_SEC = 0.36;
const MAX_FIREBALL_SLOTS = 10;
const FIREBALL_TRAIL_WISPS = 4;
const FIREBALL_TRAIL_LIFE_SEC = 0.26;
const MAX_POOLED_BLOOD_BURSTS = 24;
const DROPLETS_PER_BLOOD_BURST = 7;
const MAX_POOLED_BLOOD_GIBS = 32;
const GIBS_PER_HEAVY_BURST = 4;
const MAX_POOLED_BLOOD_DECALS = 48;
const BLOOD_DECAL_FADE_SEC = 2.5;
const CRIMSON_ATLAS_TILES = 4;
const CRIMSON_DECALS_PER_TILE = 8;
const MAX_POOLED_MUD_CLODS = 24;
const MAX_POOLED_BOSS_DUST = 8;
const MAX_POOLED_ACID_PUDDLES = MAX_ACID_PUDDLES;
const MAX_RANGE_TARGETS = 6;
const BOSS_SLAM_WINDUP_SEC = 0.95;
const BOSS_SLAM_RECOVER_SEC = 0.8;
const BOSS_SLAM_RADIUS = 7.5;

const UP_AXIS = new Vector3(0, 1, 0);
const RIGHT_FALLBACK_AXIS = new Vector3(1, 0, 0);
const FORWARD_AXIS = new Vector3(0, 0, 1);
const ZOMBIE_LIMB_CULL_DIST_SQ = 42 * 42;

const HERO_SHADOW_EXCLUDE_RE =
  /(eye|headlight|lamp|glow|pustule|glass|windshield|window|trim|bolt|rivet|handle|mirror|antenna|decal|plate|badge|gauge|dash|exhaust|rack|rim|hub|spoke|caliper|lug|brake|strut|coil|chain|wire|cable|tooth|teeth|claw|nail|tongue|saliva|gore|splatter|sack|sac)/i;
const HERO_SHADOW_MIN_INDICES = 360; // >= 120 triangles: skip tiny decorative detail parts from shadow pass
const WARMUP_EXTRA_NODE_NAMES: readonly string[] = [
  "toxic-vm-root",
  "toxic-vm-gun-pivot",
  "toxic-vm-bat-pivot",
  "vm-slot-assault-rifle",
  "vm-slot-holo-shotgun",
  "vm-slot-flamethrower",
  "vm-muzzle-node",
  "vm-muzzle-star",
  "vm-muzzle-plume-h",
  "vm-muzzle-plume-v",
  "vm-muzzle-vent",
  "vm-muzzle-core-glow",
  "vm-muzzle-spark",
  "toxic-vm-flame-stream-root",
  "vm-flame-nozzle-flare",
  "vm-flame-nozzle-jet",
  "vm-flame-puff-0",
  "vm-flame-spark-0",
  "vm-flame-smoke-0",
  "vm-shell-ar-0",
  "vm-shell-sg-0",
  "vm-dropped-mag-0",
  "vm-dropped-mag-0-alt",
  "blast-gate-sparks",
  "nest-crater-nest-1",
  "extraction-root",
];
const BOSS_GLOW_INCLUDE_RE = /(pustule|eye|glow|core|sac)/i;
const DRONE_GLOW_INCLUDE_RE = /(optic|eye|lens|glow|sensor)/i;

function bakeVertexColor(mesh: Mesh, hex: string): void {
  const positions = mesh.getVerticesData(VertexBuffer.PositionKind);
  if (!positions) {
    return;
  }
  const color = Color3.FromHexString(hex);
  const count = positions.length / 3;
  const colors = new Float32Array(count * 4);
  for (let i = 0; i < count; i += 1) {
    const ci = i * 4;
    colors[ci] = color.r;
    colors[ci + 1] = color.g;
    colors[ci + 2] = color.b;
    colors[ci + 3] = 1;
  }
  mesh.setVerticesData(VertexBuffer.ColorKind, colors, false);
}

const REGULAR_ZOMBIE_KINDS: readonly RegularZombieKind[] = [
  "roamer",
  "sprinter",
  "nuker",
  "spitter",
];

const ZOMBIE_MODEL_CAPACITIES: Readonly<Record<RegularZombieKind, number>> = {
  roamer: 22,
  sprinter: 16,
  nuker: 10,
  spitter: 12,
};

const ZOMBIE_MODEL_IDS: Readonly<Record<RegularZombieKind, ToxicModelId>> = {
  roamer: "zombie-roamer",
  sprinter: "zombie-sprinter",
  nuker: "zombie-nuker",
  spitter: "zombie-spitter",
};

const BLOOD_KINDS: readonly BloodKind[] = ["crimson", "toxic", "molten"];

const BLOOD_DROPLET_CAPACITIES: Readonly<Record<BloodKind, number>> = {
  crimson: MAX_POOLED_BLOOD_BURSTS * DROPLETS_PER_BLOOD_BURST,
  toxic: 10 * DROPLETS_PER_BLOOD_BURST,
  molten: 10 * DROPLETS_PER_BLOOD_BURST,
};

const BLOOD_DECAL_CAPACITIES: Readonly<Record<BloodKind, number>> = {
  crimson: 32,
  toxic: 16,
  molten: 16,
};

const BLOOD_MIST_COLORS: Readonly<Record<BloodKind, Color3>> = {
  crimson: Color3.FromHexString("#7A070F"),
  toxic: Color3.FromHexString("#2AB81F"),
  molten: Color3.FromHexString("#C4260A"),
};

const BLOOD_MIST_EMISSIVE: Readonly<Record<BloodKind, Color3>> = {
  crimson: Color3.FromHexString("#4A050A"),
  toxic: Color3.FromHexString("#186E10"),
  molten: Color3.FromHexString("#7A1606"),
};

const MAVERICK_STEER_PIVOT_NAMES: readonly string[] = ["WheelFLPivot", "WheelFRPivot"];
const MAVERICK_SPIN_WHEEL_NAMES: readonly string[] = ["WheelFL", "WheelFR", "WheelRL", "WheelRR"];

export interface ToxicEntitiesRendererOptions {
  readonly deferBuild?: boolean;
  readonly shadowCasterRegistrar?: ShadowCasterRegistrar;
}

function detachQuaternion(node: TransformNode | null): TransformNode | null {
  if (!node) {
    return null;
  }
  if (node.rotationQuaternion) {
    node.rotationQuaternion.toEulerAnglesToRef(node.rotation);
    node.rotationQuaternion = null;
  }
  return node;
}

function findModelNode(
  root: TransformNode,
  prefix: string,
  partName: string,
): TransformNode | null {
  const exactName = `${prefix}_${partName}`;
  const suffix = `_${partName}`;
  const childNodes = root.getChildTransformNodes(false);
  for (let i = 0; i < childNodes.length; i += 1) {
    const node = childNodes[i];
    if (node && (node.name === exactName || node.name === partName || node.name.endsWith(suffix))) {
      return node;
    }
  }
  const childMeshes = root.getChildMeshes(false);
  for (let i = 0; i < childMeshes.length; i += 1) {
    const mesh = childMeshes[i];
    if (mesh && (mesh.name === exactName || mesh.name === partName || mesh.name.endsWith(suffix))) {
      return mesh;
    }
  }
  return null;
}

function setColor3FromHex(hex: string, target: Color3): void {
  const start = hex.startsWith("#") ? 1 : 0;
  if (hex.length - start < 6) {
    return;
  }
  const value = Number.parseInt(hex.slice(start, start + 6), 16);
  if (!Number.isFinite(value)) {
    return;
  }
  const r = ((value >> 16) & 0xff) / 255;
  const g = ((value >> 8) & 0xff) / 255;
  const b = (value & 0xff) / 255;
  target.set(r, g, b);
}

type RegularZombieKind = Exclude<EnemyKind, "slob-boss">;

interface ZombiePoolSlot {
  readonly root: TransformNode;
  readonly bodyPivot: TransformNode;
  readonly torso: Mesh;
  readonly head: InstancedMesh;
  readonly eyeLeft: InstancedMesh;
  readonly eyeRight: InstancedMesh;
  readonly armLeft: TransformNode;
  readonly armRight: TransformNode;
  readonly legLeft: TransformNode;
  readonly legRight: TransformNode;
  readonly nukerSac: InstancedMesh;
  readonly spitterJaw: InstancedMesh;
  readonly burnHalo: InstancedMesh;
  active: boolean;
  lastKind: RegularZombieKind | null;
  headPoppedApplied: boolean;
}

interface ModelZombieSlot {
  readonly instance: ModelInstance;
  readonly root: TransformNode;
  readonly bodyPivot: TransformNode | null;
  readonly head: TransformNode | null;
  readonly eyeLeft: TransformNode | null;
  readonly eyeRight: TransformNode | null;
  readonly armLeft: TransformNode | null;
  readonly armRight: TransformNode | null;
  readonly legLeft: TransformNode | null;
  readonly legRight: TransformNode | null;
  readonly nukerSac: TransformNode | null;
  readonly spitterSac: TransformNode | null;
  readonly burnHalo: InstancedMesh;
  active: boolean;
  assignedEnemyId: number | null;
  eyesEnabled: boolean;
  nukerSacEnabled: boolean;
  spitterSacEnabled: boolean;
  burnEnabled: boolean;
  headPoppedApplied: boolean;
  settledEnemyId: number | null;
  settledX: number;
  settledY: number;
  settledZ: number;
  settledHeadPopped: boolean;
}

interface GrenadeProjectileSlot {
  readonly root: TransformNode;
  readonly spinPivot: TransformNode;
  fallbackMesh: InstancedMesh | null;
  modelInstance: ModelInstance | null;
  readonly beaconMesh: Mesh;
  readonly beaconMat: StandardMaterial;
  readonly groundRingMesh: Mesh;
  readonly groundRingMat: StandardMaterial;
  readonly trailMeshes: readonly InstancedMesh[];
  readonly trailX: Float32Array;
  readonly trailY: Float32Array;
  readonly trailZ: Float32Array;
  readonly trailAge: Float32Array;
  trailCursor: number;
  trailEmitAccum: number;
  trailHasActive: boolean;
  active: boolean;
  assignedProjId: number;
  rotX: number;
  rotZ: number;
}

interface AcidSpitProjectileSlot {
  readonly root: TransformNode;
  readonly coreMesh: InstancedMesh;
  readonly satellites: readonly InstancedMesh[];
  readonly mistHalo: InstancedMesh;
  readonly trailFlecks: readonly InstancedMesh[];
  readonly trailX: Float32Array;
  readonly trailY: Float32Array;
  readonly trailZ: Float32Array;
  readonly trailVx: Float32Array;
  readonly trailVz: Float32Array;
  readonly trailAge: Float32Array;
  trailCursor: number;
  trailEmitAccum: number;
  trailHasActive: boolean;
  active: boolean;
  assignedProjId: number;
}

interface FireballProjectileSlot {
  readonly root: TransformNode;
  readonly coreMesh: InstancedMesh;
  readonly billboardAnchor: TransformNode;
  readonly shellInner: InstancedMesh;
  readonly shellOuter: InstancedMesh;
  readonly kineticRing: InstancedMesh;
  readonly trailWisps: readonly InstancedMesh[];
  readonly trailX: Float32Array;
  readonly trailY: Float32Array;
  readonly trailZ: Float32Array;
  readonly trailAge: Float32Array;
  trailCursor: number;
  trailEmitAccum: number;
  trailHasActive: boolean;
  active: boolean;
  assignedProjId: number;
}

interface TracerSlot {
  readonly mesh: Mesh;
  active: boolean;
  lastColorHex: string;
}

interface ExplosionSlot {
  readonly root: TransformNode;
  readonly coreMesh: Mesh;
  readonly coreMat: StandardMaterial;
  readonly firePuffs: readonly Mesh[];
  readonly fireMat: StandardMaterial;
  readonly smokePuffs: readonly Mesh[];
  readonly smokeMat: StandardMaterial;
  readonly sparkStreaks: readonly InstancedMesh[];
  readonly ringMesh: Mesh;
  readonly ringMat: StandardMaterial;
  readonly baseFireColor: Color3;
  active: boolean;
  coreVisible: boolean;
  fireVisible: boolean;
  smokeVisible: boolean;
  sparksVisible: boolean;
  ringVisible: boolean;
  isFiery: boolean;
  lastColorHex: string;
}

interface BlastScorchSlot {
  readonly groundAnchor: TransformNode;
  readonly mesh: InstancedMesh;
  readonly baseY: number;
  active: boolean;
  ageSec: number;
  baseDiameter: number;
}

interface BloodDropletSlot {
  readonly mesh: InstancedMesh;
  active: boolean;
}

interface BloodMistSlot {
  readonly mesh: InstancedMesh;
  active: boolean;
}

interface CachedDecalPlacement {
  readonly groundY: number;
  readonly qx: number;
  readonly qy: number;
  readonly qz: number;
  readonly qw: number;
}

interface CachedContactShadow {
  readonly x: number;
  readonly z: number;
  readonly groundY: number;
  readonly qx: number;
  readonly qy: number;
  readonly qz: number;
  readonly qw: number;
}

interface BloodDecalSlot {
  readonly groundAnchor: TransformNode;
  readonly mesh: InstancedMesh;
  readonly baseY: number;
  active: boolean;
  lastDecalId: number;
  lastDiameter: number;
}

interface ContactShadowSlot {
  readonly mesh: InstancedMesh;
  active: boolean;
}

interface MudClodSlot {
  readonly mesh: InstancedMesh;
  active: boolean;
}

interface AcidPuddleSlot {
  readonly mesh: InstancedMesh;
  readonly bubbleRing: InstancedMesh;
  active: boolean;
}

interface RangeTargetRig {
  readonly index: number;
  readonly root: TransformNode;
  readonly modelAnchor: TransformNode;
  fallbackHinge: TransformNode | null;
  readonly fallbacks: AbstractMesh[];
  modelPlate: TransformNode | null;
  instance: ModelInstance | null;
  usingModel: boolean;
  readonly sparkHalo: Mesh;
  readonly sparkMat: StandardMaterial;
  active: boolean;
  lastSparkVisible: boolean;
  lastHeadshot: boolean;
  cachedX: number;
  cachedY: number;
  cachedZ: number;
  cachedYaw: number;
}

interface FortificationRig {
  readonly def: FortificationSlotDef;
  readonly kind: FortificationKind;
  readonly root: TransformNode;
  readonly holoRoot: TransformNode;
  readonly holoReadyMesh: InstancedMesh;
  readonly holoLockedMesh: InstancedMesh;
  readonly builtRoot: TransformNode;
  readonly shadowMeshes: AbstractMesh[];
  readonly shockRing: Mesh | null;
  readonly shockRingMat: StandardMaterial | null;
  readonly shockArcs: Mesh[];
  readonly turretHead: TransformNode | null;
  readonly turretFlashRig: MuzzleFlashRig | null;
  turretBarrelSide: number;
  turretFlashRoll: number;
  lastFlashSec: number;
  rootEnabled: boolean;
  holoEnabled: boolean;
  builtEnabled: boolean;
  lastAffordable: boolean | null;
  lastTurretFlash: boolean;
  cachedX: number;
  cachedY: number;
  cachedZ: number;
  cachedYaw: number;
}

interface MaverickGoreDecal {
  readonly mesh: Mesh;
  readonly baseScaleX: number;
  readonly baseScaleY: number;
  readonly baseScaleZ: number;
  readonly threshold: number;
}

export class ToxicEntitiesRenderer {
  private readonly scene: Scene;
  private readonly catalog: ToxicModelCatalog;

  private readonly entitiesRoot: TransformNode;
  private readonly ownedNodes: TransformNode[] = [];
  private readonly ownedMeshes: AbstractMesh[] = [];
  private readonly ownedMaterials: StandardMaterial[] = [];
  private shadowCasterRegistrar: ShadowCasterRegistrar | null = null;
  private contactShadowTex: DynamicTexture | null = null;
  private headlightBeamTex: DynamicTexture | null = null;
  private explosionCoreTex: DynamicTexture | null = null;
  private explosionRingTex: DynamicTexture | null = null;

  // Maverick 4x4 Hero Rig
  private maverickRoot!: TransformNode;
  private maverickChassis!: TransformNode;
  private maverickModelAnchor!: TransformNode;
  private readonly maverickFallbacks: AbstractMesh[] = [];
  private readonly maverickFallbackNodes: TransformNode[] = [];
  private readonly maverickFallbackMaterials: StandardMaterial[] = [];
  private readonly maverickFallbackWheelSteerPivots: TransformNode[] = [];
  private readonly maverickFallbackWheelSpinNodes: TransformNode[] = [];
  private readonly maverickWheelSteerPivots: TransformNode[] = [];
  private readonly maverickWheelSpinNodes: TransformNode[] = [];
  private maverickInstance: ModelInstance | null = null;
  private maverickUsingModel = false;
  private turretYawNode!: TransformNode;
  private turretPitchNode!: TransformNode;
  private turretFlashRig: MuzzleFlashRig | null = null;
  private lastTurretCooldownSec = 0;
  private turretBarrelSide = 1;
  private turretFlashRoll = 0;
  private ammoBoxRoot!: TransformNode;
  private ammoBoxBeaconMesh!: Mesh;
  private ammoBoxBeaconMat!: StandardMaterial;
  private readonly ammoBoxReadyColor = Color3.FromHexString("#5CFF3B");
  private readonly ammoBoxCooldownColor = Color3.FromHexString("#475569");
  private ammoBoxReadyCached: boolean | null = null;
  private headlightConesNode!: TransformNode;
  private headlightConeMat!: StandardMaterial;
  private lastRevActive = false;
  private disabledSmokeNode!: TransformNode;
  private readonly smokePuffs: Mesh[] = [];
  private winchCableMesh!: Mesh;
  private winchSparkMesh!: Mesh;
  private empRingMesh!: Mesh;
  private empRingMat!: StandardMaterial;
  private maverickGoreRoot!: TransformNode;
  private maverickGoreMat!: StandardMaterial;
  private readonly maverickGoreDecals: MaverickGoreDecal[] = [];
  private maverickGoreVisible = false;
  private readonly mudClodSlots: MudClodSlot[] = [];
  private mudClodsActiveCount = 0;

  // Procedural gore splatter textures (headless-safe NullEngine fallback)
  private goreTextures: GoreTexturePack | null = null;

  // Pooled Zombie Horde (fallback boxes disposed once articulated .glb pools load)
  private readonly zombieSlots: ZombiePoolSlot[] = [];
  private readonly zombieFallbackMeshes: AbstractMesh[] = [];
  private readonly zombieFallbackNodes: TransformNode[] = [];
  private readonly zombieFallbackMaterials: StandardMaterial[] = [];
  private zombieTorsoMats!: Readonly<Record<RegularZombieKind, StandardMaterial>>;
  private zombieBurnProto!: Mesh;
  private readonly zombieModelPools: Record<RegularZombieKind, ModelZombieSlot[]> = {
    roamer: [],
    sprinter: [],
    nuker: [],
    spitter: [],
  };
  private readonly enemyIdToModelSlot = new Map<
    number,
    { readonly kind: RegularZombieKind; readonly slot: ModelZombieSlot }
  >();
  private readonly seenEnemyIdsScratch = new Set<number>();
  private readonly seenEnemyKindScratch = new Map<number, RegularZombieKind>();
  private readonly corpseShadowCache = new Map<number, CachedContactShadow>();
  private readonly decalPlacementCache = new Map<number, CachedDecalPlacement>();
  private zombiesUsingModels = false;

  // Slob Abomination Boss Rig
  private bossRoot!: TransformNode;
  private bossBodyPivot!: TransformNode;
  private readonly bossFallbacks: AbstractMesh[] = [];
  private readonly bossFallbackMaterials: StandardMaterial[] = [];
  private readonly bossPustuleAuras: Mesh[] = [];
  private bossPustuleAuraMat!: StandardMaterial;
  private readonly bossPustuleBaseColor = Color3.FromHexString("#C81420");
  private readonly bossPustuleCritColor = Color3.FromHexString("#FFDAD6");
  private bossSlamRingMesh!: Mesh;
  private bossSlamRingMat!: StandardMaterial;
  private bossSlamDiscMesh!: Mesh;
  private bossSlamDiscMat!: StandardMaterial;
  private readonly bossSlamWarnColor = Color3.FromHexString("#FF2E1E");
  private readonly bossSlamImpactColor = Color3.FromHexString("#FF8824");
  private readonly bossChargeDustSlots: MudClodSlot[] = [];
  private bossChargeDustActive = false;
  private bossInstance: ModelInstance | null = null;
  private bossUsingModel = false;
  private bossVisibleCached: boolean | null = null;

  // Operator Combat/Repair Drone Rig
  private droneRoot!: TransformNode;
  private droneModelAnchor!: TransformNode;
  private readonly droneFallbacks: AbstractMesh[] = [];
  private readonly droneFallbackMaterials: StandardMaterial[] = [];
  private droneBeamMesh!: Mesh;
  private droneInstance: ModelInstance | null = null;
  private droneUsingModel = false;
  private droneVisibleCached: boolean | null = null;

  // Defender Shock Barricade Rig
  private barricadeRoot!: TransformNode;
  private barricadeFieldMesh!: Mesh;
  private barricadeFieldMat!: StandardMaterial;
  private barricadeVisibleCached: boolean | null = null;

  // Fixed-capacity VFX & Projectile Pools
  private readonly grenadeSlots: GrenadeProjectileSlot[] = [];
  private grenadeFallbackProto: Mesh | null = null;
  private readonly grenadeFallbackMaterials: StandardMaterial[] = [];
  private grenadesUsingModels = false;
  private readonly acidSpitSlots: AcidSpitProjectileSlot[] = [];
  private readonly fireballSlots: FireballProjectileSlot[] = [];
  private readonly seenProjIdsScratch = new Set<number>();
  private readonly tracerMatsByColor = new Map<string, StandardMaterial>();
  private readonly tracerSlots: TracerSlot[] = [];
  private readonly explosionSlots: ExplosionSlot[] = [];
  private readonly blastScorchSlots: BlastScorchSlot[] = [];
  private blastScorchCursor = 0;
  private readonly stampedScorchExplosionIds = new Set<number>();
  private readonly bloodDropletPools: Record<BloodKind, BloodDropletSlot[]> = {
    crimson: [],
    toxic: [],
    molten: [],
  };
  private readonly bloodDropletCursors: Record<BloodKind, number> = {
    crimson: 0,
    toxic: 0,
    molten: 0,
  };
  private readonly bloodMistPools: Record<BloodKind, BloodMistSlot[]> = {
    crimson: [],
    toxic: [],
    molten: [],
  };
  private readonly bloodMistCursors: Record<BloodKind, number> = {
    crimson: 0,
    toxic: 0,
    molten: 0,
  };
  private readonly bloodGibSlots: BloodDropletSlot[] = [];
  private bloodGibCursor = 0;
  private readonly crimsonDecalPools: BloodDecalSlot[][] = [[], [], [], []];
  private readonly crimsonDecalCursors: number[] = [0, 0, 0, 0];
  private readonly bloodDecalPools: Record<BloodKind, BloodDecalSlot[]> = {
    crimson: [],
    toxic: [],
    molten: [],
  };
  private readonly bloodDecalCursors: Record<BloodKind, number> = {
    crimson: 0,
    toxic: 0,
    molten: 0,
  };
  private bloodDecalMats!: Readonly<Record<BloodKind, StandardMaterial>>;
  private readonly contactShadowSlots: ContactShadowSlot[] = [];
  private contactShadowCursor = 0;
  private readonly acidPuddleSlots: AcidPuddleSlot[] = [];
  private readonly rangeTargetRigs: RangeTargetRig[] = [];
  private readonly rangeTargetFallbackMaterials: StandardMaterial[] = [];
  private rangeTargetsVisible: boolean | null = null;
  private readonly rangeSparkHitColor = Color3.FromHexString("#FFB833");
  private readonly rangeSparkHeadColor = Color3.FromHexString("#FFF6CC");
  private readonly fortificationRigs: FortificationRig[] = [];
  private fortHoloReadyMat: StandardMaterial | null = null;
  private fortHoloLockedMat: StandardMaterial | null = null;

  // Zero-allocation scratch math objects
  private readonly scratchDir = new Vector3();
  private readonly scratchRight = new Vector3();
  private readonly scratchUp = new Vector3();
  private readonly scratchVel = new Vector3();
  private readonly scratchCamForward = new Vector3(0, 0, 1);
  private readonly scratchQuat = new Quaternion();
  private readonly scratchNormal = { x: 0, y: 1, z: 0 };
  private readonly scratchNormalVec = new Vector3(0, 1, 0);
  private readonly scratchTiltQuat = new Quaternion();
  private readonly scratchYawQuat = new Quaternion();

  private shaderWarmupActive = false;
  private warmupBeforeRenderObs: Observer<Scene> | null = null;
  private readonly warmupAlwaysActiveMeshes: Array<{
    readonly mesh: AbstractMesh;
    readonly prev: boolean;
  }> = [];
  private readonly warmupVmNodeStates: Array<{
    readonly node: TransformNode | AbstractMesh;
    readonly prevEnabled: boolean;
  }> = [];
  private lastWorldRevision = -1;
  private initialized = false;
  private disposed = false;

  constructor(
    scene: Scene,
    catalog: ToxicModelCatalog,
    options: ToxicEntitiesRendererOptions = {},
  ) {
    this.scene = scene;
    this.catalog = catalog;
    this.shadowCasterRegistrar = options.shadowCasterRegistrar ?? null;

    this.entitiesRoot = new TransformNode("toxic-entities-root", scene);
    this.ownedNodes.push(this.entitiesRoot);

    if (options.deferBuild) {
      return;
    }

    this.initializeBaseRigs();
    this.rebuildFromModels();
  }

  public setShadowCasterRegistrar(registrar: ShadowCasterRegistrar | null): void {
    if (this.disposed || this.shadowCasterRegistrar === registrar) {
      return;
    }
    if (this.initialized && this.shadowCasterRegistrar) {
      this.unregisterAllShadowCasters();
    }
    this.shadowCasterRegistrar = registrar;
    if (this.initialized && registrar) {
      this.registerAllShadowCasters();
    }
  }

  private excludeFromGlowLayers(mesh: Mesh): void {
    const layers = this.scene.effectLayers;
    for (let i = 0; i < layers.length; i += 1) {
      const layer = layers[i];
      if (
        layer &&
        "addExcludedMesh" in layer &&
        typeof (layer as { addExcludedMesh?: unknown }).addExcludedMesh === "function"
      ) {
        (layer as { addExcludedMesh: (target: Mesh) => void }).addExcludedMesh(mesh);
      }
    }
  }

  private createHeadlightBeamTexture(): DynamicTexture | null {
    if (!canCreateProceduralTexture(this.scene)) {
      return null;
    }
    const width = 32;
    const height = 128;
    const tex = new DynamicTexture(
      "toxic-tex-headlight-beam",
      { width, height },
      this.scene,
      false,
    );
    const ctx = tex.getContext();
    const img = ctx.getImageData(0, 0, width, height);
    const data = img.data;
    let offset = 0;
    for (let y = 0; y < height; y += 1) {
      // DynamicTexture invertY=true: canvas y=0 -> v=1 (far beam tip), y=height-1 -> v=0 (near lens)
      const v = 1 - (y + 0.5) / height;
      const nearRamp = v < 0.06 ? v / 0.06 : 1;
      const distFade = Math.pow(Math.max(0, 1 - v), 2.35);
      const alphaByte = Math.max(0, Math.min(255, Math.round(nearRamp * distFade * 255)));
      for (let x = 0; x < width; x += 1) {
        data[offset] = 255;
        data[offset + 1] = 255;
        data[offset + 2] = 255;
        data[offset + 3] = alphaByte;
        offset += 4;
      }
    }
    ctx.putImageData(img, 0, 0);
    tex.update(false);
    tex.hasAlpha = true;
    tex.wrapU = Texture.WRAP_ADDRESSMODE;
    tex.wrapV = Texture.CLAMP_ADDRESSMODE;
    return tex;
  }

  private createExplosionCoreTexture(): DynamicTexture | null {
    if (!canCreateProceduralTexture(this.scene)) {
      return null;
    }
    const size = 96;
    const half = size * 0.5;
    const tex = new DynamicTexture(
      "toxic-tex-explosion-core",
      { width: size, height: size },
      this.scene,
      true,
    );
    const ctx = tex.getContext();
    ctx.clearRect(0, 0, size, size);
    const grad = ctx.createRadialGradient(half, half, 2, half, half, half);
    grad.addColorStop(0, "rgba(255, 255, 255, 1)");
    grad.addColorStop(0.28, "rgba(255, 255, 255, 0.85)");
    grad.addColorStop(0.62, "rgba(255, 255, 255, 0.25)");
    grad.addColorStop(1, "rgba(255, 255, 255, 0)");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
    tex.update(true);
    tex.hasAlpha = true;
    tex.wrapU = Texture.CLAMP_ADDRESSMODE;
    tex.wrapV = Texture.CLAMP_ADDRESSMODE;
    return tex;
  }

  private createExplosionRingTexture(): DynamicTexture | null {
    if (!canCreateProceduralTexture(this.scene)) {
      return null;
    }
    const size = 128;
    const invHalf = 1 / (size * 0.5);
    const tex = new DynamicTexture(
      "toxic-tex-explosion-ring",
      { width: size, height: size },
      this.scene,
      true,
    );
    const ctx = tex.getContext();
    const img = ctx.getImageData(0, 0, size, size);
    const data = img.data;
    let offset = 0;
    for (let y = 0; y < size; y += 1) {
      const ny = (y + 0.5) * invHalf - 1;
      for (let x = 0; x < size; x += 1) {
        const nx = (x + 0.5) * invHalf - 1;
        const r = Math.hypot(nx, ny);
        if (r >= 0.98) {
          data[offset] = 0;
          data[offset + 1] = 0;
          data[offset + 2] = 0;
          data[offset + 3] = 0;
          offset += 4;
          continue;
        }
        // Thin feathered ground shockwave shimmer ring + very soft scorch center
        const ringBand = Math.exp(-Math.pow((r - 0.78) / 0.085, 2));
        const innerScorch = Math.max(0, 1 - r / 0.65) * 0.22;
        const alpha = Math.max(
          0,
          Math.min(1, (ringBand * 0.88 + innerScorch) * (1 - Math.max(0, (r - 0.88) / 0.1))),
        );
        data[offset] = 255;
        data[offset + 1] = 255;
        data[offset + 2] = 255;
        data[offset + 3] = Math.round(alpha * 255);
        offset += 4;
      }
    }
    ctx.putImageData(img, 0, 0);
    tex.update(true);
    tex.hasAlpha = true;
    tex.wrapU = Texture.CLAMP_ADDRESSMODE;
    tex.wrapV = Texture.CLAMP_ADDRESSMODE;
    return tex;
  }

  private registerMeshListShadowCasters(meshes: readonly AbstractMesh[]): void {
    const reg = this.shadowCasterRegistrar;
    if (!reg) {
      return;
    }
    for (let i = 0; i < meshes.length; i += 1) {
      const m = meshes[i];
      if (m) {
        reg.registerShadowCaster(m, false);
      }
    }
  }

  private unregisterMeshListShadowCasters(meshes: readonly AbstractMesh[]): void {
    const reg = this.shadowCasterRegistrar;
    if (!reg) {
      return;
    }
    for (let i = 0; i < meshes.length; i += 1) {
      const m = meshes[i];
      if (m) {
        reg.unregisterShadowCaster(m, false);
      }
    }
  }

  private registerHeroShadowCasters(root: TransformNode): void {
    const reg = this.shadowCasterRegistrar;
    if (!reg) {
      return;
    }
    const meshes = root.getChildMeshes(false);
    let registeredAny = false;
    let largestChild: AbstractMesh | null = null;
    let largestIndices = -1;

    for (let i = 0; i < meshes.length; i += 1) {
      const child = meshes[i];
      if (!child) continue;
      const idxCount = child.getTotalIndices();
      if (idxCount > largestIndices) {
        largestIndices = idxCount;
        largestChild = child;
      }
      if (HERO_SHADOW_EXCLUDE_RE.test(child.name)) {
        continue;
      }
      if (idxCount > 0 && idxCount < HERO_SHADOW_MIN_INDICES) {
        continue;
      }
      reg.registerShadowCaster(child, false);
      registeredAny = true;
    }
    if (!registeredAny && largestChild) {
      reg.registerShadowCaster(largestChild, false);
    }
  }

  private unregisterHeroShadowCasters(root: TransformNode): void {
    const reg = this.shadowCasterRegistrar;
    if (!reg) {
      return;
    }
    const meshes = root.getChildMeshes(false);
    for (let i = 0; i < meshes.length; i += 1) {
      const child = meshes[i];
      if (child) {
        reg.unregisterShadowCaster(child, false);
      }
    }
  }

  private registerAllShadowCasters(): void {
    const reg = this.shadowCasterRegistrar;
    if (!reg || !this.initialized) {
      return;
    }
    // Hero-only shadow casters: Maverick chassis/wheels + roof HMG turret, Slob Boss body, built fortifications
    // (Skip 60 pooled zombies/corpses, drone, range targets, ammo box, and small emissive sub-meshes!)
    if (this.maverickInstance) {
      this.registerHeroShadowCasters(this.maverickInstance.root);
    } else {
      for (const fb of this.maverickFallbacks) {
        if (!HERO_SHADOW_EXCLUDE_RE.test(fb.name)) {
          reg.registerShadowCaster(fb, false);
        }
      }
    }
    const turretFlashMeshes = this.turretFlashRig?.getMeshes() ?? [];
    for (const child of this.turretYawNode.getChildMeshes(false)) {
      if (!turretFlashMeshes.includes(child)) {
        reg.registerShadowCaster(child, false);
      }
    }

    // Slob Boss main body
    if (this.bossInstance) {
      this.registerHeroShadowCasters(this.bossInstance.root);
    } else {
      for (const fb of this.bossFallbacks) {
        if (!HERO_SHADOW_EXCLUDE_RE.test(fb.name)) {
          reg.registerShadowCaster(fb, false);
        }
      }
    }

    // Fortification built structures
    for (let i = 0; i < this.fortificationRigs.length; i += 1) {
      const fort = this.fortificationRigs[i];
      if (fort) {
        this.registerMeshListShadowCasters(fort.shadowMeshes);
      }
    }
  }

  private unregisterAllShadowCasters(): void {
    const reg = this.shadowCasterRegistrar;
    if (!reg || !this.initialized) {
      return;
    }
    if (this.maverickInstance) {
      this.unregisterHeroShadowCasters(this.maverickInstance.root);
    }
    this.unregisterMeshListShadowCasters(this.maverickFallbacks);
    const turretFlashMeshes = this.turretFlashRig?.getMeshes() ?? [];
    for (const child of this.turretYawNode.getChildMeshes(false)) {
      if (!turretFlashMeshes.includes(child)) {
        reg.unregisterShadowCaster(child, false);
      }
    }

    if (this.bossInstance) {
      this.unregisterHeroShadowCasters(this.bossInstance.root);
    }
    this.unregisterMeshListShadowCasters(this.bossFallbacks);

    for (let i = 0; i < this.fortificationRigs.length; i += 1) {
      const fort = this.fortificationRigs[i];
      if (fort) {
        this.unregisterMeshListShadowCasters(fort.shadowMeshes);
      }
    }
  }

  initializeBaseRigs(goreTextures?: GoreTexturePack): void {
    if (this.disposed || this.initialized) {
      return;
    }
    this.initialized = true;
    const scene = this.scene;

    this.goreTextures = goreTextures ?? createGoreTexturePack(scene);

    // 1. Maverick 4x4 + Roof HMG + Headlights + Winch + EMP
    this.maverickRoot = new TransformNode("maverick-root", scene);
    this.maverickRoot.parent = this.entitiesRoot;
    this.ownedNodes.push(this.maverickRoot);

    this.maverickChassis = new TransformNode("maverick-chassis", scene);
    this.maverickChassis.parent = this.maverickRoot;
    this.ownedNodes.push(this.maverickChassis);

    this.maverickModelAnchor = new TransformNode("maverick-model-anchor", scene);
    this.maverickModelAnchor.parent = this.maverickChassis;
    this.ownedNodes.push(this.maverickModelAnchor);

    this.buildMaverickFallbacks();

    // Rotating roof HMG turret assembly mounted cleanly on Maverick's cupola swivel ring
    // Merged with vertex colors: yaw group (1 draw) + pitch group (1 draw)
    const turretMergedMat = this.makeLitMat("maverick-turret-merged", "#FFFFFF", {
      specular: 0.42,
      maxLights: 4,
    });

    this.turretYawNode = new TransformNode("maverick-turret-yaw", scene);
    this.turretYawNode.parent = this.maverickChassis;
    this.turretYawNode.position.set(0, 2.3, -0.25);
    this.ownedNodes.push(this.turretYawNode);

    const turretRing = CreateCylinder(
      "maverick-turret-ring",
      { height: 0.14, diameter: 0.92, tessellation: 14 },
      scene,
    );
    bakeVertexColor(turretRing, "#262C33");
    turretRing.computeWorldMatrix(true);

    const turretShield = CreateBox(
      "maverick-turret-shield",
      { width: 0.72, height: 0.34, depth: 0.08 },
      scene,
    );
    turretShield.position.set(0, 0.24, 0.36);
    turretShield.rotation.x = -0.18;
    bakeVertexColor(turretShield, "#3E482A");
    turretShield.computeWorldMatrix(true);

    const mergedYaw = Mesh.MergeMeshes(
      [turretRing, turretShield],
      true,
      true,
      undefined,
      false,
      false,
    );
    if (mergedYaw) {
      mergedYaw.name = "maverick-turret-yaw-mesh";
      mergedYaw.parent = this.turretYawNode;
      mergedYaw.material = turretMergedMat;
      mergedYaw.isPickable = false;
      this.ownedMeshes.push(mergedYaw);
    }

    this.turretPitchNode = new TransformNode("maverick-turret-pitch", scene);
    this.turretPitchNode.parent = this.turretYawNode;
    this.turretPitchNode.position.set(0, 0.18, 0);
    this.ownedNodes.push(this.turretPitchNode);

    const pitchParts: Mesh[] = [];
    const turretBreech = CreateBox(
      "maverick-turret-breech",
      { width: 0.34, height: 0.24, depth: 0.62 },
      scene,
    );
    turretBreech.position.set(0, 0.02, 0.14);
    bakeVertexColor(turretBreech, "#262C33");
    turretBreech.computeWorldMatrix(true);
    pitchParts.push(turretBreech);

    const turretAmmoDrum = CreateBox(
      "maverick-turret-ammo-drum",
      { width: 0.24, height: 0.26, depth: 0.34 },
      scene,
    );
    turretAmmoDrum.position.set(0.28, 0.0, 0.14);
    bakeVertexColor(turretAmmoDrum, "#3E482A");
    turretAmmoDrum.computeWorldMatrix(true);
    pitchParts.push(turretAmmoDrum);

    for (const bx of [-0.08, 0.08]) {
      const jacket = CreateCylinder(
        `maverick-hmg-jacket-${String(bx)}`,
        { height: 0.56, diameterTop: 0.1, diameterBottom: 0.108, tessellation: 8 },
        scene,
      );
      jacket.rotation.x = Math.PI * 0.5;
      jacket.position.set(bx, 0.04, 0.66);
      bakeVertexColor(jacket, "#262C33");
      jacket.computeWorldMatrix(true);
      pitchParts.push(jacket);

      const barrel = CreateCylinder(
        `maverick-hmg-barrel-${String(bx)}`,
        { height: 1.24, diameterTop: 0.062, diameterBottom: 0.076, tessellation: 8 },
        scene,
      );
      barrel.rotation.x = Math.PI * 0.5;
      barrel.position.set(bx, 0.04, 0.94);
      bakeVertexColor(barrel, "#788594");
      barrel.computeWorldMatrix(true);
      pitchParts.push(barrel);
    }

    const mergedPitch = Mesh.MergeMeshes(pitchParts, true, true, undefined, false, false);
    if (mergedPitch) {
      mergedPitch.name = "maverick-turret-pitch-mesh";
      mergedPitch.parent = this.turretPitchNode;
      mergedPitch.material = turretMergedMat;
      mergedPitch.isPickable = false;
      this.ownedMeshes.push(mergedPitch);
    }

    this.turretFlashRig = createMuzzleFlashRig(scene, {
      namePrefix: "maverick-turret-flash",
      rootNodeName: "maverick-turret-flash",
      parent: this.turretPitchNode,
      renderingGroupId: 0,
      starSize: 0.88,
      plumeLength: 1.3,
      plumeWidth: 0.44,
      sideVentWidth: 0.82,
      sideVentHeight: 0.28,
      coreSize: 0.42,
      sparkSize: 1.15,
      includeInGlow: true,
    });
    this.turretFlashRig.root.position.set(0.08, 0.04, 1.58);
    this.turretFlashRig.setEnabled(false);

    // Rear tailgate mounted tactical ammo box (merged into 1 static vertex-colored mesh + 1 beacon)
    this.ammoBoxBeaconMat = this.makeEmissiveMat("maverick-ammo-beacon-mat", "#5CFF3B", {
      freeze: false,
    });

    this.ammoBoxRoot = new TransformNode("maverick-ammo-box-root", scene);
    this.ammoBoxRoot.parent = this.maverickChassis;
    this.ammoBoxRoot.position.set(0, 1.18, -2.56);
    this.ownedNodes.push(this.ammoBoxRoot);

    const ammoParts: Mesh[] = [];
    const ammoBody = CreateBox(
      "maverick-ammo-box-body",
      { width: 0.62, height: 0.42, depth: 0.36 },
      scene,
    );
    bakeVertexColor(ammoBody, "#3A4A28");
    ammoBody.computeWorldMatrix(true);
    ammoParts.push(ammoBody);

    const ammoLid = CreateBox(
      "maverick-ammo-box-lid",
      { width: 0.66, height: 0.09, depth: 0.4 },
      scene,
    );
    ammoLid.position.y = 0.24;
    bakeVertexColor(ammoLid, "#2B381E");
    ammoLid.computeWorldMatrix(true);
    ammoParts.push(ammoLid);

    const ammoStripe = CreateBox(
      "maverick-ammo-box-stripe",
      { width: 0.48, height: 0.11, depth: 0.025 },
      scene,
    );
    ammoStripe.position.set(0, 0.01, -0.185);
    bakeVertexColor(ammoStripe, "#F5A623");
    ammoStripe.computeWorldMatrix(true);
    ammoParts.push(ammoStripe);

    for (const lx of [-0.19, 0.19]) {
      const latch = CreateBox(
        `maverick-ammo-latch-${String(lx)}`,
        { width: 0.065, height: 0.14, depth: 0.035 },
        scene,
      );
      latch.position.set(lx, 0.16, -0.19);
      bakeVertexColor(latch, "#788594");
      latch.computeWorldMatrix(true);
      ammoParts.push(latch);
    }

    const mergedAmmoBox = Mesh.MergeMeshes(ammoParts, true, true, undefined, false, false);
    if (mergedAmmoBox) {
      mergedAmmoBox.name = "maverick-ammo-box-mesh";
      mergedAmmoBox.parent = this.ammoBoxRoot;
      mergedAmmoBox.material = turretMergedMat;
      mergedAmmoBox.isPickable = false;
      this.ownedMeshes.push(mergedAmmoBox);
    }

    this.ammoBoxBeaconMesh = CreateBox(
      "maverick-ammo-box-beacon",
      { width: 0.42, height: 0.065, depth: 0.1 },
      scene,
    );
    this.ammoBoxBeaconMesh.parent = this.ammoBoxRoot;
    this.ammoBoxBeaconMesh.position.set(0, 0.315, -0.04);
    this.ammoBoxBeaconMesh.material = this.ammoBoxBeaconMat;
    this.ammoBoxBeaconMesh.isPickable = false;
    this.ownedMeshes.push(this.ammoBoxBeaconMesh);

    // Soft open-ended volumetric headlight cones slicing through twilight fog (zero end-caps, excluded from GlowLayer)
    this.headlightConesNode = new TransformNode("maverick-headlight-cones", scene);
    this.headlightConesNode.parent = this.maverickChassis;
    this.ownedNodes.push(this.headlightConesNode);

    this.headlightBeamTex = this.createHeadlightBeamTexture();
    this.headlightConeMat = this.makeEmissiveMat("maverick-headlight-cone-mat", "#C8D8CC", {
      alpha: HEADLIGHT_BASE_ALPHA,
      backFaceCulling: false,
      freeze: false,
    });
    this.headlightConeMat.disableDepthWrite = true;
    if (this.headlightBeamTex) {
      this.headlightConeMat.opacityTexture = this.headlightBeamTex;
    }
    for (const sx of [-0.74, 0.74]) {
      const cone = CreateCylinder(
        `maverick-hl-cone-${String(sx)}`,
        {
          height: 10.5,
          diameterTop: 2.8,
          diameterBottom: 0.3,
          tessellation: 14,
          cap: Mesh.NO_CAP,
        },
        scene,
      );
      cone.parent = this.headlightConesNode;
      cone.rotation.x = Math.PI * 0.5 + 0.065;
      cone.position.set(sx, 0.74, 7.5);
      cone.material = this.headlightConeMat;
      cone.isPickable = false;
      this.excludeFromGlowLayers(cone);
      this.ownedMeshes.push(cone);
    }

    // Disabled vehicle smoke puffs
    this.disabledSmokeNode = new TransformNode("maverick-smoke-node", scene);
    this.disabledSmokeNode.parent = this.maverickRoot;
    this.disabledSmokeNode.setEnabled(false);
    this.ownedNodes.push(this.disabledSmokeNode);
    const smokeMat = this.makeLitMat("maverick-smoke-mat", "#22272D", {
      alpha: 0.75,
      maxLights: 2,
    });
    for (let i = 0; i < 3; i += 1) {
      const puff = CreateSphere(
        `maverick-smoke-${String(i)}`,
        { diameter: 0.9, segments: 6 },
        scene,
      );
      puff.parent = this.disabledSmokeNode;
      puff.material = smokeMat;
      puff.isPickable = false;
      this.ownedMeshes.push(puff);
      this.smokePuffs.push(puff);
    }

    // Taut steel winch cable & glowing amber tension spark
    const winchCableMat = this.makeEmissiveMat("winch-cable-mat", "#D4DEE8");
    this.winchCableMesh = CreateCylinder(
      "maverick-winch-cable",
      { height: 1, diameter: 1, tessellation: 6 },
      scene,
    );
    this.winchCableMesh.parent = this.entitiesRoot;
    this.winchCableMesh.material = winchCableMat;
    this.winchCableMesh.rotationQuaternion = new Quaternion();
    this.winchCableMesh.isPickable = false;
    this.winchCableMesh.setEnabled(false);
    this.ownedMeshes.push(this.winchCableMesh);

    const winchSparkMat = this.makeEmissiveMat("winch-spark-mat", "#FFCC55");
    this.winchSparkMesh = CreateSphere(
      "maverick-winch-spark",
      { diameter: 0.48, segments: 6 },
      scene,
    );
    this.winchSparkMesh.parent = this.entitiesRoot;
    this.winchSparkMesh.material = winchSparkMat;
    this.winchSparkMesh.isPickable = false;
    this.winchSparkMesh.setEnabled(false);
    includeMeshInGlow(scene, this.winchSparkMesh);
    this.ownedMeshes.push(this.winchSparkMesh);

    // Expanding cyan EMP shockwave torus
    this.empRingMat = this.makeEmissiveMat("maverick-emp-mat", "#3DE8FF", {
      alpha: 0.85,
      freeze: false,
    });
    this.empRingMesh = CreateTorus(
      "maverick-emp-ring",
      { diameter: 2, thickness: 0.14, tessellation: 28 },
      scene,
    );
    this.empRingMesh.parent = this.entitiesRoot;
    this.empRingMesh.material = this.empRingMat;
    this.empRingMesh.isPickable = false;
    this.empRingMesh.setEnabled(false);
    includeMeshInGlow(scene, this.empRingMesh);
    this.ownedMeshes.push(this.empRingMesh);

    // Progressive Maverick front bullbar & hood gore spatter decals (driven by sim.vehicle.hoodGoreLevel)
    this.maverickGoreRoot = new TransformNode("maverick-gore-root", scene);
    this.maverickGoreRoot.parent = this.maverickChassis;
    this.maverickGoreRoot.setEnabled(false);
    this.ownedNodes.push(this.maverickGoreRoot);

    this.maverickGoreMat = this.makeBloodDecalMat("maverick-hood-gore-mat", "crimson", {
      freeze: false,
      backFaceCulling: false,
      zOffset: -2,
    });
    this.buildMaverickGoreDecals();

    // 2. Pooled Articulated Zombie Horde (fallback boxes disposed once .glb zombie pools load)
    this.zombieTorsoMats = {
      roamer: this.makeLitMat("zombie-torso-roamer", "#5F3E33", {
        maxLights: 2,
        bucket: this.zombieFallbackMaterials,
      }),
      sprinter: this.makeLitMat("zombie-torso-sprinter", "#8C2A2A", {
        maxLights: 2,
        bucket: this.zombieFallbackMaterials,
      }),
      nuker: this.makeLitMat("zombie-torso-nuker", "#362522", {
        emissiveHex: "#5E140A",
        maxLights: 2,
        bucket: this.zombieFallbackMaterials,
      }),
      spitter: this.makeLitMat("zombie-torso-spitter", "#334A32", {
        emissiveHex: "#103A14",
        maxLights: 2,
        bucket: this.zombieFallbackMaterials,
      }),
    };
    this.buildZombiePool();

    // 3. Slob Abomination Boss Rig
    this.bossRoot = new TransformNode("slob-boss-root", scene);
    this.bossRoot.parent = this.entitiesRoot;
    this.bossRoot.setEnabled(false);
    this.ownedNodes.push(this.bossRoot);

    this.bossBodyPivot = new TransformNode("slob-boss-pivot", scene);
    this.bossBodyPivot.parent = this.bossRoot;
    this.ownedNodes.push(this.bossBodyPivot);

    this.bossPustuleAuraMat = this.makeEmissiveMat("slob-pustule-aura-mat", "#C81420", {
      alpha: 0.16,
      freeze: false,
    });
    this.bossPustuleAuraMat.disableDepthWrite = true;
    this.buildBossFallbacksAndAuras();

    // 4. Operator Combat/Repair Drone Rig
    this.droneRoot = new TransformNode("operator-drone-root", scene);
    this.droneRoot.parent = this.entitiesRoot;
    this.droneRoot.setEnabled(false);
    this.ownedNodes.push(this.droneRoot);

    this.droneModelAnchor = new TransformNode("operator-drone-anchor", scene);
    this.droneModelAnchor.parent = this.droneRoot;
    this.ownedNodes.push(this.droneModelAnchor);
    this.buildDroneFallbacks();

    const droneBeamMat = this.makeEmissiveMat("drone-beam-mat", "#FFB830", { alpha: 0.92 });
    this.droneBeamMesh = CreateCylinder(
      "operator-drone-beam",
      { height: 1, diameter: 1, tessellation: 6 },
      scene,
    );
    this.droneBeamMesh.parent = this.entitiesRoot;
    this.droneBeamMesh.material = droneBeamMat;
    this.droneBeamMesh.rotationQuaternion = new Quaternion();
    this.droneBeamMesh.isPickable = false;
    this.droneBeamMesh.setEnabled(false);
    includeMeshInGlow(scene, this.droneBeamMesh);
    this.ownedMeshes.push(this.droneBeamMesh);

    // 5. Defender Shock Barricade Rig
    this.barricadeRoot = new TransformNode("defender-barricade-root", scene);
    this.barricadeRoot.parent = this.entitiesRoot;
    this.barricadeRoot.setEnabled(false);
    this.ownedNodes.push(this.barricadeRoot);

    const postMat = this.makeLitMat("barricade-post-mat", "#2B343E", {
      specular: 0.4,
      maxLights: 3,
    });
    const railMat = this.makeEmissiveMat("barricade-rail-mat", "#3DE8FF");
    this.barricadeFieldMat = this.makeEmissiveMat("barricade-field-mat", "#3DE8FF", {
      alpha: 0.34,
      backFaceCulling: false,
      freeze: false,
    });

    for (const sx of [-2.35, 2.35]) {
      const post = CreateCylinder(
        `barricade-post-${String(sx)}`,
        { height: 1.75, diameter: 0.24, tessellation: 8 },
        scene,
      );
      post.parent = this.barricadeRoot;
      post.position.set(sx, 0.875, 0);
      post.material = postMat;
      post.isPickable = false;
      this.ownedMeshes.push(post);
    }
    for (const ry of [0.45, 0.95, 1.45]) {
      const rail = CreateBox(
        `barricade-rail-${String(ry)}`,
        { width: 4.7, height: 0.08, depth: 0.08 },
        scene,
      );
      rail.parent = this.barricadeRoot;
      rail.position.y = ry;
      rail.material = railMat;
      rail.isPickable = false;
      this.ownedMeshes.push(rail);
    }
    this.barricadeFieldMesh = CreateBox(
      "barricade-shock-field",
      { width: 4.6, height: 1.4, depth: 0.06 },
      scene,
    );
    this.barricadeFieldMesh.parent = this.barricadeRoot;
    this.barricadeFieldMesh.position.y = 0.85;
    this.barricadeFieldMesh.material = this.barricadeFieldMat;
    this.barricadeFieldMesh.isPickable = false;
    this.ownedMeshes.push(this.barricadeFieldMesh);

    // 6. Fixed-capacity Projectile, Tracer, Explosion & 3D Blood Gore Pools
    this.bloodDecalMats = {
      crimson: this.makeBloodDecalMat("blood-decal-crimson-mat", "crimson", {
        freeze: true,
        backFaceCulling: true,
        zOffset: -1.5,
        useAtlas: true,
      }),
      toxic: this.makeBloodDecalMat("blood-decal-toxic-mat", "toxic", {
        freeze: true,
        backFaceCulling: true,
        zOffset: -1.5,
      }),
      molten: this.makeBloodDecalMat("blood-decal-molten-mat", "molten", {
        freeze: true,
        backFaceCulling: true,
        zOffset: -1.5,
      }),
    };
    this.buildVfxPools();
    this.buildBloodPools();
    this.buildContactShadowPool();
    this.buildMudClodPool();
    this.buildAcidPuddlePool();
    this.buildRangeTargets();
    this.buildFortifications();
    this.registerAllShadowCasters();
  }

  private makeBloodDecalMat(
    name: string,
    kind: BloodKind,
    options: {
      readonly freeze: boolean;
      readonly backFaceCulling: boolean;
      readonly zOffset: number;
      readonly useAtlas?: boolean;
    },
  ): StandardMaterial {
    const mat = new StandardMaterial(name, this.scene);
    const tex =
      options.useAtlas && kind === "crimson"
        ? (this.goreTextures?.bloodPoolAtlas ?? this.goreTextures?.crimson ?? null)
        : (this.goreTextures?.[kind] ?? null);
    if (tex) {
      mat.diffuseTexture = tex;
      mat.useAlphaFromDiffuseTexture = true;
      mat.diffuseColor = Color3.White();
      mat.alpha = 0.95;
    } else {
      mat.diffuseColor = Color3.FromHexString(
        kind === "toxic" ? "#3ED628" : kind === "molten" ? "#B82210" : "#68060D",
      );
      mat.alpha = 0.78;
    }
    if (kind === "crimson") {
      mat.specularColor = new Color3(0.68, 0.28, 0.3);
      mat.specularPower = 76;
      mat.emissiveColor = Color3.FromHexString("#2C0307");
    } else if (kind === "toxic") {
      mat.specularColor = new Color3(0.24, 0.48, 0.2);
      mat.specularPower = 40;
      mat.emissiveColor = Color3.FromHexString("#1A5E10");
    } else {
      mat.specularColor = new Color3(0.32, 0.16, 0.12);
      mat.specularPower = 36;
      mat.emissiveColor = Color3.FromHexString("#521208");
    }
    mat.maxSimultaneousLights = 2;
    mat.backFaceCulling = options.backFaceCulling;
    mat.zOffset = options.zOffset;
    mat.disableDepthWrite = true;
    if (options.freeze) {
      mat.freeze();
    }
    this.ownedMaterials.push(mat);
    return mat;
  }

  private buildMaverickGoreDecals(): void {
    // 1. Front bullbar bash-plate impact splatter (flush against twin angled bash plates at z ≈ 2.52)
    const bullbarSplatter = CreatePlane(
      "maverick-gore-bullbar",
      { width: 1.08, height: 0.44 },
      this.scene,
    );
    bullbarSplatter.parent = this.maverickGoreRoot;
    bullbarSplatter.position.set(0, 1.08, 2.525);
    bullbarSplatter.rotation.set(0.16, Math.PI, 0);
    bullbarSplatter.material = this.maverickGoreMat;
    bullbarSplatter.isPickable = false;
    this.ownedMeshes.push(bullbarSplatter);
    this.maverickGoreDecals.push({
      mesh: bullbarSplatter,
      baseScaleX: 1,
      baseScaleY: 1,
      baseScaleZ: 1,
      threshold: 0.05,
    });

    // 2. Center hood power-dome gore streak (visible from chase cam & front 3/4 view)
    const hoodCenter = CreateGround(
      "maverick-gore-hood-center",
      { width: 1.15, height: 0.96, subdivisions: 1 },
      this.scene,
    );
    hoodCenter.parent = this.maverickGoreRoot;
    hoodCenter.position.set(0.06, 1.405, 1.42);
    hoodCenter.rotation.set(0.075, 0.24, 0);
    hoodCenter.material = this.maverickGoreMat;
    hoodCenter.isPickable = false;
    this.ownedMeshes.push(hoodCenter);
    this.maverickGoreDecals.push({
      mesh: hoodCenter,
      baseScaleX: 1,
      baseScaleY: 1,
      baseScaleZ: 1,
      threshold: 0.18,
    });

    // 3. Right front fender & hood-corner roadkill splash
    const hoodFender = CreateGround(
      "maverick-gore-hood-fender",
      { width: 0.68, height: 0.78, subdivisions: 1 },
      this.scene,
    );
    hoodFender.parent = this.maverickGoreRoot;
    hoodFender.position.set(0.76, 1.32, 1.72);
    hoodFender.rotation.set(0.08, -0.45, 0);
    hoodFender.material = this.maverickGoreMat;
    hoodFender.isPickable = false;
    this.ownedMeshes.push(hoodFender);
    this.maverickGoreDecals.push({
      mesh: hoodFender,
      baseScaleX: 1,
      baseScaleY: 1,
      baseScaleZ: 1,
      threshold: 0.36,
    });
  }

  private makeLitMat(
    name: string,
    diffuseHex: string,
    options: {
      readonly specular?: number;
      readonly emissiveHex?: string;
      readonly alpha?: number;
      readonly maxLights?: number;
      readonly freeze?: boolean;
      readonly bucket?: StandardMaterial[];
    } = {},
  ): StandardMaterial {
    const mat = new StandardMaterial(name, this.scene);
    mat.diffuseColor = Color3.FromHexString(diffuseHex);
    const spec = options.specular ?? 0.16;
    mat.specularColor = new Color3(spec, spec, spec);
    mat.specularPower = 24;
    if (options.emissiveHex) {
      mat.emissiveColor = Color3.FromHexString(options.emissiveHex);
    }
    if (options.alpha !== undefined) {
      mat.alpha = options.alpha;
    }
    mat.maxSimultaneousLights = options.maxLights ?? 3;
    if (options.freeze !== false) {
      mat.freeze();
    }
    (options.bucket ?? this.ownedMaterials).push(mat);
    return mat;
  }

  private makeEmissiveMat(
    name: string,
    emissiveHex: string,
    options: {
      readonly alpha?: number;
      readonly backFaceCulling?: boolean;
      readonly freeze?: boolean;
      readonly bucket?: StandardMaterial[];
    } = {},
  ): StandardMaterial {
    const mat = new StandardMaterial(name, this.scene);
    mat.disableLighting = true;
    mat.emissiveColor = Color3.FromHexString(emissiveHex);
    if (options.alpha !== undefined) {
      mat.alpha = options.alpha;
    }
    if (options.backFaceCulling !== undefined) {
      mat.backFaceCulling = options.backFaceCulling;
    }
    if (options.freeze !== false) {
      mat.freeze();
    }
    (options.bucket ?? this.ownedMaterials).push(mat);
    return mat;
  }

  private buildMaverickFallbacks(): void {
    const oliveMat = this.makeLitMat("fb-mav-olive", "#444D2D", {
      maxLights: 4,
      bucket: this.maverickFallbackMaterials,
    });
    const steelMat = this.makeLitMat("fb-mav-steel", "#22262B", {
      specular: 0.4,
      maxLights: 4,
      bucket: this.maverickFallbackMaterials,
    });
    const redMat = this.makeLitMat("fb-mav-red", "#C92424", {
      emissiveHex: "#4D0C0C",
      maxLights: 4,
      bucket: this.maverickFallbackMaterials,
    });
    const lightMat = this.makeEmissiveMat("fb-mav-light", "#F0F8FF", {
      bucket: this.maverickFallbackMaterials,
    });

    const hull = CreateBox("fb-mav-hull", { width: 2.1, height: 0.72, depth: 4.5 }, this.scene);
    hull.parent = this.maverickModelAnchor;
    hull.position.set(0, 0.92, 0);
    hull.material = oliveMat;
    hull.isPickable = false;

    const cab = CreateBox("fb-mav-cab", { width: 1.95, height: 0.85, depth: 2.3 }, this.scene);
    cab.parent = this.maverickModelAnchor;
    cab.position.set(0, 1.68, -0.2);
    cab.material = oliveMat;
    cab.isPickable = false;

    const bullbar = CreateBox(
      "fb-mav-bullbar",
      { width: 2.35, height: 0.65, depth: 0.42 },
      this.scene,
    );
    bullbar.parent = this.maverickModelAnchor;
    bullbar.position.set(0, 0.88, 2.38);
    bullbar.material = steelMat;
    bullbar.isPickable = false;

    const jerrycan = CreateBox("fb-mav-fuel", { width: 0.55, height: 0.6, depth: 0.3 }, this.scene);
    jerrycan.parent = this.maverickModelAnchor;
    jerrycan.position.set(-0.55, 1.18, -2.25);
    jerrycan.material = redMat;
    jerrycan.isPickable = false;

    this.maverickFallbacks.push(hull, cab, bullbar, jerrycan);

    for (const sx of [-0.74, 0.74]) {
      const hl = CreateBox(
        `fb-mav-hl-${String(sx)}`,
        { width: 0.28, height: 0.22, depth: 0.14 },
        this.scene,
      );
      hl.parent = this.maverickModelAnchor;
      hl.position.set(sx, 0.98, 2.24);
      hl.material = lightMat;
      hl.isPickable = false;
      this.maverickFallbacks.push(hl);
    }

    const wheelSpecs: ReadonlyArray<{
      readonly key: string;
      readonly sx: number;
      readonly sz: number;
      readonly front: boolean;
    }> = [
      { key: "fl", sx: -1.06, sz: 1.52, front: true },
      { key: "fr", sx: 1.06, sz: 1.52, front: true },
      { key: "rl", sx: -1.06, sz: -1.48, front: false },
      { key: "rr", sx: 1.06, sz: -1.48, front: false },
    ];

    for (const spec of wheelSpecs) {
      let wheelParent: TransformNode = this.maverickModelAnchor;
      const spinNode = new TransformNode(`fb-mav-wheel-spin-${spec.key}`, this.scene);
      if (spec.front) {
        const steerPivot = new TransformNode(`fb-mav-wheel-${spec.key}-pivot`, this.scene);
        steerPivot.parent = this.maverickModelAnchor;
        steerPivot.position.set(spec.sx, 0.52, spec.sz);
        this.maverickFallbackNodes.push(steerPivot);
        this.maverickFallbackWheelSteerPivots.push(steerPivot);
        wheelParent = steerPivot;
        spinNode.position.set(0, 0, 0);
      } else {
        spinNode.position.set(spec.sx, 0.52, spec.sz);
      }
      spinNode.parent = wheelParent;
      this.maverickFallbackNodes.push(spinNode);
      this.maverickFallbackWheelSpinNodes.push(spinNode);

      const wheel = CreateCylinder(
        `fb-mav-wheel-${spec.key}`,
        { height: 0.42, diameter: 1.04, tessellation: 10 },
        this.scene,
      );
      wheel.parent = spinNode;
      wheel.rotation.z = Math.PI * 0.5;
      wheel.position.set(0, 0, 0);
      wheel.material = steelMat;
      wheel.isPickable = false;
      this.maverickFallbacks.push(wheel);
    }
  }

  private buildZombiePool(): void {
    const skinMat = this.makeLitMat("zombie-skin-mat", "#9BA69E", {
      maxLights: 2,
      bucket: this.zombieFallbackMaterials,
    });
    const denimMat = this.makeLitMat("zombie-denim-mat", "#2D3F52", {
      maxLights: 2,
      bucket: this.zombieFallbackMaterials,
    });
    const eyeMat = this.makeEmissiveMat("zombie-eye-glow-mat", "#FF7A14", {
      bucket: this.zombieFallbackMaterials,
    });
    const nukerSacMat = this.makeEmissiveMat("zombie-nuker-sac-mat", "#FF3B1F", {
      bucket: this.zombieFallbackMaterials,
    });
    const spitterJawMat = this.makeEmissiveMat("zombie-spitter-jaw-mat", "#5CFF3B", {
      bucket: this.zombieFallbackMaterials,
    });
    const burnFireTex = this.goreTextures?.fireballCloud ?? null;
    const burnMat = this.makeEmissiveMat("zombie-burn-mat", "#FF8C24", {
      alpha: 0.78,
      backFaceCulling: false,
      freeze: false,
    });
    burnMat.alphaMode = Constants.ALPHA_ADD;
    burnMat.disableDepthWrite = true;
    burnMat.maxSimultaneousLights = 0;
    if (burnFireTex) {
      burnMat.emissiveTexture = burnFireTex;
      burnMat.opacityTexture = burnFireTex;
    }
    burnMat.freeze();

    // Shared prototype meshes for InstancedMesh limbs/heads/eyes (disposed once .glb pools load)
    const headProto = CreateBox(
      "z-head-proto",
      { width: 0.34, height: 0.36, depth: 0.34 },
      this.scene,
    );
    headProto.material = skinMat;
    headProto.isVisible = false;
    headProto.isPickable = false;

    const eyeProto = CreateSphere("z-eye-proto", { diameter: 0.095, segments: 5 }, this.scene);
    eyeProto.material = eyeMat;
    eyeProto.isVisible = false;
    eyeProto.isPickable = false;

    const armProto = CreateBox(
      "z-arm-proto",
      { width: 0.16, height: 0.66, depth: 0.16 },
      this.scene,
    );
    armProto.material = skinMat;
    armProto.isVisible = false;
    armProto.isPickable = false;

    const legProto = CreateBox("z-leg-proto", { width: 0.2, height: 0.78, depth: 0.2 }, this.scene);
    legProto.material = denimMat;
    legProto.isVisible = false;
    legProto.isPickable = false;

    const nukerSacProto = CreateSphere(
      "z-nuker-sac-proto",
      { diameter: 0.54, segments: 6 },
      this.scene,
    );
    nukerSacProto.material = nukerSacMat;
    nukerSacProto.isVisible = false;
    nukerSacProto.isPickable = false;

    const spitterJawProto = CreateBox(
      "z-spitter-jaw-proto",
      { width: 0.28, height: 0.18, depth: 0.26 },
      this.scene,
    );
    spitterJawProto.material = spitterJawMat;
    spitterJawProto.isVisible = false;
    spitterJawProto.isPickable = false;

    // Shared crossed-quad flame prototype persists across fallback & .glb articulated zombie pools (1 instanced draw call)
    const burnPlaneA = CreatePlane("z-burn-proto-a", { width: 0.95, height: 1.35 }, this.scene);
    burnPlaneA.computeWorldMatrix(true);
    const burnPlaneB = CreatePlane("z-burn-proto-b", { width: 0.95, height: 1.35 }, this.scene);
    burnPlaneB.rotation.y = Math.PI * 0.5;
    burnPlaneB.computeWorldMatrix(true);
    const burnProto =
      Mesh.MergeMeshes([burnPlaneA, burnPlaneB], true, true, undefined, false, false) ?? burnPlaneA;
    burnProto.name = "z-burn-proto";
    burnProto.material = burnMat;
    burnProto.isVisible = false;
    burnProto.isPickable = false;
    this.excludeFromGlowLayers(burnProto);
    this.zombieBurnProto = burnProto;
    this.ownedMeshes.push(burnProto);

    this.zombieFallbackMeshes.push(
      headProto,
      eyeProto,
      armProto,
      legProto,
      nukerSacProto,
      spitterJawProto,
    );

    for (let i = 0; i < MAX_POOLED_ZOMBIES; i += 1) {
      const root = new TransformNode(`zombie-slot-${String(i)}`, this.scene);
      root.parent = this.entitiesRoot;
      root.setEnabled(false);
      this.zombieFallbackNodes.push(root);

      const bodyPivot = new TransformNode(`zombie-body-${String(i)}`, this.scene);
      bodyPivot.parent = root;
      bodyPivot.position.y = 0.78;
      this.zombieFallbackNodes.push(bodyPivot);

      const torso = CreateBox(
        `zombie-torso-${String(i)}`,
        { width: 0.56, height: 0.7, depth: 0.34 },
        this.scene,
      );
      torso.parent = bodyPivot;
      torso.position.y = 0.35;
      torso.material = this.zombieTorsoMats.roamer;
      torso.isPickable = false;
      this.zombieFallbackMeshes.push(torso);

      const head = headProto.createInstance(`zombie-head-${String(i)}`);
      head.parent = bodyPivot;
      head.position.set(0, 0.88, 0.04);
      head.isPickable = false;
      this.zombieFallbackMeshes.push(head);

      const eyeLeft = eyeProto.createInstance(`zombie-eyel-${String(i)}`);
      eyeLeft.parent = head;
      eyeLeft.position.set(-0.085, 0.03, 0.17);
      eyeLeft.isPickable = false;
      this.zombieFallbackMeshes.push(eyeLeft);

      const eyeRight = eyeProto.createInstance(`zombie-eyer-${String(i)}`);
      eyeRight.parent = head;
      eyeRight.position.set(0.085, 0.03, 0.17);
      eyeRight.isPickable = false;
      this.zombieFallbackMeshes.push(eyeRight);

      const armLeft = new TransformNode(`zombie-arml-${String(i)}`, this.scene);
      armLeft.parent = bodyPivot;
      armLeft.position.set(-0.37, 0.62, 0.04);
      this.zombieFallbackNodes.push(armLeft);
      const armLeftMesh = armProto.createInstance(`zombie-arml-m-${String(i)}`);
      armLeftMesh.parent = armLeft;
      armLeftMesh.position.y = -0.28;
      armLeftMesh.isPickable = false;
      this.zombieFallbackMeshes.push(armLeftMesh);

      const armRight = new TransformNode(`zombie-armr-${String(i)}`, this.scene);
      armRight.parent = bodyPivot;
      armRight.position.set(0.37, 0.62, 0.04);
      this.zombieFallbackNodes.push(armRight);
      const armRightMesh = armProto.createInstance(`zombie-armr-m-${String(i)}`);
      armRightMesh.parent = armRight;
      armRightMesh.position.y = -0.28;
      armRightMesh.isPickable = false;
      this.zombieFallbackMeshes.push(armRightMesh);

      const legLeft = new TransformNode(`zombie-legl-${String(i)}`, this.scene);
      legLeft.parent = root;
      legLeft.position.set(-0.15, 0.78, 0);
      this.zombieFallbackNodes.push(legLeft);
      const legLeftMesh = legProto.createInstance(`zombie-legl-m-${String(i)}`);
      legLeftMesh.parent = legLeft;
      legLeftMesh.position.y = -0.39;
      legLeftMesh.isPickable = false;
      this.zombieFallbackMeshes.push(legLeftMesh);

      const legRight = new TransformNode(`zombie-legr-${String(i)}`, this.scene);
      legRight.parent = root;
      legRight.position.set(0.15, 0.78, 0);
      this.zombieFallbackNodes.push(legRight);
      const legRightMesh = legProto.createInstance(`zombie-legr-m-${String(i)}`);
      legRightMesh.parent = legRight;
      legRightMesh.position.y = -0.39;
      legRightMesh.isPickable = false;
      this.zombieFallbackMeshes.push(legRightMesh);

      const nukerSac = nukerSacProto.createInstance(`zombie-nuker-${String(i)}`);
      nukerSac.parent = bodyPivot;
      nukerSac.position.set(0, 0.36, 0.22);
      nukerSac.isPickable = false;
      nukerSac.setEnabled(false);
      this.zombieFallbackMeshes.push(nukerSac);

      const spitterJaw = spitterJawProto.createInstance(`zombie-spitter-${String(i)}`);
      spitterJaw.parent = head;
      spitterJaw.position.set(0, -0.11, 0.12);
      spitterJaw.isPickable = false;
      spitterJaw.setEnabled(false);
      this.zombieFallbackMeshes.push(spitterJaw);

      const burnHalo = burnProto.createInstance(`zombie-burn-${String(i)}`);
      burnHalo.parent = root;
      burnHalo.position.y = 1.24;
      burnHalo.isPickable = false;
      burnHalo.setEnabled(false);
      this.zombieFallbackMeshes.push(burnHalo);

      this.zombieSlots.push({
        root,
        bodyPivot,
        torso,
        head,
        eyeLeft,
        eyeRight,
        armLeft,
        armRight,
        legLeft,
        legRight,
        nukerSac,
        spitterJaw,
        burnHalo,
        active: false,
        lastKind: null,
        headPoppedApplied: false,
      });
    }
  }

  private buildBossFallbacksAndAuras(): void {
    const obsidianMat = this.makeLitMat("fb-boss-obsidian", "#261E22", {
      specular: 0.28,
      maxLights: 4,
      bucket: this.bossFallbackMaterials,
    });
    const boneMat = this.makeLitMat("fb-boss-bone", "#E5DDD0", {
      specular: 0.16,
      maxLights: 4,
      bucket: this.bossFallbackMaterials,
    });
    const pustuleMat = this.makeEmissiveMat("fb-boss-pustule", "#FF1E26", {
      bucket: this.bossFallbackMaterials,
    });

    const torso = CreateBox("fb-boss-torso", { width: 2.3, height: 2.2, depth: 1.5 }, this.scene);
    torso.parent = this.bossBodyPivot;
    torso.position.set(0, 2.2, 0);
    torso.material = obsidianMat;
    torso.isPickable = false;

    const ribs = CreateBox("fb-boss-ribs", { width: 1.45, height: 1.35, depth: 0.35 }, this.scene);
    ribs.parent = this.bossBodyPivot;
    ribs.position.set(0, 2.05, 0.72);
    ribs.material = boneMat;
    ribs.isPickable = false;

    const head = CreateSphere("fb-boss-head", { diameter: 0.82, segments: 8 }, this.scene);
    head.parent = this.bossBodyPivot;
    head.position.set(0, 2.75, 0.82);
    head.material = boneMat;
    head.isPickable = false;

    const leftArm = CreateBox(
      "fb-boss-arml",
      { width: 0.65, height: 2.3, depth: 0.65 },
      this.scene,
    );
    leftArm.parent = this.bossBodyPivot;
    leftArm.position.set(-1.55, 1.85, 0.25);
    leftArm.rotation.z = 0.2;
    leftArm.material = obsidianMat;
    leftArm.isPickable = false;

    const rightArm = CreateBox(
      "fb-boss-armr",
      { width: 0.65, height: 2.3, depth: 0.65 },
      this.scene,
    );
    rightArm.parent = this.bossBodyPivot;
    rightArm.position.set(1.55, 1.85, 0.25);
    rightArm.rotation.z = -0.2;
    rightArm.material = obsidianMat;
    rightArm.isPickable = false;

    const leftLeg = CreateBox(
      "fb-boss-legl",
      { width: 0.68, height: 1.3, depth: 0.75 },
      this.scene,
    );
    leftLeg.parent = this.bossBodyPivot;
    leftLeg.position.set(-0.62, 0.65, 0);
    leftLeg.material = obsidianMat;
    leftLeg.isPickable = false;

    const rightLeg = CreateBox(
      "fb-boss-legr",
      { width: 0.68, height: 1.3, depth: 0.75 },
      this.scene,
    );
    rightLeg.parent = this.bossBodyPivot;
    rightLeg.position.set(0.62, 0.65, 0);
    rightLeg.material = obsidianMat;
    rightLeg.isPickable = false;

    const pustuleL = CreateSphere("fb-boss-pustule-l", { diameter: 1.05, segments: 8 }, this.scene);
    pustuleL.parent = this.bossBodyPivot;
    pustuleL.position.set(0.98, 3.63, 0.26);
    pustuleL.material = pustuleMat;
    pustuleL.isPickable = false;
    includeMeshInGlow(this.scene, pustuleL);

    const pustuleC = CreateSphere("fb-boss-pustule-c", { diameter: 1.15, segments: 8 }, this.scene);
    pustuleC.parent = this.bossBodyPivot;
    pustuleC.position.set(0.08, 3.61, 0.46);
    pustuleC.material = pustuleMat;
    pustuleC.isPickable = false;
    includeMeshInGlow(this.scene, pustuleC);

    this.bossFallbacks.push(
      torso,
      ribs,
      head,
      leftArm,
      rightArm,
      leftLeg,
      rightLeg,
      pustuleL,
      pustuleC,
    );

    // Subtle inner crimson shimmer aligned to slob-boss.glb multi-berry ruby clusters (excluded from GlowLayer)
    const auraOffsets: readonly [number, number, number][] = [
      [0.98, 3.63, 0.26],
      [0.08, 3.61, 0.46],
    ];
    for (let i = 0; i < auraOffsets.length; i += 1) {
      const off = auraOffsets[i];
      if (!off) continue;
      const aura = CreateSphere(
        `boss-pustule-aura-${String(i)}`,
        { diameter: 0.76, segments: 8 },
        this.scene,
      );
      aura.parent = this.bossBodyPivot;
      aura.position.set(off[0], off[1], off[2]);
      aura.material = this.bossPustuleAuraMat;
      aura.isPickable = false;
      this.excludeFromGlowLayers(aura);
      this.ownedMeshes.push(aura);
      this.bossPustuleAuras.push(aura);
    }

    // Slob Boss Ground Slam warning telegraph disc & exploding crimson-orange shockwave torus
    this.bossSlamRingMat = this.makeEmissiveMat("boss-slam-ring-mat", "#FF2E1E", {
      alpha: 0.78,
      freeze: false,
    });
    this.bossSlamRingMat.disableDepthWrite = true;
    this.bossSlamRingMesh = CreateTorus(
      "boss-slam-ring",
      { diameter: 2, thickness: 0.14, tessellation: 28 },
      this.scene,
    );
    this.bossSlamRingMesh.parent = this.entitiesRoot;
    this.bossSlamRingMesh.material = this.bossSlamRingMat;
    this.bossSlamRingMesh.rotationQuaternion = new Quaternion();
    this.bossSlamRingMesh.isPickable = false;
    this.bossSlamRingMesh.setEnabled(false);
    this.ownedMeshes.push(this.bossSlamRingMesh);

    this.bossSlamDiscMat = this.makeEmissiveMat("boss-slam-disc-mat", "#FF2B1A", {
      alpha: 0.2,
      backFaceCulling: false,
      freeze: false,
    });
    this.bossSlamDiscMat.disableDepthWrite = true;
    this.bossSlamDiscMat.zOffset = -1.2;
    this.bossSlamDiscMesh = CreateGround(
      "boss-slam-disc",
      { width: 2, height: 2, subdivisions: 1 },
      this.scene,
    );
    this.bossSlamDiscMesh.parent = this.entitiesRoot;
    this.bossSlamDiscMesh.material = this.bossSlamDiscMat;
    this.bossSlamDiscMesh.rotationQuaternion = new Quaternion();
    this.bossSlamDiscMesh.isPickable = false;
    this.bossSlamDiscMesh.setEnabled(false);
    this.ownedMeshes.push(this.bossSlamDiscMesh);
  }

  private buildDroneFallbacks(): void {
    const bodyMat = this.makeLitMat("fb-drone-body", "#1E2226", {
      specular: 0.4,
      maxLights: 4,
      bucket: this.droneFallbackMaterials,
    });
    const amberMat = this.makeLitMat("fb-drone-amber", "#F59E20", {
      emissiveHex: "#5A3605",
      maxLights: 4,
      bucket: this.droneFallbackMaterials,
    });
    const eyeMat = this.makeEmissiveMat("fb-drone-eye", "#FFD866", {
      bucket: this.droneFallbackMaterials,
    });

    const core = CreateBox("fb-drone-core", { width: 0.42, height: 0.24, depth: 0.54 }, this.scene);
    core.parent = this.droneModelAnchor;
    core.material = bodyMat;
    core.isPickable = false;

    const booms = CreateBox(
      "fb-drone-booms",
      { width: 0.96, height: 0.08, depth: 0.12 },
      this.scene,
    );
    booms.parent = this.droneModelAnchor;
    booms.material = bodyMat;
    booms.isPickable = false;

    const finL = CreateBox("fb-drone-finl", { width: 0.06, height: 0.34, depth: 0.28 }, this.scene);
    finL.parent = this.droneModelAnchor;
    finL.position.set(-0.18, 0.18, -0.05);
    finL.rotation.z = 0.25;
    finL.material = amberMat;
    finL.isPickable = false;

    const finR = CreateBox("fb-drone-finr", { width: 0.06, height: 0.34, depth: 0.28 }, this.scene);
    finR.parent = this.droneModelAnchor;
    finR.position.set(0.18, 0.18, -0.05);
    finR.rotation.z = -0.25;
    finR.material = amberMat;
    finR.isPickable = false;

    const eye = CreateSphere("fb-drone-eye-m", { diameter: 0.14, segments: 6 }, this.scene);
    eye.parent = this.droneModelAnchor;
    eye.position.set(0, -0.02, 0.28);
    eye.material = eyeMat;
    eye.isPickable = false;
    includeMeshInGlow(this.scene, eye);

    this.droneFallbacks.push(core, booms, finL, finR, eye);
  }

  private createCrossedSparkProto(name: string, mat: StandardMaterial): Mesh {
    const planeA = CreatePlane(`${name}-a`, { width: 1, height: 1 }, this.scene);
    planeA.computeWorldMatrix(true);
    const planeB = CreatePlane(`${name}-b`, { width: 1, height: 1 }, this.scene);
    planeB.rotation.y = Math.PI * 0.5;
    planeB.computeWorldMatrix(true);
    const merged =
      Mesh.MergeMeshes([planeA, planeB], true, true, undefined, false, false) ?? planeA;
    merged.name = name;
    merged.material = mat;
    merged.isVisible = false;
    merged.isPickable = false;
    this.excludeFromGlowLayers(merged);
    this.ownedMeshes.push(merged);
    return merged;
  }

  private buildVfxPools(): void {
    this.explosionCoreTex = this.createExplosionCoreTexture();
    this.explosionRingTex = this.createExplosionRingTexture();
    const fireTex = this.goreTextures?.fireballCloud ?? null;
    const smokeTex = this.goreTextures?.smokePlume ?? null;
    const sparkTex = this.goreTextures?.sparkStreak ?? null;
    const scorchTex = this.goreTextures?.blastScorch ?? null;

    // 1. Tumbling 3D Frag Grenade Pool (faceted olive+crimson fallback disposed when frag-grenade.glb loads)
    const grenadeFbMat = this.makeLitMat("proj-grenade-fb-mat", "#FFFFFF", {
      specular: 0.34,
      maxLights: 2,
      bucket: this.grenadeFallbackMaterials,
    });
    const fbBody = CreateCylinder(
      "proj-grenade-fb-body",
      { height: 0.17, diameterTop: 0.11, diameterBottom: 0.125, tessellation: 8 },
      this.scene,
    );
    bakeVertexColor(fbBody, "#3F4D34");
    fbBody.computeWorldMatrix(true);
    const fbNeck = CreateCylinder(
      "proj-grenade-fb-neck",
      { height: 0.055, diameterTop: 0.052, diameterBottom: 0.06, tessellation: 6 },
      this.scene,
    );
    fbNeck.position.y = 0.1;
    bakeVertexColor(fbNeck, "#6E7882");
    fbNeck.computeWorldMatrix(true);
    const fbSpoon = CreateBox(
      "proj-grenade-fb-spoon",
      { width: 0.024, height: 0.17, depth: 0.024 },
      this.scene,
    );
    fbSpoon.position.set(0.068, 0.02, 0);
    bakeVertexColor(fbSpoon, "#D92820");
    fbSpoon.computeWorldMatrix(true);
    const grenadeProto =
      Mesh.MergeMeshes([fbBody, fbNeck, fbSpoon], true, true, undefined, false, false) ?? fbBody;
    grenadeProto.name = "proj-grenade-proto";
    grenadeProto.material = grenadeFbMat;
    grenadeProto.isVisible = false;
    grenadeProto.isPickable = false;
    this.grenadeFallbackProto = grenadeProto;

    const grenadeTrailMat = this.makeEmissiveMat("proj-grenade-trail-mat", "#FFB45C", {
      alpha: 0.62,
      backFaceCulling: false,
      freeze: false,
    });
    grenadeTrailMat.alphaMode = Constants.ALPHA_ADD;
    grenadeTrailMat.disableDepthWrite = true;
    grenadeTrailMat.maxSimultaneousLights = 0;
    const grenadeTrailTex = this.explosionCoreTex ?? smokeTex;
    if (grenadeTrailTex) {
      grenadeTrailMat.opacityTexture = grenadeTrailTex;
    }
    grenadeTrailMat.freeze();
    const grenadeTrailProto = CreatePlane("proj-grenade-trail-proto", { size: 1 }, this.scene);
    grenadeTrailProto.billboardMode = AbstractMesh.BILLBOARDMODE_ALL;
    grenadeTrailProto.material = grenadeTrailMat;
    grenadeTrailProto.isVisible = false;
    grenadeTrailProto.isPickable = false;
    this.excludeFromGlowLayers(grenadeTrailProto);
    this.ownedMeshes.push(grenadeTrailProto);

    for (let i = 0; i < MAX_GRENADE_SLOTS; i += 1) {
      const root = new TransformNode(`proj-grenade-slot-${String(i)}`, this.scene);
      root.parent = this.entitiesRoot;
      root.setEnabled(false);
      this.ownedNodes.push(root);

      const spinPivot = new TransformNode(`proj-grenade-spin-${String(i)}`, this.scene);
      spinPivot.parent = root;
      spinPivot.scaling.set(GRENADE_MODEL_SCALE, GRENADE_MODEL_SCALE, GRENADE_MODEL_SCALE);
      this.ownedNodes.push(spinPivot);

      const fallbackMesh = grenadeProto.createInstance(`proj-grenade-${String(i)}`);
      fallbackMesh.parent = spinPivot;
      fallbackMesh.isPickable = false;

      const beaconMat = this.makeEmissiveMat(`proj-grenade-beacon-mat-${String(i)}`, "#FF2B1F", {
        alpha: 0.78,
        backFaceCulling: false,
        freeze: false,
      });
      beaconMat.disableDepthWrite = true;
      beaconMat.alphaMode = Constants.ALPHA_ADD;
      beaconMat.maxSimultaneousLights = 0;
      if (this.explosionCoreTex) {
        beaconMat.opacityTexture = this.explosionCoreTex;
      }
      const beaconMesh = CreatePlane(
        `proj-grenade-beacon-${String(i)}`,
        { size: 0.24 },
        this.scene,
      );
      beaconMesh.parent = root;
      beaconMesh.position.set(0, 0.05, 0);
      beaconMesh.billboardMode = AbstractMesh.BILLBOARDMODE_ALL;
      beaconMesh.material = beaconMat;
      beaconMesh.isPickable = false;
      includeMeshInGlow(this.scene, beaconMesh);
      this.ownedMeshes.push(beaconMesh);

      const groundRingMat = this.makeEmissiveMat(
        `proj-grenade-ground-ring-mat-${String(i)}`,
        "#FF341A",
        {
          alpha: 0.45,
          backFaceCulling: false,
          freeze: false,
        },
      );
      groundRingMat.disableDepthWrite = true;
      groundRingMat.alphaMode = Constants.ALPHA_ADD;
      groundRingMat.maxSimultaneousLights = 0;
      groundRingMat.zOffset = -1.4;
      if (this.explosionRingTex) {
        groundRingMat.opacityTexture = this.explosionRingTex;
      }
      const groundRingMesh = CreateGround(
        `proj-grenade-ground-ring-${String(i)}`,
        { width: 2, height: 2, subdivisions: 1 },
        this.scene,
      );
      groundRingMesh.parent = this.entitiesRoot;
      groundRingMesh.material = groundRingMat;
      groundRingMesh.rotationQuaternion = new Quaternion();
      groundRingMesh.isPickable = false;
      groundRingMesh.setEnabled(false);
      includeMeshInGlow(this.scene, groundRingMesh);
      this.ownedMeshes.push(groundRingMesh);

      const trailMeshes: InstancedMesh[] = [];
      for (let w = 0; w < GRENADE_TRAIL_WISPS; w += 1) {
        const wisp = grenadeTrailProto.createInstance(
          `proj-grenade-trail-${String(i)}-${String(w)}`,
        );
        wisp.parent = this.entitiesRoot;
        wisp.billboardMode = AbstractMesh.BILLBOARDMODE_ALL;
        wisp.isPickable = false;
        wisp.setEnabled(false);
        this.ownedMeshes.push(wisp);
        trailMeshes.push(wisp);
      }

      const trailAge = new Float32Array(GRENADE_TRAIL_WISPS);
      trailAge.fill(GRENADE_TRAIL_LIFE_SEC + 1);
      this.grenadeSlots.push({
        root,
        spinPivot,
        fallbackMesh,
        modelInstance: null,
        beaconMesh,
        beaconMat,
        groundRingMesh,
        groundRingMat,
        trailMeshes,
        trailX: new Float32Array(GRENADE_TRAIL_WISPS),
        trailY: new Float32Array(GRENADE_TRAIL_WISPS),
        trailZ: new Float32Array(GRENADE_TRAIL_WISPS),
        trailAge,
        trailCursor: 0,
        trailEmitAccum: 0,
        trailHasActive: false,
        active: false,
        assignedProjId: -1,
        rotX: 0,
        rotZ: 0,
      });
    }

    // 2. Visceral Spitter Acid-Bile Projectile Pool (elongated toxic teardrop + 3 satellites + emerald mist + 6 dripping flecks)
    const acidCoreMat = new StandardMaterial("proj-acid-core-mat", this.scene);
    acidCoreMat.diffuseColor = Color3.FromHexString("#38E828");
    acidCoreMat.emissiveColor = Color3.FromHexString("#C4FF4D");
    acidCoreMat.specularColor = Color3.FromHexString("#E8FFBE");
    acidCoreMat.specularPower = 88;
    acidCoreMat.maxSimultaneousLights = 2;
    acidCoreMat.freeze();
    this.ownedMaterials.push(acidCoreMat);

    const acidCoreProto = CreateSphere(
      "proj-acid-spit-proto",
      { diameter: 1, segments: 8 },
      this.scene,
    );
    acidCoreProto.material = acidCoreMat;
    acidCoreProto.isVisible = false;
    acidCoreProto.isPickable = false;
    this.ownedMeshes.push(acidCoreProto);

    const acidDropMat = this.makeEmissiveMat("proj-acid-drop-mat", "#C4FF4D");
    acidDropMat.maxSimultaneousLights = 0;
    const acidDropProto = CreateSphere(
      "proj-acid-drop-proto",
      { diameter: 1, segments: 6 },
      this.scene,
    );
    acidDropProto.material = acidDropMat;
    acidDropProto.isVisible = false;
    acidDropProto.isPickable = false;
    this.ownedMeshes.push(acidDropProto);

    const acidHaloMat = this.makeEmissiveMat("proj-acid-halo-mat", "#38E828", {
      alpha: 0.62,
      backFaceCulling: false,
      freeze: false,
    });
    acidHaloMat.disableDepthWrite = true;
    acidHaloMat.alphaMode = Constants.ALPHA_ADD;
    acidHaloMat.maxSimultaneousLights = 0;
    const acidMistTex = this.goreTextures?.bloodMist ?? fireTex;
    if (acidMistTex) {
      acidHaloMat.opacityTexture = acidMistTex;
    }
    acidHaloMat.freeze();
    const acidHaloProto = CreatePlane("proj-acid-halo-proto", { size: 1 }, this.scene);
    acidHaloProto.billboardMode = AbstractMesh.BILLBOARDMODE_ALL;
    acidHaloProto.material = acidHaloMat;
    acidHaloProto.isVisible = false;
    acidHaloProto.isPickable = false;
    this.excludeFromGlowLayers(acidHaloProto);
    this.ownedMeshes.push(acidHaloProto);

    for (let i = 0; i < MAX_ACID_SPIT_SLOTS; i += 1) {
      const root = new TransformNode(`proj-acid-spit-slot-${String(i)}`, this.scene);
      root.parent = this.entitiesRoot;
      root.rotationQuaternion = new Quaternion();
      root.setEnabled(false);
      this.ownedNodes.push(root);

      const coreMesh = acidCoreProto.createInstance(`proj-acid-spit-${String(i)}`);
      coreMesh.parent = root;
      coreMesh.scaling.set(0.28, 0.28, 0.92);
      coreMesh.isPickable = false;
      this.ownedMeshes.push(coreMesh);

      const satellites: InstancedMesh[] = [];
      for (let s = 0; s < ACID_SATELLITE_COUNT; s += 1) {
        const sat = acidDropProto.createInstance(`proj-acid-sat-${String(i)}-${String(s)}`);
        sat.parent = root;
        sat.isPickable = false;
        this.ownedMeshes.push(sat);
        satellites.push(sat);
      }

      const mistHalo = acidHaloProto.createInstance(`proj-acid-halo-${String(i)}`);
      mistHalo.parent = root;
      mistHalo.billboardMode = AbstractMesh.BILLBOARDMODE_ALL;
      mistHalo.scaling.set(1.12, 1.12, 1.12);
      mistHalo.isPickable = false;
      this.ownedMeshes.push(mistHalo);

      const trailFlecks: InstancedMesh[] = [];
      for (let f = 0; f < ACID_TRAIL_FLECKS; f += 1) {
        const fleck = acidDropProto.createInstance(`proj-acid-fleck-${String(i)}-${String(f)}`);
        fleck.parent = this.entitiesRoot;
        fleck.isPickable = false;
        fleck.setEnabled(false);
        this.ownedMeshes.push(fleck);
        trailFlecks.push(fleck);
      }

      const trailAge = new Float32Array(ACID_TRAIL_FLECKS);
      trailAge.fill(ACID_TRAIL_LIFE_SEC + 1);
      this.acidSpitSlots.push({
        root,
        coreMesh,
        satellites,
        mistHalo,
        trailFlecks,
        trailX: new Float32Array(ACID_TRAIL_FLECKS),
        trailY: new Float32Array(ACID_TRAIL_FLECKS),
        trailZ: new Float32Array(ACID_TRAIL_FLECKS),
        trailVx: new Float32Array(ACID_TRAIL_FLECKS),
        trailVz: new Float32Array(ACID_TRAIL_FLECKS),
        trailAge,
        trailCursor: 0,
        trailEmitAccum: 0,
        trailHasActive: false,
        active: false,
        assignedProjId: -1,
      });
    }

    // 3. Roaring Strike Kinetic Fireball Pool (incandescent white-gold core + 2 counter-rotating jagged fire shells + crackling kinetic ring + 4 fire wisps)
    const fbCoreMat = this.makeEmissiveMat("proj-fireball-core-mat", "#FFF7CC");
    fbCoreMat.maxSimultaneousLights = 0;
    const fbCoreProto = CreateSphere(
      "proj-fireball-proto",
      { diameter: 0.34, segments: 8 },
      this.scene,
    );
    fbCoreProto.material = fbCoreMat;
    fbCoreProto.isVisible = false;
    fbCoreProto.isPickable = false;
    this.ownedMeshes.push(fbCoreProto);

    const fbShellInnerMat = this.makeEmissiveMat("proj-fireball-shell-inner-mat", "#FF921C", {
      alpha: 0.84,
      backFaceCulling: false,
      freeze: true,
    });
    fbShellInnerMat.disableDepthWrite = true;
    fbShellInnerMat.alphaMode = Constants.ALPHA_ADD;
    fbShellInnerMat.maxSimultaneousLights = 0;
    if (fireTex) {
      fbShellInnerMat.opacityTexture = fireTex;
    }
    const fbShellInnerProto = CreatePlane(
      "proj-fireball-shell-inner-proto",
      { size: 1 },
      this.scene,
    );
    fbShellInnerProto.material = fbShellInnerMat;
    fbShellInnerProto.isVisible = false;
    fbShellInnerProto.isPickable = false;
    this.excludeFromGlowLayers(fbShellInnerProto);
    this.ownedMeshes.push(fbShellInnerProto);

    const fbShellOuterMat = this.makeEmissiveMat("proj-fireball-shell-outer-mat", "#D92B04", {
      alpha: 0.72,
      backFaceCulling: false,
      freeze: true,
    });
    fbShellOuterMat.disableDepthWrite = true;
    fbShellOuterMat.alphaMode = Constants.ALPHA_ADD;
    fbShellOuterMat.maxSimultaneousLights = 0;
    if (fireTex) {
      fbShellOuterMat.opacityTexture = fireTex;
    }
    const fbShellOuterProto = CreatePlane(
      "proj-fireball-shell-outer-proto",
      { size: 1 },
      this.scene,
    );
    fbShellOuterProto.material = fbShellOuterMat;
    fbShellOuterProto.isVisible = false;
    fbShellOuterProto.isPickable = false;
    this.excludeFromGlowLayers(fbShellOuterProto);
    this.ownedMeshes.push(fbShellOuterProto);

    const fbKineticRingMat = this.makeEmissiveMat("proj-fireball-ring-mat", "#FFE27A", {
      alpha: 0.68,
      backFaceCulling: false,
      freeze: true,
    });
    fbKineticRingMat.disableDepthWrite = true;
    fbKineticRingMat.alphaMode = Constants.ALPHA_ADD;
    fbKineticRingMat.maxSimultaneousLights = 0;
    const fbKineticRingProto = CreateTorus(
      "proj-fireball-ring-proto",
      { diameter: 0.84, thickness: 0.045, tessellation: 16 },
      this.scene,
    );
    fbKineticRingProto.material = fbKineticRingMat;
    fbKineticRingProto.isVisible = false;
    fbKineticRingProto.isPickable = false;
    this.excludeFromGlowLayers(fbKineticRingProto);
    this.ownedMeshes.push(fbKineticRingProto);

    const fbTrailProto = CreatePlane("proj-fireball-trail-proto", { size: 1 }, this.scene);
    fbTrailProto.billboardMode = AbstractMesh.BILLBOARDMODE_ALL;
    fbTrailProto.material = fbShellOuterMat;
    fbTrailProto.isVisible = false;
    fbTrailProto.isPickable = false;
    this.excludeFromGlowLayers(fbTrailProto);
    this.ownedMeshes.push(fbTrailProto);

    for (let i = 0; i < MAX_FIREBALL_SLOTS; i += 1) {
      const root = new TransformNode(`proj-fireball-slot-${String(i)}`, this.scene);
      root.parent = this.entitiesRoot;
      root.rotationQuaternion = new Quaternion();
      root.setEnabled(false);
      this.ownedNodes.push(root);

      const coreMesh = fbCoreProto.createInstance(`proj-fireball-${String(i)}`);
      coreMesh.parent = root;
      coreMesh.isPickable = false;
      this.ownedMeshes.push(coreMesh);

      const billboardAnchor = new TransformNode(`proj-fireball-bb-${String(i)}`, this.scene);
      billboardAnchor.parent = root;
      billboardAnchor.billboardMode = AbstractMesh.BILLBOARDMODE_ALL;
      this.ownedNodes.push(billboardAnchor);

      const shellInner = fbShellInnerProto.createInstance(`proj-fireball-shell-in-${String(i)}`);
      shellInner.parent = billboardAnchor;
      shellInner.isPickable = false;
      this.ownedMeshes.push(shellInner);

      const shellOuter = fbShellOuterProto.createInstance(`proj-fireball-shell-out-${String(i)}`);
      shellOuter.parent = billboardAnchor;
      shellOuter.position.z = -0.06;
      shellOuter.isPickable = false;
      this.ownedMeshes.push(shellOuter);

      const kineticRing = fbKineticRingProto.createInstance(`proj-fireball-ring-${String(i)}`);
      kineticRing.parent = root;
      kineticRing.isPickable = false;
      this.ownedMeshes.push(kineticRing);

      const trailWisps: InstancedMesh[] = [];
      for (let w = 0; w < FIREBALL_TRAIL_WISPS; w += 1) {
        const wisp = fbTrailProto.createInstance(`proj-fireball-trail-${String(i)}-${String(w)}`);
        wisp.parent = this.entitiesRoot;
        wisp.billboardMode = AbstractMesh.BILLBOARDMODE_ALL;
        wisp.isPickable = false;
        wisp.setEnabled(false);
        this.ownedMeshes.push(wisp);
        trailWisps.push(wisp);
      }

      const trailAge = new Float32Array(FIREBALL_TRAIL_WISPS);
      trailAge.fill(FIREBALL_TRAIL_LIFE_SEC + 1);
      this.fireballSlots.push({
        root,
        coreMesh,
        billboardAnchor,
        shellInner,
        shellOuter,
        kineticRing,
        trailWisps,
        trailX: new Float32Array(FIREBALL_TRAIL_WISPS),
        trailY: new Float32Array(FIREBALL_TRAIL_WISPS),
        trailZ: new Float32Array(FIREBALL_TRAIL_WISPS),
        trailAge,
        trailCursor: 0,
        trailEmitAccum: 0,
        trailHasActive: false,
        active: false,
        assignedProjId: -1,
      });
    }

    // 4. 24 Pooled Bullet/Flame/Laser Tracers sharing cached frozen materials per color hex
    const defaultTracerMat = this.getOrCreateTracerMat("#FFD166");
    for (let i = 0; i < MAX_POOLED_TRACERS; i += 1) {
      const mesh = CreateCylinder(
        `tracer-slot-${String(i)}`,
        { height: 1, diameter: 1, tessellation: 5 },
        this.scene,
      );
      mesh.parent = this.entitiesRoot;
      mesh.material = defaultTracerMat;
      mesh.rotationQuaternion = new Quaternion();
      mesh.isPickable = false;
      mesh.setEnabled(false);
      this.ownedMeshes.push(mesh);
      this.tracerSlots.push({ mesh, active: false, lastColorHex: "#FFD166" });
    }

    // 5. 12 Pooled Multi-Stage Explosions (flash core + 6 billowing fireball plumes + 5 rising charcoal smoke plumes + 12 ballistic spark streaks + ground shockwave ring)
    const expSparkMat = this.makeEmissiveMat("explosion-spark-mat", "#FFE68A", {
      alpha: 0.92,
      backFaceCulling: false,
      freeze: true,
    });
    expSparkMat.disableDepthWrite = true;
    expSparkMat.alphaMode = Constants.ALPHA_ADD;
    expSparkMat.maxSimultaneousLights = 0;
    if (sparkTex) {
      expSparkMat.opacityTexture = sparkTex;
    }
    const expSparkProto = this.createCrossedSparkProto("explosion-spark-proto", expSparkMat);

    for (let i = 0; i < MAX_POOLED_EXPLOSIONS; i += 1) {
      const root = new TransformNode(`explosion-slot-${String(i)}`, this.scene);
      root.parent = this.entitiesRoot;
      root.setEnabled(false);
      this.ownedNodes.push(root);

      const coreMat = this.makeEmissiveMat(`explosion-core-mat-${String(i)}`, "#FFF8D6", {
        alpha: 0.88,
        backFaceCulling: false,
        freeze: false,
      });
      coreMat.disableDepthWrite = true;
      coreMat.alphaMode = Constants.ALPHA_ADD;
      coreMat.maxSimultaneousLights = 0;
      if (this.explosionCoreTex) {
        coreMat.opacityTexture = this.explosionCoreTex;
      }
      const coreMesh = CreatePlane(`explosion-core-${String(i)}`, { size: 1 }, this.scene);
      coreMesh.parent = root;
      coreMesh.billboardMode = AbstractMesh.BILLBOARDMODE_ALL;
      coreMesh.material = coreMat;
      coreMesh.isPickable = false;
      this.excludeFromGlowLayers(coreMesh);
      this.ownedMeshes.push(coreMesh);

      const fireMat = this.makeEmissiveMat(`explosion-mat-${String(i)}`, "#FF7A14", {
        alpha: 0.84,
        backFaceCulling: false,
        freeze: false,
      });
      fireMat.disableDepthWrite = true;
      fireMat.alphaMode = Constants.ALPHA_ADD;
      fireMat.maxSimultaneousLights = 0;
      if (fireTex) {
        fireMat.opacityTexture = fireTex;
      }
      const firePuffs: Mesh[] = [];
      for (let p = 0; p < EXPLOSION_FIRE_PUFF_COUNT; p += 1) {
        const puff = CreatePlane(
          `explosion-fire-${String(i)}-${String(p)}`,
          { size: 1 },
          this.scene,
        );
        puff.parent = root;
        puff.rotationQuaternion = new Quaternion();
        puff.material = fireMat;
        puff.isPickable = false;
        this.excludeFromGlowLayers(puff);
        this.ownedMeshes.push(puff);
        firePuffs.push(puff);
      }

      const smokeMat = this.makeEmissiveMat(`explosion-smoke-mat-${String(i)}`, "#424A58", {
        alpha: 0.72,
        backFaceCulling: false,
        freeze: false,
      });
      smokeMat.disableDepthWrite = true;
      smokeMat.alphaMode = Constants.ALPHA_COMBINE;
      smokeMat.maxSimultaneousLights = 0;
      if (smokeTex) {
        smokeMat.emissiveTexture = smokeTex;
        smokeMat.opacityTexture = smokeTex;
      }
      const smokePuffs: Mesh[] = [];
      for (let p = 0; p < EXPLOSION_SMOKE_PUFF_COUNT; p += 1) {
        const puff = CreatePlane(
          `explosion-smoke-${String(i)}-${String(p)}`,
          { size: 1 },
          this.scene,
        );
        puff.parent = root;
        puff.rotationQuaternion = new Quaternion();
        puff.material = smokeMat;
        puff.isPickable = false;
        this.excludeFromGlowLayers(puff);
        this.ownedMeshes.push(puff);
        smokePuffs.push(puff);
      }

      const sparkStreaks: InstancedMesh[] = [];
      for (let s = 0; s < EXPLOSION_SPARK_COUNT; s += 1) {
        const spark = expSparkProto.createInstance(`explosion-spark-${String(i)}-${String(s)}`);
        spark.parent = root;
        spark.rotationQuaternion = new Quaternion();
        spark.isPickable = false;
        this.ownedMeshes.push(spark);
        sparkStreaks.push(spark);
      }

      const ringMat = this.makeEmissiveMat(`explosion-ring-mat-${String(i)}`, "#FFAC48", {
        alpha: 0.56,
        backFaceCulling: false,
        freeze: false,
      });
      ringMat.disableDepthWrite = true;
      ringMat.alphaMode = Constants.ALPHA_ADD;
      ringMat.maxSimultaneousLights = 0;
      ringMat.zOffset = -1.4;
      if (this.explosionRingTex) {
        ringMat.opacityTexture = this.explosionRingTex;
      }
      const ringMesh = CreateGround(
        `explosion-ring-${String(i)}`,
        { width: 1, height: 1, subdivisions: 1 },
        this.scene,
      );
      ringMesh.parent = root;
      ringMesh.material = ringMat;
      ringMesh.rotationQuaternion = new Quaternion();
      ringMesh.isPickable = false;
      this.excludeFromGlowLayers(ringMesh);
      this.ownedMeshes.push(ringMesh);

      this.explosionSlots.push({
        root,
        coreMesh,
        coreMat,
        firePuffs,
        fireMat,
        smokePuffs,
        smokeMat,
        sparkStreaks,
        ringMesh,
        ringMat,
        baseFireColor: Color3.FromHexString("#FF7A14"),
        active: false,
        coreVisible: true,
        fireVisible: true,
        smokeVisible: true,
        sparksVisible: true,
        ringVisible: true,
        isFiery: true,
        lastColorHex: "#FF7A14",
      });
    }

    // 6. Persistent Ground Blast Scorch Crater Decal Ring Buffer (12 instanced decals, 14s lifetime)
    const scorchMat = new StandardMaterial("blast-scorch-decal-mat", this.scene);
    if (scorchTex) {
      scorchMat.diffuseTexture = scorchTex;
      scorchMat.useAlphaFromDiffuseTexture = true;
      scorchMat.diffuseColor = Color3.White();
      scorchMat.emissiveTexture = scorchTex;
      scorchMat.emissiveColor = Color3.FromHexString("#C4B4A8");
      scorchMat.alpha = 0.94;
    } else {
      scorchMat.diffuseColor = Color3.FromHexString("#3C4048");
      scorchMat.emissiveColor = Color3.FromHexString("#2C1C14");
      scorchMat.alpha = 0.78;
    }
    scorchMat.specularColor = Color3.Black();
    scorchMat.maxSimultaneousLights = 2;
    scorchMat.backFaceCulling = true;
    scorchMat.disableDepthWrite = true;
    scorchMat.zOffset = -1.55;
    scorchMat.freeze();
    this.ownedMaterials.push(scorchMat);

    const scorchProto = CreateGround(
      "blast-scorch-proto",
      { width: 1, height: 1, subdivisions: 1 },
      this.scene,
    );
    scorchProto.material = scorchMat;
    scorchProto.isVisible = false;
    scorchProto.isPickable = false;
    this.excludeFromGlowLayers(scorchProto);
    this.ownedMeshes.push(scorchProto);

    for (let i = 0; i < MAX_POOLED_BLAST_SCORCHES; i += 1) {
      const baseY = 0.052 + (i % 6) * 0.0011;
      const anchor = new TransformNode(`blast-scorch-anchor-${String(i)}`, this.scene);
      anchor.parent = this.entitiesRoot;
      this.ownedNodes.push(anchor);

      const decal = scorchProto.createInstance(`blast-scorch-${String(i)}`);
      decal.parent = anchor;
      decal.position.y = baseY;
      decal.rotationQuaternion = new Quaternion();
      decal.isPickable = false;
      decal.setEnabled(false);
      this.ownedMeshes.push(decal);

      this.blastScorchSlots.push({
        groundAnchor: anchor,
        mesh: decal,
        baseY,
        active: false,
        ageSec: 0,
        baseDiameter: 3.5,
      });
    }
  }

  private buildBloodPools(): void {
    // 1. Sleek wet dark-arterial velocity-stretched streaks (zero red jellybean spheres!)
    const dropletSpecs: Readonly<
      Record<
        BloodKind,
        {
          readonly diffuse: string;
          readonly emissive: string;
          readonly specularHex: string;
          readonly specularPower: number;
        }
      >
    > = {
      crimson: {
        diffuse: "#6E060E",
        emissive: "#380308",
        specularHex: "#F08890",
        specularPower: 84,
      },
      toxic: {
        diffuse: "#28A81E",
        emissive: "#186A10",
        specularHex: "#A4FF80",
        specularPower: 56,
      },
      molten: {
        diffuse: "#C4240A",
        emissive: "#8A1806",
        specularHex: "#FFA060",
        specularPower: 48,
      },
    };

    for (const kind of BLOOD_KINDS) {
      const spec = dropletSpecs[kind];
      const mat = new StandardMaterial(`blood-droplet-${kind}-mat`, this.scene);
      mat.diffuseColor = Color3.FromHexString(spec.diffuse);
      mat.emissiveColor = Color3.FromHexString(spec.emissive);
      mat.specularColor = Color3.FromHexString(spec.specularHex);
      mat.specularPower = spec.specularPower;
      mat.maxSimultaneousLights = 2;
      mat.freeze();
      this.ownedMaterials.push(mat);

      const proto = CreateCylinder(
        `blood-droplet-${kind}-proto`,
        { height: 1, diameterTop: 0.022, diameterBottom: 0.056, tessellation: 5 },
        this.scene,
      );
      proto.material = mat;
      proto.isVisible = false;
      proto.isPickable = false;
      this.ownedMeshes.push(proto);

      const capacity = BLOOD_DROPLET_CAPACITIES[kind];
      const pool = this.bloodDropletPools[kind];
      for (let i = 0; i < capacity; i += 1) {
        const drop = proto.createInstance(`blood-drop-${kind}-${String(i)}`);
        drop.parent = this.entitiesRoot;
        drop.rotationQuaternion = new Quaternion();
        drop.isPickable = false;
        drop.setEnabled(false);
        this.ownedMeshes.push(drop);
        pool.push({ mesh: drop, active: false });
      }
    }

    // 1b. Heavy / head-pop dark coagulated crimson gib flecks (1 draw call!)
    const gibMat = new StandardMaterial("blood-gib-mat", this.scene);
    gibMat.diffuseColor = Color3.FromHexString("#52040A");
    gibMat.emissiveColor = Color3.FromHexString("#280206");
    gibMat.specularColor = Color3.FromHexString("#D86A72");
    gibMat.specularPower = 76;
    gibMat.maxSimultaneousLights = 2;
    gibMat.freeze();
    this.ownedMaterials.push(gibMat);

    const gibProto = CreateBox(
      "blood-gib-proto",
      { width: 0.085, height: 0.06, depth: 0.1 },
      this.scene,
    );
    gibProto.material = gibMat;
    gibProto.isVisible = false;
    gibProto.isPickable = false;
    this.ownedMeshes.push(gibProto);

    for (let i = 0; i < MAX_POOLED_BLOOD_GIBS; i += 1) {
      const gib = gibProto.createInstance(`blood-gib-${String(i)}`);
      gib.parent = this.entitiesRoot;
      gib.isPickable = false;
      gib.setEnabled(false);
      this.ownedMeshes.push(gib);
      this.bloodGibSlots.push({ mesh: gib, active: false });
    }

    // 2. Instanced wispy alpha blood-mist camera-facing billboards (3 shared frozen materials!)
    const mistTex = this.goreTextures?.bloodMist ?? null;
    for (const kind of BLOOD_KINDS) {
      const mat = new StandardMaterial(`blood-mist-${kind}-mat`, this.scene);
      mat.diffuseColor = BLOOD_MIST_COLORS[kind].clone();
      mat.emissiveColor = BLOOD_MIST_EMISSIVE[kind].clone();
      mat.specularColor = Color3.Black();
      mat.maxSimultaneousLights = 2;
      mat.backFaceCulling = false;
      mat.disableDepthWrite = true;
      mat.alpha = 0.62;
      if (mistTex) {
        mat.opacityTexture = mistTex;
      }
      mat.freeze();
      this.ownedMaterials.push(mat);

      const proto = CreatePlane(`blood-mist-${kind}-proto`, { size: 1 }, this.scene);
      proto.billboardMode = AbstractMesh.BILLBOARDMODE_ALL;
      proto.material = mat;
      proto.isVisible = false;
      proto.isPickable = false;
      this.excludeFromGlowLayers(proto);
      this.ownedMeshes.push(proto);

      const cap = kind === "crimson" ? MAX_POOLED_BLOOD_BURSTS : 10;
      const pool = this.bloodMistPools[kind];
      for (let i = 0; i < cap; i += 1) {
        const inst = proto.createInstance(`blood-mist-${kind}-${String(i)}`);
        inst.parent = this.entitiesRoot;
        inst.billboardMode = AbstractMesh.BILLBOARDMODE_ALL;
        inst.isPickable = false;
        inst.setEnabled(false);
        this.ownedMeshes.push(inst);
        pool.push({ mesh: inst, active: false });
      }
    }

    // 3. Instanced terrain-normal-aligned ground blood decals:
    //    Crimson splits across 4 UV-atlas quadrants (4 tiny draw calls -> 4 ragged organic pools!)
    const useCrimsonAtlas = Boolean(this.goreTextures?.bloodPoolAtlas);
    for (let tileIdx = 0; tileIdx < CRIMSON_ATLAS_TILES; tileIdx += 1) {
      const protoName =
        tileIdx === 0
          ? "blood-decal-crimson-proto"
          : `blood-decal-crimson-tile${String(tileIdx)}-proto`;
      const proto = CreateGround(protoName, { width: 1, height: 1, subdivisions: 1 }, this.scene);
      if (useCrimsonAtlas) {
        const rawUvs = proto.getVerticesData(VertexBuffer.UVKind);
        if (rawUvs) {
          const col = tileIdx & 1;
          const row = tileIdx >> 1;
          const uMin = col * 0.5;
          const vMin = row * 0.5;
          const remapped = new Float32Array(rawUvs.length);
          for (let u = 0; u < rawUvs.length; u += 2) {
            remapped[u] = uMin + (rawUvs[u] ?? 0) * 0.5;
            remapped[u + 1] = vMin + (rawUvs[u + 1] ?? 0) * 0.5;
          }
          proto.setVerticesData(VertexBuffer.UVKind, remapped, false);
        }
      }
      proto.material = this.bloodDecalMats.crimson;
      proto.isVisible = false;
      proto.isPickable = false;
      this.ownedMeshes.push(proto);

      const tilePool = this.crimsonDecalPools[tileIdx];
      if (!tilePool) continue;
      for (let i = 0; i < CRIMSON_DECALS_PER_TILE; i += 1) {
        const globalIdx = tileIdx * CRIMSON_DECALS_PER_TILE + i;
        const baseY = 0.056 + (globalIdx % 8) * 0.0012;
        const anchor = new TransformNode(
          `blood-decal-crimson-t${String(tileIdx)}-anchor-${String(i)}`,
          this.scene,
        );
        anchor.parent = this.entitiesRoot;
        this.ownedNodes.push(anchor);

        const instName =
          tileIdx === 0
            ? `blood-decal-crimson-${String(i)}`
            : `blood-decal-crimson-t${String(tileIdx)}-${String(i)}`;
        const decal = proto.createInstance(instName);
        decal.parent = anchor;
        decal.position.y = baseY;
        decal.rotationQuaternion = new Quaternion();
        decal.isPickable = false;
        decal.setEnabled(false);
        this.ownedMeshes.push(decal);
        const slot: BloodDecalSlot = {
          groundAnchor: anchor,
          mesh: decal,
          baseY,
          active: false,
          lastDecalId: -1,
          lastDiameter: -1,
        };
        tilePool.push(slot);
        this.bloodDecalPools.crimson.push(slot);
      }
    }

    for (const kind of ["toxic", "molten"] as const) {
      const proto = CreateGround(
        `blood-decal-${kind}-proto`,
        { width: 1, height: 1, subdivisions: 1 },
        this.scene,
      );
      proto.material = this.bloodDecalMats[kind];
      proto.isVisible = false;
      proto.isPickable = false;
      this.ownedMeshes.push(proto);

      const capacity = BLOOD_DECAL_CAPACITIES[kind];
      const pool = this.bloodDecalPools[kind];
      for (let i = 0; i < capacity; i += 1) {
        const baseY = 0.056 + (i % 8) * 0.0012;
        const anchor = new TransformNode(`blood-decal-${kind}-anchor-${String(i)}`, this.scene);
        anchor.parent = this.entitiesRoot;
        this.ownedNodes.push(anchor);

        const decal = proto.createInstance(`blood-decal-${kind}-${String(i)}`);
        decal.parent = anchor;
        decal.position.y = baseY;
        decal.rotationQuaternion = new Quaternion();
        decal.isPickable = false;
        decal.setEnabled(false);
        this.ownedMeshes.push(decal);
        pool.push({
          groundAnchor: anchor,
          mesh: decal,
          baseY,
          active: false,
          lastDecalId: -1,
          lastDiameter: -1,
        });
      }
    }
  }

  private buildContactShadowPool(): void {
    const mat = new StandardMaterial("contact-shadow-mat", this.scene);
    mat.disableLighting = true;
    mat.diffuseColor = Color3.Black();
    mat.emissiveColor = Color3.Black();
    mat.specularColor = Color3.Black();
    mat.disableDepthWrite = true;
    mat.zOffset = -0.8;

    if (canCreateProceduralTexture(this.scene)) {
      const size = 64;
      const tex = new DynamicTexture(
        "toxic-tex-contact-shadow",
        { width: size, height: size },
        this.scene,
        true,
      );
      const ctx = tex.getContext();
      const half = size * 0.5;
      ctx.clearRect(0, 0, size, size);
      const grad = ctx.createRadialGradient(half, half, 2, half, half, half);
      grad.addColorStop(0, "rgba(0, 0, 0, 0.72)");
      grad.addColorStop(0.55, "rgba(0, 0, 0, 0.42)");
      grad.addColorStop(1, "rgba(0, 0, 0, 0)");
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, size, size);
      tex.update(true);
      tex.hasAlpha = true;
      tex.wrapU = Texture.CLAMP_ADDRESSMODE;
      tex.wrapV = Texture.CLAMP_ADDRESSMODE;
      this.contactShadowTex = tex;
      mat.opacityTexture = tex;
      mat.alpha = 0.85;
    } else {
      mat.alpha = 0.46;
    }
    mat.freeze();
    this.ownedMaterials.push(mat);

    const proto = CreateGround(
      "contact-shadow-proto",
      { width: 1, height: 1, subdivisions: 1 },
      this.scene,
    );
    proto.material = mat;
    proto.isVisible = false;
    proto.isPickable = false;
    this.ownedMeshes.push(proto);

    for (let i = 0; i < MAX_CONTACT_SHADOWS; i += 1) {
      const inst = proto.createInstance(`contact-shadow-${String(i)}`);
      inst.parent = this.entitiesRoot;
      inst.rotationQuaternion = new Quaternion();
      inst.isPickable = false;
      inst.setEnabled(false);
      this.ownedMeshes.push(inst);
      this.contactShadowSlots.push({ mesh: inst, active: false });
    }
  }

  private buildMudClodPool(): void {
    const mat = new StandardMaterial("maverick-mud-clod-mat", this.scene);
    const mudTex = this.goreTextures?.mudClod ?? null;
    if (mudTex) {
      mat.diffuseTexture = mudTex;
      mat.useAlphaFromDiffuseTexture = true;
      mat.diffuseColor = Color3.White();
      mat.emissiveColor = Color3.FromHexString("#1F160E");
      mat.alpha = 0.96;
    } else {
      mat.diffuseColor = Color3.FromHexString("#2D2116");
      mat.emissiveColor = Color3.FromHexString("#18110B");
      mat.alpha = 0.9;
    }
    mat.specularColor = new Color3(0.62, 0.56, 0.46);
    mat.specularPower = 56;
    mat.maxSimultaneousLights = 2;
    mat.backFaceCulling = false;
    mat.disableDepthWrite = true;
    mat.freeze();
    this.ownedMaterials.push(mat);

    const proto = CreatePlane("maverick-mud-clod-proto", { size: 0.44 }, this.scene);
    proto.material = mat;
    proto.billboardMode = AbstractMesh.BILLBOARDMODE_ALL;
    proto.isVisible = false;
    proto.isPickable = false;
    this.excludeFromGlowLayers(proto);
    this.ownedMeshes.push(proto);

    for (let i = 0; i < MAX_POOLED_MUD_CLODS; i += 1) {
      const inst = proto.createInstance(`maverick-mud-clod-${String(i)}`);
      inst.parent = this.entitiesRoot;
      inst.billboardMode = AbstractMesh.BILLBOARDMODE_ALL;
      inst.isPickable = false;
      inst.setEnabled(false);
      this.ownedMeshes.push(inst);
      this.mudClodSlots.push({ mesh: inst, active: false });
    }

    for (let i = 0; i < MAX_POOLED_BOSS_DUST; i += 1) {
      const inst = proto.createInstance(`boss-charge-dust-${String(i)}`);
      inst.parent = this.entitiesRoot;
      inst.billboardMode = AbstractMesh.BILLBOARDMODE_ALL;
      inst.isPickable = false;
      inst.setEnabled(false);
      this.ownedMeshes.push(inst);
      this.bossChargeDustSlots.push({ mesh: inst, active: false });
    }
  }

  private buildAcidPuddlePool(): void {
    const acidTex = this.goreTextures?.acidPuddle ?? null;
    const bubbleMat = this.makeEmissiveMat("acid-puddle-bubble-mat", "#A6FF52", {
      alpha: 0.68,
      backFaceCulling: false,
    });
    bubbleMat.disableDepthWrite = true;

    const bubbleProto = CreateTorus(
      "acid-puddle-bubble-proto",
      { diameter: 0.62, thickness: 0.055, tessellation: 14 },
      this.scene,
    );
    bubbleProto.material = bubbleMat;
    bubbleProto.isVisible = false;
    bubbleProto.isPickable = false;
    this.ownedMeshes.push(bubbleProto);

    // 1 shared frozen material + 1 instanced ground prototype for all 12 acid puddles!
    const puddleMat = new StandardMaterial("acid-puddle-mat", this.scene);
    puddleMat.disableLighting = true;
    puddleMat.backFaceCulling = false;
    puddleMat.disableDepthWrite = true;
    puddleMat.zOffset = -1.8;
    if (acidTex) {
      puddleMat.emissiveTexture = acidTex;
      puddleMat.opacityTexture = acidTex;
      puddleMat.emissiveColor = Color3.Black();
      puddleMat.alpha = 0.88;
    } else {
      puddleMat.emissiveColor = Color3.FromHexString("#5CFF3B");
      puddleMat.alpha = 0.72;
    }
    puddleMat.freeze();
    this.ownedMaterials.push(puddleMat);

    const puddleProto = CreateGround(
      "acid-puddle-proto",
      { width: 2, height: 2, subdivisions: 1 },
      this.scene,
    );
    puddleProto.material = puddleMat;
    puddleProto.isVisible = false;
    puddleProto.isPickable = false;
    this.ownedMeshes.push(puddleProto);

    for (let i = 0; i < MAX_POOLED_ACID_PUDDLES; i += 1) {
      const mesh = puddleProto.createInstance(`acid-puddle-slot-${String(i)}`);
      mesh.parent = this.entitiesRoot;
      mesh.rotationQuaternion = new Quaternion();
      mesh.isPickable = false;
      mesh.setEnabled(false);
      this.ownedMeshes.push(mesh);

      const bubbleRing = bubbleProto.createInstance(`acid-puddle-bubble-${String(i)}`);
      bubbleRing.parent = mesh;
      bubbleRing.position.set(0, 0.03, 0);
      bubbleRing.isPickable = false;
      this.ownedMeshes.push(bubbleRing);

      this.acidPuddleSlots.push({ mesh, bubbleRing, active: false });
    }
  }

  private buildRangeTargets(): void {
    const frameMat = this.makeLitMat("fb-range-frame-mat", "#2F353C", {
      specular: 0.45,
      maxLights: 3,
      bucket: this.rangeTargetFallbackMaterials,
    });
    const plateMat = this.makeLitMat("fb-range-plate-mat", "#1F242B", {
      specular: 0.36,
      maxLights: 3,
      bucket: this.rangeTargetFallbackMaterials,
    });
    const orangeMat = this.makeLitMat("fb-range-orange-mat", "#FF5A16", {
      emissiveHex: "#5E1E06",
      specular: 0.25,
      maxLights: 3,
      bucket: this.rangeTargetFallbackMaterials,
    });
    const whiteMat = this.makeLitMat("fb-range-white-mat", "#ECEAE0", {
      specular: 0.2,
      maxLights: 3,
      bucket: this.rangeTargetFallbackMaterials,
    });

    for (let i = 0; i < MAX_RANGE_TARGETS; i += 1) {
      const root = new TransformNode(`range-target-root-${String(i)}`, this.scene);
      root.parent = this.entitiesRoot;
      root.setEnabled(false);
      this.ownedNodes.push(root);

      const modelAnchor = new TransformNode(`range-target-anchor-${String(i)}`, this.scene);
      modelAnchor.parent = root;
      this.ownedNodes.push(modelAnchor);

      const base = CreateBox(
        `fb-range-base-${String(i)}`,
        { width: 0.84, height: 0.06, depth: 0.72 },
        this.scene,
      );
      base.parent = modelAnchor;
      base.position.set(0, 0.03, 0);
      base.material = frameMat;
      base.isPickable = false;

      const fallbackHinge = new TransformNode(`fb-range-hinge-${String(i)}`, this.scene);
      fallbackHinge.parent = modelAnchor;
      fallbackHinge.position.set(0, 0.25, 0);

      const torso = CreateBox(
        `fb-range-torso-${String(i)}`,
        { width: 0.62, height: 0.92, depth: 0.05 },
        this.scene,
      );
      torso.parent = fallbackHinge;
      torso.position.set(0, 0.78, 0);
      torso.material = plateMat;
      torso.isPickable = false;

      const head = CreateBox(
        `fb-range-head-${String(i)}`,
        { width: 0.26, height: 0.34, depth: 0.05 },
        this.scene,
      );
      head.parent = fallbackHinge;
      head.position.set(0, 1.42, 0);
      head.material = whiteMat;
      head.isPickable = false;

      const bullseye = CreateBox(
        `fb-range-bull-${String(i)}`,
        { width: 0.32, height: 0.32, depth: 0.065 },
        this.scene,
      );
      bullseye.parent = fallbackHinge;
      bullseye.position.set(0, 0.92, 0.01);
      bullseye.material = orangeMat;
      bullseye.isPickable = false;

      const sparkMat = this.makeEmissiveMat(`range-target-spark-mat-${String(i)}`, "#FFB833", {
        alpha: 0.9,
        backFaceCulling: false,
        freeze: false,
      });
      sparkMat.disableDepthWrite = true;
      const sparkHalo = CreateSphere(
        `range-target-spark-${String(i)}`,
        { diameter: 0.56, segments: 6 },
        this.scene,
      );
      sparkHalo.parent = root;
      sparkHalo.position.set(0, 1.18, 0.14);
      sparkHalo.material = sparkMat;
      sparkHalo.isPickable = false;
      sparkHalo.setEnabled(false);
      this.ownedMeshes.push(sparkHalo);

      this.rangeTargetRigs.push({
        index: i,
        root,
        modelAnchor,
        fallbackHinge,
        fallbacks: [base, torso, head, bullseye],
        modelPlate: null,
        instance: null,
        usingModel: false,
        sparkHalo,
        sparkMat,
        active: false,
        lastSparkVisible: false,
        lastHeadshot: false,
        cachedX: Number.NaN,
        cachedY: 0,
        cachedZ: Number.NaN,
        cachedYaw: Number.NaN,
      });
    }
  }

  private createMergedHoloPadProto(name: string, mat: StandardMaterial): Mesh {
    const parts: Mesh[] = [];
    const ring = CreateTorus(
      `${name}-ring`,
      { diameter: 2.5, thickness: 0.055, tessellation: 20 },
      this.scene,
    );
    ring.position.y = 0.06;
    ring.computeWorldMatrix(true);
    parts.push(ring);

    const pad = CreateGround(
      `${name}-pad`,
      { width: 2.0, height: 2.0, subdivisions: 1 },
      this.scene,
    );
    pad.position.y = 0.045;
    pad.computeWorldMatrix(true);
    parts.push(pad);

    for (let p = 0; p < 4; p += 1) {
      const ang = (p / 4) * Math.PI * 2 + Math.PI * 0.25;
      const post = CreateBox(
        `${name}-post-${String(p)}`,
        { width: 0.045, height: 0.44, depth: 0.045 },
        this.scene,
      );
      post.position.set(Math.cos(ang) * 1.18, 0.22, Math.sin(ang) * 1.18);
      post.computeWorldMatrix(true);
      parts.push(post);
    }

    const merged = Mesh.MergeMeshes(parts, true, true, undefined, false, false) ?? ring;
    merged.name = name;
    merged.material = mat;
    merged.isVisible = false;
    merged.isPickable = false;
    this.excludeFromGlowLayers(merged);
    this.ownedMeshes.push(merged);
    return merged;
  }

  private buildFortifications(): void {
    const slotDefs = createToxicWorldLayout().fortificationSlots;
    const steelMat = this.makeLitMat("fort-steel-mat", "#283038", {
      specular: 0.48,
      maxLights: 3,
    });
    const razorMat = this.makeLitMat("fort-razor-mat", "#BAC6D2", {
      specular: 0.78,
      maxLights: 3,
    });
    const copperMat = this.makeLitMat("fort-copper-mat", "#B86B34", {
      specular: 0.62,
      maxLights: 3,
    });
    const turretMergedMat = this.makeLitMat("fort-turret-merged-mat", "#FFFFFF", {
      specular: 0.4,
      maxLights: 3,
    });
    const sensorMat = this.makeEmissiveMat("fort-turret-sensor-mat", "#FFAA22");
    const arcMat = this.makeEmissiveMat("fort-shock-arc-mat", "#74F2FF", { alpha: 0.85 });

    // 2 shared instanced holo pad prototypes (all unbuilt fortification pads render in 1-2 draws!)
    this.fortHoloReadyMat = this.makeEmissiveMat("fort-holo-ready-mat", "#2BB8CC", {
      alpha: 0.22,
      backFaceCulling: false,
      freeze: false,
    });
    this.fortHoloReadyMat.disableDepthWrite = true;
    this.fortHoloLockedMat = this.makeEmissiveMat("fort-holo-locked-mat", "#C48422", {
      alpha: 0.18,
      backFaceCulling: false,
      freeze: false,
    });
    this.fortHoloLockedMat.disableDepthWrite = true;

    const holoReadyProto = this.createMergedHoloPadProto(
      "fort-holo-ready-proto",
      this.fortHoloReadyMat,
    );
    const holoLockedProto = this.createMergedHoloPadProto(
      "fort-holo-locked-proto",
      this.fortHoloLockedMat,
    );

    for (let i = 0; i < slotDefs.length; i += 1) {
      const def = slotDefs[i];
      if (!def) continue;

      const groundY = sampleTerrainHeight(def.x, def.z);
      const root = new TransformNode(`fort-root-${def.id}`, this.scene);
      root.parent = this.entitiesRoot;
      root.position.set(def.x, groundY, def.z);
      root.rotation.y = def.yaw;
      root.setEnabled(false);
      this.ownedNodes.push(root);

      // 1. Sleek grounded holographic blueprint pad (instanced single-mesh prototype!)
      const holoRoot = new TransformNode(`fort-holo-${def.id}`, this.scene);
      holoRoot.parent = root;
      holoRoot.setEnabled(false);
      this.ownedNodes.push(holoRoot);

      const holoReadyMesh = holoReadyProto.createInstance(`fort-holo-ready-${def.id}`);
      holoReadyMesh.parent = holoRoot;
      holoReadyMesh.isPickable = false;
      holoReadyMesh.setEnabled(false);
      this.ownedMeshes.push(holoReadyMesh);

      const holoLockedMesh = holoLockedProto.createInstance(`fort-holo-locked-${def.id}`);
      holoLockedMesh.parent = holoRoot;
      holoLockedMesh.isPickable = false;
      holoLockedMesh.setEnabled(true);
      this.ownedMeshes.push(holoLockedMesh);

      // 2. Built active tactical structure per fortification kind (merged static sub-meshes!)
      const builtRoot = new TransformNode(`fort-built-${def.id}`, this.scene);
      builtRoot.parent = root;
      builtRoot.setEnabled(false);
      this.ownedNodes.push(builtRoot);

      const shadowMeshes: AbstractMesh[] = [];
      let shockRing: Mesh | null = null;
      let shockRingMat: StandardMaterial | null = null;
      const shockArcs: Mesh[] = [];
      let turretHead: TransformNode | null = null;
      let turretFlashRig: MuzzleFlashRig | null = null;

      if (def.kind === "barbed-wire") {
        // Low crossed steel Czech-hedgehog posts + gleaming silver razor-wire coils (2 merged draws)
        const frameParts: Mesh[] = [];
        for (const px of [-1.65, 0, 1.65]) {
          for (const tilt of [-0.55, 0.55]) {
            const beam = CreateBox(
              `fort-wire-post-${def.id}-${String(px)}-${String(tilt)}`,
              { width: 0.11, height: 1.28, depth: 0.11 },
              this.scene,
            );
            beam.position.set(px, 0.5, 0);
            beam.rotation.x = tilt;
            beam.computeWorldMatrix(true);
            frameParts.push(beam);
          }
        }
        const crossbar = CreateBox(
          `fort-wire-bar-${def.id}`,
          { width: 3.7, height: 0.1, depth: 0.1 },
          this.scene,
        );
        crossbar.position.set(0, 0.56, 0);
        crossbar.computeWorldMatrix(true);
        frameParts.push(crossbar);

        const mergedFrame = Mesh.MergeMeshes(frameParts, true, true, undefined, false, false);
        if (mergedFrame) {
          mergedFrame.name = `fort-wire-frame-${def.id}`;
          mergedFrame.parent = builtRoot;
          mergedFrame.material = steelMat;
          mergedFrame.isPickable = false;
          this.ownedMeshes.push(mergedFrame);
        }

        const coilParts: Mesh[] = [];
        for (let c = 0; c < 5; c += 1) {
          const coil = CreateTorus(
            `fort-wire-coil-${def.id}-${String(c)}`,
            { diameter: 0.78, thickness: 0.045, tessellation: 12 },
            this.scene,
          );
          coil.position.set(-1.45 + c * 0.72, 0.56, (c % 2 === 0 ? 1 : -1) * 0.08);
          coil.rotation.set(0.32, Math.PI * 0.5 + (c % 2 === 0 ? 0.25 : -0.25), 0);
          coil.computeWorldMatrix(true);
          coilParts.push(coil);
        }
        const mergedCoils = Mesh.MergeMeshes(coilParts, true, true, undefined, false, false);
        if (mergedCoils) {
          mergedCoils.name = `fort-wire-coils-${def.id}`;
          mergedCoils.parent = builtRoot;
          mergedCoils.material = razorMat;
          mergedCoils.isPickable = false;
          this.ownedMeshes.push(mergedCoils);
        }
      } else if (def.kind === "shock-coil") {
        // Industrial Tesla pylon with merged steel mast, merged copper collars & pulsing cyan ring
        const plinth = CreateCylinder(
          `fort-coil-plinth-${def.id}`,
          { height: 0.34, diameterTop: 0.96, diameterBottom: 1.24, tessellation: 8 },
          this.scene,
        );
        plinth.position.y = 0.17;
        plinth.computeWorldMatrix(true);

        const mast = CreateCylinder(
          `fort-coil-mast-${def.id}`,
          { height: 1.75, diameterTop: 0.22, diameterBottom: 0.36, tessellation: 10 },
          this.scene,
        );
        mast.position.y = 1.15;
        mast.computeWorldMatrix(true);

        const mergedMast = Mesh.MergeMeshes([plinth, mast], true, true, undefined, false, false);
        if (mergedMast) {
          mergedMast.name = `fort-coil-body-${def.id}`;
          mergedMast.parent = builtRoot;
          mergedMast.material = steelMat;
          mergedMast.isPickable = false;
          this.ownedMeshes.push(mergedMast);
          shadowMeshes.push(mergedMast);
        }

        const collarParts: Mesh[] = [];
        for (const cy of [0.78, 1.18, 1.56]) {
          const collar = CreateTorus(
            `fort-coil-collar-${def.id}-${String(cy)}`,
            { diameter: 0.56, thickness: 0.075, tessellation: 12 },
            this.scene,
          );
          collar.position.y = cy;
          collar.computeWorldMatrix(true);
          collarParts.push(collar);
        }
        const mergedCollars = Mesh.MergeMeshes(collarParts, true, true, undefined, false, false);
        if (mergedCollars) {
          mergedCollars.name = `fort-coil-collars-${def.id}`;
          mergedCollars.parent = builtRoot;
          mergedCollars.material = copperMat;
          mergedCollars.isPickable = false;
          this.ownedMeshes.push(mergedCollars);
        }

        const dome = CreateSphere(
          `fort-coil-dome-${def.id}`,
          { diameter: 0.46, segments: 10 },
          this.scene,
        );
        dome.parent = builtRoot;
        dome.position.y = 2.08;
        dome.material = razorMat;
        dome.isPickable = false;
        this.ownedMeshes.push(dome);
        shadowMeshes.push(dome);

        shockRingMat = this.makeEmissiveMat(`fort-coil-ring-mat-${def.id}`, "#3DE8FF", {
          alpha: 0.72,
          freeze: false,
        });
        shockRingMat.disableDepthWrite = true;
        shockRing = CreateTorus(
          `fort-coil-ring-${def.id}`,
          { diameter: 1.45, thickness: 0.08, tessellation: 18 },
          this.scene,
        );
        shockRing.parent = builtRoot;
        shockRing.position.y = 1.65;
        shockRing.material = shockRingMat;
        shockRing.isPickable = false;
        this.ownedMeshes.push(shockRing);

        for (let a = 0; a < 2; a += 1) {
          const arc = CreateBox(
            `fort-coil-arc-${def.id}-${String(a)}`,
            { width: 0.055, height: 0.75, depth: 0.055 },
            this.scene,
          );
          arc.parent = builtRoot;
          arc.position.set(a === 0 ? -0.34 : 0.34, 1.85, 0);
          arc.rotation.z = a === 0 ? 0.48 : -0.48;
          arc.material = arcMat;
          arc.isPickable = false;
          this.ownedMeshes.push(arc);
          shockArcs.push(arc);
        }
      } else {
        // Compact tripod sentry auto-turret with merged tripod base & merged rotating head
        const baseParts: Mesh[] = [];
        for (let l = 0; l < 3; l += 1) {
          const ang = (l / 3) * Math.PI * 2;
          const leg = CreateCylinder(
            `fort-turret-leg-${def.id}-${String(l)}`,
            { height: 1.25, diameter: 0.1, tessellation: 6 },
            this.scene,
          );
          leg.position.set(Math.cos(ang) * 0.42, 0.56, Math.sin(ang) * 0.42);
          leg.rotation.set(Math.sin(ang) * 0.46, 0, -Math.cos(ang) * 0.46);
          bakeVertexColor(leg, "#283038");
          leg.computeWorldMatrix(true);
          baseParts.push(leg);
        }

        const hub = CreateCylinder(
          `fort-turret-hub-${def.id}`,
          { height: 0.34, diameter: 0.46, tessellation: 10 },
          this.scene,
        );
        hub.position.y = 1.12;
        bakeVertexColor(hub, "#3D492C");
        hub.computeWorldMatrix(true);
        baseParts.push(hub);

        const mergedBase = Mesh.MergeMeshes(baseParts, true, true, undefined, false, false);
        if (mergedBase) {
          mergedBase.name = `fort-turret-base-${def.id}`;
          mergedBase.parent = builtRoot;
          mergedBase.material = turretMergedMat;
          mergedBase.isPickable = false;
          this.ownedMeshes.push(mergedBase);
          shadowMeshes.push(mergedBase);
        }

        turretHead = new TransformNode(`fort-turret-head-${def.id}`, this.scene);
        turretHead.parent = builtRoot;
        turretHead.position.y = 1.42;
        this.ownedNodes.push(turretHead);

        const headParts: Mesh[] = [];
        const body = CreateBox(
          `fort-turret-body-${def.id}`,
          { width: 0.48, height: 0.34, depth: 0.72 },
          this.scene,
        );
        bakeVertexColor(body, "#3D492C");
        body.computeWorldMatrix(true);
        headParts.push(body);

        const stripe = CreateBox(
          `fort-turret-stripe-${def.id}`,
          { width: 0.5, height: 0.08, depth: 0.24 },
          this.scene,
        );
        stripe.position.set(0, 0.06, -0.08);
        bakeVertexColor(stripe, "#F5A623");
        stripe.computeWorldMatrix(true);
        headParts.push(stripe);

        for (const bx of [-0.1, 0.1]) {
          const barrel = CreateCylinder(
            `fort-turret-barrel-${def.id}-${String(bx)}`,
            { height: 0.88, diameter: 0.072, tessellation: 8 },
            this.scene,
          );
          barrel.rotation.x = Math.PI * 0.5;
          barrel.position.set(bx, -0.02, 0.74);
          bakeVertexColor(barrel, "#283038");
          barrel.computeWorldMatrix(true);
          headParts.push(barrel);
        }

        const mergedHead = Mesh.MergeMeshes(headParts, true, true, undefined, false, false);
        if (mergedHead) {
          mergedHead.name = `fort-turret-gun-${def.id}`;
          mergedHead.parent = turretHead;
          mergedHead.material = turretMergedMat;
          mergedHead.isPickable = false;
          this.ownedMeshes.push(mergedHead);
          shadowMeshes.push(mergedHead);
        }

        const sensor = CreateSphere(
          `fort-turret-sensor-${def.id}`,
          { diameter: 0.16, segments: 8 },
          this.scene,
        );
        sensor.parent = turretHead;
        sensor.position.set(0, 0.14, 0.36);
        sensor.material = sensorMat;
        sensor.isPickable = false;
        this.ownedMeshes.push(sensor);

        turretFlashRig = createMuzzleFlashRig(this.scene, {
          namePrefix: `fort-turret-flash-${def.id}`,
          rootNodeName: `fort-turret-flash-${def.id}`,
          parent: turretHead,
          renderingGroupId: 0,
          starSize: 0.5,
          plumeLength: 0.72,
          plumeWidth: 0.26,
          sideVentWidth: 0.48,
          sideVentHeight: 0.16,
          coreSize: 0.24,
          includeInGlow: true,
        });
        turretFlashRig.root.position.set(0.1, -0.02, 1.22);
        turretFlashRig.setEnabled(false);
      }

      this.fortificationRigs.push({
        def,
        kind: def.kind,
        root,
        holoRoot,
        holoReadyMesh,
        holoLockedMesh,
        builtRoot,
        shadowMeshes,
        shockRing,
        shockRingMat,
        shockArcs,
        turretHead,
        turretFlashRig,
        turretBarrelSide: 1,
        turretFlashRoll: i * 1.1,
        lastFlashSec: 0,
        rootEnabled: false,
        holoEnabled: false,
        builtEnabled: false,
        lastAffordable: null,
        lastTurretFlash: false,
        cachedX: def.x,
        cachedY: groundY,
        cachedZ: def.z,
        cachedYaw: def.yaw,
      });
    }
  }

  private getOrCreateTracerMat(colorHex: string): StandardMaterial {
    const key = colorHex.toUpperCase();
    const existing = this.tracerMatsByColor.get(key);
    if (existing) {
      return existing;
    }
    const mat = this.makeEmissiveMat(`tracer-mat-${key}`, key, { alpha: 0.9 });
    mat.disableDepthWrite = true;
    this.tracerMatsByColor.set(key, mat);
    return mat;
  }

  private disposeFallbackMaterials(materials: StandardMaterial[]): void {
    for (const mat of materials) {
      mat.dispose();
    }
    materials.length = 0;
  }

  rebuildHeroModels(): void {
    if (this.disposed || !this.initialized) {
      return;
    }

    // 1. Maverick 4x4 Truck
    if (!this.maverickUsingModel && this.catalog.isLoaded("maverick-truck")) {
      const inst = this.catalog.instantiate("maverick-truck", {
        namePrefix: "glb-maverick",
        freezeWorldMatrix: false,
      });
      if (inst) {
        inst.root.parent = this.maverickModelAnchor;
        inst.root.position.set(0, 0, 0);
        inst.root.rotation.set(0, 0, 0);
        this.maverickInstance = inst;
        this.maverickUsingModel = true;

        this.maverickWheelSteerPivots.length = 0;
        for (const pivotName of MAVERICK_STEER_PIVOT_NAMES) {
          const pivot = detachQuaternion(findModelNode(inst.root, "glb-maverick", pivotName));
          if (pivot) {
            this.maverickWheelSteerPivots.push(pivot);
          }
        }
        this.maverickWheelSpinNodes.length = 0;
        for (const wheelName of MAVERICK_SPIN_WHEEL_NAMES) {
          const wheel = detachQuaternion(findModelNode(inst.root, "glb-maverick", wheelName));
          if (wheel) {
            this.maverickWheelSpinNodes.push(wheel);
          }
        }

        this.unregisterMeshListShadowCasters(this.maverickFallbacks);
        for (const fb of this.maverickFallbacks) fb.dispose();
        this.maverickFallbacks.length = 0;
        for (const node of this.maverickFallbackNodes) node.dispose();
        this.maverickFallbackNodes.length = 0;
        this.maverickFallbackWheelSteerPivots.length = 0;
        this.maverickFallbackWheelSpinNodes.length = 0;
        this.disposeFallbackMaterials(this.maverickFallbackMaterials);
        this.registerHeroShadowCasters(inst.root);
      }
    }

    // 2. Slob Abomination Boss
    if (!this.bossUsingModel && this.catalog.isLoaded("slob-boss")) {
      const inst = this.catalog.instantiate("slob-boss", {
        namePrefix: "glb-slob-boss",
        freezeWorldMatrix: false,
      });
      if (inst) {
        inst.root.parent = this.bossBodyPivot;
        inst.root.position.set(0, 0, 0);
        inst.root.rotation.set(0, 0, 0);
        this.bossInstance = inst;
        this.bossUsingModel = true;
        this.unregisterMeshListShadowCasters(this.bossFallbacks);
        for (const fb of this.bossFallbacks) fb.dispose();
        this.bossFallbacks.length = 0;
        this.disposeFallbackMaterials(this.bossFallbackMaterials);
        this.registerHeroShadowCasters(inst.root);
        for (const child of inst.root.getChildMeshes(false)) {
          if (BOSS_GLOW_INCLUDE_RE.test(child.name)) {
            includeMeshInGlow(this.scene, child);
          }
        }
      }
    }

    // 3. Operator Drone (small flying drone does not cast shadows; glow emissive eye/thrusters)
    if (!this.droneUsingModel && this.catalog.isLoaded("operator-drone")) {
      const inst = this.catalog.instantiate("operator-drone", {
        namePrefix: "glb-operator-drone",
        freezeWorldMatrix: false,
      });
      if (inst) {
        inst.root.parent = this.droneModelAnchor;
        inst.root.position.set(0, 0, 0);
        inst.root.rotation.set(0, 0, 0);
        this.droneInstance = inst;
        this.droneUsingModel = true;
        for (const fb of this.droneFallbacks) fb.dispose();
        this.droneFallbacks.length = 0;
        this.disposeFallbackMaterials(this.droneFallbackMaterials);
        for (const child of inst.root.getChildMeshes(false)) {
          if (DRONE_GLOW_INCLUDE_RE.test(child.name)) {
            includeMeshInGlow(this.scene, child);
          }
        }
      }
    }

    // 4. 6 Reactive Hinged Firing Range Targets (range-target.glb; no shadow casting needed)
    if (this.catalog.isLoaded("range-target")) {
      let allLoaded = true;
      for (let i = 0; i < this.rangeTargetRigs.length; i += 1) {
        const rig = this.rangeTargetRigs[i];
        if (!rig || rig.usingModel) {
          continue;
        }
        const prefix = `glb-range-target-${String(i)}`;
        const inst = this.catalog.instantiate("range-target", {
          namePrefix: prefix,
          freezeWorldMatrix: false,
        });
        if (!inst) {
          allLoaded = false;
          continue;
        }
        inst.root.parent = rig.modelAnchor;
        inst.root.position.set(0, 0, 0);
        inst.root.rotation.set(0, 0, 0);
        rig.instance = inst;
        rig.usingModel = true;
        rig.modelPlate = detachQuaternion(findModelNode(inst.root, prefix, "TargetPlate"));

        for (const fb of rig.fallbacks) fb.dispose();
        rig.fallbacks.length = 0;
        rig.fallbackHinge?.dispose();
        rig.fallbackHinge = null;
      }
      if (allLoaded && this.rangeTargetRigs.every((r) => r.usingModel)) {
        this.disposeFallbackMaterials(this.rangeTargetFallbackMaterials);
      }
    }

    // 5. 10 Pooled 3D Frag Grenade Projectiles (frag-grenade.glb; dispose faceted fallback once loaded)
    if (!this.grenadesUsingModels && this.catalog.isLoaded("frag-grenade")) {
      let allLoaded = true;
      for (let i = 0; i < this.grenadeSlots.length; i += 1) {
        const slot = this.grenadeSlots[i];
        if (!slot || slot.modelInstance) {
          continue;
        }
        const inst = this.catalog.instantiate("frag-grenade", {
          namePrefix: `glb-frag-grenade-${String(i)}`,
          freezeWorldMatrix: false,
        });
        if (!inst) {
          allLoaded = false;
          continue;
        }
        inst.root.parent = slot.spinPivot;
        inst.root.position.set(0, 0, 0);
        inst.root.rotation.set(0, 0, 0);
        slot.modelInstance = inst;
        if (slot.fallbackMesh) {
          slot.fallbackMesh.dispose();
          slot.fallbackMesh = null;
        }
      }
      if (allLoaded && this.grenadeSlots.every((s) => s.modelInstance !== null)) {
        this.grenadesUsingModels = true;
        this.grenadeFallbackProto?.dispose();
        this.grenadeFallbackProto = null;
        this.disposeFallbackMaterials(this.grenadeFallbackMaterials);
      }
    }
  }

  buildZombieModelPoolForKind(kind: "roamer" | "sprinter" | "nuker" | "spitter"): void {
    if (this.disposed || !this.initialized || this.zombiesUsingModels) {
      return;
    }

    const pool = this.zombieModelPools[kind];
    if (pool.length > 0) {
      return;
    }

    const modelId = ZOMBIE_MODEL_IDS[kind];
    if (!this.catalog.isLoaded(modelId)) {
      return;
    }

    const capacity = ZOMBIE_MODEL_CAPACITIES[kind];
    for (let i = 0; i < capacity; i += 1) {
      const prefix = `glb-zombie-${kind}-${String(i)}`;
      const inst = this.catalog.instantiate(modelId, {
        namePrefix: prefix,
        freezeWorldMatrix: false,
      });
      if (!inst) {
        continue;
      }
      inst.root.parent = this.entitiesRoot;
      inst.root.setEnabled(false);

      const bodyPivot = detachQuaternion(findModelNode(inst.root, prefix, "BodyPivot"));
      const head = detachQuaternion(findModelNode(inst.root, prefix, "Head"));
      const eyeLeft = findModelNode(inst.root, prefix, "EyeL");
      const eyeRight = findModelNode(inst.root, prefix, "EyeR");
      const armLeft = detachQuaternion(findModelNode(inst.root, prefix, "ArmL"));
      const armRight = detachQuaternion(findModelNode(inst.root, prefix, "ArmR"));
      const legLeft = detachQuaternion(findModelNode(inst.root, prefix, "LegL"));
      const legRight = detachQuaternion(findModelNode(inst.root, prefix, "LegR"));
      const nukerSac = kind === "nuker" ? findModelNode(inst.root, prefix, "NukerSac") : null;
      const spitterSac = kind === "spitter" ? findModelNode(inst.root, prefix, "SpitterSac") : null;

      const burnHalo = this.zombieBurnProto.createInstance(`${prefix}_burn`);
      burnHalo.parent = inst.root;
      burnHalo.position.y = 1.24;
      burnHalo.isPickable = false;
      burnHalo.setEnabled(false);

      const slot: ModelZombieSlot = {
        instance: inst,
        root: inst.root,
        bodyPivot,
        head,
        eyeLeft,
        eyeRight,
        armLeft,
        armRight,
        legLeft,
        legRight,
        nukerSac,
        spitterSac,
        burnHalo,
        active: false,
        assignedEnemyId: null,
        eyesEnabled: true,
        nukerSacEnabled: nukerSac !== null,
        spitterSacEnabled: spitterSac !== null,
        burnEnabled: false,
        headPoppedApplied: false,
        settledEnemyId: null,
        settledX: 0,
        settledY: 0,
        settledZ: 0,
        settledHeadPopped: false,
      };
      pool.push(slot);
    }
  }

  finalizeZombieModelPools(): void {
    if (this.disposed || !this.initialized || this.zombiesUsingModels) {
      return;
    }

    const allInitialized = REGULAR_ZOMBIE_KINDS.every(
      (kind) => this.zombieModelPools[kind].length > 0,
    );
    if (!allInitialized) {
      return;
    }

    this.zombiesUsingModels = true;
    this.disposeZombieFallbacks();
  }

  rebuildFromModels(): void {
    if (this.disposed || !this.initialized) {
      return;
    }

    this.rebuildHeroModels();

    if (!this.zombiesUsingModels) {
      for (const kind of REGULAR_ZOMBIE_KINDS) {
        this.buildZombieModelPoolForKind(kind);
      }
      this.finalizeZombieModelPools();
    }
  }

  /**
   * Temporarily stages 1 representative slot of every dynamic combat entity & VFX pool in front
   * of the active camera (behind the opaque loading overlay) so WebGL compiles all zombie, boss,
   * drone, projectile, tracer, explosion, gore, and acid-puddle shaders during startup rather than
   * stalling on Wave 1 first combat.
   */
  public setShaderWarmupActive(active: boolean): void {
    if (this.disposed || !this.initialized) {
      return;
    }
    this.shaderWarmupActive = active;

    if (active) {
      const cam = this.scene.activeCamera;
      let wx = 0;
      let wz = -50;
      if (cam) {
        cam.getDirectionToRef(FORWARD_AXIS, this.scratchCamForward);
        const fLen = Math.hypot(this.scratchCamForward.x, this.scratchCamForward.z);
        const fx = fLen > 1e-4 ? this.scratchCamForward.x / fLen : 0;
        const fz = fLen > 1e-4 ? this.scratchCamForward.z / fLen : 1;
        wx = cam.position.x + fx * 10;
        wz = cam.position.z + fz * 10;
      }
      const wy = sampleTerrainHeight(wx, wz);

      // 1 representative slot of each regular zombie archetype
      if (this.zombiesUsingModels) {
        for (let k = 0; k < REGULAR_ZOMBIE_KINDS.length; k += 1) {
          const kind = REGULAR_ZOMBIE_KINDS[k];
          if (!kind) continue;
          const slot = this.zombieModelPools[kind][0];
          if (slot) {
            slot.active = true;
            slot.root.position.set(wx + (k - 1.5) * 1.4, wy, wz);
            slot.root.rotation.set(0, 0, 0);
            slot.root.setEnabled(true);
            slot.burnEnabled = true;
            slot.burnHalo.setEnabled(true);
          }
        }
      } else {
        for (
          let k = 0;
          k < Math.min(REGULAR_ZOMBIE_KINDS.length, this.zombieSlots.length);
          k += 1
        ) {
          const slot = this.zombieSlots[k];
          const kind = REGULAR_ZOMBIE_KINDS[k];
          if (slot && kind) {
            slot.active = true;
            slot.lastKind = kind;
            slot.torso.material = this.zombieTorsoMats[kind];
            slot.root.position.set(wx + (k - 1.5) * 1.4, wy, wz);
            slot.root.rotation.set(0, 0, 0);
            slot.root.setEnabled(true);
            slot.burnHalo.setEnabled(true);
          }
        }
      }

      // Boss, Drone + beam, Barricade, Maverick FX (including gore decals, smoke, headlights, charge dust)
      this.bossRoot.position.set(wx - 3.2, wy, wz + 1.5);
      this.bossRoot.setEnabled(true);
      this.bossSlamRingMesh.position.set(wx - 3.2, wy + 0.14, wz + 1.5);
      this.bossSlamRingMesh.setEnabled(true);
      this.bossSlamDiscMesh.position.set(wx - 3.2, wy + 0.08, wz + 1.5);
      this.bossSlamDiscMesh.setEnabled(true);
      const bDust = this.bossChargeDustSlots[0];
      if (bDust) {
        bDust.active = true;
        bDust.mesh.position.set(wx - 3.0, wy + 0.6, wz + 1.2);
        bDust.mesh.setEnabled(true);
      }

      this.droneRoot.position.set(wx + 3.2, wy + 2.1, wz + 1.2);
      this.droneRoot.setEnabled(true);
      this.orientSegment(this.droneBeamMesh, wx + 3.2, wy + 2.0, wz + 1.2, wx, wy + 1.0, wz, 0.09);
      this.droneBeamMesh.setEnabled(true);

      this.barricadeRoot.position.set(wx + 2.4, wy, wz - 0.8);
      this.barricadeRoot.setEnabled(true);

      this.headlightConesNode.setEnabled(true);
      this.disabledSmokeNode.setEnabled(true);
      this.maverickGoreVisible = true;
      this.maverickGoreRoot.setEnabled(true);
      for (const gd of this.maverickGoreDecals) {
        gd.mesh.setEnabled(true);
      }

      this.orientSegment(this.winchCableMesh, wx - 1, wy + 0.9, wz, wx + 1, wy + 0.9, wz, 0.09);
      this.winchCableMesh.setEnabled(true);
      this.winchSparkMesh.position.set(wx + 1, wy + 0.9, wz);
      this.winchSparkMesh.setEnabled(true);
      this.empRingMesh.position.set(wx, wy + 0.7, wz);
      this.empRingMesh.setEnabled(true);
      if (this.turretFlashRig) {
        this.turretFlashRig.setEnabled(true);
        this.turretFlashRig.updatePulse(1.0, 0.35, 1.25, 1.35, 0.9);
      }

      // Range target spark + Fortifications (holo ready/locked + built variants + auto-turret flash)
      const rangeRig0 = this.rangeTargetRigs[0];
      if (rangeRig0) {
        rangeRig0.active = true;
        rangeRig0.lastSparkVisible = true;
        rangeRig0.root.setEnabled(true);
        rangeRig0.sparkHalo.setEnabled(true);
      }
      for (let f = 0; f < this.fortificationRigs.length; f += 1) {
        const fort = this.fortificationRigs[f];
        if (!fort) continue;
        fort.rootEnabled = true;
        fort.holoEnabled = true;
        fort.builtEnabled = true;
        fort.root.setEnabled(true);
        fort.holoRoot.setEnabled(true);
        fort.holoReadyMesh.setEnabled(true);
        fort.holoLockedMesh.setEnabled(true);
        fort.builtRoot.setEnabled(true);
        if (fort.turretFlashRig) {
          fort.lastTurretFlash = true;
          fort.turretFlashRig.setEnabled(true);
          fort.turretFlashRig.updatePulse(1.0, 0.4, 1.15, 1.15, 0.85);
        }
      }

      const cs = this.contactShadowSlots[0];
      if (cs) {
        cs.active = true;
        cs.mesh.position.set(wx, wy + 0.04, wz);
        cs.mesh.setEnabled(true);
      }
      const mc = this.mudClodSlots[0];
      if (mc) {
        mc.active = true;
        mc.mesh.position.set(wx - 0.8, wy + 0.8, wz);
        mc.mesh.setEnabled(true);
      }

      // Projectiles (3D Frag Grenade + beacon + trail, Acid-Bile + satellites + halo + fleck, Kinetic Fireball + shells + ring + wisp), 1 tracer, 1 multi-stage explosion + blast scorch
      const g0 = this.grenadeSlots[0];
      if (g0) {
        g0.active = true;
        g0.root.position.set(wx - 0.8, wy + 1.4, wz);
        g0.root.setEnabled(true);
        g0.groundRingMesh.position.set(wx - 0.8, wy + 0.09, wz);
        g0.groundRingMesh.scaling.set(1.8, 1, 1.8);
        g0.groundRingMesh.setEnabled(true);
        const gTrail0 = g0.trailMeshes[0];
        if (gTrail0) {
          gTrail0.position.set(wx - 1.1, wy + 1.35, wz);
          gTrail0.scaling.set(0.2, 0.2, 0.2);
          gTrail0.setEnabled(true);
          g0.trailHasActive = true;
        }
      }
      const a0 = this.acidSpitSlots[0];
      if (a0) {
        a0.active = true;
        a0.root.position.set(wx, wy + 1.4, wz);
        a0.root.setEnabled(true);
        const aFleck0 = a0.trailFlecks[0];
        if (aFleck0) {
          aFleck0.position.set(wx, wy + 1.25, wz - 0.35);
          aFleck0.scaling.set(0.08, 0.08, 0.08);
          aFleck0.setEnabled(true);
          a0.trailHasActive = true;
        }
      }
      const f0 = this.fireballSlots[0];
      if (f0) {
        f0.active = true;
        f0.root.position.set(wx + 0.8, wy + 1.4, wz);
        f0.root.setEnabled(true);
        const fWisp0 = f0.trailWisps[0];
        if (fWisp0) {
          fWisp0.position.set(wx + 0.8, wy + 1.4, wz - 0.45);
          fWisp0.scaling.set(0.55, 0.55, 0.55);
          fWisp0.setEnabled(true);
          f0.trailHasActive = true;
        }
      }
      const tr = this.tracerSlots[0];
      if (tr) {
        tr.active = true;
        this.orientSegment(tr.mesh, wx - 1, wy + 1.2, wz, wx + 1, wy + 1.2, wz, 0.05);
        tr.mesh.setEnabled(true);
      }
      const exp = this.explosionSlots[0];
      if (exp) {
        exp.active = true;
        exp.coreVisible = true;
        exp.fireVisible = true;
        exp.smokeVisible = true;
        exp.sparksVisible = true;
        exp.ringVisible = true;
        exp.root.position.set(wx, wy + 1.0, wz + 0.8);
        exp.coreMesh.setEnabled(true);
        for (const p of exp.firePuffs) p.setEnabled(true);
        for (const p of exp.smokePuffs) p.setEnabled(true);
        for (const s of exp.sparkStreaks) s.setEnabled(true);
        exp.ringMesh.setEnabled(true);
        exp.root.setEnabled(true);
      }
      const scorch0 = this.blastScorchSlots[0];
      if (scorch0) {
        scorch0.active = true;
        scorch0.groundAnchor.position.set(0, wy, 0);
        scorch0.mesh.position.set(wx, scorch0.baseY, wz + 0.8);
        scorch0.mesh.scaling.set(3.5, 1, 3.5);
        scorch0.mesh.setEnabled(true);
      }

      // Gore (droplets, mist, ALL 4 crimson decal tiles + toxic/molten decals, gibs) & Acid Puddle
      for (let b = 0; b < BLOOD_KINDS.length; b += 1) {
        const kind = BLOOD_KINDS[b];
        if (!kind) continue;
        const drop = this.bloodDropletPools[kind][0];
        if (drop) {
          drop.active = true;
          drop.mesh.position.set(wx + (b - 1) * 0.4, wy + 1.1, wz);
          drop.mesh.setEnabled(true);
        }
        const mist = this.bloodMistPools[kind][0];
        if (mist) {
          mist.active = true;
          mist.mesh.position.set(wx + (b - 1) * 0.5, wy + 1.0, wz + 0.4);
          mist.mesh.setEnabled(true);
        }
        if (kind !== "crimson") {
          const decal = this.bloodDecalPools[kind][0];
          if (decal) {
            decal.active = true;
            decal.groundAnchor.position.set(0, wy, 0);
            decal.mesh.position.set(wx + (b - 1) * 0.9, decal.baseY, wz);
            decal.mesh.setEnabled(true);
          }
        }
      }
      for (let tileIdx = 0; tileIdx < this.crimsonDecalPools.length; tileIdx += 1) {
        const decal = this.crimsonDecalPools[tileIdx]?.[0];
        if (decal) {
          decal.active = true;
          decal.groundAnchor.position.set(0, wy, 0);
          decal.mesh.position.set(wx + (tileIdx - 1.5) * 0.6, decal.baseY, wz);
          decal.mesh.setEnabled(true);
        }
      }
      const gib = this.bloodGibSlots[0];
      if (gib) {
        gib.active = true;
        gib.mesh.position.set(wx, wy + 0.9, wz);
        gib.mesh.setEnabled(true);
      }
      const puddle = this.acidPuddleSlots[0];
      if (puddle) {
        puddle.active = true;
        puddle.mesh.position.set(wx, wy + 0.08, wz - 1.0);
        puddle.mesh.setEnabled(true);
      }

      // Temporarily enable viewmodel weapon/muzzle-flash/flame/ballistic & gated world nodes for shader compilation
      if (this.warmupVmNodeStates.length === 0) {
        for (const nodeName of WARMUP_EXTRA_NODE_NAMES) {
          const target: TransformNode | AbstractMesh | null =
            this.scene.getMeshByName(nodeName) ?? this.scene.getTransformNodeByName(nodeName);
          if (target) {
            this.warmupVmNodeStates.push({ node: target, prevEnabled: target.isEnabled(false) });
            target.setEnabled(true);
          }
        }
      }

      // Bypass frustum culling for warmup passes so 360-degree Hub/Valley/VFX/Glow shaders compile pre-reveal
      const ensureAlwaysActive = (): void => {
        for (let i = 0; i < this.warmupVmNodeStates.length; i += 1) {
          const entry = this.warmupVmNodeStates[i];
          if (entry && !entry.node.isDisposed()) {
            entry.node.setEnabled(true);
          }
        }
        for (let i = 0; i < this.scene.meshes.length; i += 1) {
          const m = this.scene.meshes[i];
          if (m && m.isVisible && m.isEnabled() && !m.alwaysSelectAsActiveMesh) {
            this.warmupAlwaysActiveMeshes.push({ mesh: m, prev: false });
            m.alwaysSelectAsActiveMesh = true;
          }
        }
      };
      ensureAlwaysActive();

      // Re-assert warmup visibility right before scene.render() so per-frame viewmodel.sync() cannot hide
      // vm-muzzle-node / vm-flame-cone / shell casings before their shaders compile during Stage 5
      if (!this.warmupBeforeRenderObs) {
        this.warmupBeforeRenderObs = this.scene.onBeforeRenderObservable.add(() => {
          if (this.shaderWarmupActive && !this.disposed) {
            ensureAlwaysActive();
          }
        });
      }
      return;
    }

    // Remove temporary warmup render hook and restore alwaysSelectAsActiveMesh & extra node enabled flags first
    if (this.warmupBeforeRenderObs) {
      this.scene.onBeforeRenderObservable.remove(this.warmupBeforeRenderObs);
      this.warmupBeforeRenderObs = null;
    }
    for (let i = 0; i < this.warmupAlwaysActiveMeshes.length; i += 1) {
      const entry = this.warmupAlwaysActiveMeshes[i];
      if (entry && !entry.mesh.isDisposed()) {
        entry.mesh.alwaysSelectAsActiveMesh = entry.prev;
      }
    }
    this.warmupAlwaysActiveMeshes.length = 0;

    for (let i = this.warmupVmNodeStates.length - 1; i >= 0; i -= 1) {
      const entry = this.warmupVmNodeStates[i];
      if (entry && !entry.node.isDisposed()) {
        entry.node.setEnabled(entry.prevEnabled);
      }
    }
    this.warmupVmNodeStates.length = 0;

    // Teardown warmup: disable every warmup-staged rig and reset caches so next sync() is clean
    for (const kind of REGULAR_ZOMBIE_KINDS) {
      for (const slot of this.zombieModelPools[kind]) {
        slot.active = false;
        slot.assignedEnemyId = null;
        slot.settledEnemyId = null;
        slot.burnEnabled = false;
        slot.burnHalo.setEnabled(false);
        slot.root.setEnabled(false);
      }
    }
    for (const slot of this.zombieSlots) {
      slot.active = false;
      slot.burnHalo.setEnabled(false);
      slot.root.setEnabled(false);
    }
    this.enemyIdToModelSlot.clear();
    this.corpseShadowCache.clear();
    this.decalPlacementCache.clear();

    this.bossRoot.setEnabled(false);
    this.bossSlamRingMesh.setEnabled(false);
    this.bossSlamDiscMesh.setEnabled(false);
    for (const bDust of this.bossChargeDustSlots) {
      if (bDust.active) {
        bDust.active = false;
        bDust.mesh.setEnabled(false);
      }
    }
    this.bossChargeDustActive = false;
    this.droneRoot.setEnabled(false);
    this.droneBeamMesh.setEnabled(false);
    this.barricadeRoot.setEnabled(false);
    this.disabledSmokeNode.setEnabled(false);
    this.maverickGoreVisible = false;
    this.maverickGoreRoot.setEnabled(false);
    for (const gd of this.maverickGoreDecals) {
      gd.mesh.setEnabled(false);
    }
    this.winchCableMesh.setEnabled(false);
    this.winchSparkMesh.setEnabled(false);
    this.empRingMesh.setEnabled(false);
    this.turretFlashRig?.setEnabled(false);

    for (const rig of this.rangeTargetRigs) {
      if (rig.lastSparkVisible) {
        rig.lastSparkVisible = false;
        rig.sparkHalo.setEnabled(false);
      }
      if (rig.active) {
        rig.active = false;
        rig.root.setEnabled(false);
      }
    }
    for (const fort of this.fortificationRigs) {
      fort.rootEnabled = false;
      fort.holoEnabled = false;
      fort.builtEnabled = false;
      fort.lastAffordable = null;
      fort.lastFlashSec = 0;
      fort.root.setEnabled(false);
      fort.holoRoot.setEnabled(false);
      fort.holoReadyMesh.setEnabled(false);
      fort.holoLockedMesh.setEnabled(false);
      fort.builtRoot.setEnabled(false);
      if (fort.turretFlashRig) {
        fort.lastTurretFlash = false;
        fort.turretFlashRig.setEnabled(false);
      }
    }

    for (const cs of this.contactShadowSlots) {
      if (cs.active) {
        cs.active = false;
        cs.mesh.setEnabled(false);
      }
    }
    for (const mc of this.mudClodSlots) {
      if (mc.active) {
        mc.active = false;
        mc.mesh.setEnabled(false);
      }
    }
    this.resetAllProjectilePools();
    for (const tr of this.tracerSlots) {
      if (tr.active) {
        tr.active = false;
        tr.mesh.setEnabled(false);
      }
    }
    for (const exp of this.explosionSlots) {
      if (exp.active) {
        exp.active = false;
        exp.root.setEnabled(false);
      }
    }
    this.resetAllBlastScorches();
    for (const kind of BLOOD_KINDS) {
      for (const drop of this.bloodDropletPools[kind]) {
        if (drop.active) {
          drop.active = false;
          drop.mesh.setEnabled(false);
        }
      }
      for (const mist of this.bloodMistPools[kind]) {
        if (mist.active) {
          mist.active = false;
          mist.mesh.setEnabled(false);
        }
      }
      for (const decal of this.bloodDecalPools[kind]) {
        decal.lastDecalId = -1;
        decal.lastDiameter = -1;
        if (decal.active) {
          decal.active = false;
          decal.mesh.setEnabled(false);
        }
      }
    }
    for (let tileIdx = 0; tileIdx < this.crimsonDecalPools.length; tileIdx += 1) {
      const tilePool = this.crimsonDecalPools[tileIdx];
      if (!tilePool) continue;
      for (const decal of tilePool) {
        decal.lastDecalId = -1;
        decal.lastDiameter = -1;
        if (decal.active) {
          decal.active = false;
          decal.mesh.setEnabled(false);
        }
      }
    }
    for (const gib of this.bloodGibSlots) {
      if (gib.active) {
        gib.active = false;
        gib.mesh.setEnabled(false);
      }
    }
    for (const puddle of this.acidPuddleSlots) {
      if (puddle.active) {
        puddle.active = false;
        puddle.mesh.setEnabled(false);
      }
    }

    this.bossVisibleCached = null;
    this.droneVisibleCached = null;
    this.barricadeVisibleCached = null;
    this.rangeTargetsVisible = null;
    this.lastWorldRevision = -1;
  }

  private disposeZombieFallbacks(): void {
    for (const mesh of this.zombieFallbackMeshes) {
      mesh.dispose();
    }
    this.zombieFallbackMeshes.length = 0;

    for (const node of this.zombieFallbackNodes) {
      node.dispose();
    }
    this.zombieFallbackNodes.length = 0;

    this.disposeFallbackMaterials(this.zombieFallbackMaterials);
    this.zombieSlots.length = 0;
  }

  private orientSegment(
    mesh: Mesh,
    x0: number,
    y0: number,
    z0: number,
    x1: number,
    y1: number,
    z1: number,
    thickness: number,
  ): boolean {
    const dx = x1 - x0;
    const dy = y1 - y0;
    const dz = z1 - z0;
    const len = Math.hypot(dx, dy, dz);
    if (len < 1e-3) {
      return false;
    }
    mesh.position.set((x0 + x1) * 0.5, (y0 + y1) * 0.5, (z0 + z1) * 0.5);
    mesh.scaling.set(thickness, len, thickness);

    const invLen = 1 / len;
    this.scratchDir.set(dx * invLen, dy * invLen, dz * invLen);
    if (this.scratchDir.y > 0.9999) {
      this.scratchQuat.set(0, 0, 0, 1);
    } else if (this.scratchDir.y < -0.9999) {
      this.scratchQuat.set(1, 0, 0, 0);
    } else {
      Quaternion.FromUnitVectorsToRef(UP_AXIS, this.scratchDir, this.scratchQuat);
    }
    if (mesh.rotationQuaternion) {
      mesh.rotationQuaternion.copyFrom(this.scratchQuat);
    }
    return true;
  }

  private orientToTerrainNormal(x: number, z: number, yaw: number, targetQuat: Quaternion): void {
    sampleTerrainNormal(x, z, this.scratchNormal);
    this.scratchNormalVec.set(this.scratchNormal.x, this.scratchNormal.y, this.scratchNormal.z);
    if (this.scratchNormalVec.y > 0.9999) {
      this.scratchTiltQuat.set(0, 0, 0, 1);
    } else {
      Quaternion.FromUnitVectorsToRef(UP_AXIS, this.scratchNormalVec, this.scratchTiltQuat);
    }
    Quaternion.RotationAxisToRef(UP_AXIS, yaw, this.scratchYawQuat);
    this.scratchTiltQuat.multiplyToRef(this.scratchYawQuat, targetQuat);
  }

  private placeContactShadow(
    x: number,
    z: number,
    diameter: number,
    yOffset = 0.032,
    settledEnemyId?: number,
  ): void {
    if (this.contactShadowCursor >= this.contactShadowSlots.length) {
      return;
    }
    const slot = this.contactShadowSlots[this.contactShadowCursor];
    this.contactShadowCursor += 1;
    if (!slot) {
      return;
    }
    if (!slot.active) {
      slot.active = true;
      slot.mesh.setEnabled(true);
    }

    if (settledEnemyId !== undefined) {
      const cached = this.corpseShadowCache.get(settledEnemyId);
      if (cached && Math.abs(cached.x - x) < 1e-3 && Math.abs(cached.z - z) < 1e-3) {
        slot.mesh.position.set(x, cached.groundY + yOffset, z);
        slot.mesh.scaling.set(diameter, 1, diameter);
        if (slot.mesh.rotationQuaternion) {
          slot.mesh.rotationQuaternion.set(cached.qx, cached.qy, cached.qz, cached.qw);
        }
        return;
      }
    }

    const groundY = sampleTerrainHeight(x, z);
    slot.mesh.position.set(x, groundY + yOffset, z);
    slot.mesh.scaling.set(diameter, 1, diameter);
    if (slot.mesh.rotationQuaternion) {
      this.orientToTerrainNormal(x, z, 0, slot.mesh.rotationQuaternion);
      if (settledEnemyId !== undefined) {
        const q = slot.mesh.rotationQuaternion;
        this.corpseShadowCache.set(settledEnemyId, {
          x,
          z,
          groundY,
          qx: q.x,
          qy: q.y,
          qz: q.z,
          qw: q.w,
        });
      }
    }
  }

  private orientToVelocity(vx: number, vy: number, vz: number, targetQuat: Quaternion): void {
    const len = Math.hypot(vx, vy, vz);
    if (len <= 1e-4) {
      targetQuat.set(0, 0, 0, 1);
      return;
    }
    const inv = 1 / len;
    this.scratchVel.set(vx * inv, vy * inv, vz * inv);
    if (this.scratchVel.z > 0.9999) {
      targetQuat.set(0, 0, 0, 1);
    } else if (this.scratchVel.z < -0.9999) {
      targetQuat.set(0, 1, 0, 0);
    } else {
      Quaternion.FromUnitVectorsToRef(FORWARD_AXIS, this.scratchVel, targetQuat);
    }
  }

  private orientBillboardWithRoll(
    mesh: Mesh,
    worldX: number,
    worldY: number,
    worldZ: number,
    camX: number,
    camY: number,
    camZ: number,
    hasCam: boolean,
    rollRad: number,
  ): void {
    const q = mesh.rotationQuaternion;
    if (!q) {
      return;
    }
    if (hasCam) {
      const dx = camX - worldX;
      const dy = camY - worldY;
      const dz = camZ - worldZ;
      const len = Math.hypot(dx, dy, dz);
      if (len > 1e-4) {
        const inv = 1 / len;
        this.scratchDir.set(dx * inv, dy * inv, dz * inv);
        if (this.scratchDir.z > 0.9999) {
          this.scratchTiltQuat.set(0, 0, 0, 1);
        } else if (this.scratchDir.z < -0.9999) {
          this.scratchTiltQuat.set(0, 1, 0, 0);
        } else {
          Quaternion.FromUnitVectorsToRef(FORWARD_AXIS, this.scratchDir, this.scratchTiltQuat);
        }
      } else {
        this.scratchTiltQuat.set(0, 0, 0, 1);
      }
    } else {
      this.scratchTiltQuat.set(0, 0, 0, 1);
    }
    Quaternion.RotationAxisToRef(FORWARD_AXIS, rollRad, this.scratchYawQuat);
    this.scratchTiltQuat.multiplyToRef(this.scratchYawQuat, q);
  }

  private resetAllProjectilePools(): void {
    for (const slot of this.grenadeSlots) {
      slot.assignedProjId = -1;
      slot.trailCursor = 0;
      slot.trailEmitAccum = 0;
      slot.trailAge.fill(GRENADE_TRAIL_LIFE_SEC + 1);
      if (slot.active) {
        slot.active = false;
        slot.root.setEnabled(false);
      }
      if (slot.groundRingMesh.isEnabled()) {
        slot.groundRingMesh.setEnabled(false);
      }
      if (slot.trailHasActive) {
        slot.trailHasActive = false;
        for (const wisp of slot.trailMeshes) {
          wisp.setEnabled(false);
        }
      }
    }
    for (const slot of this.acidSpitSlots) {
      slot.assignedProjId = -1;
      slot.trailCursor = 0;
      slot.trailEmitAccum = 0;
      slot.trailAge.fill(ACID_TRAIL_LIFE_SEC + 1);
      if (slot.active) {
        slot.active = false;
        slot.root.setEnabled(false);
      }
      if (slot.trailHasActive) {
        slot.trailHasActive = false;
        for (const fleck of slot.trailFlecks) {
          fleck.setEnabled(false);
        }
      }
    }
    for (const slot of this.fireballSlots) {
      slot.assignedProjId = -1;
      slot.trailCursor = 0;
      slot.trailEmitAccum = 0;
      slot.trailAge.fill(FIREBALL_TRAIL_LIFE_SEC + 1);
      if (slot.active) {
        slot.active = false;
        slot.root.setEnabled(false);
      }
      if (slot.trailHasActive) {
        slot.trailHasActive = false;
        for (const wisp of slot.trailWisps) {
          wisp.setEnabled(false);
        }
      }
    }
  }

  private resetAllBlastScorches(): void {
    this.stampedScorchExplosionIds.clear();
    this.blastScorchCursor = 0;
    for (const scorch of this.blastScorchSlots) {
      scorch.ageSec = 0;
      if (scorch.active) {
        scorch.active = false;
        scorch.mesh.setEnabled(false);
      }
    }
  }

  sync(sim: SludgeSquadSimulation, dtSec: number): void {
    if (this.disposed || !this.initialized || this.shaderWarmupActive) {
      return;
    }

    if (sim.worldRevision !== this.lastWorldRevision) {
      this.lastWorldRevision = sim.worldRevision;
      this.bossVisibleCached = null;
      this.droneVisibleCached = null;
      this.barricadeVisibleCached = null;
      this.ammoBoxReadyCached = null;
      this.rangeTargetsVisible = null;
      this.lastRevActive = false;
      this.enemyIdToModelSlot.clear();
      this.corpseShadowCache.clear();
      this.decalPlacementCache.clear();
      this.headlightConeMat.alpha = HEADLIGHT_BASE_ALPHA;
      this.headlightConesNode.scaling.set(1, 1, 1);
      if (this.maverickGoreVisible) {
        this.maverickGoreVisible = false;
        this.maverickGoreRoot.setEnabled(false);
      }
      if (this.bossSlamRingMesh.isEnabled()) {
        this.bossSlamRingMesh.setEnabled(false);
      }
      if (this.bossSlamDiscMesh.isEnabled()) {
        this.bossSlamDiscMesh.setEnabled(false);
      }
      if (this.bossChargeDustActive) {
        this.bossChargeDustActive = false;
        for (const dust of this.bossChargeDustSlots) {
          if (dust.active) {
            dust.active = false;
            dust.mesh.setEnabled(false);
          }
        }
      }
      if (this.mudClodsActiveCount > 0) {
        this.mudClodsActiveCount = 0;
        for (const clod of this.mudClodSlots) {
          if (clod.active) {
            clod.active = false;
            clod.mesh.setEnabled(false);
          }
        }
      }
      for (const slot of this.zombieSlots) {
        if (slot.active) {
          slot.active = false;
          slot.root.setEnabled(false);
        }
      }
      this.lastTurretCooldownSec = 0;
      this.turretBarrelSide = 1;
      this.turretFlashRig?.setEnabled(false);

      for (const kind of REGULAR_ZOMBIE_KINDS) {
        for (const slot of this.zombieModelPools[kind]) {
          slot.assignedEnemyId = null;
          slot.settledEnemyId = null;
          if (slot.active) {
            slot.active = false;
            slot.root.setEnabled(false);
          }
        }
      }
      for (const shadow of this.contactShadowSlots) {
        if (shadow.active) {
          shadow.active = false;
          shadow.mesh.setEnabled(false);
        }
      }
      this.resetAllProjectilePools();
      for (const kind of BLOOD_KINDS) {
        for (const drop of this.bloodDropletPools[kind]) {
          if (drop.active) {
            drop.active = false;
            drop.mesh.setEnabled(false);
          }
        }
      }
      for (const gib of this.bloodGibSlots) {
        if (gib.active) {
          gib.active = false;
          gib.mesh.setEnabled(false);
        }
      }
      for (const kind of BLOOD_KINDS) {
        for (const mist of this.bloodMistPools[kind]) {
          if (mist.active) {
            mist.active = false;
            mist.mesh.setEnabled(false);
          }
        }
      }
      for (let tileIdx = 0; tileIdx < this.crimsonDecalPools.length; tileIdx += 1) {
        const tilePool = this.crimsonDecalPools[tileIdx];
        if (!tilePool) continue;
        for (const decal of tilePool) {
          decal.lastDecalId = -1;
          decal.lastDiameter = -1;
          if (decal.active) {
            decal.active = false;
            decal.mesh.setEnabled(false);
          }
        }
      }
      for (const kind of BLOOD_KINDS) {
        for (const decal of this.bloodDecalPools[kind]) {
          decal.lastDecalId = -1;
          decal.lastDiameter = -1;
          if (decal.active) {
            decal.active = false;
            decal.mesh.setEnabled(false);
          }
        }
      }
      for (const puddle of this.acidPuddleSlots) {
        if (puddle.active) {
          puddle.active = false;
          puddle.mesh.setEnabled(false);
        }
      }
      for (const expSlot of this.explosionSlots) {
        if (expSlot.active) {
          expSlot.active = false;
          expSlot.root.setEnabled(false);
        }
      }
      this.resetAllBlastScorches();
      for (const rig of this.rangeTargetRigs) {
        if (rig.lastSparkVisible) {
          rig.lastSparkVisible = false;
          rig.sparkHalo.setEnabled(false);
        }
      }
      for (const fort of this.fortificationRigs) {
        fort.lastAffordable = null;
        fort.lastFlashSec = 0;
        if (fort.lastTurretFlash && fort.turretFlashRig) {
          fort.lastTurretFlash = false;
          fort.turretFlashRig.setEnabled(false);
        }
      }
    }

    const t = sim.visualTimeSec;
    const safeDt = Number.isFinite(dtSec) ? Math.max(0, Math.min(0.1, dtSec)) : 0;

    this.syncMaverick(sim, t);
    this.syncEnemiesAndBoss(sim, t);
    this.syncDrone(sim, t);
    this.syncBarricade(sim, t);
    this.syncRangeTargets(sim, t);
    this.syncFortifications(sim, t);
    this.syncProjectiles(sim, safeDt, t);
    this.syncTracers(sim);
    this.syncExplosions(sim, safeDt);
    this.syncBloodBursts(sim);
    this.syncBloodDecals(sim);
    this.syncAcidPuddles(sim, t);
  }

  private syncMaverick(sim: SludgeSquadSimulation, t: number): void {
    const v = sim.vehicle;
    const mudSink = v.mudDepth * 0.14;
    this.maverickRoot.position.set(v.x, v.y - mudSink, v.z);
    this.maverickRoot.rotation.y = v.yaw;

    // Hub inspection V8 engine rev rumble shake + pulsing headlight cones
    const revActive = v.revTimerSec > 0;
    if (revActive) {
      const revEnv = Math.min(1, v.revTimerSec / 0.35) * (0.65 + 0.35 * Math.sin(t * 36));
      const pitchShake = Math.cos(t * 34) * 0.008 * revEnv;
      const rollShake = Math.sin(t * 48) * 0.016 * revEnv;
      this.maverickChassis.rotation.set(v.pitchTilt + pitchShake, 0, v.rollTilt + rollShake);
      this.headlightConeMat.alpha = HEADLIGHT_BASE_ALPHA + revEnv * 0.055;
      const coneScale = 1 + revEnv * 0.12;
      this.headlightConesNode.scaling.set(coneScale, coneScale, 1 + revEnv * 0.18);
      this.lastRevActive = true;
    } else {
      this.maverickChassis.rotation.set(v.pitchTilt, 0, v.rollTilt);
      if (this.lastRevActive) {
        this.lastRevActive = false;
        this.headlightConeMat.alpha = HEADLIGHT_BASE_ALPHA;
        this.headlightConesNode.scaling.set(1, 1, 1);
      }
    }

    // 4x4 wheel roll & front axle steering (glTF __root__ X-reflection negates .glb steer yaw; R_x roll sign is unchanged)
    const spinRad = v.wheelSpin * 1.32;
    const steerRad = v.steerAngle;
    if (this.maverickUsingModel) {
      for (let i = 0; i < this.maverickWheelSteerPivots.length; i += 1) {
        const pivot = this.maverickWheelSteerPivots[i];
        if (pivot) {
          pivot.rotation.y = -steerRad;
        }
      }
      for (let i = 0; i < this.maverickWheelSpinNodes.length; i += 1) {
        const wheel = this.maverickWheelSpinNodes[i];
        if (wheel) {
          wheel.rotation.x = spinRad;
        }
      }
    } else {
      for (let i = 0; i < this.maverickFallbackWheelSteerPivots.length; i += 1) {
        const pivot = this.maverickFallbackWheelSteerPivots[i];
        if (pivot) {
          pivot.rotation.y = steerRad;
        }
      }
      for (let i = 0; i < this.maverickFallbackWheelSpinNodes.length; i += 1) {
        const wheel = this.maverickFallbackWheelSpinNodes[i];
        if (wheel) {
          wheel.rotation.x = spinRad;
        }
      }
    }

    // Roof HMG turret swivels 360° in yaw & pitches to point directly at the converged crosshair target
    this.turretYawNode.rotation.y = v.turretAimYaw - v.yaw;
    this.turretPitchNode.rotation.x = v.turretAimPitch;
    const turretFiring = v.turretCooldownSec > 0.045;
    const shotTriggered = v.turretCooldownSec > this.lastTurretCooldownSec + 0.01;
    this.lastTurretCooldownSec = v.turretCooldownSec;
    if (shotTriggered) {
      this.turretBarrelSide = -this.turretBarrelSide;
      this.turretFlashRoll = (this.turretFlashRoll + GOLDEN_ANGLE_RAD) % (Math.PI * 2);
    }
    if (this.turretFlashRig) {
      if (this.turretFlashRig.isEnabled() !== turretFiring) {
        this.turretFlashRig.setEnabled(turretFiring);
      }
      if (turretFiring) {
        this.turretFlashRig.root.position.set(this.turretBarrelSide * 0.08, 0.04, 1.58);
        const pulse = 0.88 + Math.abs(Math.sin(t * 72 + this.turretFlashRoll)) * 0.28;
        const lengthScale = 1.15 + Math.abs(Math.cos(t * 58 + this.turretFlashRoll)) * 0.3;
        this.turretFlashRig.updatePulse(pulse, this.turretFlashRoll, lengthScale, 1.35, 0.9);
      }
    }

    // Tailgate ammo box status beacon (bright acid-green when ready, dim slate on 30s cooldown)
    const ammoReady = v.ammoBoxCooldownSec <= 0;
    if (this.ammoBoxReadyCached !== ammoReady) {
      this.ammoBoxReadyCached = ammoReady;
      this.ammoBoxBeaconMat.emissiveColor.copyFrom(
        ammoReady ? this.ammoBoxReadyColor : this.ammoBoxCooldownColor,
      );
    }
    if (ammoReady) {
      const pulse = 0.92 + Math.sin(t * 5.2) * 0.12;
      this.ammoBoxBeaconMesh.scaling.set(pulse, 1, pulse);
    } else {
      this.ammoBoxBeaconMesh.scaling.set(0.85, 0.7, 0.85);
    }

    // Headlight volumetric cones & disabled smoke
    const disabled = v.disabledSec > 0;
    if (this.headlightConesNode.isEnabled() === disabled) {
      this.headlightConesNode.setEnabled(!disabled);
    }
    if (this.disabledSmokeNode.isEnabled() !== disabled) {
      this.disabledSmokeNode.setEnabled(disabled);
    }
    if (disabled) {
      for (let i = 0; i < this.smokePuffs.length; i += 1) {
        const puff = this.smokePuffs[i];
        if (!puff) continue;
        const phase = (t * 1.4 + i * 0.33) % 1;
        puff.position.set(Math.sin(t * 3 + i) * 0.35, 1.4 + phase * 2.4, 1.45);
        const s = 0.55 + phase * 1.1;
        puff.scaling.set(s, s, s);
      }
    }

    // Spinning-tire mud rooster-tail splatter flakes from rear wheel wells (deterministic, zero Math.random!)
    const rawSlip = Math.max(0, Math.min(1, v.wheelSlip));
    const mudChurnSlip =
      v.mudDepth > 0.25 && (Math.abs(v.speed) > 1.5 || v.winchActive)
        ? Math.min(
            1,
            v.mudDepth *
              (0.48 + Math.min(1, Math.abs(v.speed) / 6) * 0.42 + (v.winchActive ? 0.28 : 0)),
          )
        : 0;
    const slip = Math.max(rawSlip, mudChurnSlip);
    if (slip > 0.12 && !disabled) {
      const activeCount = Math.min(
        this.mudClodSlots.length,
        Math.max(10, Math.floor(10 + slip * (this.mudClodSlots.length - 10))),
      );
      const sinY = Math.sin(v.yaw);
      const cosY = Math.cos(v.yaw);
      const rate = 2.4 + slip * 2.4;
      const spinPhase = Math.abs(v.wheelSpin) * 0.14;
      const baseWheelY = v.y - mudSink + 0.46;

      for (let i = 0; i < activeCount; i += 1) {
        const clod = this.mudClodSlots[i];
        if (!clod) continue;
        const side = (i & 1) === 0 ? -1 : 1;
        const laneIdx = i >> 1;
        const phase = (t * rate + spinPhase + laneIdx / 12 + (side > 0 ? 0.04 : 0)) % 1;
        const seed = i * 37 + 11;
        const lateralSpread = (((seed * 29) % 100) * 0.01 - 0.34) * 0.78;
        const backDist = 0.28 + phase * (2.3 + slip * 2.7) * (0.85 + ((seed * 17) % 30) * 0.01);
        const arcUp = (1.85 + slip * 1.95) * phase - 3.6 * phase * phase;

        const localX = side * (1.08 + 0.16 * phase) + side * lateralSpread * phase;
        const localZ = -1.52 - backDist;
        const wx = v.x + localX * cosY + localZ * sinY;
        const wz = v.z - localX * sinY + localZ * cosY;
        const groundY = sampleTerrainHeight(wx, wz) + 0.05;
        const wy = Math.max(groundY, baseWheelY + arcUp);

        const sizeEnvelope = Math.sin(phase * Math.PI);
        const clodScale =
          (0.58 + slip * 0.72) * (0.72 + ((seed * 43) % 50) * 0.012) * Math.max(0.12, sizeEnvelope);

        if (!clod.active) {
          clod.active = true;
          clod.mesh.setEnabled(true);
        }
        clod.mesh.position.set(wx, wy, wz);
        clod.mesh.scaling.set(clodScale, clodScale, clodScale);
      }

      for (let i = activeCount; i < this.mudClodSlots.length; i += 1) {
        const clod = this.mudClodSlots[i];
        if (clod && clod.active) {
          clod.active = false;
          clod.mesh.setEnabled(false);
        }
      }
      this.mudClodsActiveCount = activeCount;
    } else if (this.mudClodsActiveCount > 0) {
      this.mudClodsActiveCount = 0;
      for (let i = 0; i < this.mudClodSlots.length; i += 1) {
        const clod = this.mudClodSlots[i];
        if (clod && clod.active) {
          clod.active = false;
          clod.mesh.setEnabled(false);
        }
      }
    }

    // Taut steel winch cable from front bullbar to terrain-grounded winchTarget
    if (v.winchActive) {
      const bx = v.x + Math.sin(v.yaw) * 2.52;
      const by = v.y + 0.82 - mudSink;
      const bz = v.z + Math.cos(v.yaw) * 2.52;
      const ok = this.orientSegment(
        this.winchCableMesh,
        bx,
        by,
        bz,
        v.winchTargetX,
        v.winchTargetY,
        v.winchTargetZ,
        0.095,
      );
      if (this.winchCableMesh.isEnabled() !== ok) {
        this.winchCableMesh.setEnabled(ok);
      }
      if (!this.winchSparkMesh.isEnabled()) {
        this.winchSparkMesh.setEnabled(true);
      }
      this.winchSparkMesh.position.set(v.winchTargetX, v.winchTargetY, v.winchTargetZ);
      const sp = 0.75 + Math.sin(t * 28) * 0.35;
      this.winchSparkMesh.scaling.set(sp, sp, sp);
    } else {
      if (this.winchCableMesh.isEnabled()) this.winchCableMesh.setEnabled(false);
      if (this.winchSparkMesh.isEnabled()) this.winchSparkMesh.setEnabled(false);
    }

    // Expanding EMP shockwave torus grounded on terrain height
    const empActive = v.empFlashSec > 0;
    if (this.empRingMesh.isEnabled() !== empActive) {
      this.empRingMesh.setEnabled(empActive);
    }
    if (empActive) {
      const progress = Math.max(0, Math.min(1, 1 - v.empFlashSec / 0.65));
      const radius = 1.6 + progress * 12.2;
      this.empRingMesh.position.set(v.x, sampleTerrainHeight(v.x, v.z) + 0.85, v.z);
      this.empRingMesh.scaling.set(radius, 1.5, radius);
      this.empRingMat.alpha = Math.max(0.05, (1 - progress) * 0.9);
    }

    // Progressive bullbar & hood roadkill gore splatter buildup
    const goreLevel = Math.max(0, Math.min(1, v.hoodGoreLevel));
    const showGore = goreLevel > 0.05;
    if (this.maverickGoreVisible !== showGore) {
      this.maverickGoreVisible = showGore;
      this.maverickGoreRoot.setEnabled(showGore);
    }
    if (showGore) {
      const normalized = (goreLevel - 0.05) / 0.95;
      this.maverickGoreMat.alpha = 0.28 + normalized * 0.66;
      for (let i = 0; i < this.maverickGoreDecals.length; i += 1) {
        const decal = this.maverickGoreDecals[i];
        if (!decal) continue;
        const visible = goreLevel >= decal.threshold;
        if (decal.mesh.isEnabled() !== visible) {
          decal.mesh.setEnabled(visible);
        }
        if (visible) {
          const localT = Math.min(1, (goreLevel - decal.threshold) / (1 - decal.threshold + 0.01));
          const s = 0.58 + localT * 0.48;
          decal.mesh.scaling.set(decal.baseScaleX * s, decal.baseScaleY * s, decal.baseScaleZ * s);
        }
      }
    }
  }

  private syncRegularZombieSlot(slot: ZombiePoolSlot, enemy: EnemySimState, t: number): void {
    if (enemy.kind === "slob-boss") {
      return;
    }

    if (!slot.active) {
      slot.active = true;
      slot.root.setEnabled(true);
    }

    const kind: RegularZombieKind = enemy.kind;
    if (slot.lastKind !== kind) {
      slot.lastKind = kind;
      slot.torso.material = this.zombieTorsoMats[kind];
      slot.spitterJaw.setEnabled(kind === "spitter");
    }

    const showNukerSac = kind === "nuker" && enemy.alive;
    if (slot.nukerSac.isEnabled() !== showNukerSac) {
      slot.nukerSac.setEnabled(showNukerSac);
    }

    // Head-pop crit scaling (reset cleanly whenever slot recycles to a non-popped zombie!)
    const headPopped = enemy.headPopped;
    if (slot.headPoppedApplied !== headPopped) {
      slot.headPoppedApplied = headPopped;
      if (headPopped) {
        slot.head.scaling.set(0.01, 0.01, 0.01);
      } else {
        slot.head.scaling.set(1, 1, 1);
      }
    }

    if (!enemy.alive) {
      const duration = enemy.deathDurationSec > 0.05 ? enemy.deathDurationSec : 0.52;
      const p = Math.max(0, Math.min(1, enemy.deathElapsedSec / duration));
      const fallDir = enemy.deathFallDir < 0 ? -1 : 1;
      const sideSkew = ((enemy.id % 3) - 1) * 0.22;

      // Smoothly sink into the toxic mud during the final 1.8s of the 30s corpse duration
      const sinkProgress =
        enemy.ragdollSec < CORPSE_SINK_SEC
          ? Math.max(0, Math.min(1, 1 - enemy.ragdollSec / CORPSE_SINK_SEC))
          : 0;
      const sinkY = sinkProgress * sinkProgress * 0.7;

      // Accelerating gravity collapse with subtle impact settle — strictly 0 at p=0 (zero snap!)
      const easeFall =
        p < 0.84 ? Math.pow(p / 0.84, 2.05) : 1 - Math.sin(((p - 0.84) / 0.16) * Math.PI) * 0.035;

      let posY: number;
      let rotX: number;
      let rotY: number;
      let rotZ: number;

      if (enemy.deathStyle === "launch") {
        // Ballistic hop from high-impact shotgun/melee/roadkill/explosion, landing flat on the mud
        const arcY = Math.sin(p * Math.PI) * 1.35;
        posY = enemy.y + arcY + 0.18 * p - sinkY;
        rotX = fallDir * (Math.PI * 0.48) * easeFall;
        rotY = enemy.yaw + fallDir * p * 1.15;
        rotZ = sideSkew * 1.6 * easeFall;
      } else {
        // Natural stagger & collapse onto the mud
        posY = enemy.y + 0.18 * easeFall - sinkY;
        rotX = fallDir * (Math.PI * 0.48) * easeFall;
        rotY = enemy.yaw + fallDir * 0.28 * easeFall;
        rotZ = sideSkew * easeFall;
      }

      slot.root.position.set(enemy.x, posY, enemy.z);
      slot.root.rotation.set(rotX, rotY, rotZ);

      // Extinguish glowing orange zombie eyes once collapsed or head-popped
      const eyesOn = !headPopped && p < 0.35;
      if (slot.eyeLeft.isEnabled() !== eyesOn) {
        slot.eyeLeft.setEnabled(eyesOn);
        slot.eyeRight.setEnabled(eyesOn);
      }

      // Relax limbs outward as body crumples onto the ground
      const crouchLean = kind === "sprinter" ? 0.3 : 0.1;
      slot.bodyPivot.rotation.set(crouchLean * (1 - easeFall), 0, sideSkew * 0.35 * easeFall);
      slot.bodyPivot.scaling.set(1, 1, 1);
      slot.armLeft.rotation.set(
        -1.32 * (1 - easeFall) - 0.25 * easeFall,
        0,
        -0.08 - 0.58 * easeFall,
      );
      slot.armRight.rotation.set(
        -1.32 * (1 - easeFall) - 0.18 * easeFall,
        0,
        0.08 + 0.52 * easeFall,
      );
      slot.legLeft.rotation.set(0.18 * easeFall, 0, -0.14 * easeFall);
      slot.legRight.rotation.set(-0.12 * easeFall, 0, 0.16 * easeFall);

      const burning = enemy.burnSec > 0 && p < 0.7;
      if (slot.burnHalo.isEnabled() !== burning) {
        slot.burnHalo.setEnabled(burning);
      }
      return;
    }

    const eyesOn = !headPopped;
    if (slot.eyeLeft.isEnabled() !== eyesOn) {
      slot.eyeLeft.setEnabled(eyesOn);
      slot.eyeRight.setEnabled(eyesOn);
    }

    slot.root.position.set(enemy.x, enemy.y, enemy.z);
    slot.root.rotation.set(0, enemy.yaw, 0);

    const swing = Math.sin(enemy.walkPhase);
    const crouchLean = kind === "sprinter" ? 0.38 : 0.24;
    const flinch = enemy.hitFlashSec > 0 ? 1.12 : 1.0;
    const staggerW = enemy.staggerSec > 0 ? Math.min(1, enemy.staggerSec / 0.24) : 0;
    const stagPitch = enemy.staggerPitch * staggerW;
    const stagYaw = enemy.staggerYaw * staggerW;

    slot.bodyPivot.rotation.set(
      crouchLean + stagPitch,
      stagYaw * 0.65,
      swing * 0.09 - stagYaw * 0.45,
    );
    slot.bodyPivot.scaling.set(flinch, flinch, flinch);
    slot.head.rotation.set(-crouchLean * 0.5 + stagPitch * 1.1, stagYaw * 0.85, 0);
    slot.armLeft.rotation.set(-1.18 + swing * 0.24 + stagPitch * 0.4, -0.18, -0.26);
    slot.armRight.rotation.set(-1.05 - swing * 0.24 + stagPitch * 0.4, 0.18, 0.26);
    slot.legLeft.rotation.set(swing * 0.65, 0, 0);
    slot.legRight.rotation.set(-swing * 0.65, 0, 0);

    if (kind === "nuker") {
      const sacPulse = 0.92 + Math.sin(t * 11 + enemy.id) * 0.18;
      slot.nukerSac.scaling.set(sacPulse, sacPulse, sacPulse);
    }

    const burning = enemy.burnSec > 0;
    if (slot.burnHalo.isEnabled() !== burning) {
      slot.burnHalo.setEnabled(burning);
    }
    if (burning) {
      const flickerW = 0.92 + Math.sin(t * 17 + enemy.id * 1.7) * 0.12;
      const flickerH = 0.96 + Math.cos(t * 21 + enemy.id * 2.3) * 0.16;
      slot.burnHalo.scaling.set(flickerW, flickerH, flickerW);
      slot.burnHalo.rotation.y = Math.sin(t * 9 + enemy.id) * 0.28;
    }
  }

  private syncModelZombieSlot(
    slot: ModelZombieSlot,
    enemy: EnemySimState,
    t: number,
    skipLimbAnim = false,
  ): void {
    if (enemy.kind === "slob-boss") {
      return;
    }

    if (!slot.active) {
      slot.active = true;
      slot.root.setEnabled(true);
    }

    // Note: Babylon glTF __root__ applies diag(-1, 1, 1) (X-reflection only):
    // - R_x pitch sign is UNCHANGED (+crouchLean hunches torso forward +Z, -armReach reaches arms forward +Z)
    // - R_y yaw & R_z roll signs ARE negated (-yaw/+roll on ArmL and +yaw/-roll on ArmR splay claws outward!)
    const kind: RegularZombieKind = enemy.kind;
    const idSkew = ((enemy.id % 5) - 2) * 0.08;
    const handedness = (enemy.id & 1) === 0 ? 1 : -1;
    const crouchLean =
      (kind === "sprinter" ? 0.4 : kind === "spitter" ? 0.3 : kind === "nuker" ? 0.2 : 0.28) +
      Math.abs(idSkew) * 0.25;
    const armReach =
      kind === "sprinter" ? -0.88 : kind === "roamer" ? -0.76 : kind === "spitter" ? -0.7 : -0.6;
    const armSplayYaw =
      kind === "sprinter" ? 0.26 : kind === "nuker" ? 0.26 : kind === "spitter" ? 0.24 : 0.22;
    const armSplayRoll =
      kind === "sprinter" ? 0.36 : kind === "nuker" ? 0.38 : kind === "spitter" ? 0.34 : 0.32;
    const headPopped = enemy.headPopped;

    if (slot.nukerSac) {
      const showNukerSac = enemy.alive;
      if (slot.nukerSacEnabled !== showNukerSac) {
        slot.nukerSacEnabled = showNukerSac;
        slot.nukerSac.setEnabled(showNukerSac);
      }
    }

    if (slot.head && slot.headPoppedApplied !== headPopped) {
      slot.headPoppedApplied = headPopped;
      if (headPopped) {
        slot.head.scaling.set(0.01, 0.01, 0.01);
      } else {
        slot.head.scaling.set(1, 1, 1);
      }
    }

    if (!enemy.alive) {
      const duration = enemy.deathDurationSec > 0.05 ? enemy.deathDurationSec : 0.52;
      const p = Math.max(0, Math.min(1, enemy.deathElapsedSec / duration));
      const canSettle = p >= 1 && enemy.ragdollSec >= CORPSE_SINK_SEC && enemy.burnSec <= 0;

      // Settled corpse bone-skip: once flat, motionless, unlit, and not sinking, skip redundant per-frame transform writes
      if (
        canSettle &&
        slot.settledEnemyId === enemy.id &&
        slot.settledX === enemy.x &&
        slot.settledY === enemy.y &&
        slot.settledZ === enemy.z &&
        slot.settledHeadPopped === headPopped
      ) {
        return;
      }

      const fallDir = enemy.deathFallDir < 0 ? -1 : 1;
      const sideSkew = ((enemy.id % 3) - 1) * 0.22;

      // Smoothly sink into the toxic mud during the final 1.8s of the corpse duration
      const sinkProgress =
        enemy.ragdollSec < CORPSE_SINK_SEC
          ? Math.max(0, Math.min(1, 1 - enemy.ragdollSec / CORPSE_SINK_SEC))
          : 0;
      const sinkY = sinkProgress * sinkProgress * 0.7;

      // Accelerating gravity collapse with subtle impact settle — strictly 0 at p=0 (zero snap!)
      const easeFall =
        p < 0.84 ? Math.pow(p / 0.84, 2.05) : 1 - Math.sin(((p - 0.84) / 0.16) * Math.PI) * 0.035;

      let posY: number;
      let rotX: number;
      let rotY: number;
      let rotZ: number;

      if (enemy.deathStyle === "launch") {
        const arcY = Math.sin(p * Math.PI) * 1.35;
        posY = enemy.y + arcY + 0.18 * p - sinkY;
        rotX = fallDir * (Math.PI * 0.48) * easeFall;
        rotY = enemy.yaw + fallDir * p * 1.15;
        rotZ = sideSkew * 1.6 * easeFall;
      } else {
        posY = enemy.y + 0.18 * easeFall - sinkY;
        rotX = fallDir * (Math.PI * 0.48) * easeFall;
        rotY = enemy.yaw + fallDir * 0.28 * easeFall;
        rotZ = sideSkew * easeFall;
      }

      slot.root.position.set(enemy.x, posY, enemy.z);
      slot.root.rotation.set(rotX, rotY, rotZ);

      // Extinguish glowing zombie eyes once collapsed or head-popped
      const eyesOn = !headPopped && p < 0.35;
      if (slot.eyesEnabled !== eyesOn) {
        slot.eyesEnabled = eyesOn;
        slot.eyeLeft?.setEnabled(eyesOn);
        slot.eyeRight?.setEnabled(eyesOn);
      }

      // Relax limbs outward as corpse settles flat on the mud
      if (slot.bodyPivot) {
        slot.bodyPivot.rotation.set(crouchLean * (1 - easeFall), 0, sideSkew * 0.32 * easeFall);
        slot.bodyPivot.scaling.set(1, 1, 1);
      }
      if (slot.head) {
        slot.head.rotation.set(
          0.16 * easeFall,
          sideSkew * 0.55 * easeFall,
          sideSkew * 0.42 * easeFall,
        );
      }
      if (slot.armLeft) {
        slot.armLeft.rotation.set(
          (armReach + handedness * 0.14 + idSkew) * (1 - easeFall) - 0.14 * easeFall,
          -(armSplayYaw + idSkew * 0.25) * (1 - easeFall),
          -armSplayRoll * (1 - easeFall) - 0.56 * easeFall,
        );
      }
      if (slot.armRight) {
        slot.armRight.rotation.set(
          (armReach - handedness * 0.14 - idSkew * 0.7) * (1 - easeFall) - 0.1 * easeFall,
          (armSplayYaw - idSkew * 0.25) * (1 - easeFall),
          armSplayRoll * (1 - easeFall) + 0.52 * easeFall,
        );
      }
      if (slot.legLeft) {
        slot.legLeft.rotation.set(0.18 * easeFall, 0, -0.14 * easeFall);
      }
      if (slot.legRight) {
        slot.legRight.rotation.set(-0.12 * easeFall, 0, 0.16 * easeFall);
      }
      if (slot.spitterSac) {
        slot.spitterSac.scaling.set(0.88, 0.88, 0.88);
      }

      const burning = enemy.burnSec > 0 && p < 0.7;
      if (slot.burnEnabled !== burning) {
        slot.burnEnabled = burning;
        slot.burnHalo.setEnabled(burning);
      }

      if (canSettle) {
        slot.settledEnemyId = enemy.id;
        slot.settledX = enemy.x;
        slot.settledY = enemy.y;
        slot.settledZ = enemy.z;
        slot.settledHeadPopped = headPopped;
      } else {
        slot.settledEnemyId = null;
      }
      return;
    }

    slot.settledEnemyId = null;

    const eyesOn = !headPopped;
    if (slot.eyesEnabled !== eyesOn) {
      slot.eyesEnabled = eyesOn;
      slot.eyeLeft?.setEnabled(eyesOn);
      slot.eyeRight?.setEnabled(eyesOn);
    }

    slot.root.position.set(enemy.x, enemy.y, enemy.z);
    slot.root.rotation.set(0, enemy.yaw, 0);

    if (!skipLimbAnim) {
      const swing = Math.sin(enemy.walkPhase);
      const bob = Math.abs(Math.cos(enemy.walkPhase));
      const flinch = enemy.hitFlashSec > 0 ? 1.09 : 1.0;
      const armSwingAmp =
        kind === "sprinter" ? 0.34 : kind === "roamer" ? 0.24 : kind === "spitter" ? 0.2 : 0.18;
      const legStrideAmp =
        kind === "sprinter" ? 0.72 : kind === "roamer" ? 0.54 : kind === "spitter" ? 0.5 : 0.44;
      const staggerW = enemy.staggerSec > 0 ? Math.min(1, enemy.staggerSec / 0.24) : 0;
      const stagPitch = enemy.staggerPitch * staggerW;
      const stagYaw = enemy.staggerYaw * staggerW;

      if (slot.bodyPivot) {
        slot.bodyPivot.rotation.set(
          crouchLean + bob * 0.05 + stagPitch,
          -(swing * 0.08 + idSkew * 0.45 + stagYaw * 0.65),
          -(swing * 0.09 + idSkew * 0.5 - stagYaw * 0.45),
        );
        slot.bodyPivot.scaling.set(flinch, flinch, flinch);
      }
      if (slot.head) {
        slot.head.rotation.set(
          -crouchLean * 0.56 + Math.sin(t * 4.8 + enemy.id) * 0.06 + stagPitch * 1.15,
          -(Math.sin(t * 2.5 + enemy.id * 1.7) * 0.14 + idSkew * 0.55 + stagYaw * 0.85),
          -(Math.cos(t * 3.1 + enemy.id * 1.3) * 0.09 + idSkew * 0.85 - stagYaw * 0.35),
        );
      }
      if (slot.armLeft) {
        slot.armLeft.rotation.set(
          armReach + handedness * 0.14 + idSkew + swing * armSwingAmp + stagPitch * 0.45,
          -(armSplayYaw + idSkew * 0.25),
          -(armSplayRoll + Math.abs(idSkew) * 0.2),
        );
      }
      if (slot.armRight) {
        slot.armRight.rotation.set(
          armReach - handedness * 0.14 - idSkew * 0.7 - swing * armSwingAmp + stagPitch * 0.45,
          armSplayYaw - idSkew * 0.25,
          armSplayRoll + Math.abs(idSkew) * 0.2,
        );
      }
      if (slot.legLeft) {
        slot.legLeft.rotation.set(swing * legStrideAmp, 0, 0);
      }
      if (slot.legRight) {
        slot.legRight.rotation.set(-swing * legStrideAmp, 0, 0);
      }

      if (slot.nukerSac) {
        const sacPulse = 0.92 + Math.sin(t * 11 + enemy.id) * 0.18;
        slot.nukerSac.scaling.set(sacPulse, sacPulse, sacPulse);
      }
      if (slot.spitterSac) {
        const spitPulse = 0.94 + Math.sin(t * 8.5 + enemy.id) * 0.14;
        slot.spitterSac.scaling.set(spitPulse, spitPulse, spitPulse);
      }
    }

    const burning = enemy.burnSec > 0;
    if (slot.burnEnabled !== burning) {
      slot.burnEnabled = burning;
      slot.burnHalo.setEnabled(burning);
    }
    if (burning) {
      const flickerW = 0.92 + Math.sin(t * 17 + enemy.id * 1.7) * 0.12;
      const flickerH = 0.96 + Math.cos(t * 21 + enemy.id * 2.3) * 0.16;
      slot.burnHalo.scaling.set(flickerW, flickerH, flickerW);
      slot.burnHalo.rotation.y = Math.sin(t * 9 + enemy.id) * 0.28;
    }
  }

  private acquireModelZombieSlot(
    enemy: EnemySimState,
    allowEvictCorpse: boolean,
  ): ModelZombieSlot | null {
    if (enemy.kind === "slob-boss") {
      return null;
    }
    const kind: RegularZombieKind = enemy.kind;
    const existing = this.enemyIdToModelSlot.get(enemy.id);
    if (existing && existing.kind === kind) {
      return existing.slot;
    }

    const pool = this.zombieModelPools[kind];
    for (let i = 0; i < pool.length; i += 1) {
      const slot = pool[i];
      if (slot && slot.assignedEnemyId === null) {
        slot.assignedEnemyId = enemy.id;
        slot.settledEnemyId = null;
        this.enemyIdToModelSlot.set(enemy.id, { kind, slot });
        return slot;
      }
    }

    if (allowEvictCorpse) {
      for (let i = 0; i < pool.length; i += 1) {
        const slot = pool[i];
        if (
          slot &&
          slot.assignedEnemyId !== null &&
          !this.seenEnemyIdsScratch.has(slot.assignedEnemyId)
        ) {
          const evictedId = slot.assignedEnemyId;
          this.enemyIdToModelSlot.delete(evictedId);
          this.corpseShadowCache.delete(evictedId);
          slot.assignedEnemyId = enemy.id;
          slot.settledEnemyId = null;
          this.enemyIdToModelSlot.set(enemy.id, { kind, slot });
          return slot;
        }
      }
    }

    return null;
  }

  private syncEnemiesAndBoss(sim: SludgeSquadSimulation, t: number): void {
    let zombieIdx = 0;
    let bossVisible = false;
    let bossSlamRingOn = false;
    let bossSlamDiscOn = false;
    let bossChargeDustOn = false;
    this.contactShadowCursor = 0;

    // Camera basis for distance & behind-camera zombie limb-animation culling
    const cam = this.scene.activeCamera;
    const hasCam = cam !== null;
    let camX = 0;
    let camZ = 0;
    let camFwdX = 0;
    let camFwdZ = 1;
    if (cam) {
      camX = cam.position.x;
      camZ = cam.position.z;
      cam.getDirectionToRef(FORWARD_AXIS, this.scratchCamForward);
      const fLen = Math.hypot(this.scratchCamForward.x, this.scratchCamForward.z);
      if (fLen > 1e-4) {
        camFwdX = this.scratchCamForward.x / fLen;
        camFwdZ = this.scratchCamForward.z / fLen;
      }
    }

    const useModels = this.zombiesUsingModels;
    if (useModels) {
      // Pass 0: Track alive IDs (seenEnemyIdsScratch) and all active/corpse regular IDs (seenEnemyKindScratch),
      // then release any pinned model slots whose enemy expired so enemy.id -> slot stays stable across death/settling!
      this.seenEnemyIdsScratch.clear();
      this.seenEnemyKindScratch.clear();
      for (let i = 0; i < sim.enemies.length; i += 1) {
        const enemy = sim.enemies[i];
        if (!enemy || enemy.kind === "slob-boss") {
          continue;
        }
        if (enemy.alive) {
          this.seenEnemyIdsScratch.add(enemy.id);
          this.seenEnemyKindScratch.set(enemy.id, enemy.kind);
        } else if (enemy.ragdollSec > 0) {
          this.seenEnemyKindScratch.set(enemy.id, enemy.kind);
        }
      }

      for (const [enemyId, entry] of this.enemyIdToModelSlot) {
        if (this.seenEnemyKindScratch.get(enemyId) !== entry.kind) {
          const slot = entry.slot;
          slot.assignedEnemyId = null;
          slot.settledEnemyId = null;
          if (slot.active) {
            slot.active = false;
            slot.root.setEnabled(false);
          }
          this.enemyIdToModelSlot.delete(enemyId);
          this.corpseShadowCache.delete(enemyId);
        }
      }
    }

    // Pass 1: Prioritize alive enemies & Slob Boss
    for (let i = 0; i < sim.enemies.length; i += 1) {
      const enemy = sim.enemies[i];
      if (!enemy || !enemy.alive) {
        continue;
      }

      if (enemy.kind === "slob-boss") {
        bossVisible = true;
        const bossGroundY = sampleTerrainHeight(enemy.x, enemy.z);
        this.bossRoot.position.set(enemy.x, enemy.y, enemy.z);
        this.bossRoot.rotation.y = enemy.yaw;
        this.placeContactShadow(enemy.x, enemy.z, 3.25, 0.036);

        // Slob Boss locomotion + telegraphed Ground Slam & Bull Rush animations
        let pivotY = Math.abs(Math.sin(enemy.walkPhase)) * 0.14;
        let pivotPitch = enemy.attackCooldownSec > 1.05 ? 0.24 : 0.06;
        let pivotRoll = Math.sin(enemy.walkPhase) * 0.07;
        const atkKind = enemy.bossAttackKind;

        if (atkKind === "slam-windup") {
          const windupP = Math.max(
            0,
            Math.min(1, 1 - enemy.bossAttackTimerSec / BOSS_SLAM_WINDUP_SEC),
          );
          pivotY = 0.22 * windupP;
          pivotPitch = -0.24 - 0.18 * windupP;
          pivotRoll = Math.sin(t * 38) * 0.045 * windupP;

          bossSlamRingOn = true;
          bossSlamDiscOn = true;
          const warnScale = Math.max(1.2, BOSS_SLAM_RADIUS * (0.45 + 0.55 * windupP));
          this.bossSlamRingMesh.position.set(enemy.x, bossGroundY + 0.12, enemy.z);
          this.bossSlamRingMesh.scaling.set(warnScale, 1.2, warnScale);
          if (this.bossSlamRingMesh.rotationQuaternion) {
            this.orientToTerrainNormal(
              enemy.x,
              enemy.z,
              t * 1.2,
              this.bossSlamRingMesh.rotationQuaternion,
            );
          }
          this.bossSlamRingMat.emissiveColor.copyFrom(this.bossSlamWarnColor);
          this.bossSlamRingMat.alpha = 0.45 + 0.4 * Math.abs(Math.sin(t * 14));

          this.bossSlamDiscMesh.position.set(enemy.x, bossGroundY + 0.075, enemy.z);
          this.bossSlamDiscMesh.scaling.set(BOSS_SLAM_RADIUS, 1, BOSS_SLAM_RADIUS);
          if (this.bossSlamDiscMesh.rotationQuaternion) {
            this.orientToTerrainNormal(
              enemy.x,
              enemy.z,
              0,
              this.bossSlamDiscMesh.rotationQuaternion,
            );
          }
          this.bossSlamDiscMat.alpha = 0.1 + 0.16 * windupP;
        } else if (atkKind === "slam-recover") {
          const remain = Math.max(0, Math.min(1, enemy.bossAttackTimerSec / BOSS_SLAM_RECOVER_SEC));
          const progress = 1 - remain;
          pivotY = -0.1 * remain;
          pivotPitch = 0.08 + 0.42 * remain;
          pivotRoll = 0;

          bossSlamRingOn = true;
          const shockScale = 1.8 + progress * (BOSS_SLAM_RADIUS + 2.2);
          this.bossSlamRingMesh.position.set(enemy.x, bossGroundY + 0.18, enemy.z);
          this.bossSlamRingMesh.scaling.set(shockScale, 1.8 + progress * 1.4, shockScale);
          if (this.bossSlamRingMesh.rotationQuaternion) {
            this.orientToTerrainNormal(
              enemy.x,
              enemy.z,
              0,
              this.bossSlamRingMesh.rotationQuaternion,
            );
          }
          this.bossSlamRingMat.emissiveColor.copyFrom(this.bossSlamImpactColor);
          this.bossSlamRingMat.alpha = Math.max(0.02, remain * remain * 0.92);
        } else if (atkKind === "charge-windup") {
          pivotY = -0.14;
          pivotPitch = 0.34;
          pivotRoll = Math.sin(t * 42) * 0.065;
        } else if (atkKind === "charge-rush") {
          pivotY = Math.abs(Math.sin(enemy.walkPhase)) * 0.24;
          pivotPitch = 0.48;
          pivotRoll = Math.sin(enemy.walkPhase) * 0.14;

          bossChargeDustOn = true;
          const dirX = enemy.bossChargeDirX;
          const dirZ = enemy.bossChargeDirZ;
          const rightX = dirZ;
          const rightZ = -dirX;
          for (let d = 0; d < this.bossChargeDustSlots.length; d += 1) {
            const dust = this.bossChargeDustSlots[d];
            if (!dust) continue;
            const phase = (t * 3.1 + d / this.bossChargeDustSlots.length) % 1;
            const side = (d & 1) === 0 ? -1 : 1;
            const back = 0.9 + phase * 3.8;
            const lat = side * (0.65 + phase * 1.15);
            const dx = enemy.x - dirX * back + rightX * lat;
            const dz = enemy.z - dirZ * back + rightZ * lat;
            const dy = sampleTerrainHeight(dx, dz) + 0.2 + phase * 1.1 - 0.55 * phase * phase;
            const s = (0.75 + phase * 1.65) * Math.max(0.1, Math.sin(phase * Math.PI));
            if (!dust.active) {
              dust.active = true;
              dust.mesh.setEnabled(true);
            }
            dust.mesh.position.set(dx, dy, dz);
            dust.mesh.scaling.set(s, s, s);
          }
        } else if (atkKind === "charge-stun") {
          pivotY = -0.22;
          pivotPitch = 0.36;
          pivotRoll = Math.sin(t * 4.6) * 0.15;
        }

        const flinchScale = enemy.hitFlashSec > 0 ? 1.04 : 1.0;
        this.bossBodyPivot.position.y = pivotY;
        this.bossBodyPivot.rotation.set(pivotPitch, 0, pivotRoll);
        this.bossBodyPivot.scaling.set(flinchScale, flinchScale, flinchScale);

        // Subtle inner crimson pustule shimmer (keeps Blender multi-berry ruby cluster geometry crisp)
        const stunned = atkKind === "charge-stun";
        const pustulePulse =
          0.88 + Math.sin(t * (stunned ? 13 : 7.5)) * 0.08 + (enemy.hitFlashSec > 0 ? 0.14 : 0);
        this.bossPustuleAuraMat.emissiveColor.copyFrom(
          enemy.hitFlashSec > 0 || stunned ? this.bossPustuleCritColor : this.bossPustuleBaseColor,
        );
        this.bossPustuleAuraMat.alpha = enemy.hitFlashSec > 0 ? 0.34 : stunned ? 0.24 : 0.14;
        for (let a = 0; a < this.bossPustuleAuras.length; a += 1) {
          const aura = this.bossPustuleAuras[a];
          if (aura) {
            aura.scaling.set(pustulePulse, pustulePulse, pustulePulse);
          }
        }
        continue;
      }

      if (useModels) {
        const slot = this.acquireModelZombieSlot(enemy, true);
        if (slot) {
          let skipLimbAnim = false;
          if (hasCam) {
            const dx = enemy.x - camX;
            const dz = enemy.z - camZ;
            const distSq = dx * dx + dz * dz;
            if (distSq > ZOMBIE_LIMB_CULL_DIST_SQ) {
              skipLimbAnim = true;
            } else if (distSq > 4) {
              const dot = dx * camFwdX + dz * camFwdZ;
              if (dot < -0.25 * Math.sqrt(distSq)) {
                skipLimbAnim = true;
              }
            }
          }
          this.syncModelZombieSlot(slot, enemy, t, skipLimbAnim);
          this.placeContactShadow(enemy.x, enemy.z, enemy.kind === "nuker" ? 1.28 : 1.06);
        }
      } else if (zombieIdx < this.zombieSlots.length) {
        const slot = this.zombieSlots[zombieIdx];
        zombieIdx += 1;
        if (slot) {
          this.syncRegularZombieSlot(slot, enemy, t);
          this.placeContactShadow(enemy.x, enemy.z, enemy.kind === "nuker" ? 1.28 : 1.06);
        }
      }
    }

    // Pass 2: Render ragdoll & settled 30s zombie corpses
    for (let i = 0; i < sim.enemies.length; i += 1) {
      const enemy = sim.enemies[i];
      if (!enemy || enemy.alive || enemy.ragdollSec <= 0 || enemy.kind === "slob-boss") {
        continue;
      }
      const duration = enemy.deathDurationSec > 0.05 ? enemy.deathDurationSec : 0.52;
      const isSettled =
        enemy.deathElapsedSec >= duration &&
        enemy.ragdollSec >= CORPSE_SINK_SEC &&
        enemy.vx === 0 &&
        enemy.vz === 0;

      if (useModels) {
        const slot = this.acquireModelZombieSlot(enemy, false);
        if (slot) {
          this.syncModelZombieSlot(slot, enemy, t, false);
          if (enemy.ragdollSec >= CORPSE_SINK_SEC) {
            this.placeContactShadow(enemy.x, enemy.z, 1.24, 0.03, isSettled ? enemy.id : undefined);
          }
        }
      } else if (zombieIdx < this.zombieSlots.length) {
        const slot = this.zombieSlots[zombieIdx];
        zombieIdx += 1;
        if (slot) {
          this.syncRegularZombieSlot(slot, enemy, t);
          if (enemy.ragdollSec >= CORPSE_SINK_SEC) {
            this.placeContactShadow(enemy.x, enemy.z, 1.24, 0.03, isSettled ? enemy.id : undefined);
          }
        }
      }
    }

    // Park unused fallback zombie pool slots & contact shadows hidden offscreen
    if (!useModels) {
      for (let i = zombieIdx; i < this.zombieSlots.length; i += 1) {
        const slot = this.zombieSlots[i];
        if (slot && slot.active) {
          slot.active = false;
          slot.root.setEnabled(false);
        }
      }
    }

    for (let i = this.contactShadowCursor; i < this.contactShadowSlots.length; i += 1) {
      const shadow = this.contactShadowSlots[i];
      if (shadow && shadow.active) {
        shadow.active = false;
        shadow.mesh.setEnabled(false);
      }
    }

    if (this.bossVisibleCached !== bossVisible) {
      this.bossVisibleCached = bossVisible;
      this.bossRoot.setEnabled(bossVisible);
    }
    if (this.bossSlamRingMesh.isEnabled() !== bossSlamRingOn) {
      this.bossSlamRingMesh.setEnabled(bossSlamRingOn);
    }
    if (this.bossSlamDiscMesh.isEnabled() !== bossSlamDiscOn) {
      this.bossSlamDiscMesh.setEnabled(bossSlamDiscOn);
    }
    if (bossChargeDustOn) {
      this.bossChargeDustActive = true;
    } else if (this.bossChargeDustActive) {
      this.bossChargeDustActive = false;
      for (let d = 0; d < this.bossChargeDustSlots.length; d += 1) {
        const dust = this.bossChargeDustSlots[d];
        if (dust && dust.active) {
          dust.active = false;
          dust.mesh.setEnabled(false);
        }
      }
    }
  }

  private syncDrone(sim: SludgeSquadSimulation, t: number): void {
    const d = sim.drone;
    if (this.droneVisibleCached !== d.active) {
      this.droneVisibleCached = d.active;
      this.droneRoot.setEnabled(d.active);
    }
    if (!d.active) {
      if (this.droneBeamMesh.isEnabled()) {
        this.droneBeamMesh.setEnabled(false);
      }
      return;
    }

    const hoverY = d.y + Math.sin(t * 4.8) * 0.16;
    this.droneRoot.position.set(d.x, hoverY, d.z);
    this.droneRoot.rotation.set(0.12 + Math.sin(t * 3.1) * 0.05, d.yaw, Math.cos(t * 2.7) * 0.1);

    const beamOn = d.beamFlashSec > 0;
    if (beamOn) {
      const ok = this.orientSegment(
        this.droneBeamMesh,
        d.x,
        hoverY - 0.1,
        d.z,
        d.beamTargetX,
        d.beamTargetY,
        d.beamTargetZ,
        0.09,
      );
      if (this.droneBeamMesh.isEnabled() !== ok) {
        this.droneBeamMesh.setEnabled(ok);
      }
    } else if (this.droneBeamMesh.isEnabled()) {
      this.droneBeamMesh.setEnabled(false);
    }
  }

  private syncBarricade(sim: SludgeSquadSimulation, t: number): void {
    const b = sim.barricade;
    if (this.barricadeVisibleCached !== b.active) {
      this.barricadeVisibleCached = b.active;
      this.barricadeRoot.setEnabled(b.active);
    }
    if (!b.active) {
      return;
    }
    this.barricadeRoot.position.set(b.x, sampleTerrainHeight(b.x, b.z), b.z);
    this.barricadeRoot.rotation.y = b.yaw;
    this.barricadeFieldMat.alpha = 0.24 + Math.abs(Math.sin(t * 16)) * 0.22;
  }

  private syncRangeTargets(sim: SludgeSquadSimulation, t: number): void {
    // Hub-only firing range targets: disable once when outside Hub and skip per-frame work
    if (sim.mode !== "hub") {
      if (this.rangeTargetsVisible !== false) {
        this.rangeTargetsVisible = false;
        for (let i = 0; i < this.rangeTargetRigs.length; i += 1) {
          const rig = this.rangeTargetRigs[i];
          if (rig && rig.active) {
            rig.active = false;
            rig.root.setEnabled(false);
          }
        }
      }
      return;
    }

    this.rangeTargetsVisible = true;
    const count = Math.min(sim.rangeTargets.length, this.rangeTargetRigs.length);
    for (let i = 0; i < count; i += 1) {
      const target = sim.rangeTargets[i];
      const rig = this.rangeTargetRigs[i];
      if (!target || !rig) continue;

      if (!rig.active) {
        rig.active = true;
        rig.root.setEnabled(true);
      }
      if (rig.cachedX !== target.x || rig.cachedZ !== target.z || rig.cachedYaw !== target.yaw) {
        rig.cachedX = target.x;
        rig.cachedZ = target.z;
        rig.cachedY = sampleTerrainHeight(target.x, target.z);
        rig.cachedYaw = target.yaw;
        rig.root.position.set(target.x, rig.cachedY, target.z);
        rig.root.rotation.y = target.yaw;
      }

      const hinge = rig.usingModel ? rig.modelPlate : rig.fallbackHinge;
      if (hinge) {
        // Negative X rotation knocks TargetPlate backward onto rear stop bumper away from shooter
        hinge.rotation.x = -target.tiltRad;
      }

      const sparkOn = target.hitFlashSec > 0;
      if (rig.lastSparkVisible !== sparkOn) {
        rig.lastSparkVisible = sparkOn;
        rig.sparkHalo.setEnabled(sparkOn);
      }
      if (sparkOn) {
        if (rig.lastHeadshot !== target.lastHitHeadshot) {
          rig.lastHeadshot = target.lastHitHeadshot;
          rig.sparkMat.emissiveColor.copyFrom(
            target.lastHitHeadshot ? this.rangeSparkHeadColor : this.rangeSparkHitColor,
          );
        }
        const env = Math.min(1, target.hitFlashSec / 0.18);
        const s =
          (target.lastHitHeadshot ? 1.15 : 0.85) * (0.65 + env * 0.65 + Math.sin(t * 48) * 0.12);
        rig.sparkHalo.position.set(0, target.lastHitHeadshot ? 1.72 : 1.18, 0.14);
        rig.sparkHalo.scaling.set(s, s, s * 0.45);
        rig.sparkMat.alpha = Math.max(0.08, env * 0.92);
      }
    }

    for (let i = count; i < this.rangeTargetRigs.length; i += 1) {
      const rig = this.rangeTargetRigs[i];
      if (rig && rig.active) {
        rig.active = false;
        rig.root.setEnabled(false);
      }
    }
  }

  private syncFortifications(sim: SludgeSquadSimulation, t: number): void {
    const inHub = sim.mode === "hub";
    const count = Math.min(sim.fortifications.length, this.fortificationRigs.length);

    // Pulse the 2 shared instanced holo materials once per frame instead of per slot
    if (!inHub) {
      if (this.fortHoloReadyMat) {
        this.fortHoloReadyMat.alpha = 0.16 + Math.abs(Math.sin(t * 3.4)) * 0.09;
      }
      if (this.fortHoloLockedMat) {
        this.fortHoloLockedMat.alpha = 0.16 + Math.abs(Math.sin(t * 3.4 + 1.1)) * 0.06;
      }
    }

    for (let i = 0; i < count; i += 1) {
      const slot = sim.fortifications[i];
      const rig = this.fortificationRigs[i];
      if (!slot || !rig) continue;

      const showRoot = !inHub;
      if (rig.rootEnabled !== showRoot) {
        rig.rootEnabled = showRoot;
        rig.root.setEnabled(showRoot);
      }
      if (!showRoot) {
        continue;
      }

      if (rig.cachedX !== slot.x || rig.cachedZ !== slot.z || rig.cachedYaw !== slot.yaw) {
        rig.cachedX = slot.x;
        rig.cachedZ = slot.z;
        rig.cachedY = sampleTerrainHeight(slot.x, slot.z);
        rig.cachedYaw = slot.yaw;
        rig.root.position.set(slot.x, rig.cachedY, slot.z);
        rig.root.rotation.y = slot.yaw;
      }

      const showHolo = !slot.built;
      const showBuilt = slot.built;
      if (rig.holoEnabled !== showHolo) {
        rig.holoEnabled = showHolo;
        rig.holoRoot.setEnabled(showHolo);
      }
      if (rig.builtEnabled !== showBuilt) {
        rig.builtEnabled = showBuilt;
        rig.builtRoot.setEnabled(showBuilt);
      }

      if (showHolo) {
        const affordable = sim.spareParts >= slot.cost;
        if (rig.lastAffordable !== affordable) {
          rig.lastAffordable = affordable;
          rig.holoReadyMesh.setEnabled(affordable);
          rig.holoLockedMesh.setEnabled(!affordable);
        }
        rig.holoRoot.rotation.y = t * 0.35 + i;
      } else if (showBuilt) {
        if (rig.kind === "shock-coil" && rig.shockRing && rig.shockRingMat) {
          const flashBoost = slot.flashSec > 0 ? Math.min(1, slot.flashSec / 0.22) : 0;
          const ringScale = 0.92 + Math.sin(t * 7.2 + i) * 0.14 + flashBoost * 0.95;
          rig.shockRing.scaling.set(ringScale, 1 + flashBoost * 0.6, ringScale);
          rig.shockRing.rotation.y = t * 2.8;
          rig.shockRingMat.alpha = 0.46 + Math.abs(Math.sin(t * 9 + i)) * 0.28 + flashBoost * 0.26;
          for (let a = 0; a < rig.shockArcs.length; a += 1) {
            const arc = rig.shockArcs[a];
            if (!arc) continue;
            const arcS = 0.75 + Math.abs(Math.sin(t * 18 + a * 2.1 + i)) * 0.45 + flashBoost * 0.6;
            arc.scaling.set(1, arcS, 1);
          }
        } else if (rig.kind === "auto-turret" && rig.turretHead) {
          const localYaw =
            slot.turretYaw !== 0 ? slot.turretYaw - slot.yaw : Math.sin(t * 1.4 + i) * 0.75;
          rig.turretHead.rotation.y = localYaw;
          if (rig.turretFlashRig) {
            const flashOn = slot.flashSec > 0;
            if (slot.flashSec > rig.lastFlashSec + 0.01) {
              rig.turretBarrelSide = -rig.turretBarrelSide;
              rig.turretFlashRoll = (rig.turretFlashRoll + GOLDEN_ANGLE_RAD) % (Math.PI * 2);
            }
            rig.lastFlashSec = slot.flashSec;
            if (rig.lastTurretFlash !== flashOn) {
              rig.lastTurretFlash = flashOn;
              rig.turretFlashRig.setEnabled(flashOn);
            }
            if (flashOn) {
              rig.turretFlashRig.root.position.set(rig.turretBarrelSide * 0.1, -0.02, 1.22);
              const s = 0.85 + Math.abs(Math.sin(t * 64 + rig.turretFlashRoll)) * 0.3;
              const lenScale = 1.05 + Math.abs(Math.cos(t * 52 + rig.turretFlashRoll)) * 0.3;
              rig.turretFlashRig.updatePulse(s, rig.turretFlashRoll, lenScale, 1.15, 0.85);
            }
          }
        }
      }
    }

    for (let i = count; i < this.fortificationRigs.length; i += 1) {
      const rig = this.fortificationRigs[i];
      if (rig && rig.rootEnabled) {
        rig.rootEnabled = false;
        rig.root.setEnabled(false);
      }
    }
  }

  private syncProjectiles(sim: SludgeSquadSimulation, dtSec: number, t: number): void {
    this.seenProjIdsScratch.clear();
    for (let i = 0; i < sim.projectiles.length; i += 1) {
      const p = sim.projectiles[i];
      if (p) {
        this.seenProjIdsScratch.add(p.id);
      }
    }

    this.syncGrenadeProjectiles(sim, dtSec, t);
    this.syncAcidSpitProjectiles(sim, dtSec, t);
    this.syncFireballProjectiles(sim, dtSec, t);
  }

  private syncGrenadeProjectiles(sim: SludgeSquadSimulation, dtSec: number, t: number): void {
    // Release slots whose grenade detonated/despawned
    for (let i = 0; i < this.grenadeSlots.length; i += 1) {
      const slot = this.grenadeSlots[i];
      if (!slot) continue;
      if (slot.active && !this.seenProjIdsScratch.has(slot.assignedProjId)) {
        slot.active = false;
        slot.assignedProjId = -1;
        slot.root.setEnabled(false);
        slot.groundRingMesh.setEnabled(false);
      }
    }

    // Update active grenades (pin by proj.id so tumble spin, danger ring & luminous arc persist cleanly)
    for (let i = 0; i < sim.projectiles.length; i += 1) {
      const proj = sim.projectiles[i];
      if (!proj || proj.kind !== "grenade") continue;

      let slot: GrenadeProjectileSlot | undefined;
      for (let s = 0; s < this.grenadeSlots.length; s += 1) {
        const cand = this.grenadeSlots[s];
        if (cand && cand.active && cand.assignedProjId === proj.id) {
          slot = cand;
          break;
        }
      }
      if (!slot) {
        for (let s = 0; s < this.grenadeSlots.length; s += 1) {
          const cand = this.grenadeSlots[s];
          if (cand && !cand.active) {
            slot = cand;
            slot.active = true;
            slot.assignedProjId = proj.id;
            slot.rotX = (proj.id * 1.37) % (Math.PI * 2);
            slot.rotZ = (proj.id * 0.91) % (Math.PI * 2);
            slot.trailEmitAccum = GRENADE_TRAIL_EMIT_INTERVAL_SEC; // emit an immediate trail pip on launch frame
            slot.root.setEnabled(true);
            break;
          }
        }
      }
      if (!slot) continue;

      slot.root.position.set(proj.x, proj.y, proj.z);
      const speed = Math.hypot(proj.vx, proj.vy, proj.vz);
      const spinScale = speed > 1.2 ? 1.0 : 0.25;
      slot.rotX += dtSec * 11.0 * spinScale;
      slot.rotZ += dtSec * 7.0 * spinScale;
      const yaw = Math.hypot(proj.vx, proj.vz) > 0.1 ? Math.atan2(proj.vx, proj.vz) : 0;
      slot.spinPivot.rotation.set(slot.rotX, yaw, slot.rotZ);

      // Crisp blinking crimson fuse LED & soft halo accelerating near detonation
      const urgency = Math.max(0, Math.min(1, 1 - proj.ttlSec / 1.7));
      const blinkFreq = 5.5 + urgency * 14.5;
      const pulse = 0.5 + 0.5 * Math.sin(t * blinkFreq * Math.PI * 2 + proj.id);
      const sharpBlink = pulse * pulse;
      Color3.LerpToRef(
        GRENADE_BEACON_DIM_COLOR,
        GRENADE_BEACON_HOT_COLOR,
        sharpBlink * 0.72,
        slot.beaconMat.emissiveColor,
      );
      slot.beaconMat.alpha = 0.72 + sharpBlink * 0.26;
      const beaconScale = 0.82 + sharpBlink * 0.34 + urgency * 0.14;
      slot.beaconMesh.scaling.set(beaconScale, beaconScale, beaconScale);

      // Terrain-aligned pulsing crimson ground danger ring beneath flying & landed grenades
      const groundY = sampleTerrainHeight(proj.x, proj.z);
      const heightAboveGround = Math.max(0, proj.y - groundY);
      const altitudeFactor = Math.max(0.42, 1 - Math.min(1, heightAboveGround / 5.5) * 0.58);
      const ringRadius = 1.2 + urgency * 0.72 + sharpBlink * 0.38;
      slot.groundRingMat.alpha = (0.25 + sharpBlink * 0.32 + urgency * 0.15) * altitudeFactor;
      slot.groundRingMesh.position.set(proj.x, groundY + 0.09, proj.z);
      slot.groundRingMesh.scaling.set(ringRadius, 1, ringRadius);
      if (slot.groundRingMesh.rotationQuaternion) {
        this.orientToTerrainNormal(
          proj.x,
          proj.z,
          t * 0.8 + proj.id * 1.13,
          slot.groundRingMesh.rotationQuaternion,
        );
      }
      if (!slot.groundRingMesh.isEnabled()) {
        slot.groundRingMesh.setEnabled(true);
      }

      // Spawn 12 crisp additive ember/smoke arc pips along parabolic flight trajectory
      slot.trailEmitAccum += dtSec;
      if (
        slot.trailEmitAccum >= GRENADE_TRAIL_EMIT_INTERVAL_SEC &&
        (speed > 0.8 || !slot.trailHasActive)
      ) {
        slot.trailEmitAccum = 0;
        const wIdx = slot.trailCursor;
        slot.trailCursor = (wIdx + 1) % GRENADE_TRAIL_WISPS;
        slot.trailX[wIdx] = proj.x;
        slot.trailY[wIdx] = proj.y;
        slot.trailZ[wIdx] = proj.z;
        slot.trailAge[wIdx] = 0;
        slot.trailHasActive = true;
      }
    }

    // Advance & fade grenade luminous arc pips in world space (0.20 -> 0.05)
    for (let i = 0; i < this.grenadeSlots.length; i += 1) {
      const slot = this.grenadeSlots[i];
      if (!slot || !slot.trailHasActive) continue;
      let anyLive = false;
      for (let w = 0; w < GRENADE_TRAIL_WISPS; w += 1) {
        const age = (slot.trailAge[w] ?? GRENADE_TRAIL_LIFE_SEC + 1) + dtSec;
        slot.trailAge[w] = age;
        const wisp = slot.trailMeshes[w];
        if (!wisp) continue;
        if (age < GRENADE_TRAIL_LIFE_SEC) {
          anyLive = true;
          const u = age / GRENADE_TRAIL_LIFE_SEC;
          const x = slot.trailX[w] ?? 0;
          const y = (slot.trailY[w] ?? 0) + age * 0.25;
          const z = slot.trailZ[w] ?? 0;
          const size = 0.2 * (1 - u * 0.75);
          if (!wisp.isEnabled()) {
            wisp.setEnabled(true);
          }
          wisp.position.set(x, y, z);
          wisp.scaling.set(size, size, size);
        } else if (wisp.isEnabled()) {
          wisp.setEnabled(false);
        }
      }
      slot.trailHasActive = anyLive;
    }
  }

  private syncAcidSpitProjectiles(sim: SludgeSquadSimulation, dtSec: number, t: number): void {
    for (let i = 0; i < this.acidSpitSlots.length; i += 1) {
      const slot = this.acidSpitSlots[i];
      if (!slot) continue;
      if (slot.active && !this.seenProjIdsScratch.has(slot.assignedProjId)) {
        slot.active = false;
        slot.assignedProjId = -1;
        slot.root.setEnabled(false);
      }
    }

    for (let i = 0; i < sim.projectiles.length; i += 1) {
      const proj = sim.projectiles[i];
      if (!proj || proj.kind !== "acid-spit") continue;

      let slot: AcidSpitProjectileSlot | undefined;
      for (let s = 0; s < this.acidSpitSlots.length; s += 1) {
        const cand = this.acidSpitSlots[s];
        if (cand && cand.active && cand.assignedProjId === proj.id) {
          slot = cand;
          break;
        }
      }
      if (!slot) {
        for (let s = 0; s < this.acidSpitSlots.length; s += 1) {
          const cand = this.acidSpitSlots[s];
          if (cand && !cand.active) {
            slot = cand;
            slot.active = true;
            slot.assignedProjId = proj.id;
            slot.trailEmitAccum = 0.03;
            slot.root.setEnabled(true);
            break;
          }
        }
      }
      if (!slot) continue;

      slot.root.position.set(proj.x, proj.y, proj.z);
      if (slot.root.rotationQuaternion) {
        this.orientToVelocity(proj.vx, proj.vy, proj.vz, slot.root.rotationQuaternion);
      }

      // Elongated organic undulating toxic-lime acid teardrop core
      const wobbleX = 1 + 0.16 * Math.sin(t * 25 + proj.id * 1.7);
      const wobbleY = 1 + 0.16 * Math.cos(t * 22 + proj.id * 2.3);
      const wobbleZ = 1 + 0.08 * Math.sin(t * 18 + proj.id * 0.9);
      slot.coreMesh.scaling.set(0.28 * wobbleX, 0.28 * wobbleY, 0.92 * wobbleZ);

      // 3 staggered trailing satellite acid droplets orbiting/tumbling along -Z velocity tail
      for (let d = 0; d < slot.satellites.length; d += 1) {
        const sat = slot.satellites[d];
        if (!sat) continue;
        const tailDist = 0.46 + d * 0.42;
        const phase = t * (14 + d * 3) + proj.id * 1.9 + d * 2.1;
        const orbitR = 0.1 + d * 0.048;
        sat.position.set(Math.cos(phase) * orbitR, Math.sin(phase) * orbitR - d * 0.04, -tailDist);
        const ds = (0.13 - d * 0.026) * 1.55;
        sat.scaling.set(ds, ds, ds * 1.9);
      }

      // Vivid emerald mist aura pulsing gently around the bile wad
      const mistS = 1.04 + 0.18 * Math.sin(t * 16 + proj.id);
      slot.mistHalo.scaling.set(mistS, mistS, mistS);

      // Gravity-dripping lime acid trail flecks falling away in wake
      slot.trailEmitAccum += dtSec;
      if (slot.trailEmitAccum >= 0.026) {
        slot.trailEmitAccum = 0;
        const fIdx = slot.trailCursor;
        slot.trailCursor = (fIdx + 1) % ACID_TRAIL_FLECKS;
        const jitterSeed = proj.id * 37 + fIdx * 71;
        const jAng = (jitterSeed * 2.399963) % (Math.PI * 2);
        slot.trailX[fIdx] = proj.x + Math.cos(jAng) * 0.12;
        slot.trailY[fIdx] = proj.y - 0.05;
        slot.trailZ[fIdx] = proj.z + Math.sin(jAng) * 0.12;
        slot.trailVx[fIdx] = Math.cos(jAng) * 0.95;
        slot.trailVz[fIdx] = Math.sin(jAng) * 0.95;
        slot.trailAge[fIdx] = 0;
        slot.trailHasActive = true;
      }
    }

    for (let i = 0; i < this.acidSpitSlots.length; i += 1) {
      const slot = this.acidSpitSlots[i];
      if (!slot || !slot.trailHasActive) continue;
      let anyLive = false;
      for (let f = 0; f < ACID_TRAIL_FLECKS; f += 1) {
        const age = (slot.trailAge[f] ?? ACID_TRAIL_LIFE_SEC + 1) + dtSec;
        slot.trailAge[f] = age;
        const fleck = slot.trailFlecks[f];
        if (!fleck) continue;
        if (age < ACID_TRAIL_LIFE_SEC) {
          anyLive = true;
          const u = age / ACID_TRAIL_LIFE_SEC;
          const fx = (slot.trailX[f] ?? 0) + (slot.trailVx[f] ?? 0) * age;
          const fz = (slot.trailZ[f] ?? 0) + (slot.trailVz[f] ?? 0) * age;
          const groundY = sampleTerrainHeight(fx, fz) + 0.03;
          const fy = Math.max(groundY, (slot.trailY[f] ?? 0) - 4.9 * age * age);
          const s = 0.12 * (1 - u * 0.72);
          if (!fleck.isEnabled()) {
            fleck.setEnabled(true);
          }
          fleck.position.set(fx, fy, fz);
          fleck.scaling.set(s, s * 1.4, s);
        } else if (fleck.isEnabled()) {
          fleck.setEnabled(false);
        }
      }
      slot.trailHasActive = anyLive;
    }
  }

  private syncFireballProjectiles(sim: SludgeSquadSimulation, dtSec: number, t: number): void {
    for (let i = 0; i < this.fireballSlots.length; i += 1) {
      const slot = this.fireballSlots[i];
      if (!slot) continue;
      if (slot.active && !this.seenProjIdsScratch.has(slot.assignedProjId)) {
        slot.active = false;
        slot.assignedProjId = -1;
        slot.root.setEnabled(false);
      }
    }

    for (let i = 0; i < sim.projectiles.length; i += 1) {
      const proj = sim.projectiles[i];
      if (!proj || proj.kind !== "fireball") continue;

      let slot: FireballProjectileSlot | undefined;
      for (let s = 0; s < this.fireballSlots.length; s += 1) {
        const cand = this.fireballSlots[s];
        if (cand && cand.active && cand.assignedProjId === proj.id) {
          slot = cand;
          break;
        }
      }
      if (!slot) {
        for (let s = 0; s < this.fireballSlots.length; s += 1) {
          const cand = this.fireballSlots[s];
          if (cand && !cand.active) {
            slot = cand;
            slot.active = true;
            slot.assignedProjId = proj.id;
            slot.trailEmitAccum = 0.03;
            slot.root.setEnabled(true);
            break;
          }
        }
      }
      if (!slot) continue;

      slot.root.position.set(proj.x, proj.y, proj.z);
      if (slot.root.rotationQuaternion) {
        this.orientToVelocity(proj.vx, proj.vy, proj.vz, slot.root.rotationQuaternion);
      }

      // Incandescent white-gold pulsing core
      const corePulse = 0.94 + 0.16 * Math.sin(t * 32 + proj.id);
      slot.coreMesh.scaling.set(corePulse, corePulse, corePulse * 1.22);

      // 2 counter-rotating jagged additive fire-shell billboards
      const innerScale = 0.96 + 0.12 * Math.sin(t * 24 + proj.id * 1.3);
      slot.shellInner.rotation.z = t * 7.5 + proj.id;
      slot.shellInner.scaling.set(innerScale, innerScale, innerScale);

      const outerScale = 1.24 + 0.14 * Math.cos(t * 19 + proj.id * 0.7);
      slot.shellOuter.rotation.z = -t * 5.2 - proj.id * 1.1;
      slot.shellOuter.scaling.set(outerScale, outerScale, outerScale);

      // Compact crackling kinetic gold-amber ring
      const ringS = 0.9 + 0.15 * Math.sin(t * 28 + proj.id);
      slot.kineticRing.rotation.set(t * 9.5 + proj.id, t * 6.5, t * 11.2);
      slot.kineticRing.scaling.set(ringS, ringS, ringS);

      // Fiery trailing flame/ember wake (4 fading fire wisps)
      slot.trailEmitAccum += dtSec;
      if (slot.trailEmitAccum >= 0.025) {
        slot.trailEmitAccum = 0;
        const wIdx = slot.trailCursor;
        slot.trailCursor = (wIdx + 1) % FIREBALL_TRAIL_WISPS;
        slot.trailX[wIdx] = proj.x;
        slot.trailY[wIdx] = proj.y;
        slot.trailZ[wIdx] = proj.z;
        slot.trailAge[wIdx] = 0;
        slot.trailHasActive = true;
      }
    }

    for (let i = 0; i < this.fireballSlots.length; i += 1) {
      const slot = this.fireballSlots[i];
      if (!slot || !slot.trailHasActive) continue;
      let anyLive = false;
      for (let w = 0; w < FIREBALL_TRAIL_WISPS; w += 1) {
        const age = (slot.trailAge[w] ?? FIREBALL_TRAIL_LIFE_SEC + 1) + dtSec;
        slot.trailAge[w] = age;
        const wisp = slot.trailWisps[w];
        if (!wisp) continue;
        if (age < FIREBALL_TRAIL_LIFE_SEC) {
          anyLive = true;
          const u = age / FIREBALL_TRAIL_LIFE_SEC;
          const x = slot.trailX[w] ?? 0;
          const y = (slot.trailY[w] ?? 0) + age * 0.95;
          const z = slot.trailZ[w] ?? 0;
          const size = (0.68 - u * 0.48) * (1 + u * 0.2);
          if (!wisp.isEnabled()) {
            wisp.setEnabled(true);
          }
          wisp.position.set(x, y, z);
          wisp.scaling.set(size, size, size);
        } else if (wisp.isEnabled()) {
          wisp.setEnabled(false);
        }
      }
      slot.trailHasActive = anyLive;
    }
  }

  private syncTracers(sim: SludgeSquadSimulation): void {
    const count = Math.min(sim.tracers.length, this.tracerSlots.length);
    for (let i = 0; i < count; i += 1) {
      const tr = sim.tracers[i];
      const slot = this.tracerSlots[i];
      if (!tr || !slot) continue;

      const ratio = tr.maxTtlSec > 0 ? Math.max(0, Math.min(1, tr.ttlSec / tr.maxTtlSec)) : 0;
      const thickness = 0.014 + ratio * 0.056;
      const ok = this.orientSegment(slot.mesh, tr.x0, tr.y0, tr.z0, tr.x1, tr.y1, tr.z1, thickness);
      if (slot.active !== ok) {
        slot.active = ok;
        slot.mesh.setEnabled(ok);
      }
      if (ok && slot.lastColorHex !== tr.colorHex) {
        slot.lastColorHex = tr.colorHex;
        slot.mesh.material = this.getOrCreateTracerMat(tr.colorHex);
      }
    }

    for (let i = count; i < this.tracerSlots.length; i += 1) {
      const slot = this.tracerSlots[i];
      if (slot && slot.active) {
        slot.active = false;
        slot.mesh.setEnabled(false);
      }
    }
  }

  private stampBlastScorch(expId: number, x: number, z: number, radius: number): void {
    if (this.stampedScorchExplosionIds.has(expId) || this.blastScorchSlots.length === 0) {
      return;
    }
    this.stampedScorchExplosionIds.add(expId);
    if (this.stampedScorchExplosionIds.size > 64) {
      const oldest = this.stampedScorchExplosionIds.values().next().value;
      if (oldest !== undefined) {
        this.stampedScorchExplosionIds.delete(oldest);
      }
    }

    const slot = this.blastScorchSlots[this.blastScorchCursor];
    this.blastScorchCursor = (this.blastScorchCursor + 1) % this.blastScorchSlots.length;
    if (!slot) {
      return;
    }

    const groundY = sampleTerrainHeight(x, z);
    const diameter = Math.max(1.8, radius * 0.55);
    slot.ageSec = 0;
    slot.baseDiameter = diameter;
    slot.groundAnchor.position.set(0, groundY, 0);
    slot.mesh.position.set(x, slot.baseY, z);
    slot.mesh.scaling.set(diameter, 1, diameter);
    if (slot.mesh.rotationQuaternion) {
      this.orientToTerrainNormal(x, z, expId * 1.73, slot.mesh.rotationQuaternion);
    }
    if (!slot.active) {
      slot.active = true;
      slot.mesh.setEnabled(true);
    }
  }

  private updateBlastScorches(dtSec: number): void {
    for (let i = 0; i < this.blastScorchSlots.length; i += 1) {
      const slot = this.blastScorchSlots[i];
      if (!slot || !slot.active) continue;
      slot.ageSec += dtSec;
      if (slot.ageSec >= BLAST_SCORCH_LIFETIME_SEC) {
        slot.active = false;
        slot.mesh.setEnabled(false);
        continue;
      }
      const remain = BLAST_SCORCH_LIFETIME_SEC - slot.ageSec;
      if (remain < BLAST_SCORCH_FADE_SEC) {
        const s = slot.baseDiameter * Math.max(0.05, remain / BLAST_SCORCH_FADE_SEC);
        slot.mesh.scaling.set(s, 1, s);
      }
    }
  }

  private syncExplosions(sim: SludgeSquadSimulation, dtSec: number): void {
    const cam = this.scene.activeCamera;
    const hasCam = cam !== null;
    const camX = cam ? cam.position.x : 0;
    const camY = cam ? cam.position.y : 0;
    const camZ = cam ? cam.position.z : 0;

    const count = Math.min(sim.explosions.length, this.explosionSlots.length);
    for (let i = 0; i < count; i += 1) {
      const exp = sim.explosions[i];
      const slot = this.explosionSlots[i];
      if (!exp || !slot) continue;

      if (!slot.active) {
        slot.active = true;
        slot.root.setEnabled(true);
      }
      if (slot.lastColorHex !== exp.colorHex) {
        slot.lastColorHex = exp.colorHex;
        setColor3FromHex(exp.colorHex, slot.baseFireColor);
        slot.isFiery =
          slot.baseFireColor.r >= slot.baseFireColor.g &&
          slot.baseFireColor.r >= slot.baseFireColor.b;
      }

      const maxTtl = exp.maxTtlSec > 0.01 ? exp.maxTtlSec : 1.55;
      const remain = Math.max(0, Math.min(1, exp.ttlSec / maxTtl));
      const progress = 1 - remain;
      const elapsedSec = Math.max(0, maxTtl - exp.ttlSec);
      const radius = Math.max(1.2, exp.radius);
      const groundY = sampleTerrainHeight(exp.x, exp.z);

      slot.root.position.set(exp.x, exp.y, exp.z);

      // Stage 5: Persistent charred blast crater decal stamped on mud for fiery detonations
      if (slot.isFiery && radius >= 3.0) {
        this.stampBlastScorch(exp.id, exp.x, exp.z, radius);
      }

      // Stage 1 (t = 0.00-0.18): Blinding white-yellow core flash + expanding ground shockwave ring
      const showCore = progress < 0.18;
      if (slot.coreVisible !== showCore) {
        slot.coreVisible = showCore;
        slot.coreMesh.setEnabled(showCore);
      }
      if (showCore) {
        const uCore = progress / 0.18;
        const snapGrow = 1 - (1 - uCore) * (1 - uCore);
        const coreY = exp.y + 0.15 * snapGrow * radius;
        const camDist = hasCam ? Math.hypot(camX - exp.x, camY - coreY, camZ - exp.z) : 10;
        const nearClamp =
          camDist < EXPLOSION_CAMERA_CLAMP_DIST
            ? Math.max(0.24, camDist / EXPLOSION_CAMERA_CLAMP_DIST)
            : 1;
        const coreScale = radius * (0.22 + snapGrow * 0.43) * nearClamp;
        slot.coreMesh.position.set(0, coreY - exp.y, 0);
        slot.coreMesh.scaling.set(coreScale, coreScale, coreScale);
        if (slot.isFiery) {
          slot.coreMat.emissiveColor.copyFrom(EXPLOSION_CORE_COLOR);
        } else {
          Color3.LerpToRef(
            EXPLOSION_CORE_COLOR,
            slot.baseFireColor,
            0.55,
            slot.coreMat.emissiveColor,
          );
        }
        slot.coreMat.alpha = Math.min(0.88, (1 - uCore) * (1 - uCore) * 0.92 * nearClamp);
      }

      const showRing = progress < 0.44;
      if (slot.ringVisible !== showRing) {
        slot.ringVisible = showRing;
        slot.ringMesh.setEnabled(showRing);
      }
      if (showRing) {
        const uRing = progress / 0.44;
        const ringEase = 1 - (1 - uRing) * (1 - uRing);
        const ringDiameter = radius * (0.2 + ringEase * 0.85) * 2;
        slot.ringMesh.position.set(0, groundY + 0.09 - exp.y, 0);
        slot.ringMesh.scaling.set(ringDiameter, 1, ringDiameter);
        if (slot.ringMesh.rotationQuaternion) {
          this.orientToTerrainNormal(exp.x, exp.z, exp.id * 1.13, slot.ringMesh.rotationQuaternion);
        }
        Color3.LerpToRef(
          slot.isFiery ? EXPLOSION_RING_COLOR : slot.baseFireColor,
          EXPLOSION_SMOKE_CHARCOAL_COLOR,
          uRing * 0.72,
          slot.ringMat.emissiveColor,
        );
        slot.ringMat.alpha = Math.max(0.01, (1 - uRing) * (1 - uRing) * 0.56);
      }

      // Stage 2 (t = 0.04-0.55): 6 towering billowing fireball plumes (white-gold -> roaring orange -> deep ember-red)
      const showFire = progress >= 0.02 && progress < 0.56;
      if (slot.fireVisible !== showFire) {
        slot.fireVisible = showFire;
        for (let p = 0; p < slot.firePuffs.length; p += 1) {
          slot.firePuffs[p]?.setEnabled(showFire);
        }
      }
      if (showFire) {
        const uFire = Math.max(0, Math.min(1, (progress - 0.02) / 0.54));
        const expandEase = 1 - (1 - uFire) * (1 - uFire);
        if (slot.isFiery) {
          if (uFire < 0.28) {
            Color3.LerpToRef(
              EXPLOSION_HOT_GOLD_COLOR,
              EXPLOSION_ROAR_ORANGE_COLOR,
              uFire / 0.28,
              slot.fireMat.emissiveColor,
            );
          } else {
            Color3.LerpToRef(
              EXPLOSION_ROAR_ORANGE_COLOR,
              EXPLOSION_EMBER_COLOR,
              (uFire - 0.28) / 0.72,
              slot.fireMat.emissiveColor,
            );
          }
        } else {
          Color3.LerpToRef(
            EXPLOSION_CORE_COLOR,
            slot.baseFireColor,
            Math.min(1, 0.35 + uFire * 0.65),
            slot.fireMat.emissiveColor,
          );
        }
        const fireEnv =
          uFire < 0.16 ? uFire / 0.16 : Math.pow(Math.max(0, (1 - uFire) / 0.84), 1.35);
        let minCamClamp = 1;
        for (let p = 0; p < slot.firePuffs.length; p += 1) {
          const puff = slot.firePuffs[p];
          if (!puff) continue;
          const seed = exp.id * 31 + p * 73;
          const ang = (seed * 2.3999632297) % (Math.PI * 2);
          const radialFrac = p === 0 ? 0.04 : 0.1 + (p % 3) * 0.075;
          const spreadR = radius * (0.04 + expandEase * radialFrac);
          const riseY =
            (p === 0 ? 0.12 : 0.08 + p * 0.065) * radius * (0.3 + expandEase * 0.95) +
            expandEase * (0.65 + p * 0.22);
          const lx = Math.cos(ang) * spreadR;
          const lz = Math.sin(ang) * spreadR;
          const wx = exp.x + lx;
          const wy = exp.y + riseY;
          const wz = exp.z + lz;
          const camDist = hasCam ? Math.hypot(camX - wx, camY - wy, camZ - wz) : 10;
          const nearClamp =
            camDist < EXPLOSION_CAMERA_CLAMP_DIST
              ? Math.max(0.28, camDist / EXPLOSION_CAMERA_CLAMP_DIST)
              : 1;
          if (nearClamp < minCamClamp) {
            minCamClamp = nearClamp;
          }
          const peakScale = radius * (0.58 + (p % 3) * 0.1);
          const puffSize = (radius * 0.22 + (peakScale - radius * 0.22) * expandEase) * nearClamp;
          puff.position.set(lx, riseY, lz);
          puff.scaling.set(puffSize, puffSize * (0.94 + (p % 2) * 0.14), puffSize);
          const roll = seed * 0.7 + elapsedSec * (p % 2 === 0 ? 1.15 : -0.95);
          this.orientBillboardWithRoll(puff, wx, wy, wz, camX, camY, camZ, hasCam, roll);
        }
        slot.fireMat.alpha = Math.min(0.86, Math.max(0.01, fireEnv * 0.84 * minCamClamp));
      }

      // Stage 3 (t = 0.14-1.00): 5 rising thick charcoal-black smoke plumes billowing 3-6m skyward
      const showSmoke = progress >= 0.14;
      if (slot.smokeVisible !== showSmoke) {
        slot.smokeVisible = showSmoke;
        for (let p = 0; p < slot.smokePuffs.length; p += 1) {
          slot.smokePuffs[p]?.setEnabled(showSmoke);
        }
      }
      if (showSmoke) {
        const uSmoke = Math.max(0, Math.min(1, (progress - 0.14) / 0.86));
        if (slot.isFiery) {
          Color3.LerpToRef(
            EXPLOSION_SMOKE_WARM_COLOR,
            EXPLOSION_SMOKE_CHARCOAL_COLOR,
            Math.min(1, uSmoke / 0.72),
            slot.smokeMat.emissiveColor,
          );
        } else {
          Color3.LerpToRef(
            slot.baseFireColor,
            EXPLOSION_SMOKE_CHARCOAL_COLOR,
            0.55 + uSmoke * 0.35,
            slot.smokeMat.emissiveColor,
          );
        }
        const smokeIn = Math.min(1, uSmoke / 0.14);
        const smokeOut = uSmoke <= 0.48 ? 1 : Math.pow(Math.max(0, (1 - uSmoke) / 0.52), 1.35);
        const baseAlpha = slot.isFiery ? 0.72 : 0.36;
        let minSmokeClamp = 1;
        for (let p = 0; p < slot.smokePuffs.length; p += 1) {
          const puff = slot.smokePuffs[p];
          if (!puff) continue;
          const seed = exp.id * 47 + (p + 3) * 89;
          const ang = (seed * 2.3999632297) % (Math.PI * 2);
          const spreadR = radius * (0.07 + uSmoke * (0.16 + (p % 3) * 0.055));
          const targetRise = 3.0 + (p % 3) * 1.45 + (p === 0 ? 0.9 : 0);
          const riseY = 0.35 + Math.pow(uSmoke, 0.85) * targetRise;
          const lx = Math.cos(ang) * spreadR;
          const lz = Math.sin(ang) * spreadR;
          const wx = exp.x + lx;
          const wy = exp.y + riseY;
          const wz = exp.z + lz;
          const camDist = hasCam ? Math.hypot(camX - wx, camY - wy, camZ - wz) : 10;
          const nearClamp =
            camDist < EXPLOSION_CAMERA_CLAMP_DIST
              ? Math.max(0.28, camDist / EXPLOSION_CAMERA_CLAMP_DIST)
              : 1;
          if (nearClamp < minSmokeClamp) {
            minSmokeClamp = nearClamp;
          }
          const puffSize = radius * (0.32 + uSmoke * 0.38) * (0.86 + (p % 3) * 0.11) * nearClamp;
          puff.position.set(lx, riseY, lz);
          puff.scaling.set(puffSize, puffSize * 1.04, puffSize);
          const roll = seed * 0.5 + elapsedSec * (p % 2 === 0 ? 0.65 : -0.55);
          this.orientBillboardWithRoll(puff, wx, wy, wz, camX, camY, camZ, hasCam, roll);
        }
        slot.smokeMat.alpha = Math.max(0.01, smokeIn * smokeOut * baseAlpha * minSmokeClamp);
      }

      // Stage 4 (t = 0.02-0.75): 12 ballistic flying fiery sparks / hot debris streaks with mud bounce
      const showSparks = progress >= 0.02 && progress < 0.76;
      if (slot.sparksVisible !== showSparks) {
        slot.sparksVisible = showSparks;
        for (let s = 0; s < slot.sparkStreaks.length; s += 1) {
          slot.sparkStreaks[s]?.setEnabled(showSparks);
        }
      }
      if (showSparks) {
        const uSpark = Math.max(0, Math.min(1, (progress - 0.02) / 0.74));
        const dtSpark = Math.max(0.004, elapsedSec - maxTtl * 0.02);
        const gravity = 15.0;
        const radiusScale = Math.min(1.35, Math.max(0.6, radius / 7.5));

        for (let s = 0; s < slot.sparkStreaks.length; s += 1) {
          const spark = slot.sparkStreaks[s];
          if (!spark) continue;
          const seed = exp.id * 59 + s * 97;
          const az = (seed * 2.3999632297) % (Math.PI * 2);
          const horizSpd = (4.8 + ((seed * 31) % 100) * 0.082) * radiusScale;
          const vy0 = (5.0 + ((seed * 53) % 100) * 0.08) * radiusScale;
          const vx = Math.cos(az) * horizSpd;
          const vz = Math.sin(az) * horizSpd;

          let px = vx * dtSpark;
          let pz = vz * dtSpark;
          const localFloor = groundY + 0.06 - exp.y;
          let py = vy0 * dtSpark - 0.5 * gravity * dtSpark * dtSpark;
          let cvy = vy0 - gravity * dtSpark;
          let cvx = vx;
          let cvz = vz;

          // Single crisp parabolic bounce off the dark mud
          if (py < localFloor) {
            const disc = vy0 * vy0 - 2 * gravity * localFloor;
            const tHit = disc > 0 ? (vy0 + Math.sqrt(disc)) / gravity : dtSpark;
            const dtBounce = Math.max(0, dtSpark - tHit);
            const bounceVy0 = Math.abs(vy0 - gravity * tHit) * 0.42;
            py = Math.max(
              localFloor,
              localFloor + bounceVy0 * dtBounce - 0.5 * gravity * dtBounce * dtBounce,
            );
            cvy = bounceVy0 - gravity * dtBounce;
            cvx = vx * 0.65;
            cvz = vz * 0.65;
            px = vx * tHit + cvx * dtBounce;
            pz = vz * tHit + cvz * dtBounce;
          }

          spark.position.set(px, py, pz);
          const curSpeed = Math.hypot(cvx, cvy, cvz);
          if (curSpeed > 1e-4 && spark.rotationQuaternion) {
            const invSpd = 1 / curSpeed;
            this.scratchVel.set(cvx * invSpd, cvy * invSpd, cvz * invSpd);
            if (this.scratchVel.y > 0.9999) {
              spark.rotationQuaternion.set(0, 0, 0, 1);
            } else if (this.scratchVel.y < -0.9999) {
              spark.rotationQuaternion.set(1, 0, 0, 0);
            } else {
              Quaternion.FromUnitVectorsToRef(UP_AXIS, this.scratchVel, spark.rotationQuaternion);
            }
          }
          const fade = Math.max(0.05, 1 - uSpark);
          const streakW = (0.095 + (s % 3) * 0.025) * fade;
          const streakLen = Math.min(1.15, Math.max(0.24, curSpeed * 0.068)) * (0.45 + 0.55 * fade);
          spark.scaling.set(streakW, streakLen, streakW);
        }
      }
    }

    for (let i = count; i < this.explosionSlots.length; i += 1) {
      const slot = this.explosionSlots[i];
      if (slot && slot.active) {
        slot.active = false;
        slot.root.setEnabled(false);
      }
    }

    this.updateBlastScorches(dtSec);
  }

  private syncBloodBurstDroplets(burst: BloodBurstVfxState, u: number, dtElapsed: number): void {
    const pool = this.bloodDropletPools[burst.kind];
    let cursor = this.bloodDropletCursors[burst.kind];
    if (cursor >= pool.length) {
      return;
    }

    // Build orthonormal basis around normalized spray direction (zero allocations!)
    const dirLen = Math.hypot(burst.dirX, burst.dirY, burst.dirZ);
    if (dirLen > 1e-4) {
      const inv = 1 / dirLen;
      this.scratchDir.set(burst.dirX * inv, burst.dirY * inv, burst.dirZ * inv);
    } else {
      this.scratchDir.set(0, 0.41, 0.912);
    }

    const refAxis = Math.abs(this.scratchDir.y) < 0.92 ? UP_AXIS : RIGHT_FALLBACK_AXIS;
    Vector3.CrossToRef(refAxis, this.scratchDir, this.scratchRight);
    this.scratchRight.normalize();
    Vector3.CrossToRef(this.scratchDir, this.scratchRight, this.scratchUp);
    this.scratchUp.normalize();

    const intensity = Math.max(0.25, Math.min(2, burst.intensity));
    const gravity = 13.5;

    for (let k = 0; k < DROPLETS_PER_BLOOD_BURST && cursor < pool.length; k += 1) {
      const dropSlot = pool[cursor];
      cursor += 1;
      if (!dropSlot) continue;

      const seed = burst.id * 17 + k * 53;
      const az = (seed * 2.3999632297) % (Math.PI * 2);
      const spread = 0.16 + ((seed * 31) % 100) * 0.0052;
      const speedJitter = 0.65 + ((seed * 73) % 100) * 0.0065;
      const speed = (3.2 + intensity * 2.25) * speedJitter;
      const cosAz = Math.cos(az) * spread;
      const sinAz = Math.sin(az) * spread;

      let vx = this.scratchDir.x + this.scratchRight.x * cosAz + this.scratchUp.x * sinAz;
      let vy = this.scratchDir.y + this.scratchRight.y * cosAz + this.scratchUp.y * sinAz;
      let vz = this.scratchDir.z + this.scratchRight.z * cosAz + this.scratchUp.z * sinAz;
      const vLen = Math.hypot(vx, vy, vz) || 1;
      const vScale = speed / vLen;
      vx *= vScale;
      vy = vy * vScale + 1.2 + (k % 3) * 0.48;
      vz *= vScale;

      const px = burst.x + vx * dtElapsed;
      const pz = burst.z + vz * dtElapsed;
      const groundY = sampleTerrainHeight(px, pz) + 0.04;
      const rawPy = burst.y + vy * dtElapsed - gravity * dtElapsed * dtElapsed;
      const py = rawPy < groundY ? groundY : rawPy;

      const cvy = rawPy <= groundY ? 0.05 : vy - 2 * gravity * dtElapsed;
      const curSpeed = Math.hypot(vx, cvy, vz);
      if (curSpeed > 1e-4) {
        const invSpd = 1 / curSpeed;
        this.scratchVel.set(vx * invSpd, cvy * invSpd, vz * invSpd);
        if (this.scratchVel.y > 0.9999) {
          this.scratchQuat.set(0, 0, 0, 1);
        } else if (this.scratchVel.y < -0.9999) {
          this.scratchQuat.set(1, 0, 0, 0);
        } else {
          Quaternion.FromUnitVectorsToRef(UP_AXIS, this.scratchVel, this.scratchQuat);
        }
        if (dropSlot.mesh.rotationQuaternion) {
          dropSlot.mesh.rotationQuaternion.copyFrom(this.scratchQuat);
        }
      }

      // Slender wet arterial streak (0.028m radius x velocity-stretched length 0.18-0.48m)
      const thicknessScale = (0.78 + intensity * 0.34) * (1 - u * 0.42);
      const stretchLen =
        rawPy <= groundY
          ? 0.085
          : Math.min(0.48, Math.max(0.18, curSpeed * 0.052 + intensity * 0.09)) * (1 - u * 0.28);

      if (!dropSlot.active) {
        dropSlot.active = true;
        dropSlot.mesh.setEnabled(true);
      }
      dropSlot.mesh.position.set(px, py, pz);
      dropSlot.mesh.scaling.set(thicknessScale, stretchLen, thicknessScale);
    }

    this.bloodDropletCursors[burst.kind] = cursor;

    // Dark crimson gib flecks on heavy / head-pop bursts (intensity >= 1.35)
    if (burst.kind === "crimson" && burst.intensity >= 1.35) {
      let gibCursor = this.bloodGibCursor;
      for (let g = 0; g < GIBS_PER_HEAVY_BURST && gibCursor < this.bloodGibSlots.length; g += 1) {
        const gibSlot = this.bloodGibSlots[gibCursor];
        gibCursor += 1;
        if (!gibSlot) continue;

        const gSeed = burst.id * 41 + g * 89;
        const az = (gSeed * 2.3999632297) % (Math.PI * 2);
        const spd = 2.6 + ((gSeed * 53) % 100) * 0.036;
        const gvx = Math.cos(az) * spd + this.scratchDir.x * 1.4;
        const gvy = 2.4 + ((gSeed * 19) % 100) * 0.028;
        const gvz = Math.sin(az) * spd + this.scratchDir.z * 1.4;

        const gx = burst.x + gvx * dtElapsed;
        const gz = burst.z + gvz * dtElapsed;
        const gGround = sampleTerrainHeight(gx, gz) + 0.03;
        const gy = Math.max(gGround, burst.y + gvy * dtElapsed - 11.5 * dtElapsed * dtElapsed);
        const gs = (0.7 + ((gSeed * 23) % 45) * 0.015) * (1 - u * 0.35);

        if (!gibSlot.active) {
          gibSlot.active = true;
          gibSlot.mesh.setEnabled(true);
        }
        gibSlot.mesh.position.set(gx, gy, gz);
        gibSlot.mesh.rotation.set(dtElapsed * 8 + g, dtElapsed * 6 + gSeed, dtElapsed * 5);
        gibSlot.mesh.scaling.set(gs, gs * 0.85, gs * 1.15);
      }
      this.bloodGibCursor = gibCursor;
    }
  }

  private syncBloodBursts(sim: SludgeSquadSimulation): void {
    this.bloodDropletCursors.crimson = 0;
    this.bloodDropletCursors.toxic = 0;
    this.bloodDropletCursors.molten = 0;
    this.bloodMistCursors.crimson = 0;
    this.bloodMistCursors.toxic = 0;
    this.bloodMistCursors.molten = 0;
    this.bloodGibCursor = 0;

    const total = sim.bloodBursts.length;
    const count = Math.min(total, MAX_POOLED_BLOOD_BURSTS);
    const startIdx = total - count;

    for (let i = 0; i < count; i += 1) {
      const burst = sim.bloodBursts[startIdx + i];
      if (!burst) continue;

      const maxTtl = burst.maxTtlSec > 0.01 ? burst.maxTtlSec : 0.45;
      const remain = Math.max(0, Math.min(1, burst.ttlSec / maxTtl));
      const u = 1 - remain;
      const dtElapsed = Math.max(0, maxTtl - burst.ttlSec);

      this.syncBloodBurstDroplets(burst, u, dtElapsed);

      const mistPool = this.bloodMistPools[burst.kind];
      const mistCursor = this.bloodMistCursors[burst.kind];
      if (mistCursor >= mistPool.length) {
        continue;
      }
      this.bloodMistCursors[burst.kind] = mistCursor + 1;
      const mistSlot = mistPool[mistCursor];
      if (!mistSlot) continue;

      if (!mistSlot.active) {
        mistSlot.active = true;
        mistSlot.mesh.setEnabled(true);
      }

      const intensity = Math.max(0.25, Math.min(2, burst.intensity));
      const travel = 0.2 + u * 0.82 * intensity;
      const mx = burst.x + burst.dirX * travel;
      const mz = burst.z + burst.dirZ * travel;
      const mistFloor = sampleTerrainHeight(mx, mz) + 0.14;
      const mistY = Math.max(mistFloor, burst.y + burst.dirY * travel - 0.28 * u * u);
      // Fade out smoothly via scale envelope so all mist clouds share 3 frozen instanced materials
      const fadeEnvelope =
        u < 0.45 ? 0.58 + (u / 0.45) * 1.1 : Math.max(0.05, (remain / 0.55) * 1.68);
      const mistScale = fadeEnvelope * (0.72 + intensity * 0.48);
      mistSlot.mesh.position.set(mx, mistY, mz);
      mistSlot.mesh.scaling.set(mistScale, mistScale * 0.92, mistScale);
    }

    for (const kind of BLOOD_KINDS) {
      const mistPool = this.bloodMistPools[kind];
      const mistUsed = this.bloodMistCursors[kind];
      for (let i = mistUsed; i < mistPool.length; i += 1) {
        const mistSlot = mistPool[i];
        if (mistSlot && mistSlot.active) {
          mistSlot.active = false;
          mistSlot.mesh.setEnabled(false);
        }
      }

      const pool = this.bloodDropletPools[kind];
      const used = this.bloodDropletCursors[kind];
      for (let i = used; i < pool.length; i += 1) {
        const dropSlot = pool[i];
        if (dropSlot && dropSlot.active) {
          dropSlot.active = false;
          dropSlot.mesh.setEnabled(false);
        }
      }
    }

    for (let i = this.bloodGibCursor; i < this.bloodGibSlots.length; i += 1) {
      const gibSlot = this.bloodGibSlots[i];
      if (gibSlot && gibSlot.active) {
        gibSlot.active = false;
        gibSlot.mesh.setEnabled(false);
      }
    }
  }

  private syncBloodDecals(sim: SludgeSquadSimulation): void {
    this.crimsonDecalCursors[0] = 0;
    this.crimsonDecalCursors[1] = 0;
    this.crimsonDecalCursors[2] = 0;
    this.crimsonDecalCursors[3] = 0;
    this.bloodDecalCursors.crimson = 0;
    this.bloodDecalCursors.toxic = 0;
    this.bloodDecalCursors.molten = 0;

    const total = sim.bloodDecals.length;
    const count = Math.min(total, MAX_POOLED_BLOOD_DECALS);
    const startIdx = total - count;

    for (let i = 0; i < count; i += 1) {
      const decal = sim.bloodDecals[startIdx + i];
      if (!decal) continue;

      let slot: BloodDecalSlot | undefined;
      if (decal.kind === "crimson") {
        // Stable 2x2 UV-atlas tile selection per decal ID with clean overflow across all 4 quadrants
        const prefTile = (decal.id - 1) & 3;
        for (let attempt = 0; attempt < CRIMSON_ATLAS_TILES; attempt += 1) {
          const tileIdx = (prefTile + attempt) & 3;
          const tilePool = this.crimsonDecalPools[tileIdx];
          const tileCur = this.crimsonDecalCursors[tileIdx] ?? 0;
          if (tilePool && tileCur < tilePool.length) {
            this.crimsonDecalCursors[tileIdx] = tileCur + 1;
            slot = tilePool[tileCur];
            break;
          }
        }
      } else {
        const pool = this.bloodDecalPools[decal.kind];
        const cursor = this.bloodDecalCursors[decal.kind];
        if (cursor < pool.length) {
          this.bloodDecalCursors[decal.kind] = cursor + 1;
          slot = pool[cursor];
        }
      }
      if (!slot) continue;

      if (!slot.active) {
        slot.active = true;
        slot.mesh.setEnabled(true);
      }

      // Fast 0.12s splash-in growth + smooth shrink-out over final 2.5s
      let lifeScale = 1;
      if (decal.ageSec < 0.12) {
        const g = Math.max(0, decal.ageSec / 0.12);
        lifeScale = 0.35 + 0.65 * (1 - (1 - g) * (1 - g));
      } else {
        const rem = decal.maxAgeSec - decal.ageSec;
        if (rem < BLOOD_DECAL_FADE_SEC) {
          lifeScale = Math.max(0.01, rem / BLOOD_DECAL_FADE_SEC);
        }
      }

      // Cache terrain height & normal orientation per decal ID (decals never move!)
      let placement = this.decalPlacementCache.get(decal.id);
      if (!placement) {
        const groundY = sampleTerrainHeight(decal.x, decal.z);
        this.orientToTerrainNormal(decal.x, decal.z, decal.yaw, this.scratchQuat);
        placement = {
          groundY,
          qx: this.scratchQuat.x,
          qy: this.scratchQuat.y,
          qz: this.scratchQuat.z,
          qw: this.scratchQuat.w,
        };
        this.decalPlacementCache.set(decal.id, placement);
      }

      if (slot.lastDecalId !== decal.id) {
        slot.lastDecalId = decal.id;
        slot.groundAnchor.position.set(0, placement.groundY, 0);
        slot.mesh.position.set(decal.x, slot.baseY, decal.z);
        if (slot.mesh.rotationQuaternion) {
          slot.mesh.rotationQuaternion.set(placement.qx, placement.qy, placement.qz, placement.qw);
        }
      }

      const diameter = decal.radius * 2 * lifeScale;
      if (Math.abs(diameter - slot.lastDiameter) > 1e-4) {
        slot.lastDiameter = diameter;
        slot.mesh.scaling.set(diameter, 1, diameter);
      }
    }

    // Prune stale decal placement cache entries when cache grows beyond 2x pool capacity
    if (this.decalPlacementCache.size > MAX_POOLED_BLOOD_DECALS * 2) {
      const oldestActiveId = sim.bloodDecals[startIdx]?.id ?? Number.POSITIVE_INFINITY;
      for (const key of this.decalPlacementCache.keys()) {
        if (key < oldestActiveId) {
          this.decalPlacementCache.delete(key);
        }
      }
    }

    for (let tileIdx = 0; tileIdx < CRIMSON_ATLAS_TILES; tileIdx += 1) {
      const tilePool = this.crimsonDecalPools[tileIdx];
      const used = this.crimsonDecalCursors[tileIdx] ?? 0;
      if (!tilePool) continue;
      for (let i = used; i < tilePool.length; i += 1) {
        const slot = tilePool[i];
        if (slot && slot.active) {
          slot.active = false;
          slot.lastDecalId = -1;
          slot.lastDiameter = -1;
          slot.mesh.setEnabled(false);
        }
      }
    }

    for (const kind of ["toxic", "molten"] as const) {
      const pool = this.bloodDecalPools[kind];
      const used = this.bloodDecalCursors[kind];
      for (let i = used; i < pool.length; i += 1) {
        const slot = pool[i];
        if (slot && slot.active) {
          slot.active = false;
          slot.lastDecalId = -1;
          slot.lastDiameter = -1;
          slot.mesh.setEnabled(false);
        }
      }
    }
  }

  private syncAcidPuddles(sim: SludgeSquadSimulation, t: number): void {
    const count = Math.min(sim.acidPuddles.length, this.acidPuddleSlots.length);
    for (let i = 0; i < count; i += 1) {
      const puddle = sim.acidPuddles[i];
      const slot = this.acidPuddleSlots[i];
      if (!puddle || !slot) continue;

      if (!slot.active) {
        slot.active = true;
        slot.mesh.setEnabled(true);
      }

      const elapsed = Math.max(0, puddle.maxTtlSec - puddle.ttlSec);
      const growScale = elapsed < 0.25 ? 0.3 + 0.7 * (elapsed / 0.25) : 1;
      const fadeScale = puddle.ttlSec < 1.5 ? Math.max(0.05, puddle.ttlSec / 1.5) : 1;
      const pulse = 1 + Math.sin(t * 5.2 + puddle.id) * 0.04;
      const radiusScale = puddle.radius * growScale * fadeScale * pulse;

      const groundY = sampleTerrainHeight(puddle.x, puddle.z);
      slot.mesh.position.set(puddle.x, groundY + 0.065 + (i % 4) * 0.0015, puddle.z);
      slot.mesh.scaling.set(radiusScale, 1, radiusScale);
      if (slot.mesh.rotationQuaternion) {
        this.orientToTerrainNormal(
          puddle.x,
          puddle.z,
          puddle.id * 1.13,
          slot.mesh.rotationQuaternion,
        );
      }

      const bubblePhase = (t * 1.45 + puddle.id * 0.37) % 1;
      const bubbleScale = 0.25 + bubblePhase * 0.95;
      slot.bubbleRing.scaling.set(bubbleScale, 1 - bubblePhase * 0.5, bubbleScale);
      slot.bubbleRing.position.set(
        Math.cos(puddle.id * 2.1) * 0.26,
        0.03 + bubblePhase * 0.05,
        Math.sin(puddle.id * 1.7) * 0.26,
      );
    }

    for (let i = count; i < this.acidPuddleSlots.length; i += 1) {
      const slot = this.acidPuddleSlots[i];
      if (slot && slot.active) {
        slot.active = false;
        slot.mesh.setEnabled(false);
      }
    }
  }

  dispose(): void {
    if (this.disposed) {
      return;
    }
    this.unregisterAllShadowCasters();
    this.shadowCasterRegistrar = null;
    this.disposed = true;

    this.turretFlashRig?.dispose();
    this.turretFlashRig = null;
    for (const fort of this.fortificationRigs) {
      fort.turretFlashRig?.dispose();
    }

    this.maverickInstance?.dispose();
    this.maverickInstance = null;
    this.maverickWheelSteerPivots.length = 0;
    this.maverickWheelSpinNodes.length = 0;
    for (const fb of this.maverickFallbacks) fb.dispose();
    this.maverickFallbacks.length = 0;
    for (const node of this.maverickFallbackNodes) node.dispose();
    this.maverickFallbackNodes.length = 0;
    this.maverickFallbackWheelSteerPivots.length = 0;
    this.maverickFallbackWheelSpinNodes.length = 0;
    this.disposeFallbackMaterials(this.maverickFallbackMaterials);

    this.bossInstance?.dispose();
    this.bossInstance = null;
    for (const fb of this.bossFallbacks) fb.dispose();
    this.bossFallbacks.length = 0;
    this.disposeFallbackMaterials(this.bossFallbackMaterials);

    this.droneInstance?.dispose();
    this.droneInstance = null;
    for (const fb of this.droneFallbacks) fb.dispose();
    this.droneFallbacks.length = 0;
    this.disposeFallbackMaterials(this.droneFallbackMaterials);

    for (const rig of this.rangeTargetRigs) {
      rig.instance?.dispose();
      rig.instance = null;
      rig.modelPlate = null;
      for (const fb of rig.fallbacks) fb.dispose();
      rig.fallbacks.length = 0;
      rig.fallbackHinge?.dispose();
      rig.fallbackHinge = null;
    }
    this.rangeTargetRigs.length = 0;
    this.disposeFallbackMaterials(this.rangeTargetFallbackMaterials);

    for (const slot of this.grenadeSlots) {
      slot.modelInstance?.dispose();
      slot.modelInstance = null;
      slot.fallbackMesh?.dispose();
      slot.fallbackMesh = null;
    }
    this.grenadeFallbackProto?.dispose();
    this.grenadeFallbackProto = null;
    this.disposeFallbackMaterials(this.grenadeFallbackMaterials);

    for (const kind of REGULAR_ZOMBIE_KINDS) {
      const pool = this.zombieModelPools[kind];
      for (const slot of pool) {
        slot.burnHalo.dispose();
        slot.instance.dispose();
      }
      pool.length = 0;
    }
    this.disposeZombieFallbacks();

    this.contactShadowTex?.dispose();
    this.contactShadowTex = null;

    this.headlightBeamTex?.dispose();
    this.headlightBeamTex = null;
    this.explosionCoreTex?.dispose();
    this.explosionCoreTex = null;
    this.explosionRingTex?.dispose();
    this.explosionRingTex = null;

    this.goreTextures?.dispose();
    this.goreTextures = null;

    for (const mesh of this.ownedMeshes) {
      mesh.dispose();
    }
    this.ownedMeshes.length = 0;

    for (const node of this.ownedNodes) {
      node.dispose();
    }
    this.ownedNodes.length = 0;

    for (const mat of this.ownedMaterials) {
      mat.dispose();
    }
    this.ownedMaterials.length = 0;

    this.zombieSlots.length = 0;
    this.maverickGoreDecals.length = 0;
    this.mudClodSlots.length = 0;
    this.bossChargeDustSlots.length = 0;
    this.contactShadowSlots.length = 0;
    this.acidPuddleSlots.length = 0;
    this.fortificationRigs.length = 0;
    this.grenadeSlots.length = 0;
    this.acidSpitSlots.length = 0;
    this.fireballSlots.length = 0;
    this.seenProjIdsScratch.clear();
    this.tracerSlots.length = 0;
    this.tracerMatsByColor.clear();
    this.explosionSlots.length = 0;
    this.blastScorchSlots.length = 0;
    this.stampedScorchExplosionIds.clear();
    for (const kind of BLOOD_KINDS) {
      this.bloodDropletPools[kind].length = 0;
      this.bloodMistPools[kind].length = 0;
      this.bloodDecalPools[kind].length = 0;
    }
    for (let tileIdx = 0; tileIdx < this.crimsonDecalPools.length; tileIdx += 1) {
      const tilePool = this.crimsonDecalPools[tileIdx];
      if (tilePool) {
        tilePool.length = 0;
      }
    }
    this.bloodGibSlots.length = 0;
    this.enemyIdToModelSlot.clear();
    this.seenEnemyIdsScratch.clear();
    this.seenEnemyKindScratch.clear();
    this.corpseShadowCache.clear();
    this.decalPlacementCache.clear();
    this.fortHoloReadyMat = null;
    this.fortHoloLockedMat = null;
    if (this.warmupBeforeRenderObs) {
      this.scene.onBeforeRenderObservable.remove(this.warmupBeforeRenderObs);
      this.warmupBeforeRenderObs = null;
    }
    this.shaderWarmupActive = false;
    this.warmupAlwaysActiveMeshes.length = 0;
    this.warmupVmNodeStates.length = 0;
    this.rangeTargetsVisible = null;
  }
}
