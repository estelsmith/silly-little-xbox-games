import type { AnimationGroup } from "@babylonjs/core/Animations/animationGroup";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { DynamicTexture } from "@babylonjs/core/Materials/Textures/dynamicTexture";
import { Texture } from "@babylonjs/core/Materials/Textures/texture";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import type { AbstractMesh } from "@babylonjs/core/Meshes/abstractMesh";
import { CreateBox } from "@babylonjs/core/Meshes/Builders/boxBuilder";
import { CreateCylinder } from "@babylonjs/core/Meshes/Builders/cylinderBuilder";
import { CreateDisc } from "@babylonjs/core/Meshes/Builders/discBuilder";
import { CreatePlane } from "@babylonjs/core/Meshes/Builders/planeBuilder";
import { CreateSphere } from "@babylonjs/core/Meshes/Builders/sphereBuilder";
import { CreateTorus } from "@babylonjs/core/Meshes/Builders/torusBuilder";
import { InstancedMesh } from "@babylonjs/core/Meshes/instancedMesh";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import type { Scene } from "@babylonjs/core/scene";
import type { ModelInstance } from "../../shared/modelAssets.ts";
import { PALETTE } from "./constants.ts";
import type { HellbreakerModelCatalog } from "./modelCatalog.ts";
import type {
  EnemyKind,
  EnemyState,
  HazardZoneState,
  HellbreakerModelId,
  PickupKind,
  PickupState,
  ProjectileKind,
  ProjectileState,
  SimSnapshot,
  ThrownShieldState,
  Vec3,
} from "./types.ts";

const MAX_SIMULTANEOUS_LIGHTS = 4;
const MAX_ENEMY_POOL = 24;
const MAX_PROJECTILE_POOL = 48;
const MAX_PICKUP_POOL = 32;
const MAX_HAZARD_POOL = 8;
const ACID_BUBBLES_PER_POOL = 5;
const SUPERHEAT_EMBERS_PER_RIG = 4;
const HIT_SPARKS_PER_RIG = 3;
const DEATH_COLLAPSE_DURATION_SEC = 0.42;
const MAX_DEATH_COLLAPSES = 6;

const TRACKED_ENTITY_MODEL_IDS: readonly HellbreakerModelId[] = [
  "vm-shield-saw",
  "enemy-imp-stalker",
  "enemy-shield-soldier",
  "enemy-hell-knight",
  "enemy-mancubus",
  "enemy-vagary-boss",
  "enemy-atlan-titan",
];

const EMPTY_ENEMIES: readonly EnemyState[] = [];
const EMPTY_PROJECTILES: readonly ProjectileState[] = [];
const EMPTY_PICKUPS: readonly PickupState[] = [];
const EMPTY_HAZARDS: readonly HazardZoneState[] = [];

interface EnemyVisualSpec {
  readonly modelId: HellbreakerModelId;
  readonly glbTargetHeight: number;
  readonly fallbackHeight: number;
  readonly fallbackRadius: number;
}

const ENEMY_VISUAL_SPECS: Readonly<Record<EnemyKind, EnemyVisualSpec>> = {
  "imp-stalker": {
    modelId: "enemy-imp-stalker",
    glbTargetHeight: 2.05,
    fallbackHeight: 1.85,
    fallbackRadius: 0.65,
  },
  "shield-soldier-metal": {
    modelId: "enemy-shield-soldier",
    glbTargetHeight: 1.85,
    fallbackHeight: 1.85,
    fallbackRadius: 0.7,
  },
  "shield-soldier-energy": {
    modelId: "enemy-shield-soldier",
    glbTargetHeight: 1.85,
    fallbackHeight: 1.85,
    fallbackRadius: 0.7,
  },
  "hell-knight": {
    modelId: "enemy-hell-knight",
    glbTargetHeight: 3.05,
    fallbackHeight: 2.65,
    fallbackRadius: 0.95,
  },
  mancubus: {
    modelId: "enemy-mancubus",
    glbTargetHeight: 3.25,
    fallbackHeight: 3.25,
    fallbackRadius: 1.25,
  },
  "leader-demon": {
    modelId: "enemy-hell-knight",
    glbTargetHeight: 3.05,
    fallbackHeight: 3.2,
    fallbackRadius: 1.15,
  },
  "vagary-champion": {
    modelId: "enemy-vagary-boss",
    glbTargetHeight: 4.5,
    fallbackHeight: 4.5,
    fallbackRadius: 1.85,
  },
  "hell-titan": {
    modelId: "enemy-atlan-titan",
    glbTargetHeight: 45.0,
    fallbackHeight: 18.0,
    fallbackRadius: 3.2,
  },
};

const ALL_ENEMY_KINDS: readonly EnemyKind[] = [
  "imp-stalker",
  "shield-soldier-metal",
  "shield-soldier-energy",
  "hell-knight",
  "mancubus",
  "leader-demon",
  "vagary-champion",
  "hell-titan",
];

interface JointBinding {
  readonly node: TransformNode;
  readonly basePosX: number;
  readonly basePosY: number;
  readonly basePosZ: number;
  readonly baseRotX: number;
  readonly baseRotY: number;
  readonly baseRotZ: number;
  readonly baseScaleX: number;
  readonly baseScaleY: number;
  readonly baseScaleZ: number;
}

interface EnemyGlbJoints {
  readonly torso: JointBinding | null;
  readonly head: JointBinding | null;
  readonly leftArm: JointBinding | null;
  readonly rightArm: JointBinding | null;
  readonly leftLeg: JointBinding | null;
  readonly rightLeg: JointBinding | null;
  readonly spiderLegFL: JointBinding | null;
  readonly spiderLegFR: JointBinding | null;
  readonly spiderLegBL: JointBinding | null;
  readonly spiderLegBR: JointBinding | null;
  readonly acidSac: JointBinding | null;
  readonly mandibles: JointBinding | null;
}

interface EnemyGlbAttachment {
  readonly modelId: HellbreakerModelId;
  readonly instance: ModelInstance;
  readonly joints: EnemyGlbJoints;
  readonly hasSkeletalRig: boolean;
  readonly animIdle: AnimationGroup | null;
  readonly animWalk: AnimationGroup | null;
  readonly animAttack: AnimationGroup | null;
  activeAnimClip: "none" | "idle" | "walk" | "attack";
  animPhaseSeeded: boolean;
  lastEnemyId: number | null;
  readonly metalShieldMeshes: readonly AbstractMesh[];
  readonly energyShieldMeshes: readonly AbstractMesh[];
  readonly acidSacMeshes: readonly AbstractMesh[];
  readonly baseOffsetX: number;
  readonly baseOffsetZ: number;
}

const EMPTY_GLB_JOINTS: EnemyGlbJoints = {
  torso: null,
  head: null,
  leftArm: null,
  rightArm: null,
  leftLeg: null,
  rightLeg: null,
  spiderLegFL: null,
  spiderLegFR: null,
  spiderLegBL: null,
  spiderLegBR: null,
  acidSac: null,
  mandibles: null,
};

function findNamedAnimationGroup(
  groups: readonly AnimationGroup[],
  targetName: "Idle" | "Walk" | "Attack",
): AnimationGroup | null {
  const needle = targetName.toLowerCase();
  const suffixUnderscore = `_${needle}`;
  const suffixDash = `-${needle}`;
  const suffixSpace = ` ${needle}`;
  const suffixDot = `.${needle}`;
  let fallbackMatch: AnimationGroup | null = null;
  for (let i = 0; i < groups.length; i += 1) {
    const ag = groups[i];
    if (!ag) {
      continue;
    }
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

function stopAndResetAnimGroup(ag: AnimationGroup | null): void {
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
}

interface EnemyFallbackBody {
  readonly kind: EnemyKind;
  readonly root: TransformNode;
  readonly torso: Mesh;
  readonly leftArm: Mesh | null;
  readonly rightArm: Mesh | null;
  readonly metalShield: Mesh | null;
  readonly energyShield: Mesh | null;
  readonly defaultTorsoMat: StandardMaterial;
  hitFlashActive: boolean;
}

interface EnemyRig {
  readonly index: number;
  readonly root: TransformNode;
  readonly bodyPivot: TransformNode;
  readonly shadow: InstancedMesh;
  // Orthogonal instanced status & telegraph overlays (zero ugly cylinder cages!)
  readonly telegraphOrbGreen: InstancedMesh;
  readonly telegraphOrbRed: InstancedMesh;
  readonly telegraphRingGreen: InstancedMesh;
  readonly telegraphRingRed: InstancedMesh;
  readonly superheatWarmEmbers: readonly InstancedMesh[];
  readonly superheatHotEmbers: readonly InstancedMesh[];
  readonly hitSparks: readonly InstancedMesh[];
  readonly energyShieldDome: InstancedMesh;
  readonly moraleShieldDome: InstancedMesh;
  readonly moraleShieldRing: InstancedMesh;
  readonly dazeHalo: InstancedMesh;
  readonly burnAura: InstancedMesh;
  readonly shockRing: InstancedMesh;
  readonly fallbacks: Map<EnemyKind, EnemyFallbackBody>;
  readonly fallbackList: EnemyFallbackBody[];
  readonly glbByModelId: Map<HellbreakerModelId, EnemyGlbAttachment>;
  readonly glbList: EnemyGlbAttachment[];
  activeEnemyId: number | null;
  activeKind: EnemyKind | null;
  lastTelegraph: "none" | "green" | "red";
  lastSuperheatTier: 0 | 1 | 2;
  lastHitSparksEnabled: boolean;
  deathCollapseTimer: number;
  inUse: boolean;
}

interface ProjectileRig {
  readonly root: TransformNode;
  readonly core: Mesh;
  readonly halo: Mesh;
  readonly runeRing: Mesh;
  readonly boltBody: Mesh;
  inUse: boolean;
  lastKind: ProjectileKind | null;
  lastCharged: boolean;
}

interface PickupRig {
  readonly root: TransformNode;
  readonly ring: Mesh;
  readonly healthGroup: TransformNode;
  readonly armorShard: Mesh;
  readonly shellsGroup: TransformNode;
  readonly crateBox: Mesh;
  readonly gemCrystal: Mesh;
  readonly orbCore: Mesh;
  inUse: boolean;
  lastKind: PickupKind | null;
}

interface AcidBubbleRig {
  readonly mesh: InstancedMesh;
  readonly angle: number;
  readonly radialDist: number;
  readonly phase: number;
  readonly speed: number;
  readonly maxRadius: number;
}

interface HazardRig {
  readonly root: TransformNode;
  readonly outerDisc: Mesh;
  readonly innerDisc: Mesh;
  readonly bubbles: readonly AcidBubbleRig[];
  inUse: boolean;
  lastKind: "acid-pool" | "fissure-burn" | null;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function canCreateProceduralTexture(scene: Scene): boolean {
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

function buildOrganicSplatterTexture(
  scene: Scene,
  name: string,
  kind: "acid-outer" | "acid-core" | "fissure-outer" | "fissure-core",
): DynamicTexture {
  const size = 256;
  const half = size * 0.5;
  const tex = new DynamicTexture(name, { width: size, height: size }, scene, true);
  const ctx = tex.getContext();
  if (typeof ctx.clearRect === "function") {
    ctx.clearRect(0, 0, size, size);
  }

  // Paint irregular jagged-edged multi-harmonic splatter puddle (zero flat circular pancake!)
  const steps = 64;
  const seedShift =
    kind === "acid-outer" ? 0.4 : kind === "acid-core" ? 1.9 : kind === "fissure-outer" ? 3.1 : 4.7;
  const baseRadius = kind === "acid-outer" || kind === "fissure-outer" ? half * 0.78 : half * 0.68;

  ctx.beginPath();
  for (let i = 0; i <= steps; i += 1) {
    const a = (i / steps) * Math.PI * 2;
    const mod =
      1 +
      Math.sin(a * 5 + seedShift) * 0.14 +
      Math.cos(a * 7 - seedShift * 1.4) * 0.09 +
      Math.sin(a * 11 + seedShift * 2.1) * 0.06;
    const rad = baseRadius * mod;
    const x = half + Math.cos(a) * rad;
    const y = half + Math.sin(a) * rad;
    if (i === 0) {
      ctx.moveTo(x, y);
    } else {
      ctx.lineTo(x, y);
    }
  }
  ctx.closePath();

  if (typeof ctx.createRadialGradient === "function") {
    const grad = ctx.createRadialGradient(half, half, 6, half, half, baseRadius * 1.24);
    if (kind === "acid-outer") {
      grad.addColorStop(0.0, "rgba(156, 196, 34, 0.92)");
      grad.addColorStop(0.58, "rgba(116, 152, 24, 0.84)");
      grad.addColorStop(0.84, "rgba(58, 84, 20, 0.62)");
      grad.addColorStop(1.0, "rgba(32, 48, 12, 0.0)");
    } else if (kind === "acid-core") {
      grad.addColorStop(0.0, "rgba(242, 247, 99, 0.96)");
      grad.addColorStop(0.46, "rgba(216, 224, 53, 0.90)");
      grad.addColorStop(0.82, "rgba(156, 196, 34, 0.46)");
      grad.addColorStop(1.0, "rgba(92, 128, 22, 0.0)");
    } else if (kind === "fissure-outer") {
      grad.addColorStop(0.0, "rgba(255, 96, 28, 0.90)");
      grad.addColorStop(0.62, "rgba(182, 42, 14, 0.72)");
      grad.addColorStop(1.0, "rgba(80, 14, 6, 0.0)");
    } else {
      grad.addColorStop(0.0, "rgba(255, 228, 134, 0.96)");
      grad.addColorStop(0.55, "rgba(255, 118, 34, 0.82)");
      grad.addColorStop(1.0, "rgba(170, 34, 10, 0.0)");
    }
    ctx.fillStyle = grad;
  } else {
    ctx.fillStyle = kind.startsWith("acid") ? "#9CC422" : "#FF5A1A";
  }
  ctx.fill();

  // Cellular boiling foam rings inside acid core + irregular wet splatter droplets around outer rim
  if (kind === "acid-core") {
    for (let i = 0; i < 14; i += 1) {
      const a = i * 2.39996;
      const dist = (0.14 + ((i * 37) % 100) / 210) * baseRadius;
      const bx = half + Math.cos(a) * dist;
      const by = half + Math.sin(a) * dist;
      const br = 5 + (i % 4) * 4;
      ctx.beginPath();
      ctx.arc(bx, by, br, 0, Math.PI * 2);
      ctx.strokeStyle = i % 2 === 0 ? "rgba(250, 255, 160, 0.65)" : "rgba(74, 104, 18, 0.55)";
      ctx.lineWidth = 2.2;
      ctx.stroke();
    }
  } else if (kind === "acid-outer") {
    for (let i = 0; i < 12; i += 1) {
      const a = i * 0.54 + 0.2;
      const dist = baseRadius * (1.02 + (i % 3) * 0.06);
      const dx = half + Math.cos(a) * dist;
      const dy = half + Math.sin(a) * dist;
      const dr = 3.5 + (i % 4) * 2.5;
      ctx.beginPath();
      ctx.arc(dx, dy, dr, 0, Math.PI * 2);
      ctx.fillStyle = i % 2 === 0 ? "rgba(116, 152, 24, 0.68)" : "rgba(58, 84, 20, 0.58)";
      ctx.fill();
    }
  }

  tex.hasAlpha = true;
  tex.wrapU = Texture.CLAMP_ADDRESSMODE;
  tex.wrapV = Texture.CLAMP_ADDRESSMODE;
  tex.update(true);
  return tex;
}

function buildRadialGlowSpriteTexture(
  scene: Scene,
  name: string,
  centerRgba: string,
  midRgba: string,
  outerRgba: string,
): DynamicTexture {
  const size = 128;
  const half = size * 0.5;
  const tex = new DynamicTexture(name, { width: size, height: size }, scene, true);
  const ctx = tex.getContext();
  if (typeof ctx.clearRect === "function") {
    ctx.clearRect(0, 0, size, size);
  }
  if (typeof ctx.createRadialGradient === "function") {
    const grad = ctx.createRadialGradient(half, half, 2, half, half, half * 0.96);
    grad.addColorStop(0.0, centerRgba);
    grad.addColorStop(0.32, midRgba);
    grad.addColorStop(0.68, outerRgba);
    grad.addColorStop(1.0, "rgba(0, 0, 0, 0.0)");
    ctx.fillStyle = grad;
  } else {
    ctx.fillStyle = midRgba;
  }
  ctx.beginPath();
  ctx.arc(half, half, half * 0.96, 0, Math.PI * 2);
  ctx.fill();

  tex.hasAlpha = true;
  tex.wrapU = Texture.CLAMP_ADDRESSMODE;
  tex.wrapV = Texture.CLAMP_ADDRESSMODE;
  tex.update(true);
  return tex;
}

function createLitMaterial(
  name: string,
  scene: Scene,
  diffuseHex: string,
  options?: {
    readonly specularHex?: string;
    readonly specularPower?: number;
    readonly emissiveHex?: string;
    readonly alpha?: number;
  },
): StandardMaterial {
  const mat = new StandardMaterial(name, scene);
  mat.diffuseColor = Color3.FromHexString(diffuseHex);
  mat.specularColor = Color3.FromHexString(options?.specularHex ?? "#383430");
  mat.specularPower = options?.specularPower ?? 28;
  mat.maxSimultaneousLights = MAX_SIMULTANEOUS_LIGHTS;
  if (options?.emissiveHex !== undefined) {
    mat.emissiveColor = Color3.FromHexString(options.emissiveHex);
  }
  if (options?.alpha !== undefined) {
    mat.alpha = options.alpha;
  }
  return mat;
}

function createUnlitMaterial(
  name: string,
  scene: Scene,
  emissiveHex: string,
  alpha = 1,
  backFaceCulling = true,
): StandardMaterial {
  const mat = new StandardMaterial(name, scene);
  mat.disableLighting = true;
  mat.diffuseColor = Color3.Black();
  mat.specularColor = Color3.Black();
  mat.emissiveColor = Color3.FromHexString(emissiveHex);
  mat.alpha = alpha;
  mat.backFaceCulling = backFaceCulling;
  return mat;
}

function findNamedChildMeshes(root: TransformNode, token: string): readonly AbstractMesh[] {
  const matches: AbstractMesh[] = [];
  const children = root.getChildMeshes(false);
  for (let i = 0; i < children.length; i += 1) {
    const m = children[i];
    if (m && m.name.includes(token)) {
      matches.push(m);
    }
  }
  return matches;
}

function matchesJointToken(name: string, token: string): boolean {
  if (name.includes("_primitive")) {
    return false;
  }
  return (
    name === token ||
    name.endsWith(`_${token}`) ||
    name.endsWith(`.${token}`) ||
    name.endsWith(`/${token}`)
  );
}

function findJointNode(root: TransformNode, token: string): TransformNode | null {
  const nodes = root.getChildTransformNodes(false);
  for (let i = 0; i < nodes.length; i += 1) {
    const n = nodes[i];
    if (n && matchesJointToken(n.name, token)) {
      return n;
    }
  }
  const meshes = root.getChildMeshes(false);
  for (let i = 0; i < meshes.length; i += 1) {
    const m = meshes[i];
    if (m && matchesJointToken(m.name, token)) {
      return m;
    }
  }
  return null;
}

function bindJoint(root: TransformNode, token: string): JointBinding | null {
  const node = findJointNode(root, token);
  if (!node) {
    return null;
  }
  // CRITICAL Babylon glTF rule: clear rotationQuaternion once during binding so Euler .rotation works cleanly
  if (node.rotationQuaternion) {
    const euler = node.rotationQuaternion.toEulerAngles();
    node.rotationQuaternion = null;
    node.rotation.copyFrom(euler);
  } else {
    node.rotationQuaternion = null;
  }
  return {
    node,
    basePosX: node.position.x,
    basePosY: node.position.y,
    basePosZ: node.position.z,
    baseRotX: node.rotation.x,
    baseRotY: node.rotation.y,
    baseRotZ: node.rotation.z,
    baseScaleX: node.scaling.x,
    baseScaleY: node.scaling.y,
    baseScaleZ: node.scaling.z,
  };
}

/**
 * Manages pre-allocated 3D entity pools with smooth `.glb` upgrade from `HellbreakerModelCatalog`:
 * - All 8 enemy & boss archetypes with grounded contact shadows and 6 orthogonal combat telegraphs
 * - 48 pooled projectiles, 32 pooled pickups, 8 persistent hazard zones (acid pools & fissure burns)
 * - In-world spinning thrown / chest-embedded Shield Saw (`vm-shield-saw`)
 * Zero per-frame heap allocations in `sync()`.
 */
export class HellbreakerEntities3d {
  private readonly scene: Scene;
  private readonly catalog: HellbreakerModelCatalog;

  private readonly disposables: { dispose(): void }[] = [];
  private readonly materials: StandardMaterial[] = [];
  private readonly textures: DynamicTexture[] = [];
  private readonly modelInstances: ModelInstance[] = [];

  // Lit enemy & weapon materials (strictly <= 4 simultaneous lights)
  private readonly matImpSkin: StandardMaterial;
  private readonly matSoldierArmor: StandardMaterial;
  private readonly matSoldierMetalShield: StandardMaterial;
  private readonly matKnightArmor: StandardMaterial;
  private readonly matMancubusFlesh: StandardMaterial;
  private readonly matLeaderGoldArmor: StandardMaterial;
  private readonly matVagaryBronze: StandardMaterial;
  private readonly matTitanObsidian: StandardMaterial;
  private readonly matHornBone: StandardMaterial;
  private readonly matIronDark: StandardMaterial;
  private readonly matSteelBright: StandardMaterial;
  private readonly matBronze: StandardMaterial;
  private readonly matShieldOlive: StandardMaterial;
  private readonly matHitFlash: StandardMaterial;

  // Unlit orthogonal emissive materials (disableLighting = true)
  private readonly matContactShadow: StandardMaterial;
  private readonly matParryCore: StandardMaterial;
  private readonly matParryRing: StandardMaterial;
  private readonly matReflectedCore: StandardMaterial;
  private readonly matRedCore: StandardMaterial;
  private readonly matRedHalo: StandardMaterial;
  private readonly matSuperheatHot: StandardMaterial;
  private readonly matSuperheatWarmEmber: StandardMaterial;
  private readonly matSuperheatHotEmber: StandardMaterial;
  private readonly matHitSpark: StandardMaterial;
  private readonly matEnergyCore: StandardMaterial;
  private readonly matEnergyDome: StandardMaterial;
  private readonly matEnergyTowerPane: StandardMaterial;
  private readonly matProjHaloParry: StandardMaterial;
  private readonly matProjHaloRed: StandardMaterial;
  private readonly matProjHaloEnergy: StandardMaterial;
  private readonly matProjHaloAcid: StandardMaterial;
  private readonly matProjHaloBfc: StandardMaterial;
  private readonly matMoraleDome: StandardMaterial;
  private readonly matMoraleRing: StandardMaterial;
  private readonly matDazeViolet: StandardMaterial;
  private readonly matAcidCore: StandardMaterial;
  private readonly matAcidOuter: StandardMaterial;
  private readonly matAcidPool: StandardMaterial;
  private readonly matAcidBubble: StandardMaterial;
  private readonly matFissureOuter: StandardMaterial;
  private readonly matFissureCore: StandardMaterial;
  private readonly matKnightVisor: StandardMaterial;
  private readonly matMancubusFurnace: StandardMaterial;
  private readonly matBurnFire: StandardMaterial;
  private readonly matChainIron: StandardMaterial;
  private readonly matSlayerMark: StandardMaterial;
  private readonly matShieldCyanAura: StandardMaterial;

  // Pickup unlit materials
  private readonly matPickupHealth: StandardMaterial;
  private readonly matPickupArmor: StandardMaterial;
  private readonly matPickupShells: StandardMaterial;
  private readonly matPickupUniversal: StandardMaterial;
  private readonly matPickupGold: StandardMaterial;
  private readonly matPickupRuby: StandardMaterial;
  private readonly matPickupWraithstone: StandardMaterial;
  private readonly matPickupEssence: StandardMaterial;
  private readonly matPickupSigil: StandardMaterial;

  // Pools
  private readonly enemyPool: EnemyRig[] = [];
  private readonly projectilePool: ProjectileRig[] = [];
  private readonly pickupPool: PickupRig[] = [];
  private readonly hazardPool: HazardRig[] = [];

  // Thrown / embedded Shield Saw
  private readonly thrownShieldRoot: TransformNode;
  private readonly thrownFallbackRoot: TransformNode;
  private readonly thrownFallbackBladeRing: TransformNode;
  private readonly thrownAura: Mesh;
  private thrownGlbInst: ModelInstance | null = null;
  private thrownGlbSawTeethMeshes: readonly AbstractMesh[] = [];
  private readonly thrownWorldPos: { x: number; y: number; z: number } = { x: 0, y: 0, z: 0 };

  private readonly upgradedModelIds = new Set<HellbreakerModelId>();
  private readonly shadowCasterMeshes: AbstractMesh[] = [];
  private shadowCasterCallback: ((mesh: AbstractMesh) => void) | null = null;
  private disposed = false;

  constructor(scene: Scene, catalog: HellbreakerModelCatalog) {
    this.scene = scene;
    this.catalog = catalog;

    // Lit materials (<= 4 lights)
    this.matImpSkin = this.registerMaterial(
      createLitMaterial("hb-mat-imp-skin", scene, "#5B2521", {
        specularHex: "#6D3A30",
        specularPower: 22,
      }),
    );
    this.matSoldierArmor = this.registerMaterial(
      createLitMaterial("hb-mat-soldier-armor", scene, "#3A3E42", {
        specularHex: "#7A828A",
        specularPower: 38,
      }),
    );
    this.matSoldierMetalShield = this.registerMaterial(
      createLitMaterial("hb-mat-soldier-metal-shield", scene, "#4A5258", {
        specularHex: "#9EA8B2",
        specularPower: 52,
      }),
    );
    this.matKnightArmor = this.registerMaterial(
      createLitMaterial("hb-mat-knight-armor", scene, "#262326", {
        specularHex: "#6A5C52",
        specularPower: 40,
      }),
    );
    this.matMancubusFlesh = this.registerMaterial(
      createLitMaterial("hb-mat-mancubus-flesh", scene, "#7C826E", {
        specularHex: "#4D5045",
        specularPower: 18,
      }),
    );
    this.matLeaderGoldArmor = this.registerMaterial(
      createLitMaterial("hb-mat-leader-armor", scene, "#4D3B26", {
        specularHex: "#D8B064",
        specularPower: 52,
        emissiveHex: "#241708",
      }),
    );
    this.matVagaryBronze = this.registerMaterial(
      createLitMaterial("hb-mat-vagary-bronze", scene, "#6E5434", {
        specularHex: "#D6AE68",
        specularPower: 48,
      }),
    );
    this.matTitanObsidian = this.registerMaterial(
      createLitMaterial("hb-mat-titan-obsidian", scene, "#221E24", {
        specularHex: "#5A382C",
        specularPower: 28,
        emissiveHex: "#1E0B06",
      }),
    );
    this.matHornBone = this.registerMaterial(
      createLitMaterial("hb-mat-horn", scene, "#C2AF93", {
        specularHex: "#6E6352",
      }),
    );
    this.matIronDark = this.registerMaterial(
      createLitMaterial("hb-mat-ent-iron", scene, PALETTE.gunmetal, {
        specularHex: "#7A828A",
        specularPower: 42,
      }),
    );
    this.matSteelBright = this.registerMaterial(
      createLitMaterial("hb-mat-ent-steel", scene, "#A6B0B6", {
        specularHex: "#E8EFF4",
        specularPower: 64,
      }),
    );
    this.matBronze = this.registerMaterial(
      createLitMaterial("hb-mat-ent-bronze", scene, PALETTE.bronze, {
        specularHex: "#BA8A58",
        specularPower: 38,
      }),
    );
    this.matShieldOlive = this.registerMaterial(
      createLitMaterial("hb-mat-thrown-shield-plate", scene, PALETTE.slayerOlive, {
        specularHex: "#6F7858",
        specularPower: 34,
      }),
    );
    // Lit warm-emissive Hit Flash (disableLighting = false, maxSimultaneousLights <= 4)
    this.matHitFlash = this.registerMaterial(
      createLitMaterial("hb-mat-hit-flash", scene, "#3A3532", {
        specularHex: "#D89A6C",
        specularPower: 36,
        emissiveHex: "#A84A24",
      }),
    );

    // Unlit orthogonal status, telegraph, projectile & hazard materials
    this.matContactShadow = this.registerMaterial(
      createUnlitMaterial("hb-mat-contact-shadow", scene, "#090808", 0.56),
    );
    this.matParryCore = this.registerMaterial(
      createUnlitMaterial("hb-mat-parry-core", scene, PALETTE.parryGreenCore, 1),
    );
    this.matParryRing = this.registerMaterial(
      createUnlitMaterial("hb-mat-parry-ring", scene, PALETTE.parryGreenCore, 0.48, false),
    );
    this.matReflectedCore = this.registerMaterial(
      createUnlitMaterial("hb-mat-reflected-core", scene, "#D4FFE2", 1),
    );
    this.matRedCore = this.registerMaterial(
      createUnlitMaterial("hb-mat-red-core", scene, PALETTE.redFireCore, 1),
    );
    this.matRedHalo = this.registerMaterial(
      createUnlitMaterial("hb-mat-red-halo", scene, PALETTE.redFireHalo, 0.46, false),
    );
    this.matSuperheatHot = this.registerMaterial(
      createUnlitMaterial("hb-mat-superheat-hot", scene, PALETTE.superheatWhite, 0.34, true),
    );
    this.matSuperheatWarmEmber = this.registerMaterial(
      createUnlitMaterial("hb-mat-superheat-warm-ember", scene, "#FF9A2E", 0.92, false),
    );
    this.matSuperheatHotEmber = this.registerMaterial(
      createUnlitMaterial("hb-mat-superheat-hot-ember", scene, "#FFF4CE", 0.96, false),
    );
    this.matHitSpark = this.registerMaterial(
      createUnlitMaterial("hb-mat-hit-spark", scene, "#FFD48A", 0.94, false),
    );
    this.matEnergyCore = this.registerMaterial(
      createUnlitMaterial("hb-mat-energy-core", scene, PALETTE.plasmaCore, 1),
    );
    this.matEnergyDome = this.registerMaterial(
      createUnlitMaterial("hb-mat-energy-dome", scene, PALETTE.plasmaBlue, 0.2, false),
    );
    this.matEnergyTowerPane = this.registerMaterial(
      createUnlitMaterial("hb-mat-energy-tower-pane", scene, PALETTE.plasmaBlue, 0.62, false),
    );
    this.matProjHaloParry = this.registerMaterial(
      createUnlitMaterial("hb-mat-proj-halo-parry", scene, PALETTE.parryGreenHalo, 0.46, false),
    );
    this.matProjHaloRed = this.registerMaterial(
      createUnlitMaterial("hb-mat-proj-halo-red", scene, PALETTE.redFireHalo, 0.5, false),
    );
    this.matProjHaloEnergy = this.registerMaterial(
      createUnlitMaterial("hb-mat-proj-halo-energy", scene, PALETTE.plasmaBlue, 0.48, false),
    );
    this.matProjHaloAcid = this.registerMaterial(
      createUnlitMaterial("hb-mat-proj-halo-acid", scene, PALETTE.acidChartreuse, 0.52, false),
    );
    this.matProjHaloBfc = this.registerMaterial(
      createUnlitMaterial("hb-mat-proj-halo-bfc", scene, PALETTE.parryGreenCore, 0.54, false),
    );
    this.matMoraleDome = this.registerMaterial(
      createUnlitMaterial("hb-mat-morale-dome", scene, PALETTE.currencyGold, 0.36, false),
    );
    this.matMoraleRing = this.registerMaterial(
      createUnlitMaterial("hb-mat-morale-ring", scene, PALETTE.moraleGold, 0.9, false),
    );
    this.matDazeViolet = this.registerMaterial(
      createUnlitMaterial("hb-mat-daze-violet", scene, PALETTE.dazeViolet, 0.9, false),
    );
    this.matAcidCore = this.registerMaterial(
      createUnlitMaterial("hb-mat-acid-core", scene, PALETTE.acidCore, 1),
    );
    this.matAcidOuter = this.registerMaterial(
      createUnlitMaterial("hb-mat-acid-outer", scene, "#5B7418", 0.72, false),
    );
    this.matAcidPool = this.registerMaterial(
      createUnlitMaterial("hb-mat-acid-pool", scene, PALETTE.acidChartreuse, 0.86, false),
    );
    this.matAcidBubble = this.registerMaterial(
      createUnlitMaterial("hb-mat-acid-bubble", scene, "#E6F458", 0.72, true),
    );
    this.matFissureOuter = this.registerMaterial(
      createUnlitMaterial("hb-mat-fissure-outer", scene, PALETTE.hellRiftGlow, 0.74, false),
    );
    this.matFissureCore = this.registerMaterial(
      createUnlitMaterial("hb-mat-fissure-core", scene, PALETTE.hellRiftCore, 0.94, false),
    );

    if (canCreateProceduralTexture(scene)) {
      const acidOuterTex = buildOrganicSplatterTexture(scene, "hb-tex-acid-outer", "acid-outer");
      const acidCoreTex = buildOrganicSplatterTexture(scene, "hb-tex-acid-core", "acid-core");
      const fissureOuterTex = buildOrganicSplatterTexture(
        scene,
        "hb-tex-fissure-outer",
        "fissure-outer",
      );
      const fissureCoreTex = buildOrganicSplatterTexture(
        scene,
        "hb-tex-fissure-core",
        "fissure-core",
      );
      this.textures.push(acidOuterTex, acidCoreTex, fissureOuterTex, fissureCoreTex);

      // Babylon StandardMaterial ADDS emissiveColor + emissiveTexture -> emissiveColor stays Black
      this.matAcidOuter.emissiveTexture = acidOuterTex;
      this.matAcidOuter.opacityTexture = acidOuterTex;
      this.matAcidOuter.emissiveColor = Color3.Black();
      this.matAcidOuter.alpha = 1;

      this.matAcidPool.emissiveTexture = acidCoreTex;
      this.matAcidPool.opacityTexture = acidCoreTex;
      this.matAcidPool.emissiveColor = Color3.Black();
      this.matAcidPool.alpha = 1;

      this.matFissureOuter.emissiveTexture = fissureOuterTex;
      this.matFissureOuter.opacityTexture = fissureOuterTex;
      this.matFissureOuter.emissiveColor = Color3.Black();
      this.matFissureOuter.alpha = 1;

      this.matFissureCore.emissiveTexture = fissureCoreTex;
      this.matFissureCore.opacityTexture = fissureCoreTex;
      this.matFissureCore.emissiveColor = Color3.Black();
      this.matFissureCore.alpha = 1;

      // Soft radial-alpha glowing sprite textures for projectiles (zero solid opaque balls!)
      const projParryTex = buildRadialGlowSpriteTexture(
        scene,
        "hb-tex-proj-halo-parry",
        "rgba(216, 255, 228, 0.85)",
        "rgba(96, 255, 152, 0.46)",
        "rgba(42, 200, 102, 0.12)",
      );
      const projRedTex = buildRadialGlowSpriteTexture(
        scene,
        "hb-tex-proj-halo-red",
        "rgba(255, 232, 168, 0.88)",
        "rgba(255, 118, 42, 0.48)",
        "rgba(200, 38, 12, 0.14)",
      );
      const projEnergyTex = buildRadialGlowSpriteTexture(
        scene,
        "hb-tex-proj-halo-energy",
        "rgba(222, 252, 255, 0.86)",
        "rgba(92, 210, 235, 0.46)",
        "rgba(36, 136, 198, 0.12)",
      );
      const projAcidTex = buildRadialGlowSpriteTexture(
        scene,
        "hb-tex-proj-halo-acid",
        "rgba(244, 252, 140, 0.86)",
        "rgba(202, 224, 48, 0.48)",
        "rgba(116, 156, 24, 0.14)",
      );
      const projBfcTex = buildRadialGlowSpriteTexture(
        scene,
        "hb-tex-proj-halo-bfc",
        "rgba(232, 255, 240, 0.92)",
        "rgba(104, 255, 168, 0.56)",
        "rgba(58, 204, 226, 0.16)",
      );
      this.textures.push(projParryTex, projRedTex, projEnergyTex, projAcidTex, projBfcTex);

      const bindRadialSprite = (mat: StandardMaterial, tex: DynamicTexture): void => {
        mat.emissiveTexture = tex;
        mat.opacityTexture = tex;
        mat.emissiveColor = Color3.Black();
        mat.alpha = 1;
      };
      bindRadialSprite(this.matProjHaloParry, projParryTex);
      bindRadialSprite(this.matProjHaloRed, projRedTex);
      bindRadialSprite(this.matProjHaloEnergy, projEnergyTex);
      bindRadialSprite(this.matProjHaloAcid, projAcidTex);
      bindRadialSprite(this.matProjHaloBfc, projBfcTex);
    }
    this.matKnightVisor = this.registerMaterial(
      createUnlitMaterial("hb-mat-knight-visor", scene, PALETTE.knightVisor, 1),
    );
    this.matMancubusFurnace = this.registerMaterial(
      createUnlitMaterial("hb-mat-mancubus-furnace", scene, "#FF8C2B", 1),
    );
    this.matBurnFire = this.registerMaterial(
      createUnlitMaterial("hb-mat-burn-fire", scene, PALETTE.hellRiftGlow, 0.78, false),
    );
    this.matChainIron = this.registerMaterial(
      createUnlitMaterial("hb-mat-proj-chainshot", scene, "#FF9A2E", 1),
    );
    this.matSlayerMark = this.registerMaterial(
      createUnlitMaterial("hb-mat-ent-slayer-mark", scene, PALETTE.slayerMark, 1),
    );
    this.matShieldCyanAura = this.registerMaterial(
      createUnlitMaterial("hb-mat-thrown-shield-aura", scene, PALETTE.shieldCyan, 0.85, false),
    );

    // Pickup materials
    this.matPickupHealth = this.registerMaterial(
      createUnlitMaterial("hb-mat-pickup-health", scene, PALETTE.healthBlue, 1),
    );
    this.matPickupArmor = this.registerMaterial(
      createUnlitMaterial("hb-mat-pickup-armor", scene, PALETTE.armorGreen, 1),
    );
    this.matPickupShells = this.registerMaterial(
      createUnlitMaterial("hb-mat-pickup-shells", scene, "#FFB84D", 1),
    );
    this.matPickupUniversal = this.registerMaterial(
      createUnlitMaterial("hb-mat-pickup-universal", scene, PALETTE.hudCyan, 1),
    );
    this.matPickupGold = this.registerMaterial(
      createUnlitMaterial("hb-mat-pickup-gold", scene, PALETTE.currencyGold, 1),
    );
    this.matPickupRuby = this.registerMaterial(
      createUnlitMaterial("hb-mat-pickup-ruby", scene, PALETTE.currencyRuby, 1),
    );
    this.matPickupWraithstone = this.registerMaterial(
      createUnlitMaterial("hb-mat-pickup-wraithstone", scene, PALETTE.currencyWraithstone, 1),
    );
    this.matPickupEssence = this.registerMaterial(
      createUnlitMaterial("hb-mat-pickup-essence", scene, PALETTE.hellRiftGlow, 1),
    );
    this.matPickupSigil = this.registerMaterial(
      createUnlitMaterial("hb-mat-pickup-sigil", scene, PALETTE.sigilEmerald, 1),
    );

    // Build pre-allocated pools
    const thrown = this.buildThrownShield();
    this.thrownShieldRoot = thrown.root;
    this.thrownFallbackRoot = thrown.fallbackRoot;
    this.thrownFallbackBladeRing = thrown.bladeRing;
    this.thrownAura = thrown.aura;

    this.buildEnemyPool();
    this.buildProjectilePool();
    this.buildPickupPool();
    this.buildHazardPool();

    if (catalog.getLoadedCount() > 0) {
      this.onModelsLoaded();
    }
  }

  public setShadowCasterCallback(cb: ((mesh: AbstractMesh) => void) | null): void {
    this.shadowCasterCallback = cb;
    if (!cb || this.disposed) {
      return;
    }
    for (let i = 0; i < this.shadowCasterMeshes.length; i += 1) {
      const m = this.shadowCasterMeshes[i];
      if (m) {
        cb(m);
      }
    }
  }

  private registerShadowCasterMesh(mesh: AbstractMesh): void {
    this.shadowCasterMeshes.push(mesh);
    if (this.shadowCasterCallback) {
      this.shadowCasterCallback(mesh);
    }
  }

  public onModelsLoaded(): void {
    if (this.disposed) {
      return;
    }
    if (this.catalog.getLoadedCount() === 0) {
      return;
    }

    // Track per-archetype .glb upgrades with a Set so async staggered loads never miss an archetype
    let newlyLoaded = false;
    for (let i = 0; i < TRACKED_ENTITY_MODEL_IDS.length; i += 1) {
      const modelId = TRACKED_ENTITY_MODEL_IDS[i];
      if (modelId && this.catalog.isLoaded(modelId) && !this.upgradedModelIds.has(modelId)) {
        this.upgradedModelIds.add(modelId);
        newlyLoaded = true;
      }
    }

    // 1. Upgrade thrown Shield Saw to vm-shield-saw.glb
    if (!this.thrownGlbInst && this.catalog.isLoaded("vm-shield-saw")) {
      const inst = this.catalog.instantiate("vm-shield-saw", {
        namePrefix: "hb-thrown-shield-glb",
        maxSimultaneousLights: MAX_SIMULTANEOUS_LIGHTS,
        parent: this.thrownShieldRoot,
      });
      if (inst) {
        inst.root.scaling.set(0.95, 0.95, 0.95);
        this.thrownGlbInst = inst;
        this.modelInstances.push(inst);
        this.thrownFallbackRoot.setEnabled(false);

        const sawNodes = findNamedChildMeshes(inst.root, "SawTeethRing");
        for (let i = 0; i < sawNodes.length; i += 1) {
          const sawNode = sawNodes[i];
          if (sawNode) {
            sawNode.rotationQuaternion = null;
          }
        }
        this.thrownGlbSawTeethMeshes = sawNodes;
      }
    }

    // 2. Refresh active enemy rigs whenever any newly-loaded archetype .glb arrives
    if (newlyLoaded) {
      for (let i = 0; i < this.enemyPool.length; i += 1) {
        const rig = this.enemyPool[i];
        if (!rig || !rig.inUse || rig.activeKind === null) {
          continue;
        }
        this.ensureGlbForEnemyRig(rig, rig.activeKind);
      }
    }
  }

  public getThrownShieldWorldPos(): Vec3 {
    return this.thrownWorldPos;
  }

  public getRiggedEnemyCount(): number {
    let count = 0;
    for (let i = 0; i < this.enemyPool.length; i += 1) {
      const rig = this.enemyPool[i];
      if (!rig || !rig.inUse || !rig.root.isEnabled()) {
        continue;
      }
      for (let j = 0; j < rig.glbList.length; j += 1) {
        const att = rig.glbList[j];
        if (att && att.hasSkeletalRig && att.instance.root.isEnabled()) {
          count += 1;
          break;
        }
      }
    }
    return count;
  }

  public resetAnimationPhases(): void {
    if (this.disposed) {
      return;
    }
    for (let i = 0; i < this.enemyPool.length; i += 1) {
      const rig = this.enemyPool[i];
      if (!rig) {
        continue;
      }
      for (let j = 0; j < rig.glbList.length; j += 1) {
        const att = rig.glbList[j];
        if (!att || !att.hasSkeletalRig) {
          continue;
        }
        const activeClip =
          att.activeAnimClip === "attack"
            ? att.animAttack
            : att.activeAnimClip === "walk"
              ? att.animWalk
              : att.activeAnimClip === "idle"
                ? att.animIdle
                : null;
        if (
          activeClip &&
          typeof activeClip.goToFrame === "function" &&
          Number.isFinite(activeClip.from)
        ) {
          const from = activeClip.from;
          const to = Number.isFinite(activeClip.to) ? activeClip.to : from;
          const span = Math.max(0, to - from);
          // Snap deterministically to a crisp representative pose (stride for Walk, strike for Attack, rest for Idle)
          const targetFrac =
            att.activeAnimClip === "walk" ? 0.25 : att.activeAnimClip === "attack" ? 0.5 : 0;
          activeClip.goToFrame(from + span * targetFrac);
        }
      }
    }
  }

  public flush(): void {
    if (this.disposed) {
      return;
    }
    for (let i = 0; i < this.enemyPool.length; i += 1) {
      const rig = this.enemyPool[i];
      if (!rig) {
        continue;
      }
      this.stopRigAnimations(rig);
      rig.deathCollapseTimer = 0;
      rig.activeEnemyId = null;
      rig.inUse = false;
      if (rig.root.isEnabled()) {
        rig.root.setEnabled(false);
      }
    }
  }

  public sync(snapshot: SimSnapshot, dtSec: number): void {
    if (this.disposed) {
      return;
    }

    // Check per-archetype loaded state so no enemy archetype ever stays stuck on fallback
    for (let i = 0; i < TRACKED_ENTITY_MODEL_IDS.length; i += 1) {
      const modelId = TRACKED_ENTITY_MODEL_IDS[i];
      if (modelId && this.catalog.isLoaded(modelId) && !this.upgradedModelIds.has(modelId)) {
        this.onModelsLoaded();
        break;
      }
    }

    const safeDt = Number.isFinite(dtSec) && dtSec > 0 ? Math.min(dtSec, 0.1) : 0;
    const clock = snapshot.visualClockSec;
    const isTitle = snapshot.mode === "title";

    this.syncEnemies(isTitle ? EMPTY_ENEMIES : snapshot.enemies, clock, safeDt, isTitle);
    this.syncProjectiles(isTitle ? EMPTY_PROJECTILES : snapshot.projectiles, clock);
    this.syncPickups(isTitle ? EMPTY_PICKUPS : snapshot.pickups, clock);
    this.syncHazards(isTitle ? EMPTY_HAZARDS : snapshot.hazards, clock);
    this.syncThrownShield(
      snapshot.thrownShield,
      isTitle ? EMPTY_ENEMIES : snapshot.enemies,
      safeDt,
      clock,
      isTitle,
    );
  }

  public dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;

    for (let i = 0; i < this.enemyPool.length; i += 1) {
      const rig = this.enemyPool[i];
      if (rig) {
        this.stopRigAnimations(rig);
      }
    }

    for (let i = 0; i < this.modelInstances.length; i += 1) {
      this.modelInstances[i]?.dispose();
    }
    this.modelInstances.length = 0;

    for (let i = this.disposables.length - 1; i >= 0; i -= 1) {
      this.disposables[i]?.dispose();
    }
    this.disposables.length = 0;

    for (let i = 0; i < this.textures.length; i += 1) {
      this.textures[i]?.dispose();
    }
    this.textures.length = 0;

    for (let i = 0; i < this.materials.length; i += 1) {
      this.materials[i]?.dispose();
    }
    this.materials.length = 0;

    this.enemyPool.length = 0;
    this.projectilePool.length = 0;
    this.pickupPool.length = 0;
    this.hazardPool.length = 0;
    this.upgradedModelIds.clear();
    this.shadowCasterMeshes.length = 0;
    this.shadowCasterCallback = null;
    this.thrownGlbInst = null;
    this.thrownGlbSawTeethMeshes = [];
  }

  private registerMaterial(mat: StandardMaterial): StandardMaterial {
    this.materials.push(mat);
    return mat;
  }

  private trackMesh(mesh: Mesh): Mesh {
    mesh.isPickable = false;
    this.disposables.push(mesh);
    return mesh;
  }

  private trackNode(node: TransformNode): TransformNode {
    this.disposables.push(node);
    return node;
  }

  private buildThrownShield(): {
    readonly root: TransformNode;
    readonly fallbackRoot: TransformNode;
    readonly bladeRing: TransformNode;
    readonly aura: Mesh;
  } {
    const root = this.trackNode(new TransformNode("hb-thrown-shield-root", this.scene));
    root.setEnabled(false);

    const fallbackRoot = this.trackNode(new TransformNode("hb-thrown-shield-fb", this.scene));
    fallbackRoot.parent = root;

    const plate = this.trackMesh(
      CreateCylinder(
        "hb-thrown-shield-plate",
        { height: 0.08, diameter: 0.92, tessellation: 18 },
        this.scene,
      ),
    );
    plate.parent = fallbackRoot;
    plate.rotation.x = Math.PI * 0.5;
    plate.material = this.matShieldOlive;

    const rim = this.trackMesh(
      CreateTorus(
        "hb-thrown-shield-rim",
        { diameter: 0.92, thickness: 0.09, tessellation: 20 },
        this.scene,
      ),
    );
    rim.parent = fallbackRoot;
    rim.rotation.x = Math.PI * 0.5;
    rim.material = this.matBronze;

    const mark = this.trackMesh(
      CreateBox("hb-thrown-shield-mark", { width: 0.14, height: 0.34, depth: 0.1 }, this.scene),
    );
    mark.parent = fallbackRoot;
    mark.material = this.matSlayerMark;

    const bladeRing = this.trackNode(new TransformNode("hb-thrown-shield-blades", this.scene));
    bladeRing.parent = fallbackRoot;
    for (let i = 0; i < 8; i += 1) {
      const a = (i / 8) * Math.PI * 2;
      const tooth = this.trackMesh(
        CreateBox(
          `hb-thrown-shield-tooth-${String(i)}`,
          { width: 0.18, height: 0.07, depth: 0.04 },
          this.scene,
        ),
      );
      tooth.parent = bladeRing;
      tooth.position.set(Math.cos(a) * 0.52, Math.sin(a) * 0.52, 0);
      tooth.rotation.z = a;
      tooth.material = this.matSteelBright;
    }

    const aura = this.trackMesh(
      CreateTorus(
        "hb-thrown-shield-aura",
        { diameter: 1.24, thickness: 0.07, tessellation: 22 },
        this.scene,
      ),
    );
    aura.parent = root;
    aura.rotation.x = Math.PI * 0.5;
    aura.material = this.matShieldCyanAura;

    return { root, fallbackRoot, bladeRing, aura };
  }

  private buildEnemyPool(): void {
    // Shared hidden prototypes so ALL 24 enemy overlays & shadows batch via GPU instancing
    const shadowProto = this.trackMesh(
      CreateDisc("hb-enemy-shadow-proto", { radius: 1.0, tessellation: 16 }, this.scene),
    );
    shadowProto.material = this.matContactShadow;
    shadowProto.setEnabled(false);

    const teleOrbGreenProto = this.trackMesh(
      CreateSphere("hb-enemy-tele-orb-g-proto", { diameter: 0.44, segments: 8 }, this.scene),
    );
    teleOrbGreenProto.material = this.matParryCore;
    teleOrbGreenProto.setEnabled(false);

    const teleOrbRedProto = this.trackMesh(
      CreateSphere("hb-enemy-tele-orb-r-proto", { diameter: 0.44, segments: 8 }, this.scene),
    );
    teleOrbRedProto.material = this.matRedCore;
    teleOrbRedProto.setEnabled(false);

    const teleRingGreenProto = this.trackMesh(
      CreateTorus(
        "hb-enemy-tele-ring-g-proto",
        { diameter: 1.5, thickness: 0.055, tessellation: 18 },
        this.scene,
      ),
    );
    teleRingGreenProto.material = this.matParryRing;
    teleRingGreenProto.setEnabled(false);

    const teleRingRedProto = this.trackMesh(
      CreateTorus(
        "hb-enemy-tele-ring-r-proto",
        { diameter: 1.5, thickness: 0.055, tessellation: 18 },
        this.scene,
      ),
    );
    teleRingRedProto.material = this.matRedHalo;
    teleRingRedProto.setEnabled(false);

    const superheatWarmEmberProto = this.trackMesh(
      CreateBox(
        "hb-enemy-superheat-warm-ember-proto",
        { width: 0.085, height: 0.14, depth: 0.085 },
        this.scene,
      ),
    );
    superheatWarmEmberProto.material = this.matSuperheatWarmEmber;
    superheatWarmEmberProto.setEnabled(false);

    const superheatHotEmberProto = this.trackMesh(
      CreateBox(
        "hb-enemy-superheat-hot-ember-proto",
        { width: 0.095, height: 0.16, depth: 0.095 },
        this.scene,
      ),
    );
    superheatHotEmberProto.material = this.matSuperheatHotEmber;
    superheatHotEmberProto.setEnabled(false);

    const hitSparkProto = this.trackMesh(
      CreateBox("hb-enemy-hit-spark-proto", { width: 0.05, height: 0.05, depth: 0.28 }, this.scene),
    );
    hitSparkProto.material = this.matHitSpark;
    hitSparkProto.setEnabled(false);

    const energyDomeProto = this.trackMesh(
      CreateSphere("hb-enemy-energy-shield-proto", { diameter: 2.0, segments: 12 }, this.scene),
    );
    energyDomeProto.material = this.matEnergyDome;
    energyDomeProto.setEnabled(false);

    const moraleDomeProto = this.trackMesh(
      CreateSphere("hb-enemy-morale-dome-proto", { diameter: 2.35, segments: 12 }, this.scene),
    );
    moraleDomeProto.material = this.matMoraleDome;
    moraleDomeProto.setEnabled(false);

    const moraleRingProto = this.trackMesh(
      CreateTorus(
        "hb-enemy-morale-ring-proto",
        { diameter: 2.5, thickness: 0.07, tessellation: 20 },
        this.scene,
      ),
    );
    moraleRingProto.material = this.matMoraleRing;
    moraleRingProto.setEnabled(false);

    const dazeProto = this.trackMesh(
      CreateTorus(
        "hb-enemy-daze-proto",
        { diameter: 1.12, thickness: 0.075, tessellation: 18 },
        this.scene,
      ),
    );
    dazeProto.material = this.matDazeViolet;
    dazeProto.setEnabled(false);

    const burnProto = this.trackMesh(
      CreateCylinder(
        "hb-enemy-burn-proto",
        { height: 1.0, diameterTop: 0.16, diameterBottom: 0.84, tessellation: 7 },
        this.scene,
      ),
    );
    burnProto.material = this.matBurnFire;
    burnProto.setEnabled(false);

    const shockProto = this.trackMesh(
      CreateTorus(
        "hb-enemy-shock-proto",
        { diameter: 1.45, thickness: 0.05, tessellation: 16 },
        this.scene,
      ),
    );
    shockProto.material = this.matEnergyCore;
    shockProto.setEnabled(false);

    const makeInst = (proto: Mesh, name: string, parent: TransformNode): InstancedMesh => {
      const inst = proto.createInstance(name);
      inst.isPickable = false;
      inst.parent = parent;
      inst.setEnabled(false);
      this.disposables.push(inst);
      return inst;
    };

    for (let i = 0; i < MAX_ENEMY_POOL; i += 1) {
      const root = this.trackNode(new TransformNode(`hb-enemy-${String(i)}`, this.scene));
      root.setEnabled(false);

      const bodyPivot = this.trackNode(new TransformNode(`hb-enemy-body-${String(i)}`, this.scene));
      bodyPivot.parent = root;

      // Grounded dark contact shadow disc (1 instanced draw call across all enemies)
      const shadow = makeInst(shadowProto, `hb-enemy-shadow-${String(i)}`, root);
      shadow.position.y = 0.025;
      shadow.rotation.x = Math.PI * 0.5;
      shadow.setEnabled(true);

      // 1. Telegraph orb + pulsing ring (Green Hell Surge vs Molten Red — instanced)
      const telegraphOrbGreen = makeInst(
        teleOrbGreenProto,
        `hb-enemy-tele-orb-g-${String(i)}`,
        root,
      );
      const telegraphOrbRed = makeInst(teleOrbRedProto, `hb-enemy-tele-orb-r-${String(i)}`, root);
      const telegraphRingGreen = makeInst(
        teleRingGreenProto,
        `hb-enemy-tele-ring-g-${String(i)}`,
        root,
      );
      const telegraphRingRed = makeInst(
        teleRingRedProto,
        `hb-enemy-tele-ring-r-${String(i)}`,
        root,
      );

      // 2. Superheated Metal Rising Molten Embers (replaces ugly 8-sided orange cylinder!)
      const superheatWarmEmbers: InstancedMesh[] = [];
      const superheatHotEmbers: InstancedMesh[] = [];
      for (let eIdx = 0; eIdx < SUPERHEAT_EMBERS_PER_RIG; eIdx += 1) {
        superheatWarmEmbers.push(
          makeInst(
            superheatWarmEmberProto,
            `hb-enemy-superheat-ember-w-${String(i)}-${String(eIdx)}`,
            root,
          ),
        );
        superheatHotEmbers.push(
          makeInst(
            superheatHotEmberProto,
            `hb-enemy-superheat-ember-h-${String(i)}-${String(eIdx)}`,
            root,
          ),
        );
      }

      // 3. Tight Molten Impact Sparks on Hit Flash (replaces ugly hitRimShell cylinder!)
      const hitSparks: InstancedMesh[] = [];
      for (let hIdx = 0; hIdx < HIT_SPARKS_PER_RIG; hIdx += 1) {
        hitSparks.push(
          makeInst(hitSparkProto, `hb-enemy-hit-spark-${String(i)}-${String(hIdx)}`, root),
        );
      }

      // 4. Electric Blue Energy Shield Dome
      const energyShieldDome = makeInst(
        energyDomeProto,
        `hb-enemy-energy-shield-${String(i)}`,
        root,
      );

      // 5. Golden Morale Shield Dome + Equatorial Halo Ring (Leader Demon)
      const moraleShieldDome = makeInst(moraleDomeProto, `hb-enemy-morale-dome-${String(i)}`, root);
      const moraleShieldRing = makeInst(moraleRingProto, `hb-enemy-morale-ring-${String(i)}`, root);

      // 6. Violet / Purple Dazed Halo (Glory Strike Ready)
      const dazeHalo = makeInst(dazeProto, `hb-enemy-daze-${String(i)}`, root);

      // 7. Burning Flame Aura & Shocked Electric Ring
      const burnAura = makeInst(burnProto, `hb-enemy-burn-${String(i)}`, root);
      const shockRing = makeInst(shockProto, `hb-enemy-shock-${String(i)}`, root);

      this.enemyPool.push({
        index: i,
        root,
        bodyPivot,
        shadow,
        telegraphOrbGreen,
        telegraphOrbRed,
        telegraphRingGreen,
        telegraphRingRed,
        superheatWarmEmbers,
        superheatHotEmbers,
        hitSparks,
        energyShieldDome,
        moraleShieldDome,
        moraleShieldRing,
        dazeHalo,
        burnAura,
        shockRing,
        fallbacks: new Map<EnemyKind, EnemyFallbackBody>(),
        fallbackList: [],
        glbByModelId: new Map<HellbreakerModelId, EnemyGlbAttachment>(),
        glbList: [],
        activeEnemyId: null,
        activeKind: null,
        lastTelegraph: "none",
        lastSuperheatTier: 0,
        lastHitSparksEnabled: false,
        deathCollapseTimer: 0,
        inUse: false,
      });
    }

    // Pre-assign archetype fallback meshes deterministically so zero meshes are ever created in sync()
    // Every slot gets the fallback(s) for its primary bucket, PLUS we ensure all 8 kinds have dedicated slots:
    // Slots 0..7: imp-stalker (8), 8..11: shield-soldier-metal (4), 12..15: shield-soldier-energy (4),
    // 16..18: hell-knight (3), 19..20: mancubus (2), 21: leader-demon (1), 22: vagary-champion (1), 23: hell-titan (1)
    const slotAssignments: readonly (readonly EnemyKind[])[] = [
      ["imp-stalker"],
      ["imp-stalker"],
      ["imp-stalker"],
      ["imp-stalker"],
      ["imp-stalker"],
      ["imp-stalker"],
      ["imp-stalker", "shield-soldier-metal"],
      ["imp-stalker", "shield-soldier-energy"],
      ["shield-soldier-metal", "shield-soldier-energy"],
      ["shield-soldier-metal", "shield-soldier-energy"],
      ["shield-soldier-metal", "shield-soldier-energy"],
      ["shield-soldier-metal", "shield-soldier-energy"],
      ["shield-soldier-energy", "shield-soldier-metal"],
      ["shield-soldier-energy", "shield-soldier-metal"],
      ["shield-soldier-energy", "imp-stalker"],
      ["hell-knight", "shield-soldier-metal"],
      ["hell-knight"],
      ["hell-knight"],
      ["hell-knight", "leader-demon"],
      ["mancubus"],
      ["mancubus", "hell-knight"],
      ["leader-demon", "hell-knight"],
      ["vagary-champion"],
      ["hell-titan"],
    ];

    for (let i = 0; i < this.enemyPool.length; i += 1) {
      const rig = this.enemyPool[i];
      const kinds = slotAssignments[i] ?? ALL_ENEMY_KINDS;
      if (!rig) {
        continue;
      }
      for (let k = 0; k < kinds.length; k += 1) {
        const kind = kinds[k];
        if (!kind) {
          continue;
        }
        const fb = this.buildEnemyFallbackBody(rig.bodyPivot, kind, i);
        fb.root.setEnabled(false);
        this.registerShadowCasterMesh(fb.torso);
        rig.fallbacks.set(kind, fb);
        rig.fallbackList.push(fb);
      }
    }
  }

  private buildEnemyFallbackBody(
    parent: TransformNode,
    kind: EnemyKind,
    slotIndex: number,
  ): EnemyFallbackBody {
    const tag = `hb-fb-${kind}-${String(slotIndex)}`;
    const root = this.trackNode(new TransformNode(`${tag}-root`, this.scene));
    root.parent = parent;

    if (kind === "imp-stalker") {
      const torso = this.trackMesh(
        CreateBox(`${tag}-torso`, { width: 0.62, height: 0.78, depth: 0.42 }, this.scene),
      );
      torso.parent = root;
      torso.position.set(0, 1.05, 0);
      torso.material = this.matImpSkin;

      const head = this.trackMesh(
        CreateSphere(`${tag}-head`, { diameter: 0.42, segments: 8 }, this.scene),
      );
      head.parent = root;
      head.position.set(0, 1.62, 0.1);
      head.material = this.matImpSkin;

      for (let s = -1; s <= 1; s += 2) {
        const horn = this.trackMesh(
          CreateCylinder(
            `${tag}-horn-${s < 0 ? "l" : "r"}`,
            { height: 0.42, diameterTop: 0.03, diameterBottom: 0.1, tessellation: 6 },
            this.scene,
          ),
        );
        horn.parent = root;
        horn.position.set(s * 0.22, 1.82, 0.04);
        horn.rotation.set(-0.25, 0, s * -0.45);
        horn.material = this.matHornBone;
      }

      const leftArm = this.trackMesh(
        CreateBox(`${tag}-arm-l`, { width: 0.18, height: 0.66, depth: 0.18 }, this.scene),
      );
      leftArm.parent = root;
      leftArm.position.set(-0.42, 1.08, 0.12);
      leftArm.material = this.matImpSkin;

      const rightArm = this.trackMesh(
        CreateBox(`${tag}-arm-r`, { width: 0.18, height: 0.66, depth: 0.18 }, this.scene),
      );
      rightArm.parent = root;
      rightArm.position.set(0.42, 1.08, 0.12);
      rightArm.material = this.matImpSkin;

      return {
        kind,
        root,
        torso,
        leftArm,
        rightArm,
        metalShield: null,
        energyShield: null,
        defaultTorsoMat: this.matImpSkin,
        hitFlashActive: false,
      };
    }

    if (kind === "shield-soldier-metal" || kind === "shield-soldier-energy") {
      const torso = this.trackMesh(
        CreateBox(`${tag}-torso`, { width: 0.72, height: 0.88, depth: 0.48 }, this.scene),
      );
      torso.parent = root;
      torso.position.set(0, 1.06, 0);
      torso.material = this.matSoldierArmor;

      const head = this.trackMesh(
        CreateSphere(`${tag}-head`, { diameter: 0.4, segments: 8 }, this.scene),
      );
      head.parent = root;
      head.position.set(0, 1.66, 0.04);
      head.material = this.matIronDark;

      const rightArm = this.trackMesh(
        CreateBox(`${tag}-cannon`, { width: 0.22, height: 0.24, depth: 0.62 }, this.scene),
      );
      rightArm.parent = root;
      rightArm.position.set(0.48, 1.08, 0.3);
      rightArm.material = this.matIronDark;

      const metalShield = this.trackMesh(
        CreateBox(`${tag}-metal-shield`, { width: 0.74, height: 1.28, depth: 0.12 }, this.scene),
      );
      metalShield.parent = root;
      metalShield.position.set(-0.26, 0.94, 0.52);
      metalShield.material = this.matSoldierMetalShield;

      const energyShield = this.trackMesh(
        CreateBox(`${tag}-energy-shield`, { width: 0.78, height: 1.32, depth: 0.09 }, this.scene),
      );
      energyShield.parent = root;
      energyShield.position.set(-0.26, 0.94, 0.54);
      energyShield.material = this.matEnergyDome;

      return {
        kind,
        root,
        torso,
        leftArm: null,
        rightArm,
        metalShield,
        energyShield,
        defaultTorsoMat: this.matSoldierArmor,
        hitFlashActive: false,
      };
    }

    if (kind === "hell-knight" || kind === "leader-demon") {
      const isLeader = kind === "leader-demon";
      const s = isLeader ? 1.2 : 1.0;
      const bodyMat = isLeader ? this.matLeaderGoldArmor : this.matKnightArmor;

      const torso = this.trackMesh(
        CreateBox(
          `${tag}-torso`,
          { width: 1.15 * s, height: 1.15 * s, depth: 0.76 * s },
          this.scene,
        ),
      );
      torso.parent = root;
      torso.position.set(0, 1.56 * s, 0);
      torso.material = bodyMat;

      const head = this.trackMesh(
        CreateSphere(`${tag}-head`, { diameter: 0.62 * s, segments: 10 }, this.scene),
      );
      head.parent = root;
      head.position.set(0, 2.28 * s, 0.18 * s);
      head.material = this.matIronDark;

      // Iconic Golden Cross Visor (#FFD166)
      const visorV = this.trackMesh(
        CreateBox(
          `${tag}-visor-v`,
          { width: 0.07 * s, height: 0.34 * s, depth: 0.08 * s },
          this.scene,
        ),
      );
      visorV.parent = root;
      visorV.position.set(0, 2.28 * s, 0.49 * s);
      visorV.material = this.matKnightVisor;

      const visorH = this.trackMesh(
        CreateBox(
          `${tag}-visor-h`,
          { width: 0.28 * s, height: 0.07 * s, depth: 0.08 * s },
          this.scene,
        ),
      );
      visorH.parent = root;
      visorH.position.set(0, 2.34 * s, 0.49 * s);
      visorH.material = this.matKnightVisor;

      const leftArm = this.trackMesh(
        CreateBox(
          `${tag}-arm-l`,
          { width: 0.34 * s, height: 1.05 * s, depth: 0.36 * s },
          this.scene,
        ),
      );
      leftArm.parent = root;
      leftArm.position.set(-0.78 * s, 1.48 * s, 0.18 * s);
      leftArm.material = bodyMat;

      const rightArm = this.trackMesh(
        CreateBox(
          `${tag}-arm-r`,
          { width: 0.34 * s, height: 1.05 * s, depth: 0.36 * s },
          this.scene,
        ),
      );
      rightArm.parent = root;
      rightArm.position.set(0.78 * s, 1.48 * s, 0.18 * s);
      rightArm.material = bodyMat;

      return {
        kind,
        root,
        torso,
        leftArm,
        rightArm,
        metalShield: null,
        energyShield: null,
        defaultTorsoMat: bodyMat,
        hitFlashActive: false,
      };
    }

    if (kind === "mancubus") {
      const torso = this.trackMesh(
        CreateSphere(`${tag}-torso`, { diameter: 2.1, segments: 10 }, this.scene),
      );
      torso.parent = root;
      torso.position.set(0, 1.68, 0);
      torso.scaling.set(1.05, 1.15, 0.92);
      torso.material = this.matMancubusFlesh;

      // Glowing Belly Furnace (#FF8C2B)
      const furnace = this.trackMesh(
        CreateSphere(`${tag}-belly-furnace`, { diameter: 0.62, segments: 8 }, this.scene),
      );
      furnace.parent = root;
      furnace.position.set(0, 1.56, 0.96);
      furnace.material = this.matMancubusFurnace;

      const manifold = this.trackMesh(
        CreateCylinder(
          `${tag}-manifold`,
          { height: 2.1, diameter: 0.66, tessellation: 10 },
          this.scene,
        ),
      );
      manifold.parent = root;
      manifold.position.set(0, 2.75, -0.25);
      manifold.rotation.z = Math.PI * 0.5;
      manifold.material = this.matIronDark;

      const leftArm = this.trackMesh(
        CreateCylinder(
          `${tag}-cannon-l`,
          { height: 1.25, diameter: 0.44, tessellation: 8 },
          this.scene,
        ),
      );
      leftArm.parent = root;
      leftArm.position.set(-1.12, 1.62, 0.46);
      leftArm.rotation.x = Math.PI * 0.46;
      leftArm.material = this.matIronDark;

      const rightArm = this.trackMesh(
        CreateCylinder(
          `${tag}-cannon-r`,
          { height: 1.25, diameter: 0.44, tessellation: 8 },
          this.scene,
        ),
      );
      rightArm.parent = root;
      rightArm.position.set(1.12, 1.62, 0.46);
      rightArm.rotation.x = Math.PI * 0.46;
      rightArm.material = this.matIronDark;

      return {
        kind,
        root,
        torso,
        leftArm,
        rightArm,
        metalShield: null,
        energyShield: null,
        defaultTorsoMat: this.matMancubusFlesh,
        hitFlashActive: false,
      };
    }

    if (kind === "vagary-champion") {
      // Articulated spider chassis + gilded centaur torso + glowing #D8E035 Acid Sac
      const torso = this.trackMesh(
        CreateBox(`${tag}-torso`, { width: 1.6, height: 1.9, depth: 1.2 }, this.scene),
      );
      torso.parent = root;
      torso.position.set(0, 3.05, 0.25);
      torso.material = this.matVagaryBronze;

      const acidSac = this.trackMesh(
        CreateSphere(`${tag}-acid-sac`, { diameter: 1.9, segments: 10 }, this.scene),
      );
      acidSac.parent = root;
      acidSac.position.set(0, 1.45, -0.78);
      acidSac.scaling.set(0.95, 0.85, 1.15);
      acidSac.material = this.matAcidPool;

      const legAngles = [0.65, 2.45, -0.65, -2.45];
      for (let li = 0; li < legAngles.length; li += 1) {
        const a = legAngles[li] ?? 0;
        const leg = this.trackMesh(
          CreateBox(
            `${tag}-leg-${String(li)}`,
            { width: 0.3, height: 2.3, depth: 0.32 },
            this.scene,
          ),
        );
        leg.parent = root;
        leg.position.set(Math.sin(a) * 1.55, 1.05, Math.cos(a) * 1.55);
        leg.rotation.set(Math.cos(a) * 0.45, 0, -Math.sin(a) * 0.45);
        leg.material = this.matVagaryBronze;
      }

      const leftArm = this.trackMesh(
        CreateBox(`${tag}-claw-l`, { width: 0.36, height: 1.4, depth: 0.38 }, this.scene),
      );
      leftArm.parent = root;
      leftArm.position.set(-1.05, 2.95, 0.72);
      leftArm.material = this.matIronDark;

      const rightArm = this.trackMesh(
        CreateCylinder(
          `${tag}-bile-cannon`,
          { height: 1.65, diameter: 0.52, tessellation: 10 },
          this.scene,
        ),
      );
      rightArm.parent = root;
      rightArm.position.set(1.12, 2.98, 0.92);
      rightArm.rotation.x = Math.PI * 0.48;
      rightArm.material = this.matVagaryBronze;

      return {
        kind,
        root,
        torso,
        leftArm,
        rightArm,
        metalShield: null,
        energyShield: null,
        defaultTorsoMat: this.matVagaryBronze,
        hitFlashActive: false,
      };
    }

    // hell-titan: towering 18m obsidian demon colossus w/ magma cracks & war-club
    const torso = this.trackMesh(
      CreateBox(`${tag}-torso`, { width: 5.8, height: 7.4, depth: 4.2 }, this.scene),
    );
    torso.parent = root;
    torso.position.set(0, 11.4, 0);
    torso.material = this.matTitanObsidian;

    const chestFissure = this.trackMesh(
      CreateBox(`${tag}-magma-fissure`, { width: 0.65, height: 5.2, depth: 0.45 }, this.scene),
    );
    chestFissure.parent = root;
    chestFissure.position.set(0, 11.6, 2.15);
    chestFissure.material = this.matRedHalo;

    const head = this.trackMesh(
      CreateSphere(`${tag}-head`, { diameter: 2.8, segments: 10 }, this.scene),
    );
    head.parent = root;
    head.position.set(0, 16.0, 0.7);
    head.material = this.matTitanObsidian;

    for (let s = -1; s <= 1; s += 2) {
      const leg = this.trackMesh(
        CreateBox(
          `${tag}-leg-${s < 0 ? "l" : "r"}`,
          { width: 1.9, height: 7.8, depth: 2.2 },
          this.scene,
        ),
      );
      leg.parent = root;
      leg.position.set(s * 1.7, 3.9, 0);
      leg.material = this.matTitanObsidian;

      const horn = this.trackMesh(
        CreateCylinder(
          `${tag}-horn-${s < 0 ? "l" : "r"}`,
          { height: 3.4, diameterTop: 0.16, diameterBottom: 0.75, tessellation: 6 },
          this.scene,
        ),
      );
      horn.parent = root;
      horn.position.set(s * 2.1, 17.4, 0.5);
      horn.rotation.z = s * -0.58;
      horn.material = this.matHornBone;
    }

    const leftArm = this.trackMesh(
      CreateBox(`${tag}-club-arm`, { width: 1.7, height: 8.6, depth: 1.8 }, this.scene),
    );
    leftArm.parent = root;
    leftArm.position.set(-4.3, 12.6, 1.3);
    leftArm.rotation.x = 0.32;
    leftArm.material = this.matTitanObsidian;

    const rightArm = this.trackMesh(
      CreateBox(`${tag}-arm-r`, { width: 1.6, height: 6.4, depth: 1.7 }, this.scene),
    );
    rightArm.parent = root;
    rightArm.position.set(4.1, 10.6, 1.1);
    rightArm.material = this.matTitanObsidian;

    return {
      kind,
      root,
      torso,
      leftArm,
      rightArm,
      metalShield: null,
      energyShield: null,
      defaultTorsoMat: this.matTitanObsidian,
      hitFlashActive: false,
    };
  }

  private ensureGlbForEnemyRig(rig: EnemyRig, kind: EnemyKind): EnemyGlbAttachment | null {
    const spec = ENEMY_VISUAL_SPECS[kind];
    const existing = rig.glbByModelId.get(spec.modelId);
    if (existing) {
      return existing;
    }
    if (!this.catalog.isLoaded(spec.modelId)) {
      return null;
    }

    const inst = this.catalog.instantiate(spec.modelId, {
      namePrefix: `hb-ent-glb-${spec.modelId}-${String(rig.index)}`,
      maxSimultaneousLights: MAX_SIMULTANEOUS_LIGHTS,
      parent: rig.bodyPivot,
    });
    if (!inst) {
      return null;
    }

    let baseOffsetX = 0;
    let baseOffsetZ = 0;
    if (spec.modelId === "enemy-atlan-titan") {
      // Hide all AtlanMech primitives so only HellTitan renders as the Wave 5 enemy boss
      const atlanMeshes = findNamedChildMeshes(inst.root, "AtlanMech");
      for (let i = 0; i < atlanMeshes.length; i += 1) {
        atlanMeshes[i]?.setEnabled(false);
      }

      // Center HellTitan in inst.root local space (accounting for glTF __root__ 180° Y rotation & scale)
      const titanMeshes = findNamedChildMeshes(inst.root, "HellTitan");
      if (titanMeshes.length > 0) {
        const savedParent = inst.root.parent;
        inst.root.parent = null;
        inst.root.position.set(0, 0, 0);
        inst.root.rotation.set(0, 0, 0);
        inst.root.scaling.set(1, 1, 1);
        inst.root.computeWorldMatrix(true);

        const childNodes = inst.root.getChildTransformNodes(false);
        for (let i = 0; i < childNodes.length; i += 1) {
          childNodes[i]?.computeWorldMatrix(true);
        }

        let minX = Number.POSITIVE_INFINITY;
        let maxX = Number.NEGATIVE_INFINITY;
        let minZ = Number.POSITIVE_INFINITY;
        let maxZ = Number.NEGATIVE_INFINITY;
        for (let i = 0; i < titanMeshes.length; i += 1) {
          const m = titanMeshes[i];
          if (!m) {
            continue;
          }
          m.computeWorldMatrix(true);
          const bi = m.getBoundingInfo();
          bi.update(m.getWorldMatrix());
          const bb = bi.boundingBox;
          if (
            Number.isFinite(bb.minimumWorld.x) &&
            Number.isFinite(bb.maximumWorld.x) &&
            Number.isFinite(bb.minimumWorld.z) &&
            Number.isFinite(bb.maximumWorld.z)
          ) {
            if (bb.minimumWorld.x < minX) {
              minX = bb.minimumWorld.x;
            }
            if (bb.maximumWorld.x > maxX) {
              maxX = bb.maximumWorld.x;
            }
            if (bb.minimumWorld.z < minZ) {
              minZ = bb.minimumWorld.z;
            }
            if (bb.maximumWorld.z > maxZ) {
              maxZ = bb.maximumWorld.z;
            }
          }
        }

        if (Number.isFinite(minX) && Number.isFinite(maxX)) {
          const centerX = (minX + maxX) * 0.5;
          if (Math.abs(centerX) > 0.01) {
            baseOffsetX = -centerX;
          }
        }
        if (Number.isFinite(minZ) && Number.isFinite(maxZ)) {
          const centerZ = (minZ + maxZ) * 0.5;
          if (Math.abs(centerZ) > 0.01) {
            baseOffsetZ = -centerZ;
          }
        }

        inst.root.parent = savedParent;
        inst.root.computeWorldMatrix(true);
      }
    }

    const metalShieldMeshes =
      spec.modelId === "enemy-shield-soldier"
        ? findNamedChildMeshes(inst.root, "MetalArmorShield")
        : [];
    const energyShieldMeshes =
      spec.modelId === "enemy-shield-soldier"
        ? findNamedChildMeshes(inst.root, "EnergyTowerShield")
        : [];
    const acidSacMeshes =
      spec.modelId === "enemy-vagary-boss" ? findNamedChildMeshes(inst.root, "AcidSac") : [];

    // Ensure EnergyTowerShield energy pane reads purely Signal 4 Plasma Blue (#5CD2EB) with zero yellow bleed
    if (spec.modelId === "enemy-shield-soldier") {
      for (let i = 0; i < energyShieldMeshes.length; i += 1) {
        const m = energyShieldMeshes[i];
        if (!m) {
          continue;
        }
        const matName = m.material?.name ?? "";
        const isEnergyPane =
          m.name.includes("_primitive1") || matName.includes("Amber") || matName.includes("Energy");
        if (!isEnergyPane) {
          continue;
        }
        if (m instanceof InstancedMesh) {
          if (m.sourceMesh.material !== this.matEnergyTowerPane) {
            m.sourceMesh.material = this.matEnergyTowerPane;
          }
        } else if (m.material !== this.matEnergyTowerPane) {
          m.material = this.matEnergyTowerPane;
        }
      }
    }

    // Stop any auto-started glTF AnimationGroups so enemy AI state drives playback deterministically
    for (let i = 0; i < inst.animationGroups.length; i += 1) {
      inst.animationGroups[i]?.stop();
    }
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
    const hasSkeletalRig =
      inst.skeletons.length > 0 && (animIdle !== null || animWalk !== null || animAttack !== null);

    const isTitan = spec.modelId === "enemy-atlan-titan";
    const isVagary = spec.modelId === "enemy-vagary-boss";
    // When skeletally rigged, keep glTF rotationQuaternion tracks intact and let AnimationGroups drive limbs
    const joints: EnemyGlbJoints = hasSkeletalRig
      ? EMPTY_GLB_JOINTS
      : {
          torso: isTitan ? bindJoint(inst.root, "HellTitanTorso") : bindJoint(inst.root, "Torso"),
          head: isTitan ? bindJoint(inst.root, "HellTitanHead") : bindJoint(inst.root, "Head"),
          leftArm: isTitan
            ? bindJoint(inst.root, "HellTitanLeftArm")
            : bindJoint(inst.root, "LeftArm"),
          rightArm: isTitan
            ? bindJoint(inst.root, "HellTitanRightArm")
            : bindJoint(inst.root, "RightArm"),
          leftLeg: isTitan
            ? bindJoint(inst.root, "HellTitanLeftLeg")
            : bindJoint(inst.root, "LeftLeg"),
          rightLeg: isTitan
            ? bindJoint(inst.root, "HellTitanRightLeg")
            : bindJoint(inst.root, "RightLeg"),
          spiderLegFL: isVagary ? bindJoint(inst.root, "SpiderLegFL") : null,
          spiderLegFR: isVagary ? bindJoint(inst.root, "SpiderLegFR") : null,
          spiderLegBL: isVagary ? bindJoint(inst.root, "SpiderLegBL") : null,
          spiderLegBR: isVagary ? bindJoint(inst.root, "SpiderLegBR") : null,
          acidSac: isVagary ? bindJoint(inst.root, "AcidSac") : null,
          mandibles: isVagary ? bindJoint(inst.root, "Mandibles") : null,
        };

    const attachment: EnemyGlbAttachment = {
      modelId: spec.modelId,
      instance: inst,
      joints,
      hasSkeletalRig,
      animIdle,
      animWalk,
      animAttack,
      activeAnimClip: "none",
      animPhaseSeeded: false,
      lastEnemyId: null,
      metalShieldMeshes,
      energyShieldMeshes,
      acidSacMeshes,
      baseOffsetX,
      baseOffsetZ,
    };

    rig.glbByModelId.set(spec.modelId, attachment);
    rig.glbList.push(attachment);
    this.modelInstances.push(inst);

    // Register solid hero enemy/boss body meshes as directional shadow casters
    const glbMeshes = inst.root.getChildMeshes(false);
    for (let i = 0; i < glbMeshes.length; i += 1) {
      const m = glbMeshes[i];
      if (!m) {
        continue;
      }
      if (isTitan && m.name.includes("AtlanMech")) {
        continue;
      }
      if (m.name.includes("EnergyTowerShield")) {
        continue;
      }
      this.registerShadowCasterMesh(m);
    }

    return attachment;
  }

  private acquireEnemyRig(enemyId: number, kind: EnemyKind): EnemyRig | null {
    // 1. Prefer the rig already bound to this exact enemyId for temporal animation continuity
    for (let i = 0; i < this.enemyPool.length; i += 1) {
      const rig = this.enemyPool[i];
      if (rig && !rig.inUse && rig.activeEnemyId === enemyId && rig.activeKind === kind) {
        return rig;
      }
    }
    // 2. Prefer an unused, non-collapsing rig that already owns the exact fallback kind
    for (let i = 0; i < this.enemyPool.length; i += 1) {
      const rig = this.enemyPool[i];
      if (rig && !rig.inUse && rig.deathCollapseTimer <= 0 && rig.fallbacks.has(kind)) {
        return rig;
      }
    }
    // 3. Reclaim a collapsing rig that owns the exact kind if pool is full
    for (let i = 0; i < this.enemyPool.length; i += 1) {
      const rig = this.enemyPool[i];
      if (rig && !rig.inUse && rig.fallbacks.has(kind)) {
        return rig;
      }
    }
    // 4. Fallback to any unused rig (never allocates in normal waves)
    for (let i = 0; i < this.enemyPool.length; i += 1) {
      const rig = this.enemyPool[i];
      if (rig && !rig.inUse) {
        if (!rig.fallbacks.has(kind)) {
          const fb = this.buildEnemyFallbackBody(rig.bodyPivot, kind, rig.index);
          fb.root.setEnabled(false);
          rig.fallbacks.set(kind, fb);
          rig.fallbackList.push(fb);
        }
        return rig;
      }
    }
    return null;
  }

  private hideRigOverlays(rig: EnemyRig): void {
    if (rig.telegraphOrbGreen.isEnabled()) {
      rig.telegraphOrbGreen.setEnabled(false);
      rig.telegraphRingGreen.setEnabled(false);
    }
    if (rig.telegraphOrbRed.isEnabled()) {
      rig.telegraphOrbRed.setEnabled(false);
      rig.telegraphRingRed.setEnabled(false);
    }
    rig.lastTelegraph = "none";

    if (rig.lastSuperheatTier !== 0) {
      rig.lastSuperheatTier = 0;
      for (let i = 0; i < rig.superheatWarmEmbers.length; i += 1) {
        rig.superheatWarmEmbers[i]?.setEnabled(false);
      }
      for (let i = 0; i < rig.superheatHotEmbers.length; i += 1) {
        rig.superheatHotEmbers[i]?.setEnabled(false);
      }
    }
    if (rig.lastHitSparksEnabled) {
      rig.lastHitSparksEnabled = false;
      for (let i = 0; i < rig.hitSparks.length; i += 1) {
        rig.hitSparks[i]?.setEnabled(false);
      }
    }
    if (rig.energyShieldDome.isEnabled()) {
      rig.energyShieldDome.setEnabled(false);
    }
    if (rig.moraleShieldDome.isEnabled()) {
      rig.moraleShieldDome.setEnabled(false);
      rig.moraleShieldRing.setEnabled(false);
    }
    if (rig.dazeHalo.isEnabled()) {
      rig.dazeHalo.setEnabled(false);
    }
    if (rig.burnAura.isEnabled()) {
      rig.burnAura.setEnabled(false);
    }
    if (rig.shockRing.isEnabled()) {
      rig.shockRing.setEnabled(false);
    }
  }

  private syncEnemies(
    enemies: readonly EnemyState[],
    clock: number,
    dtSec: number,
    isTitle: boolean,
  ): void {
    for (let i = 0; i < this.enemyPool.length; i += 1) {
      const rig = this.enemyPool[i];
      if (rig) {
        rig.inUse = false;
      }
    }

    if (isTitle) {
      for (let i = 0; i < this.enemyPool.length; i += 1) {
        const rig = this.enemyPool[i];
        if (!rig) {
          continue;
        }
        this.stopRigAnimations(rig);
        rig.deathCollapseTimer = 0;
        rig.activeEnemyId = null;
        if (rig.root.isEnabled()) {
          rig.root.setEnabled(false);
        }
      }
      return;
    }

    for (let i = 0; i < enemies.length; i += 1) {
      const e = enemies[i];
      if (!e || e.aiState === "dead" || e.hp <= 0) {
        continue;
      }
      const rig = this.acquireEnemyRig(e.id, e.kind);
      if (!rig) {
        continue;
      }
      rig.inUse = true;
      rig.activeEnemyId = e.id;
      rig.activeKind = e.kind;
      rig.deathCollapseTimer = 0;
      this.syncSingleEnemyRig(rig, e, clock);
    }

    // Trigger brief 0.42s physical topple collapse for previously-live enemies that just died
    let activeCollapses = 0;
    for (let i = 0; i < this.enemyPool.length; i += 1) {
      const rig = this.enemyPool[i];
      if (!rig || rig.inUse) {
        continue;
      }
      if (
        rig.activeEnemyId !== null &&
        rig.deathCollapseTimer <= 0 &&
        dtSec > 0 &&
        enemies.length > 0 &&
        activeCollapses < MAX_DEATH_COLLAPSES
      ) {
        rig.deathCollapseTimer = DEATH_COLLAPSE_DURATION_SEC;
        rig.activeEnemyId = null;
        this.stopRigAnimations(rig);
        this.hideRigOverlays(rig);
      }

      if (rig.deathCollapseTimer > 0 && dtSec > 0) {
        rig.deathCollapseTimer = Math.max(0, rig.deathCollapseTimer - dtSec);
        if (rig.deathCollapseTimer > 0 && activeCollapses < MAX_DEATH_COLLAPSES) {
          activeCollapses += 1;
          const progress = 1 - rig.deathCollapseTimer / DEATH_COLLAPSE_DURATION_SEC;
          const eased = progress * progress;
          rig.bodyPivot.rotation.set(-eased * 1.45, 0, eased * 0.22);
          rig.bodyPivot.position.set(0, -eased * 0.35, -eased * 0.28);
          continue;
        }
      }

      this.stopRigAnimations(rig);
      rig.deathCollapseTimer = 0;
      rig.activeEnemyId = null;
      if (rig.root.isEnabled()) {
        rig.root.setEnabled(false);
      }
    }
  }

  private syncSingleEnemyRig(rig: EnemyRig, e: EnemyState, clock: number): void {
    if (!rig.root.isEnabled()) {
      rig.root.setEnabled(true);
    }

    const spec = ENEMY_VISUAL_SPECS[e.kind];
    const h = Math.max(0.5, e.height);
    const r = Math.max(0.35, e.radius);

    // Position & facing
    rig.root.position.set(e.x, e.y, e.z);
    rig.root.rotation.y = e.yaw;

    // Resolve .glb attachment before computing bodyPivot motion so skeletally rigged enemies
    // keep their feet strictly grounded (ZERO rigid-mesh bobbing!).
    const glb = this.ensureGlbForEnemyRig(rig, e.kind);
    const usingGlb = glb !== null;
    const usingSkeletalRig = usingGlb && glb.hasSkeletalRig;

    // Grounded contact shadow disc
    rig.shadow.scaling.set(r * 1.18, r * 1.18, 1);

    // Rigid walk bob applies ONLY to unrigged fallbacks; skeletally rigged enemies drive real strides
    const walkBob =
      !usingSkeletalRig && e.aiState === "advance"
        ? Math.abs(Math.sin(e.walkPhase)) * (e.kind === "hell-titan" ? 0.25 : 0.08)
        : 0;
    const isEmbedded = e.aiState === "embedded";
    const isDazed = e.dazeTimer > 0 || e.aiState === "dazed";
    const isStaggered = e.aiState === "staggered" || isEmbedded || isDazed;
    const hitFlash = e.hitFlashTimer > 0;
    const lungeZ = e.aiState === "attack" ? r * (usingSkeletalRig ? 0.14 : 0.22) : 0;
    const hitRecoilZ = hitFlash ? -Math.min(0.14, r * 0.12) : 0;
    const wobble = isEmbedded
      ? Math.sin(clock * 28) * 0.09
      : isStaggered
        ? Math.sin(clock * 12) * 0.06
        : 0;

    rig.bodyPivot.position.set(0, walkBob, lungeZ + hitRecoilZ);
    rig.bodyPivot.rotation.set(isStaggered ? -0.1 : hitFlash ? -0.08 : 0, 0, wobble);

    for (let i = 0; i < rig.glbList.length; i += 1) {
      const att = rig.glbList[i];
      if (!att) {
        continue;
      }
      const shouldEnable = usingGlb && att.modelId === spec.modelId;
      if (att.instance.root.isEnabled() !== shouldEnable) {
        att.instance.root.setEnabled(shouldEnable);
      }
      if (!shouldEnable) {
        this.stopAttachmentAnimations(att);
        continue;
      }
      const scale = h / spec.glbTargetHeight;
      att.instance.root.scaling.set(scale, scale, scale);
      att.instance.root.position.set(att.baseOffsetX * scale, 0, att.baseOffsetZ * scale);

      // Shield Soldier variant sub-mesh toggle across ALL glTF primitives (MetalArmorShield vs EnergyTowerShield)
      if (att.metalShieldMeshes.length > 0) {
        const showMetal = e.kind === "shield-soldier-metal" && e.metalArmor > 0;
        for (let mIdx = 0; mIdx < att.metalShieldMeshes.length; mIdx += 1) {
          const mesh = att.metalShieldMeshes[mIdx];
          if (mesh && mesh.isEnabled() !== showMetal) {
            mesh.setEnabled(showMetal);
          }
        }
      }
      if (att.energyShieldMeshes.length > 0) {
        const showEnergy = e.kind === "shield-soldier-energy" && e.energyShield > 0;
        for (let mIdx = 0; mIdx < att.energyShieldMeshes.length; mIdx += 1) {
          const mesh = att.energyShieldMeshes[mIdx];
          if (mesh && mesh.isEnabled() !== showEnergy) {
            mesh.setEnabled(showEnergy);
          }
        }
      }
      // Vagary pulsing Acid Sac weakpoint (joint-driven when bound, fallback to sub-meshes)
      if (!att.joints.acidSac && att.acidSacMeshes.length > 0) {
        const sacPulse = 1 + Math.sin(clock * 6.5) * 0.06;
        for (let mIdx = 0; mIdx < att.acidSacMeshes.length; mIdx += 1) {
          const mesh = att.acidSacMeshes[mIdx];
          if (mesh) {
            mesh.scaling.set(sacPulse, sacPulse, sacPulse);
          }
        }
      }

      if (att.hasSkeletalRig) {
        this.syncSkeletalEnemyAnimation(att, e, isDazed, isStaggered);
      } else {
        // Legacy sub-mesh procedural animation for unrigged/procedural models (zero allocations!)
        this.animateGlbEnemyJoints(att, e, clock, isDazed, isStaggered, isEmbedded);
      }
    }

    const sideSign = e.id % 2 === 0 ? 1 : -1;
    for (let i = 0; i < rig.fallbackList.length; i += 1) {
      const fb = rig.fallbackList[i];
      if (!fb) {
        continue;
      }
      const showFb = !usingGlb && fb.kind === e.kind;
      if (fb.root.isEnabled() !== showFb) {
        fb.root.setEnabled(showFb);
      }
      if (showFb) {
        const fbScale = h / spec.fallbackHeight;
        fb.root.scaling.set(fbScale, fbScale, fbScale);
        if (hitFlash !== fb.hitFlashActive) {
          fb.hitFlashActive = hitFlash;
          fb.torso.material = hitFlash ? this.matHitFlash : fb.defaultTorsoMat;
        }
        // Toggle fallback shield sub-meshes on Shield Soldiers
        if (fb.metalShield) {
          const showMetal = e.kind === "shield-soldier-metal" && e.metalArmor > 0;
          if (fb.metalShield.isEnabled() !== showMetal) {
            fb.metalShield.setEnabled(showMetal);
          }
        }
        if (fb.energyShield) {
          const showEnergy = e.kind === "shield-soldier-energy" && e.energyShield > 0;
          if (fb.energyShield.isEnabled() !== showEnergy) {
            fb.energyShield.setEnabled(showEnergy);
          }
        }
        // Menacing asymmetric battle-ready fallback stance even at t = 0
        fb.torso.rotation.set(
          e.kind === "imp-stalker" ? 0.24 : 0.12,
          0.16 * sideSign,
          0.04 * sideSign,
        );
        const swing =
          e.aiState === "windup-green" || e.aiState === "windup-red"
            ? -0.95
            : e.aiState === "attack"
              ? 0.85
              : Math.sin(e.walkPhase + e.id * 1.1) * 0.28;
        if (fb.leftArm) {
          fb.leftArm.rotation.set(-0.34 + swing, 0, 0.22);
        }
        if (fb.rightArm) {
          fb.rightArm.rotation.set(
            e.kind === "mancubus" || e.kind === "vagary-champion"
              ? Math.PI * 0.44 + swing * 0.15
              : -0.68 - swing * 0.65,
            0,
            -0.16,
          );
        }
      }
    }

    // Tight localized molten impact sparks on Hit Flash (zero floating orange cylinder!)
    if (rig.lastHitSparksEnabled !== hitFlash) {
      rig.lastHitSparksEnabled = hitFlash;
      for (let hIdx = 0; hIdx < rig.hitSparks.length; hIdx += 1) {
        rig.hitSparks[hIdx]?.setEnabled(hitFlash);
      }
    }
    if (hitFlash) {
      const burstProgress = clamp(1 - e.hitFlashTimer / 0.16, 0.12, 1);
      const sparkScale = Math.max(0.25, (1.15 - burstProgress * 0.65) * clamp(r * 0.9, 0.65, 2.2));
      for (let hIdx = 0; hIdx < rig.hitSparks.length; hIdx += 1) {
        const spark = rig.hitSparks[hIdx];
        if (!spark) {
          continue;
        }
        const angle = (hIdx / HIT_SPARKS_PER_RIG) * Math.PI * 2 + e.id * 1.3 + burstProgress * 1.4;
        const spreadR = r * (0.42 + burstProgress * 0.46);
        const sy = h * (0.52 + (hIdx - 1) * 0.1 + burstProgress * 0.08);
        spark.position.set(
          Math.cos(angle) * spreadR,
          sy,
          r * 0.52 + Math.sin(angle) * spreadR * 0.35,
        );
        spark.rotation.set(-0.35 + hIdx * 0.3, angle, hIdx * 0.9);
        spark.scaling.set(sparkScale, sparkScale, sparkScale * 1.35);
      }
    }

    // --- 6 Orthogonal Status & Telegraph Overlays (V4 — all GPU-instanced, zero cylinders!) ---
    // 1. Green Hell Surge vs Molten Red Windup Telegraph
    const teleMode: "none" | "green" | "red" =
      e.aiState === "windup-green" ? "green" : e.aiState === "windup-red" ? "red" : "none";
    if (teleMode !== rig.lastTelegraph) {
      rig.lastTelegraph = teleMode;
      const showGreen = teleMode === "green";
      const showRed = teleMode === "red";
      rig.telegraphOrbGreen.setEnabled(showGreen);
      rig.telegraphRingGreen.setEnabled(showGreen);
      rig.telegraphOrbRed.setEnabled(showRed);
      rig.telegraphRingRed.setEnabled(showRed);
    }
    if (teleMode !== "none") {
      const pulse = 1 + Math.sin(clock * 22) * 0.18;
      const orbY = h * 0.64;
      const orbZ = r + 0.34;
      const orbScale = Math.max(0.95, r * 0.85) * pulse;
      const orb = teleMode === "green" ? rig.telegraphOrbGreen : rig.telegraphOrbRed;
      const ring = teleMode === "green" ? rig.telegraphRingGreen : rig.telegraphRingRed;
      orb.position.set(0, orbY, orbZ);
      orb.scaling.set(orbScale, orbScale, orbScale);
      ring.position.set(0, orbY, orbZ);
      ring.scaling.set(orbScale * 0.82, orbScale * 0.82, orbScale * 0.82);
      ring.rotation.set(Math.PI * 0.5, 0, clock * 5.2);
    }

    // 2. Superheated Metal Rising Molten Embers (replaces ugly translucent cylinder cage!)
    const superheatTier: 0 | 1 | 2 = e.superheated
      ? 2
      : e.metalArmor > 0 && e.armorHeat >= 0.25
        ? 1
        : 0;
    if (superheatTier !== rig.lastSuperheatTier) {
      rig.lastSuperheatTier = superheatTier;
      const showWarm = superheatTier === 1;
      const showHot = superheatTier === 2;
      for (let eIdx = 0; eIdx < rig.superheatWarmEmbers.length; eIdx += 1) {
        rig.superheatWarmEmbers[eIdx]?.setEnabled(showWarm);
      }
      for (let eIdx = 0; eIdx < rig.superheatHotEmbers.length; eIdx += 1) {
        rig.superheatHotEmbers[eIdx]?.setEnabled(showHot);
      }
    }
    if (superheatTier > 0) {
      const activeEmbers = superheatTier === 2 ? rig.superheatHotEmbers : rig.superheatWarmEmbers;
      const orbitSpeed = superheatTier === 2 ? 3.2 : 1.8;
      const riseSpeed = superheatTier === 2 ? 0.95 : 0.58;
      const baseEmberScale = (superheatTier === 2 ? 1.15 : 0.85) * clamp(r * 0.85, 0.7, 2.0);
      for (let eIdx = 0; eIdx < activeEmbers.length; eIdx += 1) {
        const ember = activeEmbers[eIdx];
        if (!ember) {
          continue;
        }
        const cycle = (clock * riseSpeed + eIdx * 0.25 + e.id * 0.17) % 1;
        const angle = (eIdx / SUPERHEAT_EMBERS_PER_RIG) * Math.PI * 2 + clock * orbitSpeed + e.id;
        const orbitR = r * (0.62 + Math.sin(cycle * Math.PI) * 0.22);
        const emberY = h * (0.28 + cycle * 0.72);
        const envelope = cycle < 0.2 ? cycle / 0.2 : cycle > 0.75 ? (1 - cycle) / 0.25 : 1.0;
        const s = Math.max(0.18, baseEmberScale * envelope);
        ember.position.set(Math.cos(angle) * orbitR, emberY, Math.sin(angle) * orbitR);
        ember.rotation.set(clock * 4 + eIdx, angle, clock * 3);
        ember.scaling.set(s, s * 1.45, s);
      }
    }

    // 3. Electric Blue Energy Shield Dome (#5CD2EB / #D6F8FF)
    const showEnergyShield = e.energyShield > 0;
    if (rig.energyShieldDome.isEnabled() !== showEnergyShield) {
      rig.energyShieldDome.setEnabled(showEnergyShield);
    }
    if (showEnergyShield) {
      const overloadPulse = 1 + e.plasmaOverload * 0.15 + Math.sin(clock * 16) * 0.04;
      rig.energyShieldDome.position.set(0, h * 0.52, 0.12);
      rig.energyShieldDome.scaling.set(
        r * 1.15 * overloadPulse,
        h * 0.54 * overloadPulse,
        r * 1.15 * overloadPulse,
      );
    }

    // 4. Golden Morale Shield Dome (#F5B935 / #FFD166) for Leader Demon
    const showMorale = e.moraleShieldActive;
    if (rig.moraleShieldDome.isEnabled() !== showMorale) {
      rig.moraleShieldDome.setEnabled(showMorale);
      rig.moraleShieldRing.setEnabled(showMorale);
    }
    if (showMorale) {
      const mPulse = 1 + Math.sin(clock * 7.5) * 0.05;
      rig.moraleShieldDome.position.set(0, h * 0.52, 0);
      rig.moraleShieldDome.scaling.set(r * 1.25 * mPulse, h * 0.55 * mPulse, r * 1.25 * mPulse);
      rig.moraleShieldRing.position.set(0, h * 0.52, 0);
      rig.moraleShieldRing.scaling.set(r * 1.28 * mPulse, r * 1.28 * mPulse, r * 1.28 * mPulse);
      rig.moraleShieldRing.rotation.set(0.35, clock * 2.4, 0.25);
    }

    // 5. Violet / Purple Dazed Halo (#B25CFF) above head (Glory Strike ready!)
    const showDaze = isDazed || isStaggered;
    if (rig.dazeHalo.isEnabled() !== showDaze) {
      rig.dazeHalo.setEnabled(showDaze);
    }
    if (showDaze) {
      const dazeScale = (isDazed ? 1.08 : 0.82) * Math.max(0.85, r * 0.9);
      rig.dazeHalo.position.set(0, h + 0.22 + Math.sin(clock * 8) * 0.05, 0);
      rig.dazeHalo.scaling.set(dazeScale, dazeScale, dazeScale);
      rig.dazeHalo.rotation.set(0.24, clock * (isDazed ? 6.5 : 4.2), 0);
    }

    // 6. Burning & Shocked status overlays
    const showBurn = e.burningTimer > 0;
    if (rig.burnAura.isEnabled() !== showBurn) {
      rig.burnAura.setEnabled(showBurn);
    }
    if (showBurn) {
      const f = 0.88 + Math.sin(clock * 22 + e.id) * 0.18;
      rig.burnAura.position.set(0, h * 0.55, 0);
      rig.burnAura.scaling.set(r * 0.9 * f, h * 0.45 * f, r * 0.9 * f);
    }

    const showShock = e.shockedTimer > 0;
    if (rig.shockRing.isEnabled() !== showShock) {
      rig.shockRing.setEnabled(showShock);
    }
    if (showShock) {
      const sPulse = 1 + Math.sin(clock * 32) * 0.12;
      rig.shockRing.position.set(0, h * 0.52, 0);
      rig.shockRing.scaling.set(r * 1.1 * sPulse, r * 1.1 * sPulse, r * 1.1 * sPulse);
      rig.shockRing.rotation.set(Math.sin(clock * 14) * 0.7, clock * 8, 0.4);
    }
  }

  private stopAttachmentAnimations(att: EnemyGlbAttachment): void {
    if (att.activeAnimClip === "none") {
      return;
    }
    stopAndResetAnimGroup(att.animIdle);
    if (att.animWalk !== att.animIdle) {
      stopAndResetAnimGroup(att.animWalk);
    }
    if (att.animAttack !== att.animIdle && att.animAttack !== att.animWalk) {
      stopAndResetAnimGroup(att.animAttack);
    }
    att.activeAnimClip = "none";
    att.animPhaseSeeded = false;
    att.lastEnemyId = null;
  }

  private stopRigAnimations(rig: EnemyRig): void {
    for (let i = 0; i < rig.glbList.length; i += 1) {
      const att = rig.glbList[i];
      if (att) {
        this.stopAttachmentAnimations(att);
      }
    }
  }

  private syncSkeletalEnemyAnimation(
    att: EnemyGlbAttachment,
    e: EnemyState,
    isDazed: boolean,
    isStaggered: boolean,
  ): void {
    if (att.lastEnemyId !== e.id) {
      att.lastEnemyId = e.id;
      att.animPhaseSeeded = false;
    }

    const isAttacking =
      e.aiState === "windup-green" || e.aiState === "windup-red" || e.aiState === "attack";
    const isMoving = e.aiState === "advance";

    let desired: "idle" | "walk" | "attack";
    if (isAttacking && att.animAttack !== null) {
      desired = "attack";
    } else if (isMoving && att.animWalk !== null) {
      desired = "walk";
    } else if (att.animIdle !== null) {
      desired = "idle";
    } else if (att.animWalk !== null) {
      desired = "walk";
    } else {
      desired = "attack";
    }

    let targetSpeed = 1.0;
    if (desired === "walk") {
      if (e.kind === "imp-stalker") {
        targetSpeed = 1.45;
      } else if (e.kind === "hell-knight" || e.kind === "leader-demon") {
        targetSpeed = 1.25;
      } else if (e.kind === "vagary-champion") {
        targetSpeed = 1.2;
      } else if (e.kind === "mancubus") {
        targetSpeed = 0.95;
      } else if (e.kind === "hell-titan") {
        targetSpeed = 0.85;
      } else {
        targetSpeed = 1.1;
      }
    } else if (desired === "attack") {
      targetSpeed =
        e.kind === "imp-stalker" || e.kind === "hell-knight" || e.kind === "leader-demon"
          ? 1.15
          : e.kind === "hell-titan"
            ? 0.95
            : 1.05;
    } else if (isDazed || isStaggered) {
      targetSpeed = 0.65;
    }

    const targetClip =
      desired === "attack" ? att.animAttack : desired === "walk" ? att.animWalk : att.animIdle;
    if (!targetClip) {
      return;
    }

    if (desired !== att.activeAnimClip) {
      const prevClip =
        att.activeAnimClip === "attack"
          ? att.animAttack
          : att.activeAnimClip === "walk"
            ? att.animWalk
            : att.activeAnimClip === "idle"
              ? att.animIdle
              : null;
      if (prevClip && prevClip !== targetClip) {
        prevClip.stop();
      }
      const shouldLoop = desired !== "attack";
      targetClip.speedRatio = targetSpeed;
      targetClip.start(shouldLoop, targetSpeed);

      // Deterministically stagger initial Idle/Walk frame per enemy ID so demon hordes never step in lockstep
      if (!att.animPhaseSeeded && desired !== "attack") {
        const from = Number.isFinite(targetClip.from) ? targetClip.from : 0;
        const to = Number.isFinite(targetClip.to) ? targetClip.to : 0;
        const span = to - from;
        if (span > 0 && typeof targetClip.goToFrame === "function") {
          const phaseFrac = (((e.id * 0.37) % 1) + 1) % 1;
          targetClip.goToFrame(from + span * phaseFrac);
        }
        att.animPhaseSeeded = true;
      }
      att.activeAnimClip = desired;
    } else {
      targetClip.speedRatio = targetSpeed;
      if (desired === "attack" && !targetClip.isPlaying && e.aiState === "attack") {
        targetClip.start(false, targetSpeed);
      }
    }
  }

  private animateGlbEnemyJoints(
    att: EnemyGlbAttachment,
    e: EnemyState,
    clock: number,
    isDazed: boolean,
    isStaggered: boolean,
    isEmbedded: boolean,
  ): void {
    const j = att.joints;
    const isMoving = e.aiState === "advance";
    const isWindup = e.aiState === "windup-green" || e.aiState === "windup-red";
    const isAttack = e.aiState === "attack";
    const isHit = e.hitFlashTimer > 0;
    const windupProgress = isWindup ? clamp(1 - e.stateTimer / 0.85, 0.35, 1) : 0;
    const sideSign = e.id % 2 === 0 ? 1 : -1;
    const phaseShift = e.id * 1.37;

    // 1. Vagary Champion (Asymmetric 4-leg arachnid stance even at t=0, pulsing AcidSac, raised pincers)
    if (e.kind === "vagary-champion") {
      const skitter = isMoving
        ? Math.sin(e.walkPhase * 1.4 + phaseShift)
        : Math.sin(clock * 2.2 + phaseShift) * 0.18;
      const legAmp = isMoving ? 0.36 : 0.14;

      if (j.spiderLegFL) {
        if (isWindup) {
          j.spiderLegFL.node.rotation.set(
            j.spiderLegFL.baseRotX - 0.56 * windupProgress,
            j.spiderLegFL.baseRotY,
            j.spiderLegFL.baseRotZ + 0.28 * windupProgress,
          );
        } else {
          j.spiderLegFL.node.rotation.set(
            j.spiderLegFL.baseRotX - 0.24 + skitter * legAmp,
            j.spiderLegFL.baseRotY,
            j.spiderLegFL.baseRotZ + 0.16 + Math.abs(skitter) * 0.14,
          );
        }
      }
      if (j.spiderLegFR) {
        if (isWindup) {
          j.spiderLegFR.node.rotation.set(
            j.spiderLegFR.baseRotX - 0.44 * windupProgress,
            j.spiderLegFR.baseRotY,
            j.spiderLegFR.baseRotZ - 0.24 * windupProgress,
          );
        } else {
          j.spiderLegFR.node.rotation.set(
            j.spiderLegFR.baseRotX + 0.16 - skitter * legAmp,
            j.spiderLegFR.baseRotY,
            j.spiderLegFR.baseRotZ - 0.12 - Math.abs(skitter) * 0.14,
          );
        }
      }
      if (j.spiderLegBL) {
        j.spiderLegBL.node.rotation.set(
          j.spiderLegBL.baseRotX + 0.22 - skitter * legAmp,
          j.spiderLegBL.baseRotY,
          j.spiderLegBL.baseRotZ + 0.14 + Math.abs(skitter) * 0.12,
        );
      }
      if (j.spiderLegBR) {
        j.spiderLegBR.node.rotation.set(
          j.spiderLegBR.baseRotX - 0.14 + skitter * legAmp,
          j.spiderLegBR.baseRotY,
          j.spiderLegBR.baseRotZ - 0.18 - Math.abs(skitter) * 0.12,
        );
      }

      if (j.acidSac) {
        const sacFreq = isWindup ? 13 : 5.5;
        const sacAmp = isWindup ? 0.15 : 0.11;
        const pulse = 1 + Math.sin(clock * sacFreq) * sacAmp;
        const invY = 1 - (pulse - 1) * 0.45;
        j.acidSac.node.scaling.set(
          j.acidSac.baseScaleX * pulse,
          j.acidSac.baseScaleY * invY,
          j.acidSac.baseScaleZ * pulse,
        );
      }

      if (j.mandibles) {
        const snap = 0.14 + Math.sin(clock * (isWindup ? 18 : 7.5)) * (isWindup ? 0.3 : 0.16);
        j.mandibles.node.rotation.set(
          j.mandibles.baseRotX + snap,
          j.mandibles.baseRotY + snap * 0.35,
          j.mandibles.baseRotZ,
        );
      }

      let torsoPitch = isWindup ? -0.18 * windupProgress : isAttack ? 0.28 : 0.14;
      const torsoYaw = 0.16 + skitter * 0.08;
      const torsoRoll = isDazed ? Math.sin(clock * 5) * 0.12 : -0.05;
      if (isDazed) {
        torsoPitch = 0.28;
      } else if (isStaggered || isEmbedded) {
        torsoPitch = -0.28;
      }
      if (isHit) {
        torsoPitch -= 0.15;
      }
      if (j.torso) {
        const heave = isMoving ? Math.abs(skitter) * 0.08 : Math.sin(clock * 3.2) * 0.03;
        j.torso.node.position.set(j.torso.basePosX, j.torso.basePosY + heave, j.torso.basePosZ);
        j.torso.node.rotation.set(
          j.torso.baseRotX + torsoPitch,
          j.torso.baseRotY + torsoYaw,
          j.torso.baseRotZ + torsoRoll,
        );
      }
      if (j.head) {
        j.head.node.rotation.set(
          j.head.baseRotX +
            (isDazed ? 0.3 : isHit ? -0.2 : isWindup ? -0.14 * windupProgress : -0.1),
          j.head.baseRotY - torsoYaw * 0.45,
          j.head.baseRotZ + (isDazed ? Math.sin(clock * 7.5) * 0.22 : 0),
        );
      }
      // Raised asymmetric front pincers & bile-cannon arms even at idle
      if (j.leftArm) {
        const lPitch = isWindup
          ? -(0.92 + windupProgress * 0.5)
          : isAttack
            ? 0.65
            : isDazed
              ? 0.25
              : -0.58 - skitter * 0.24;
        j.leftArm.node.rotation.set(
          j.leftArm.baseRotX + lPitch,
          j.leftArm.baseRotY + 0.12,
          j.leftArm.baseRotZ + 0.2,
        );
      }
      if (j.rightArm) {
        const rPitch = isWindup
          ? -(1.02 + windupProgress * 0.52)
          : isAttack
            ? 0.55
            : isDazed
              ? 0.25
              : -0.82 + skitter * 0.2;
        j.rightArm.node.rotation.set(
          j.rightArm.baseRotX + rPitch,
          j.rightArm.baseRotY - 0.14,
          j.rightArm.baseRotZ - 0.14,
        );
      }
      return;
    }

    // 2. Hell Titan & Bipedal Humanoid Demons — menacing asymmetric combat stances even at t = 0
    const isTitan = e.kind === "hell-titan";
    const isImp = e.kind === "imp-stalker";
    const isMancubus = e.kind === "mancubus";
    const isShieldSoldier = e.kind === "shield-soldier-metal" || e.kind === "shield-soldier-energy";
    const hasActiveShield =
      (e.kind === "shield-soldier-metal" && e.metalArmor > 0) ||
      (e.kind === "shield-soldier-energy" && e.energyShield > 0);

    // Base staggered combat stride so zero enemies ever stand in symmetrical A-pose at t = 0
    const stanceStrideL = isImp
      ? 0.26 * sideSign
      : isShieldSoldier
        ? 0.22
        : isTitan
          ? 0.18
          : isMancubus
            ? 0.18 * sideSign
            : 0.22 * sideSign;
    const stanceStrideR = isImp
      ? -0.24 * sideSign
      : isShieldSoldier
        ? -0.2
        : isTitan
          ? -0.18
          : isMancubus
            ? -0.16 * sideSign
            : -0.24 * sideSign;

    const stride = isMoving
      ? Math.sin(e.walkPhase + phaseShift)
      : Math.sin(clock * 1.9 + phaseShift) * 0.08;
    const strideAmp = isTitan ? 0.42 : isMancubus ? 0.34 : isImp ? 0.52 : 0.44;

    if (j.leftLeg) {
      j.leftLeg.node.rotation.set(
        j.leftLeg.baseRotX + stanceStrideL + stride * strideAmp,
        j.leftLeg.baseRotY + 0.08,
        j.leftLeg.baseRotZ + 0.05,
      );
    }
    if (j.rightLeg) {
      j.rightLeg.node.rotation.set(
        j.rightLeg.baseRotX + stanceStrideR - stride * strideAmp,
        j.rightLeg.baseRotY - 0.08,
        j.rightLeg.baseRotZ - 0.05,
      );
    }

    // Torso combat lean, ±0.16..0.18 rad asymmetric twist, windup arch, attack lunge, stagger recoil
    const bounceAmp = isTitan ? 0.55 : 0.075;
    const torsoBounce = isMoving
      ? Math.abs(stride) * bounceAmp
      : Math.sin(clock * 2.6 + phaseShift) * (isTitan ? 0.16 : 0.025);

    const basePitch = isImp
      ? 0.28
      : isShieldSoldier
        ? 0.12
        : isMancubus
          ? 0.14
          : isTitan
            ? 0.12
            : 0.16;
    const baseYaw = isShieldSoldier
      ? 0.18
      : isTitan
        ? -0.16
        : isImp
          ? 0.18 * sideSign
          : isMancubus
            ? 0.15 * sideSign
            : -0.18 * sideSign;
    const baseRoll = isImp ? 0.06 * sideSign : isShieldSoldier ? 0.04 : -0.05 * sideSign;

    let torsoPitch = basePitch;
    let torsoYaw = baseYaw + (isMoving ? stride * 0.1 : Math.sin(clock * 1.4 + phaseShift) * 0.03);
    let torsoRoll = baseRoll;

    if (isDazed) {
      torsoPitch = 0.28;
      torsoRoll = Math.sin(clock * 4.8 + phaseShift) * 0.12;
    } else if (isEmbedded || isStaggered) {
      torsoPitch = -0.32;
      torsoRoll = Math.sin(clock * 14 + phaseShift) * 0.08;
    } else if (isWindup) {
      torsoPitch = -0.18 * windupProgress;
      torsoYaw = -0.18 * windupProgress;
    } else if (isAttack) {
      torsoPitch = 0.28;
      torsoYaw = 0.2;
    }
    if (isHit) {
      torsoPitch -= isTitan ? 0.22 : 0.16;
    }

    if (j.torso) {
      j.torso.node.position.set(j.torso.basePosX, j.torso.basePosY + torsoBounce, j.torso.basePosZ);
      j.torso.node.rotation.set(
        j.torso.baseRotX + torsoPitch,
        j.torso.baseRotY + torsoYaw,
        j.torso.baseRotZ + torsoRoll,
      );
    }

    // Head tracking counter-pitch (predatory locked gaze), recoil & dazed droop
    if (j.head) {
      let headPitch = isDazed
        ? 0.34
        : isEmbedded || isStaggered
          ? -0.24
          : isWindup
            ? -0.22 * windupProgress
            : isAttack
              ? 0.14
              : isImp
                ? -0.18
                : -0.08;
      const headYaw = isHit ? Math.sin(clock * 32 + e.id) * 0.16 : -torsoYaw * 0.5;
      const headRoll = isDazed
        ? Math.sin(clock * 7 + e.id) * 0.22
        : isStaggered
          ? Math.sin(clock * 14 + e.id) * 0.14
          : -baseRoll * 0.5;
      if (isHit) {
        headPitch -= 0.18;
      }
      j.head.node.rotation.set(
        j.head.baseRotX + headPitch,
        j.head.baseRotY + headYaw,
        j.head.baseRotZ + headRoll,
      );
    }

    // Asymmetric battle-ready arms: weapon arm cocked forward/raised, shield arm angled across chest
    const baseRightArmPitch = isMancubus
      ? -0.78
      : isShieldSoldier
        ? -0.76
        : isImp
          ? -0.72
          : isTitan
            ? -0.64
            : -0.64;
    const baseRightArmRoll = isImp ? -0.2 : isShieldSoldier ? -0.1 : isMancubus ? -0.12 : -0.16;
    const baseLeftArmPitch =
      isShieldSoldier && hasActiveShield
        ? -0.58
        : isMancubus
          ? -0.52
          : isImp
            ? -0.36
            : isTitan
              ? -0.32
              : -0.28;
    const baseLeftArmRoll =
      isShieldSoldier && hasActiveShield ? 0.22 : isImp ? 0.26 : isMancubus ? 0.14 : 0.2;

    let rightArmPitch = baseRightArmPitch + stride * 0.32;
    let rightArmRoll = baseRightArmRoll;
    let leftArmPitch =
      baseLeftArmPitch - stride * (isShieldSoldier && hasActiveShield ? 0.12 : 0.32);
    let leftArmRoll = baseLeftArmRoll;

    if (isWindup) {
      // Overhead war-club / melee / cast windup (< -1.0 rad)
      rightArmPitch = isTitan ? -(1.15 + windupProgress * 0.48) : -(0.98 + windupProgress * 0.58);
      rightArmRoll = -0.18 * windupProgress;
      leftArmPitch =
        isShieldSoldier && hasActiveShield
          ? -0.54
          : isTitan
            ? -(0.72 + windupProgress * 0.42)
            : -(0.7 + windupProgress * 0.38);
      leftArmRoll = 0.16 * windupProgress;
    } else if (isAttack) {
      rightArmPitch = isTitan ? 0.68 : 0.78;
      leftArmPitch = isShieldSoldier && hasActiveShield ? -0.42 : isTitan ? 0.52 : 0.38;
    } else if (isDazed) {
      rightArmPitch = 0.24;
      leftArmPitch = 0.24;
    } else if (isEmbedded || isStaggered) {
      rightArmPitch = -0.52;
      leftArmPitch = -0.46;
    }

    if (isHit) {
      rightArmPitch -= 0.16;
      leftArmPitch -= 0.14;
    }

    if (j.rightArm) {
      j.rightArm.node.rotation.set(
        j.rightArm.baseRotX + rightArmPitch,
        j.rightArm.baseRotY - 0.1,
        j.rightArm.baseRotZ + rightArmRoll,
      );
    }
    if (j.leftArm) {
      j.leftArm.node.rotation.set(
        j.leftArm.baseRotX + leftArmPitch,
        j.leftArm.baseRotY + (isShieldSoldier && hasActiveShield ? 0.28 : 0.08),
        j.leftArm.baseRotZ + leftArmRoll,
      );
    }
  }

  private buildProjectilePool(): void {
    for (let i = 0; i < MAX_PROJECTILE_POOL; i += 1) {
      const root = this.trackNode(new TransformNode(`hb-proj-${String(i)}`, this.scene));
      root.setEnabled(false);

      // Compact luminous energy core (no giant opaque flat-color ball!)
      const core = this.trackMesh(
        CreateSphere(`hb-proj-core-${String(i)}`, { diameter: 0.26, segments: 8 }, this.scene),
      );
      core.parent = root;
      core.material = this.matRedCore;

      // Soft radial-alpha billboarded glow sprite halo
      const halo = this.trackMesh(
        CreatePlane(`hb-proj-halo-${String(i)}`, { size: 1.32 }, this.scene),
      );
      halo.parent = root;
      halo.billboardMode = Mesh.BILLBOARDMODE_ALL;
      halo.material = this.matProjHaloRed;

      // Sleek thin translucent energy rune ring
      const runeRing = this.trackMesh(
        CreateTorus(
          `hb-proj-ring-${String(i)}`,
          { diameter: 0.82, thickness: 0.036, tessellation: 18 },
          this.scene,
        ),
      );
      runeRing.parent = root;
      runeRing.material = this.matParryRing;
      runeRing.setEnabled(false);

      const boltBody = this.trackMesh(
        CreateCylinder(
          `hb-proj-bolt-${String(i)}`,
          { height: 1.1, diameterTop: 0.06, diameterBottom: 0.22, tessellation: 6 },
          this.scene,
        ),
      );
      boltBody.parent = root;
      boltBody.rotation.x = Math.PI * 0.5;
      boltBody.material = this.matParryCore;
      boltBody.setEnabled(false);

      this.projectilePool.push({
        root,
        core,
        halo,
        runeRing,
        boltBody,
        inUse: false,
        lastKind: null,
        lastCharged: false,
      });
    }
  }

  private syncProjectiles(projectiles: readonly ProjectileState[], clock: number): void {
    const count = Math.min(projectiles.length, this.projectilePool.length);

    for (let i = 0; i < count; i += 1) {
      const proj = projectiles[i];
      const rig = this.projectilePool[i];
      if (!proj || !rig) {
        continue;
      }
      rig.inUse = true;
      if (!rig.root.isEnabled()) {
        rig.root.setEnabled(true);
      }

      rig.root.position.set(proj.x, proj.y, proj.z);

      if (rig.lastKind !== proj.kind || rig.lastCharged !== proj.charged) {
        rig.lastKind = proj.kind;
        rig.lastCharged = proj.charged;
        this.applyProjectileStyle(rig, proj.kind, proj.charged);
      }

      // Orient elongated bolts along velocity
      if (proj.kind === "holy-dagger" || proj.kind === "turret-bolt" || proj.kind === "bfc-bolt") {
        const horizSpeed = Math.hypot(proj.vx, proj.vz);
        if (horizSpeed > 0.01) {
          rig.root.rotation.y = Math.atan2(proj.vx, proj.vz);
          rig.root.rotation.x = -Math.atan2(proj.vy, horizSpeed);
        }
      } else {
        rig.root.rotation.set(0, 0, 0);
      }

      const scaleBase = Math.max(0.55, proj.radius / 0.32);
      const pulse = 1 + Math.sin(clock * 18 + proj.id) * 0.1;
      const mult = proj.kind === "bfc-bolt" ? 1.85 : proj.kind === "chainshot-ball" ? 1.25 : 1.0;
      const s = scaleBase * pulse * mult;
      rig.root.scaling.set(s, s, s);

      if (rig.runeRing.isEnabled()) {
        rig.runeRing.rotation.set(clock * 5.2 + proj.id, clock * 3.8, 0);
      }
    }

    for (let i = count; i < this.projectilePool.length; i += 1) {
      const rig = this.projectilePool[i];
      if (rig) {
        rig.inUse = false;
        if (rig.root.isEnabled()) {
          rig.root.setEnabled(false);
        }
      }
    }
  }

  private applyProjectileStyle(rig: ProjectileRig, kind: ProjectileKind, charged: boolean): void {
    rig.core.setEnabled(true);
    rig.halo.setEnabled(true);
    rig.runeRing.setEnabled(false);
    rig.boltBody.setEnabled(false);

    switch (kind) {
      case "green-surge":
        rig.core.material = this.matParryCore;
        rig.halo.material = this.matProjHaloParry;
        rig.runeRing.material = this.matParryRing;
        rig.runeRing.setEnabled(true);
        break;
      case "reflected-surge":
        rig.core.material = this.matReflectedCore;
        rig.halo.material = this.matProjHaloParry;
        rig.runeRing.material = this.matParryRing;
        rig.runeRing.setEnabled(true);
        break;
      case "red-fire":
        rig.core.material = this.matRedCore;
        rig.halo.material = this.matProjHaloRed;
        break;
      case "plasma-enemy":
        rig.core.material = this.matEnergyCore;
        rig.halo.material = this.matProjHaloEnergy;
        break;
      case "acid-glob":
        rig.core.material = this.matAcidCore;
        rig.halo.material = this.matProjHaloAcid;
        break;
      case "chainshot-ball":
        rig.core.material = charged ? this.matRedCore : this.matChainIron;
        rig.halo.material = this.matProjHaloRed;
        rig.runeRing.material = charged ? this.matSuperheatHot : this.matRedHalo;
        rig.runeRing.setEnabled(true);
        break;
      case "bfc-bolt":
        rig.core.material = this.matParryCore;
        rig.halo.material = this.matProjHaloBfc;
        rig.runeRing.material = this.matParryRing;
        rig.runeRing.setEnabled(true);
        rig.boltBody.material = this.matParryCore;
        rig.boltBody.setEnabled(true);
        break;
      case "holy-dagger":
        rig.core.setEnabled(false);
        rig.halo.material = this.matProjHaloParry;
        rig.boltBody.material = this.matMoraleRing;
        rig.boltBody.setEnabled(true);
        break;
      case "turret-bolt":
        rig.core.setEnabled(false);
        rig.halo.setEnabled(false);
        rig.boltBody.material = this.matRedCore;
        rig.boltBody.setEnabled(true);
        break;
    }
  }

  private buildPickupPool(): void {
    for (let i = 0; i < MAX_PICKUP_POOL; i += 1) {
      const root = this.trackNode(new TransformNode(`hb-pickup-${String(i)}`, this.scene));
      root.setEnabled(false);

      const ring = this.trackMesh(
        CreateTorus(
          `hb-pickup-ring-${String(i)}`,
          { diameter: 0.72, thickness: 0.055, tessellation: 16 },
          this.scene,
        ),
      );
      ring.parent = root;
      ring.position.y = 0.05;
      ring.material = this.matPickupHealth;

      const healthGroup = this.trackNode(
        new TransformNode(`hb-pickup-hp-${String(i)}`, this.scene),
      );
      healthGroup.parent = root;
      const crossV = this.trackMesh(
        CreateBox(
          `hb-pickup-hp-v-${String(i)}`,
          { width: 0.16, height: 0.44, depth: 0.14 },
          this.scene,
        ),
      );
      crossV.parent = healthGroup;
      crossV.position.y = 0.45;
      crossV.material = this.matPickupHealth;
      const crossH = this.trackMesh(
        CreateBox(
          `hb-pickup-hp-h-${String(i)}`,
          { width: 0.44, height: 0.16, depth: 0.14 },
          this.scene,
        ),
      );
      crossH.parent = healthGroup;
      crossH.position.y = 0.45;
      crossH.material = this.matPickupHealth;

      const armorShard = this.trackMesh(
        CreateCylinder(
          `hb-pickup-armor-${String(i)}`,
          { height: 0.46, diameterTop: 0.12, diameterBottom: 0.42, tessellation: 6 },
          this.scene,
        ),
      );
      armorShard.parent = root;
      armorShard.position.y = 0.45;
      armorShard.material = this.matPickupArmor;
      armorShard.setEnabled(false);

      const shellsGroup = this.trackNode(
        new TransformNode(`hb-pickup-shells-${String(i)}`, this.scene),
      );
      shellsGroup.parent = root;
      shellsGroup.setEnabled(false);
      for (let s = -1; s <= 1; s += 2) {
        const casing = this.trackMesh(
          CreateCylinder(
            `hb-pickup-shell-${String(i)}-${s < 0 ? "l" : "r"}`,
            { height: 0.36, diameter: 0.14, tessellation: 8 },
            this.scene,
          ),
        );
        casing.parent = shellsGroup;
        casing.position.set(s * 0.12, 0.42, 0);
        casing.material = this.matPickupShells;
      }

      const crateBox = this.trackMesh(
        CreateBox(
          `hb-pickup-crate-${String(i)}`,
          { width: 0.42, height: 0.3, depth: 0.32 },
          this.scene,
        ),
      );
      crateBox.parent = root;
      crateBox.position.y = 0.44;
      crateBox.material = this.matPickupUniversal;
      crateBox.setEnabled(false);

      const gemCrystal = this.trackMesh(
        CreateCylinder(
          `hb-pickup-gem-${String(i)}`,
          { height: 0.54, diameterTop: 0.04, diameterBottom: 0.36, tessellation: 5 },
          this.scene,
        ),
      );
      gemCrystal.parent = root;
      gemCrystal.position.y = 0.48;
      gemCrystal.material = this.matPickupRuby;
      gemCrystal.setEnabled(false);

      const orbCore = this.trackMesh(
        CreateSphere(`hb-pickup-orb-${String(i)}`, { diameter: 0.44, segments: 8 }, this.scene),
      );
      orbCore.parent = root;
      orbCore.position.y = 0.52;
      orbCore.material = this.matPickupEssence;
      orbCore.setEnabled(false);

      this.pickupPool.push({
        root,
        ring,
        healthGroup,
        armorShard,
        shellsGroup,
        crateBox,
        gemCrystal,
        orbCore,
        inUse: false,
        lastKind: null,
      });
    }
  }

  private syncPickups(pickups: readonly PickupState[], clock: number): void {
    const count = Math.min(pickups.length, this.pickupPool.length);

    for (let i = 0; i < count; i += 1) {
      const p = pickups[i];
      const rig = this.pickupPool[i];
      if (!p || !rig) {
        continue;
      }
      rig.inUse = true;
      if (!rig.root.isEnabled()) {
        rig.root.setEnabled(true);
      }

      const bob = Math.sin(clock * 3.8 + p.bobPhase) * 0.1;
      rig.root.position.set(p.x, p.y + bob, p.z);
      rig.root.rotation.y = clock * 2.4 + p.bobPhase;

      if (rig.lastKind !== p.kind) {
        rig.lastKind = p.kind;
        this.applyPickupKind(rig, p.kind);
      }
    }

    for (let i = count; i < this.pickupPool.length; i += 1) {
      const rig = this.pickupPool[i];
      if (rig) {
        rig.inUse = false;
        if (rig.root.isEnabled()) {
          rig.root.setEnabled(false);
        }
      }
    }
  }

  private applyPickupKind(rig: PickupRig, kind: PickupKind): void {
    rig.healthGroup.setEnabled(false);
    rig.armorShard.setEnabled(false);
    rig.shellsGroup.setEnabled(false);
    rig.crateBox.setEnabled(false);
    rig.gemCrystal.setEnabled(false);
    rig.orbCore.setEnabled(false);

    switch (kind) {
      case "health":
        rig.healthGroup.setEnabled(true);
        rig.ring.material = this.matPickupHealth;
        break;
      case "armor":
        rig.armorShard.setEnabled(true);
        rig.ring.material = this.matPickupArmor;
        break;
      case "shells":
        rig.shellsGroup.setEnabled(true);
        rig.ring.material = this.matPickupShells;
        break;
      case "universal-ammo":
        rig.crateBox.setEnabled(true);
        rig.crateBox.material = this.matPickupUniversal;
        rig.ring.material = this.matPickupUniversal;
        break;
      case "gold":
        rig.crateBox.setEnabled(true);
        rig.crateBox.material = this.matPickupGold;
        rig.ring.material = this.matPickupGold;
        break;
      case "ruby":
        rig.gemCrystal.setEnabled(true);
        rig.gemCrystal.material = this.matPickupRuby;
        rig.ring.material = this.matPickupRuby;
        break;
      case "wraithstone":
        rig.gemCrystal.setEnabled(true);
        rig.gemCrystal.material = this.matPickupWraithstone;
        rig.ring.material = this.matPickupWraithstone;
        break;
      case "demonic-essence":
        rig.orbCore.setEnabled(true);
        rig.orbCore.material = this.matPickupEssence;
        rig.ring.material = this.matPickupEssence;
        break;
      case "life-sigil":
        rig.orbCore.setEnabled(true);
        rig.orbCore.material = this.matPickupSigil;
        rig.ring.material = this.matPickupSigil;
        break;
    }
  }

  private buildHazardPool(): void {
    // Shared bubble sphere prototype -> all 40 acid bubbles batch into 1 GPU draw call
    const bubbleProto = this.trackMesh(
      CreateSphere("hb-hazard-bubble-proto", { diameter: 0.28, segments: 8 }, this.scene),
    );
    bubbleProto.material = this.matAcidBubble;
    bubbleProto.setEnabled(false);

    for (let i = 0; i < MAX_HAZARD_POOL; i += 1) {
      const root = this.trackNode(new TransformNode(`hb-hazard-${String(i)}`, this.scene));
      root.setEnabled(false);

      // Layer 1: Organic jagged-edged dark wet caustic rim (#3A5414 -> #9CC422)
      const outerDisc = this.trackMesh(
        CreatePlane(`hb-hazard-outer-${String(i)}`, { width: 2.35, height: 2.35 }, this.scene),
      );
      outerDisc.parent = root;
      outerDisc.position.y = 0.028;
      outerDisc.rotation.x = Math.PI * 0.5;
      outerDisc.material = this.matAcidOuter;

      // Layer 2: Inner boiling luminous chartreuse caustic cauldron (#D8E035 -> #F2F763)
      const innerDisc = this.trackMesh(
        CreatePlane(`hb-hazard-inner-${String(i)}`, { width: 1.65, height: 1.65 }, this.scene),
      );
      innerDisc.parent = root;
      innerDisc.position.y = 0.044;
      innerDisc.rotation.x = Math.PI * 0.5;
      innerDisc.material = this.matAcidPool;

      // Layer 3: 5 small rising & popping translucent chartreuse acid bubble spheres
      const bubbles: AcidBubbleRig[] = [];
      for (let b = 0; b < ACID_BUBBLES_PER_POOL; b += 1) {
        const bubble = bubbleProto.createInstance(`hb-hazard-bubble-${String(i)}-${String(b)}`);
        bubble.isPickable = false;
        bubble.parent = root;
        bubble.setEnabled(false);
        this.disposables.push(bubble);
        bubbles.push({
          mesh: bubble,
          angle: (b / ACID_BUBBLES_PER_POOL) * Math.PI * 2 + i * 0.63,
          radialDist: 0.2 + ((b * 37 + i * 19) % 100) / 175,
          phase: b * 0.21 + i * 0.13,
          speed: 0.72 + (b % 3) * 0.24,
          maxRadius: 0.65 + (b % 3) * 0.26,
        });
      }

      this.hazardPool.push({
        root,
        outerDisc,
        innerDisc,
        bubbles,
        inUse: false,
        lastKind: null,
      });
    }
  }

  private syncHazards(hazards: readonly HazardZoneState[], clock: number): void {
    const count = Math.min(hazards.length, this.hazardPool.length);

    for (let i = 0; i < count; i += 1) {
      const hz = hazards[i];
      const rig = this.hazardPool[i];
      if (!hz || !rig) {
        continue;
      }
      rig.inUse = true;
      if (!rig.root.isEnabled()) {
        rig.root.setEnabled(true);
      }

      const isAcid = hz.kind === "acid-pool";
      if (rig.lastKind !== hz.kind) {
        rig.lastKind = hz.kind;
        if (isAcid) {
          rig.outerDisc.material = this.matAcidOuter;
          rig.innerDisc.material = this.matAcidPool;
        } else {
          rig.outerDisc.material = this.matFissureOuter;
          rig.innerDisc.material = this.matFissureCore;
        }
        for (let b = 0; b < rig.bubbles.length; b += 1) {
          rig.bubbles[b]?.mesh.setEnabled(isAcid);
        }
      }

      const lifeFrac = hz.maxLife > 0.01 ? clamp(hz.life / hz.maxLife, 0, 1) : 1;
      const fadeScale = lifeFrac < 0.18 ? lifeFrac / 0.18 : 1;
      const boilPulse = 1 + Math.sin(clock * 5.8 + hz.id * 1.7) * 0.07;
      const r = Math.max(0.5, hz.radius) * fadeScale;

      rig.root.position.set(hz.x, hz.y, hz.z);
      rig.root.scaling.set(r, 1, r);

      // Slow organic spin (around local Z since plane lies flat via rotation.x = PI/2) & boil pulse
      rig.outerDisc.rotation.z = hz.id * 0.9 + Math.sin(clock * 0.45 + hz.id) * 0.08;
      rig.innerDisc.rotation.z = -clock * 0.35 + hz.id * 1.4;
      rig.innerDisc.scaling.set(boilPulse, boilPulse, 1);

      // Rising & popping translucent 3D chartreuse bubbles
      if (isAcid) {
        const invR = r > 0.01 ? 1 / r : 1;
        for (let b = 0; b < rig.bubbles.length; b += 1) {
          const bub = rig.bubbles[b];
          if (!bub) {
            continue;
          }
          if (!bub.mesh.isEnabled()) {
            bub.mesh.setEnabled(true);
          }
          const cycle = (clock * bub.speed + bub.phase) % 1;
          const riseY = 0.03 + cycle * 0.38;
          // Grow smoothly as bubble rises, then snap-pop near apex
          const popEnvelope =
            cycle < 0.82 ? Math.sin((cycle / 0.82) * Math.PI * 0.5) : (1 - cycle) / 0.18;
          const s = Math.max(0.08, bub.maxRadius * popEnvelope * fadeScale);
          const drift = Math.sin(clock * 3.1 + b * 1.7) * 0.05;
          bub.mesh.position.set(
            Math.cos(bub.angle) * bub.radialDist + drift,
            riseY,
            Math.sin(bub.angle) * bub.radialDist - drift,
          );
          // Compensate parent horizontal scaling so bubbles remain spherical in world space
          bub.mesh.scaling.set(s * invR, s, s * invR);
        }
      }
    }

    for (let i = count; i < this.hazardPool.length; i += 1) {
      const rig = this.hazardPool[i];
      if (rig) {
        rig.inUse = false;
        if (rig.root.isEnabled()) {
          rig.root.setEnabled(false);
        }
      }
    }
  }

  private syncThrownShield(
    thrown: ThrownShieldState,
    enemies: readonly EnemyState[],
    dtSec: number,
    clock: number,
    isTitle: boolean,
  ): void {
    const active = thrown.active && !isTitle;
    if (this.thrownShieldRoot.isEnabled() !== active) {
      this.thrownShieldRoot.setEnabled(active);
    }
    if (!active) {
      return;
    }

    let posX = thrown.x;
    let posY = thrown.y;
    let posZ = thrown.z;
    let embeddedHost: EnemyState | null = null;

    if (thrown.embeddedEnemyId !== null) {
      for (let i = 0; i < enemies.length; i += 1) {
        const candidate = enemies[i];
        if (
          candidate &&
          candidate.id === thrown.embeddedEnemyId &&
          candidate.aiState !== "dead" &&
          candidate.hp > 0
        ) {
          embeddedHost = candidate;
          break;
        }
      }
    }

    if (embeddedHost !== null) {
      // Visibly canted onto host chest (host.radius + 0.14 along host.yaw)
      const chestForward = embeddedHost.radius + 0.14;
      posX = embeddedHost.x + Math.sin(embeddedHost.yaw) * chestForward;
      posY = embeddedHost.y + embeddedHost.height * 0.56;
      posZ = embeddedHost.z + Math.cos(embeddedHost.yaw) * chestForward;
      this.thrownShieldRoot.position.set(posX, posY, posZ);
      this.thrownShieldRoot.rotation.set(0.22, embeddedHost.yaw, 0.42);
    } else {
      this.thrownShieldRoot.position.set(posX, posY, posZ);
      this.thrownShieldRoot.rotation.set(Math.PI * 0.5, thrown.spinAngle, 0);
    }

    this.thrownWorldPos.x = posX;
    this.thrownWorldPos.y = posY;
    this.thrownWorldPos.z = posZ;

    const spinSpeed = embeddedHost !== null ? 24 : 18;
    if (this.thrownGlbSawTeethMeshes.length > 0) {
      for (let i = 0; i < this.thrownGlbSawTeethMeshes.length; i += 1) {
        const mesh = this.thrownGlbSawTeethMeshes[i];
        if (mesh) {
          mesh.rotation.z += dtSec * spinSpeed;
        }
      }
    } else {
      this.thrownFallbackBladeRing.rotation.z = thrown.spinAngle * 2.2;
    }

    const auraPulse = 1 + Math.sin(clock * 22) * 0.1;
    this.thrownAura.scaling.set(auraPulse, auraPulse, 1);
  }
}
