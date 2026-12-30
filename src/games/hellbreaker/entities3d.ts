import type { AnimationGroup } from "@babylonjs/core/Animations/animationGroup";
import { Constants } from "@babylonjs/core/Engines/constants";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { DynamicTexture } from "@babylonjs/core/Materials/Textures/dynamicTexture";
import { Texture } from "@babylonjs/core/Materials/Textures/texture";
import { Color3, Color4 } from "@babylonjs/core/Maths/math.color";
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
import { PALETTE, PICKUP_DESPAWN_WARN_SEC } from "./constants.ts";
import { ENEMY_ARCHETYPES } from "./enemies.ts";
import type { HellbreakerModelCatalog } from "./modelCatalog.ts";
import { getBaseFloorY } from "./simGeometry.ts";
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
const PICKUP_MOTES_PER_RIG = 2;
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
  "pickup-health",
  "pickup-armor",
  "pickup-shells",
  "pickup-ammo",
  "pickup-gold",
  "pickup-ruby",
  "pickup-wraithstone",
  "pickup-essence",
  "pickup-sigil",
];

const ALL_PICKUP_KINDS: readonly PickupKind[] = [
  "health",
  "armor",
  "shells",
  "universal-ammo",
  "gold",
  "ruby",
  "wraithstone",
  "demonic-essence",
  "life-sigil",
];

const PICKUP_MODEL_ID_BY_KIND: Readonly<Record<PickupKind, HellbreakerModelId>> = {
  health: "pickup-health",
  armor: "pickup-armor",
  shells: "pickup-shells",
  "universal-ammo": "pickup-ammo",
  gold: "pickup-gold",
  ruby: "pickup-ruby",
  wraithstone: "pickup-wraithstone",
  "demonic-essence": "pickup-essence",
  "life-sigil": "pickup-sigil",
};

interface PickupVisualStyle {
  readonly r: number;
  readonly g: number;
  readonly b: number;
  readonly isRare: boolean;
  readonly glbPoolSize: number;
  readonly glbScale: number;
  readonly beamHeight: number;
  readonly beamAlpha: number;
  readonly auraAlpha: number;
  readonly fallbackShape: "health" | "armor" | "shells" | "crate" | "gem" | "orb";
}

const PICKUP_VISUAL_STYLES: Readonly<Record<PickupKind, PickupVisualStyle>> = {
  health: {
    r: 0.18,
    g: 0.61,
    b: 1.0,
    isRare: false,
    glbPoolSize: 4,
    glbScale: 1.12,
    beamHeight: 0.95,
    beamAlpha: 0.72,
    auraAlpha: 0.72,
    fallbackShape: "health",
  },
  armor: {
    r: 0.16,
    g: 0.88,
    b: 0.41,
    isRare: false,
    glbPoolSize: 4,
    glbScale: 1.12,
    beamHeight: 0.95,
    beamAlpha: 0.72,
    auraAlpha: 0.72,
    fallbackShape: "armor",
  },
  shells: {
    r: 1.0,
    g: 0.72,
    b: 0.3,
    isRare: false,
    glbPoolSize: 4,
    glbScale: 1.12,
    beamHeight: 0.95,
    beamAlpha: 0.68,
    auraAlpha: 0.68,
    fallbackShape: "shells",
  },
  "universal-ammo": {
    r: 0.49,
    g: 0.9,
    b: 0.95,
    isRare: false,
    glbPoolSize: 4,
    glbScale: 1.12,
    beamHeight: 0.95,
    beamAlpha: 0.72,
    auraAlpha: 0.72,
    fallbackShape: "crate",
  },
  gold: {
    r: 0.96,
    g: 0.73,
    b: 0.21,
    isRare: false,
    glbPoolSize: 4,
    glbScale: 1.12,
    beamHeight: 0.95,
    beamAlpha: 0.72,
    auraAlpha: 0.72,
    fallbackShape: "crate",
  },
  ruby: {
    r: 0.91,
    g: 0.26,
    b: 0.16,
    isRare: true,
    glbPoolSize: 2,
    glbScale: 1.2,
    beamHeight: 1.45,
    beamAlpha: 0.92,
    auraAlpha: 0.86,
    fallbackShape: "gem",
  },
  wraithstone: {
    r: 0.62,
    g: 0.42,
    b: 1.0,
    isRare: true,
    glbPoolSize: 2,
    glbScale: 1.2,
    beamHeight: 1.45,
    beamAlpha: 0.92,
    auraAlpha: 0.86,
    fallbackShape: "gem",
  },
  "demonic-essence": {
    r: 1.0,
    g: 0.35,
    b: 0.1,
    isRare: true,
    glbPoolSize: 2,
    glbScale: 1.2,
    beamHeight: 1.45,
    beamAlpha: 0.92,
    auraAlpha: 0.88,
    fallbackShape: "orb",
  },
  "life-sigil": {
    r: 0.35,
    g: 0.94,
    b: 0.47,
    isRare: true,
    glbPoolSize: 2,
    glbScale: 1.2,
    beamHeight: 1.45,
    beamAlpha: 0.92,
    auraAlpha: 0.88,
    fallbackShape: "orb",
  },
};

function hasFloorWarningRing(kind: EnemyKind): boolean {
  return (
    kind === "hell-knight" ||
    kind === "hell-titan" ||
    kind === "vagary-champion" ||
    kind === "mancubus" ||
    kind === "leader-demon"
  );
}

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
  readonly telegraphFlareGreen: InstancedMesh;
  readonly telegraphFlareRed: InstancedMesh;
  readonly telegraphConvergeGreen: InstancedMesh;
  readonly telegraphConvergeRed: InstancedMesh;
  readonly telegraphGroundGreen: InstancedMesh;
  readonly telegraphGroundRed: InstancedMesh;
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
  lastTelegraphGround: boolean;
  lastSuperheatTier: 0 | 1 | 2;
  lastHitSparksEnabled: boolean;
  deathCollapseTimer: number;
  inUse: boolean;
}

interface ProjectileRig {
  readonly root: TransformNode;
  readonly core: InstancedMesh;
  readonly coreColor: Color4;
  readonly outerShell: InstancedMesh;
  readonly shellColor: Color4;
  readonly halo: Mesh;
  readonly wakeTail: InstancedMesh;
  readonly wakeColor: Color4;
  readonly runeRing: InstancedMesh;
  readonly runeRingColor: Color4;
  readonly runeRing2: InstancedMesh;
  readonly runeRing2Color: Color4;
  readonly boltBody: InstancedMesh;
  readonly boltColor: Color4;
  inUse: boolean;
  lastKind: ProjectileKind | null;
  lastCharged: boolean;
}

interface PickupGlbSlot {
  readonly kind: PickupKind;
  readonly instance: ModelInstance;
  inUse: boolean;
}

interface PickupRig {
  readonly root: TransformNode;
  readonly bodyPivot: TransformNode;
  readonly fallbackRoot: TransformNode;
  readonly runeDisc: InstancedMesh;
  readonly runeColor: Color4;
  readonly auraHalo: InstancedMesh;
  readonly auraColor: Color4;
  readonly beaconBeam: InstancedMesh;
  readonly beamColor: Color4;
  readonly motes: readonly InstancedMesh[];
  readonly moteColors: readonly Color4[];
  readonly fbCrossV: InstancedMesh;
  readonly fbCrossVColor: Color4;
  readonly fbCrossH: InstancedMesh;
  readonly fbCrossHColor: Color4;
  readonly fbArmor: InstancedMesh;
  readonly fbArmorColor: Color4;
  readonly fbShellL: InstancedMesh;
  readonly fbShellLColor: Color4;
  readonly fbShellR: InstancedMesh;
  readonly fbShellRColor: Color4;
  readonly fbCrate: InstancedMesh;
  readonly fbCrateColor: Color4;
  readonly fbGem: InstancedMesh;
  readonly fbGemColor: Color4;
  readonly fbOrb: InstancedMesh;
  readonly fbOrbColor: Color4;
  assignedGlb: PickupGlbSlot | null;
  inUse: boolean;
  lastKind: PickupKind | null;
  lastUsingGlb: boolean;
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

function buildProjectileCoronaTexture(
  scene: Scene,
  name: string,
  style: "parry" | "red" | "energy" | "acid" | "bfc",
): DynamicTexture {
  const size = 128;
  const half = size * 0.5;
  const tex = new DynamicTexture(name, { width: size, height: size }, scene, true);
  const ctx = tex.getContext();
  if (typeof ctx.clearRect === "function") {
    ctx.clearRect(0, 0, size, size);
  }

  // Base multi-stop radial glow
  if (typeof ctx.createRadialGradient === "function") {
    const grad = ctx.createRadialGradient(half, half, 2, half, half, half * 0.94);
    if (style === "parry") {
      grad.addColorStop(0.0, "rgba(236, 255, 244, 0.96)");
      grad.addColorStop(0.24, "rgba(104, 255, 160, 0.72)");
      grad.addColorStop(0.58, "rgba(28, 224, 92, 0.28)");
      grad.addColorStop(1.0, "rgba(0, 0, 0, 0.0)");
    } else if (style === "red") {
      grad.addColorStop(0.0, "rgba(255, 240, 180, 0.96)");
      grad.addColorStop(0.28, "rgba(255, 114, 34, 0.72)");
      grad.addColorStop(0.62, "rgba(210, 32, 10, 0.3)");
      grad.addColorStop(1.0, "rgba(0, 0, 0, 0.0)");
    } else if (style === "energy") {
      grad.addColorStop(0.0, "rgba(236, 252, 255, 0.95)");
      grad.addColorStop(0.28, "rgba(92, 214, 244, 0.68)");
      grad.addColorStop(0.6, "rgba(156, 78, 232, 0.28)");
      grad.addColorStop(1.0, "rgba(0, 0, 0, 0.0)");
    } else if (style === "acid") {
      grad.addColorStop(0.0, "rgba(218, 248, 108, 0.82)");
      grad.addColorStop(0.28, "rgba(132, 198, 32, 0.56)");
      grad.addColorStop(0.62, "rgba(66, 118, 18, 0.22)");
      grad.addColorStop(1.0, "rgba(0, 0, 0, 0.0)");
    } else {
      grad.addColorStop(0.0, "rgba(242, 255, 248, 0.98)");
      grad.addColorStop(0.28, "rgba(104, 255, 178, 0.78)");
      grad.addColorStop(0.64, "rgba(56, 204, 232, 0.3)");
      grad.addColorStop(1.0, "rgba(0, 0, 0, 0.0)");
    }
    ctx.fillStyle = grad;
  } else {
    ctx.fillStyle = style === "parry" ? "#48FF8E" : style === "red" ? "#FF6A1E" : "#6EE4F8";
  }
  ctx.beginPath();
  ctx.arc(half, half, half * 0.94, 0, Math.PI * 2);
  ctx.fill();

  // Style-specific signature corona silhouette for instant 10-foot TV recognition
  if (style === "parry" || style === "bfc") {
    const spikes = style === "bfc" ? 12 : 8;
    ctx.fillStyle = style === "bfc" ? "rgba(210, 255, 242, 0.78)" : "rgba(182, 255, 208, 0.84)";
    for (let i = 0; i < spikes; i += 1) {
      const a = (i / spikes) * Math.PI * 2;
      const tipR = half * (i % 2 === 0 ? 0.96 : 0.72);
      const baseHalfW = i % 2 === 0 ? 5.2 : 3.6;
      const px = -Math.sin(a) * baseHalfW;
      const py = Math.cos(a) * baseHalfW;
      ctx.beginPath();
      ctx.moveTo(half + px, half + py);
      ctx.lineTo(half + Math.cos(a) * tipR, half + Math.sin(a) * tipR);
      ctx.lineTo(half - px, half - py);
      ctx.closePath();
      ctx.fill();
    }
  } else if (style === "red") {
    // Swirling multi-lobed fiery crimson-orange flame tendrils
    for (let i = 0; i < 7; i += 1) {
      const a = (i / 7) * Math.PI * 2 + 0.3;
      const tipR = half * (0.74 + (i % 3) * 0.08);
      ctx.beginPath();
      ctx.moveTo(half, half);
      ctx.lineTo(
        half + Math.cos(a - 0.16) * (half * 0.44),
        half + Math.sin(a - 0.16) * (half * 0.44),
      );
      ctx.lineTo(half + Math.cos(a + 0.08) * tipR, half + Math.sin(a + 0.08) * tipR);
      ctx.lineTo(
        half + Math.cos(a + 0.22) * (half * 0.38),
        half + Math.sin(a + 0.22) * (half * 0.38),
      );
      ctx.closePath();
      ctx.fillStyle = i % 2 === 0 ? "rgba(255, 162, 58, 0.56)" : "rgba(235, 52, 16, 0.44)";
      ctx.fill();
    }
  } else if (style === "energy") {
    // Subtle crackling cyan-violet plasma arcs (softened to avoid stiff spoke look)
    ctx.lineWidth = 1.6;
    for (let i = 0; i < 6; i += 1) {
      const a = (i / 6) * Math.PI * 2 + 0.2;
      const r1 = half * 0.3;
      const r2 = half * 0.56;
      const r3 = half * 0.82;
      ctx.beginPath();
      ctx.moveTo(half + Math.cos(a) * 8, half + Math.sin(a) * 8);
      ctx.lineTo(half + Math.cos(a + 0.18) * r1, half + Math.sin(a + 0.18) * r1);
      ctx.lineTo(half + Math.cos(a - 0.15) * r2, half + Math.sin(a - 0.15) * r2);
      ctx.lineTo(half + Math.cos(a + 0.06) * r3, half + Math.sin(a + 0.06) * r3);
      ctx.strokeStyle = i % 2 === 0 ? "rgba(190, 246, 255, 0.58)" : "rgba(176, 108, 246, 0.46)";
      ctx.stroke();
    }
  } else {
    // Venomous boiling bile droplets around perimeter
    for (let i = 0; i < 10; i += 1) {
      const a = (i / 10) * Math.PI * 2 + 0.15;
      const dist = half * (0.56 + (i % 3) * 0.13);
      const r = 3.2 + (i % 3) * 2.1;
      ctx.beginPath();
      ctx.arc(half + Math.cos(a) * dist, half + Math.sin(a) * dist, r, 0, Math.PI * 2);
      ctx.fillStyle = i % 2 === 0 ? "rgba(182, 232, 58, 0.62)" : "rgba(98, 154, 22, 0.48)";
      ctx.fill();
    }
  }

  tex.hasAlpha = true;
  tex.wrapU = Texture.CLAMP_ADDRESSMODE;
  tex.wrapV = Texture.CLAMP_ADDRESSMODE;
  tex.update(true);
  return tex;
}

function buildTelegraphFlareTexture(
  scene: Scene,
  name: string,
  tone: "green" | "red",
): DynamicTexture {
  const size = 128;
  const half = size * 0.5;
  const tex = new DynamicTexture(name, { width: size, height: size }, scene, true);
  const ctx = tex.getContext();
  if (typeof ctx.clearRect === "function") {
    ctx.clearRect(0, 0, size, size);
  }

  if (typeof ctx.createRadialGradient === "function") {
    const grad = ctx.createRadialGradient(half, half, 2, half, half, half * 0.85);
    if (tone === "green") {
      grad.addColorStop(0.0, "rgba(240, 255, 245, 0.98)");
      grad.addColorStop(0.25, "rgba(86, 255, 156, 0.78)");
      grad.addColorStop(0.6, "rgba(24, 200, 88, 0.25)");
      grad.addColorStop(1.0, "rgba(0, 0, 0, 0.0)");
    } else {
      grad.addColorStop(0.0, "rgba(255, 244, 196, 0.98)");
      grad.addColorStop(0.25, "rgba(255, 92, 28, 0.78)");
      grad.addColorStop(0.6, "rgba(196, 24, 10, 0.26)");
      grad.addColorStop(1.0, "rgba(0, 0, 0, 0.0)");
    }
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(half, half, half * 0.85, 0, Math.PI * 2);
    ctx.fill();
  }

  // Crisp 4-point primary star-flare + 4 diagonal flare needles
  const rayFillPrimary =
    tone === "green" ? "rgba(218, 255, 232, 0.92)" : "rgba(255, 224, 148, 0.92)";
  const rayFillSecondary =
    tone === "green" ? "rgba(86, 255, 156, 0.72)" : "rgba(255, 96, 32, 0.72)";
  for (let i = 0; i < 8; i += 1) {
    const a = (i / 8) * Math.PI * 2;
    const isCardinal = i % 2 === 0;
    const tipR = half * (isCardinal ? 0.98 : 0.66);
    const baseW = isCardinal ? 5.5 : 3.2;
    const px = -Math.sin(a) * baseW;
    const py = Math.cos(a) * baseW;
    ctx.beginPath();
    ctx.moveTo(half + px, half + py);
    ctx.lineTo(half + Math.cos(a) * tipR, half + Math.sin(a) * tipR);
    ctx.lineTo(half - px, half - py);
    ctx.closePath();
    ctx.fillStyle = isCardinal ? rayFillPrimary : rayFillSecondary;
    ctx.fill();
  }

  tex.hasAlpha = true;
  tex.wrapU = Texture.CLAMP_ADDRESSMODE;
  tex.wrapV = Texture.CLAMP_ADDRESSMODE;
  tex.update(true);
  return tex;
}

function buildFloorWarningRingTexture(
  scene: Scene,
  name: string,
  tone: "green" | "red",
): DynamicTexture {
  const size = 256;
  const half = size * 0.5;
  const tex = new DynamicTexture(name, { width: size, height: size }, scene, true);
  const ctx = tex.getContext();
  if (typeof ctx.clearRect === "function") {
    ctx.clearRect(0, 0, size, size);
  }

  // Crisp translucent inner threat wash (never an overwhelming solid disc)
  if (typeof ctx.createRadialGradient === "function") {
    const grad = ctx.createRadialGradient(half, half, half * 0.14, half, half, half * 0.92);
    if (tone === "green") {
      grad.addColorStop(0.0, "rgba(86, 255, 156, 0.03)");
      grad.addColorStop(0.68, "rgba(42, 232, 110, 0.14)");
      grad.addColorStop(0.9, "rgba(124, 255, 158, 0.42)");
      grad.addColorStop(1.0, "rgba(0, 0, 0, 0.0)");
    } else {
      grad.addColorStop(0.0, "rgba(255, 86, 28, 0.03)");
      grad.addColorStop(0.68, "rgba(255, 64, 20, 0.15)");
      grad.addColorStop(0.9, "rgba(255, 168, 64, 0.45)");
      grad.addColorStop(1.0, "rgba(0, 0, 0, 0.0)");
    }
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(half, half, half * 0.92, 0, Math.PI * 2);
    ctx.fill();
  }

  // Sharp outer solid warning ring
  ctx.beginPath();
  ctx.arc(half, half, half * 0.88, 0, Math.PI * 2);
  ctx.strokeStyle = tone === "green" ? "rgba(168, 255, 200, 0.94)" : "rgba(255, 212, 120, 0.94)";
  ctx.lineWidth = 6;
  ctx.stroke();

  // Inner segmented runic threat ring + 8 inward warning ticks
  ctx.strokeStyle = tone === "green" ? "rgba(86, 255, 156, 0.82)" : "rgba(255, 92, 32, 0.84)";
  ctx.lineWidth = 4;
  for (let i = 0; i < 8; i += 1) {
    const a0 = (i / 8) * Math.PI * 2 + 0.08;
    const a1 = ((i + 1) / 8) * Math.PI * 2 - 0.08;
    ctx.beginPath();
    ctx.arc(half, half, half * 0.68, a0, a1);
    ctx.stroke();

    const am = (i / 8) * Math.PI * 2;
    ctx.beginPath();
    ctx.moveTo(half + Math.cos(am) * (half * 0.88), half + Math.sin(am) * (half * 0.88));
    ctx.lineTo(half + Math.cos(am) * (half * 0.56), half + Math.sin(am) * (half * 0.56));
    ctx.stroke();
  }

  tex.hasAlpha = true;
  tex.wrapU = Texture.CLAMP_ADDRESSMODE;
  tex.wrapV = Texture.CLAMP_ADDRESSMODE;
  tex.update(true);
  return tex;
}

function buildPickupRuneTexture(scene: Scene, name: string): DynamicTexture {
  const size = 128;
  const half = size * 0.5;
  const tex = new DynamicTexture(name, { width: size, height: size }, scene, true);
  const ctx = tex.getContext();
  if (typeof ctx.clearRect === "function") {
    ctx.clearRect(0, 0, size, size);
  }

  // White-alpha concentric Sentinel rune circle + radial floor wash (tinted via instancedBuffers.color)
  if (typeof ctx.createRadialGradient === "function") {
    const grad = ctx.createRadialGradient(half, half, 4, half, half, half * 0.92);
    grad.addColorStop(0.0, "rgba(255, 255, 255, 0.45)");
    grad.addColorStop(0.52, "rgba(255, 255, 255, 0.24)");
    grad.addColorStop(0.84, "rgba(255, 255, 255, 0.48)");
    grad.addColorStop(1.0, "rgba(255, 255, 255, 0.0)");
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(half, half, half * 0.92, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.strokeStyle = "rgba(255, 255, 255, 0.94)";
  ctx.lineWidth = 3.2;
  ctx.beginPath();
  ctx.arc(half, half, half * 0.84, 0, Math.PI * 2);
  ctx.stroke();

  ctx.strokeStyle = "rgba(255, 255, 255, 0.72)";
  ctx.lineWidth = 2.0;
  ctx.beginPath();
  ctx.arc(half, half, half * 0.56, 0, Math.PI * 2);
  ctx.stroke();

  for (let i = 0; i < 8; i += 1) {
    const a = (i / 8) * Math.PI * 2;
    ctx.beginPath();
    ctx.moveTo(half + Math.cos(a) * (half * 0.56), half + Math.sin(a) * (half * 0.56));
    ctx.lineTo(half + Math.cos(a) * (half * 0.88), half + Math.sin(a) * (half * 0.88));
    ctx.stroke();
  }

  tex.hasAlpha = true;
  tex.wrapU = Texture.CLAMP_ADDRESSMODE;
  tex.wrapV = Texture.CLAMP_ADDRESSMODE;
  tex.update(true);
  return tex;
}

function buildPickupAuraTexture(scene: Scene, name: string): DynamicTexture {
  const size = 128;
  const half = size * 0.5;
  const tex = new DynamicTexture(name, { width: size, height: size }, scene, true);
  const ctx = tex.getContext();
  if (typeof ctx.clearRect === "function") {
    ctx.clearRect(0, 0, size, size);
  }
  if (typeof ctx.createRadialGradient === "function") {
    const grad = ctx.createRadialGradient(half, half, 2, half, half, half * 0.96);
    grad.addColorStop(0.0, "rgba(255, 255, 255, 0.68)");
    grad.addColorStop(0.28, "rgba(255, 255, 255, 0.36)");
    grad.addColorStop(0.62, "rgba(255, 255, 255, 0.12)");
    grad.addColorStop(1.0, "rgba(255, 255, 255, 0.0)");
    ctx.fillStyle = grad;
  } else {
    ctx.fillStyle = "rgba(255, 255, 255, 0.4)";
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

function buildVerticalBeaconTexture(scene: Scene, name: string): DynamicTexture {
  const width = 64;
  const height = 128;
  const tex = new DynamicTexture(name, { width, height }, scene, true);
  const ctx = tex.getContext();
  if (typeof ctx.clearRect === "function") {
    ctx.clearRect(0, 0, width, height);
  }
  // Cylinder V=0 is bottom (y=height in canvas) and V=1 is top (y=0 in canvas).
  // Smooth wispy vertical light veil fading cleanly to 0 at BOTH top and bottom edges,
  // with seamless sinusoidal circumference modulation so the light shaft feels ethereal.
  if (typeof ctx.createLinearGradient === "function") {
    const strips = 16;
    const stripW = width / strips;
    for (let i = 0; i < strips; i += 1) {
      const u = (i + 0.5) / strips;
      const wisp = 0.72 + 0.28 * Math.sin(u * Math.PI * 4);
      const grad = ctx.createLinearGradient(0, 0, 0, height);
      grad.addColorStop(0.0, "rgba(255, 255, 255, 0.0)");
      grad.addColorStop(0.18, `rgba(255, 255, 255, ${(0.08 * wisp).toFixed(3)})`);
      grad.addColorStop(0.48, `rgba(255, 255, 255, ${(0.34 * wisp).toFixed(3)})`);
      grad.addColorStop(0.76, `rgba(255, 255, 255, ${(0.58 * wisp).toFixed(3)})`);
      grad.addColorStop(0.92, `rgba(255, 255, 255, ${(0.22 * wisp).toFixed(3)})`);
      grad.addColorStop(1.0, "rgba(255, 255, 255, 0.0)");
      ctx.fillStyle = grad;
      ctx.fillRect(i * stripW, 0, stripW + 0.5, height);
    }
  } else {
    ctx.fillStyle = "rgba(255, 255, 255, 0.35)";
    ctx.fillRect(0, 0, width, height);
  }

  tex.hasAlpha = true;
  tex.wrapU = Texture.WRAP_ADDRESSMODE;
  tex.wrapV = Texture.CLAMP_ADDRESSMODE;
  tex.update(true);
  return tex;
}

function buildProjectileWakeTexture(scene: Scene, name: string): DynamicTexture {
  const width = 64;
  const height = 128;
  const tex = new DynamicTexture(name, { width, height }, scene, true);
  const ctx = tex.getContext();
  if (typeof ctx.clearRect === "function") {
    ctx.clearRect(0, 0, width, height);
  }
  // Wake cylinder is rotated -PI/2 around X:
  // canvas y=0 (V=1, +Y) maps to -Z tail tip -> fades smoothly to 0.0
  // canvas y=height (V=0, -Y) maps to +Z projectile head -> brightest streak tapering gently at core seam
  if (typeof ctx.createLinearGradient === "function") {
    const strips = 16;
    const stripW = width / strips;
    for (let i = 0; i < strips; i += 1) {
      const u = (i + 0.5) / strips;
      const streak = 0.68 + 0.32 * Math.sin(u * Math.PI * 6);
      const grad = ctx.createLinearGradient(0, 0, 0, height);
      grad.addColorStop(0.0, "rgba(255, 255, 255, 0.0)");
      grad.addColorStop(0.32, `rgba(255, 255, 255, ${(0.16 * streak).toFixed(3)})`);
      grad.addColorStop(0.66, `rgba(255, 255, 255, ${(0.58 * streak).toFixed(3)})`);
      grad.addColorStop(0.88, `rgba(255, 255, 255, ${(0.94 * streak).toFixed(3)})`);
      grad.addColorStop(1.0, `rgba(255, 255, 255, ${(0.18 * streak).toFixed(3)})`);
      ctx.fillStyle = grad;
      ctx.fillRect(i * stripW, 0, stripW + 0.5, height);
    }
  } else {
    ctx.fillStyle = "rgba(255, 255, 255, 0.5)";
    ctx.fillRect(0, 0, width, height);
  }

  tex.hasAlpha = true;
  tex.wrapU = Texture.WRAP_ADDRESSMODE;
  tex.wrapV = Texture.CLAMP_ADDRESSMODE;
  tex.update(true);
  return tex;
}

function createAdditiveMaterial(
  name: string,
  scene: Scene,
  emissiveHex: string,
  alpha = 1,
  backFaceCulling = false,
): StandardMaterial {
  const mat = new StandardMaterial(name, scene);
  mat.disableLighting = true;
  mat.diffuseColor = Color3.Black();
  mat.specularColor = Color3.Black();
  mat.emissiveColor = Color3.FromHexString(emissiveHex);
  mat.alpha = alpha;
  mat.alphaMode = Constants.ALPHA_ADD;
  mat.transparencyMode = StandardMaterial.MATERIAL_ALPHABLEND;
  mat.disableDepthWrite = true;
  mat.backFaceCulling = backFaceCulling;
  return mat;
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
  private readonly matTeleOrbGreen: StandardMaterial;
  private readonly matTeleOrbRed: StandardMaterial;
  private readonly matTeleRingGreen: StandardMaterial;
  private readonly matTeleRingRed: StandardMaterial;
  private readonly matTeleFlareGreen: StandardMaterial;
  private readonly matTeleFlareRed: StandardMaterial;
  private readonly matTeleGroundGreen: StandardMaterial;
  private readonly matTeleGroundRed: StandardMaterial;
  private readonly matRedHalo: StandardMaterial;
  private readonly matSuperheatWarmEmber: StandardMaterial;
  private readonly matSuperheatHotEmber: StandardMaterial;
  private readonly matHitSpark: StandardMaterial;
  private readonly matEnergyCore: StandardMaterial;
  private readonly matEnergyDome: StandardMaterial;
  private readonly matEnergyTowerPane: StandardMaterial;
  private readonly matProjCoreInstanced: StandardMaterial;
  private readonly matProjShellInstanced: StandardMaterial;
  private readonly matProjWakeInstanced: StandardMaterial;
  private readonly matProjRingInstanced: StandardMaterial;
  private readonly matProjBoltInstanced: StandardMaterial;
  private readonly matProjHaloParry: StandardMaterial;
  private readonly matProjHaloRed: StandardMaterial;
  private readonly matProjHaloEnergy: StandardMaterial;
  private readonly matProjHaloAcid: StandardMaterial;
  private readonly matProjHaloBfc: StandardMaterial;
  private readonly matMoraleDome: StandardMaterial;
  private readonly matMoraleRing: StandardMaterial;
  private readonly matDazeViolet: StandardMaterial;
  private readonly matAcidOuter: StandardMaterial;
  private readonly matAcidPool: StandardMaterial;
  private readonly matAcidBubble: StandardMaterial;
  private readonly matFissureOuter: StandardMaterial;
  private readonly matFissureCore: StandardMaterial;
  private readonly matKnightVisor: StandardMaterial;
  private readonly matMancubusFurnace: StandardMaterial;
  private readonly matBurnFire: StandardMaterial;
  private readonly matSlayerMark: StandardMaterial;
  private readonly matShieldCyanAura: StandardMaterial;

  // Instanced 4-layer pickup materials (tinted per-instance via instancedBuffers.color)
  private readonly matPickupRune: StandardMaterial;
  private readonly matPickupAura: StandardMaterial;
  private readonly matPickupBeam: StandardMaterial;
  private readonly matPickupMote: StandardMaterial;
  private readonly matPickupFallback: StandardMaterial;

  // Pools
  private readonly enemyPool: EnemyRig[] = [];
  private readonly projectilePool: ProjectileRig[] = [];
  private readonly pickupPool: PickupRig[] = [];
  private readonly pickupGlbPools = new Map<PickupKind, PickupGlbSlot[]>();
  private readonly pickupGlbPoolReady = new Set<PickupKind>();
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
  private managedProgressiveStreaming = false;
  private shaderWarmupActive = false;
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
    this.matTeleOrbGreen = this.registerMaterial(
      createUnlitMaterial("hb-mat-tele-orb-green", scene, "#E8FFF0", 1),
    );
    this.matTeleOrbRed = this.registerMaterial(
      createUnlitMaterial("hb-mat-tele-orb-red", scene, "#FFF0B8", 1),
    );
    this.matTeleRingGreen = this.registerMaterial(
      createAdditiveMaterial("hb-mat-tele-ring-green", scene, PALETTE.parryGreenCore, 0.34),
    );
    this.matTeleRingRed = this.registerMaterial(
      createAdditiveMaterial("hb-mat-tele-ring-red", scene, PALETTE.redFireHalo, 0.34),
    );
    this.matTeleFlareGreen = this.registerMaterial(
      createAdditiveMaterial("hb-mat-tele-flare-green", scene, "#56FF9C", 0.76),
    );
    this.matTeleFlareRed = this.registerMaterial(
      createAdditiveMaterial("hb-mat-tele-flare-red", scene, PALETTE.redFireHalo, 0.76),
    );
    this.matTeleGroundGreen = this.registerMaterial(
      createAdditiveMaterial("hb-mat-tele-ground-green", scene, PALETTE.parryGreenCore, 0.4),
    );
    this.matTeleGroundRed = this.registerMaterial(
      createAdditiveMaterial("hb-mat-tele-ground-red", scene, PALETTE.redFireHalo, 0.4),
    );
    this.matRedHalo = this.registerMaterial(
      createUnlitMaterial("hb-mat-red-halo", scene, PALETTE.redFireHalo, 0.46, false),
    );
    this.registerMaterial(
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

    // GPU-instanced additive projectile sub-layer materials (tinted per instance via instancedBuffers.color)
    this.matProjCoreInstanced = this.registerMaterial(
      createUnlitMaterial("hb-mat-proj-core-inst", scene, "#FFFFFF", 1),
    );
    this.matProjShellInstanced = this.registerMaterial(
      createAdditiveMaterial("hb-mat-proj-shell-inst", scene, "#FFFFFF", 0.68),
    );
    this.matProjWakeInstanced = this.registerMaterial(
      createAdditiveMaterial("hb-mat-proj-wake-inst", scene, "#FFFFFF", 0.44),
    );
    this.matProjRingInstanced = this.registerMaterial(
      createAdditiveMaterial("hb-mat-proj-ring-inst", scene, "#FFFFFF", 0.38),
    );
    this.matProjBoltInstanced = this.registerMaterial(
      createUnlitMaterial("hb-mat-proj-bolt-inst", scene, "#FFFFFF", 1, false),
    );

    // Additive billboarded projectile corona halo materials
    this.matProjHaloParry = this.registerMaterial(
      createAdditiveMaterial("hb-mat-proj-halo-parry", scene, PALETTE.parryGreenHalo, 0.82),
    );
    this.matProjHaloRed = this.registerMaterial(
      createAdditiveMaterial("hb-mat-proj-halo-red", scene, PALETTE.redFireHalo, 0.86),
    );
    this.matProjHaloEnergy = this.registerMaterial(
      createAdditiveMaterial("hb-mat-proj-halo-energy", scene, PALETTE.plasmaBlue, 0.78),
    );
    this.matProjHaloAcid = this.registerMaterial(
      createAdditiveMaterial("hb-mat-proj-halo-acid", scene, PALETTE.acidChartreuse, 0.62),
    );
    this.matProjHaloBfc = this.registerMaterial(
      createAdditiveMaterial("hb-mat-proj-halo-bfc", scene, PALETTE.parryGreenCore, 0.88),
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

    // Instanced 4-layer pickup materials (tinted per instance via instancedBuffers.color)
    this.matPickupRune = this.registerMaterial(
      createAdditiveMaterial("hb-mat-pickup-rune", scene, "#FFFFFF", 0.85),
    );
    this.matPickupAura = this.registerMaterial(
      createAdditiveMaterial("hb-mat-pickup-aura", scene, "#FFFFFF", 0.34),
    );
    this.matPickupBeam = this.registerMaterial(
      createAdditiveMaterial("hb-mat-pickup-beam", scene, "#FFFFFF", 0.22, true),
    );
    this.matPickupMote = this.registerMaterial(
      createAdditiveMaterial("hb-mat-pickup-mote", scene, "#FFFFFF", 0.92),
    );
    this.matPickupFallback = this.registerMaterial(
      createUnlitMaterial("hb-mat-pickup-fallback", scene, "#FFFFFF", 1),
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

      // Rich bespoke multi-stop corona sprite textures for additive projectiles
      const projParryTex = buildProjectileCoronaTexture(scene, "hb-tex-proj-halo-parry", "parry");
      const projRedTex = buildProjectileCoronaTexture(scene, "hb-tex-proj-halo-red", "red");
      const projEnergyTex = buildProjectileCoronaTexture(
        scene,
        "hb-tex-proj-halo-energy",
        "energy",
      );
      const projAcidTex = buildProjectileCoronaTexture(scene, "hb-tex-proj-halo-acid", "acid");
      const projBfcTex = buildProjectileCoronaTexture(scene, "hb-tex-proj-halo-bfc", "bfc");
      this.textures.push(projParryTex, projRedTex, projEnergyTex, projAcidTex, projBfcTex);

      const bindAdditiveSprite = (mat: StandardMaterial, tex: DynamicTexture): void => {
        mat.emissiveTexture = tex;
        mat.opacityTexture = tex;
        mat.emissiveColor = Color3.Black();
        mat.transparencyMode = StandardMaterial.MATERIAL_ALPHABLEND;
      };
      bindAdditiveSprite(this.matProjHaloParry, projParryTex);
      bindAdditiveSprite(this.matProjHaloRed, projRedTex);
      bindAdditiveSprite(this.matProjHaloEnergy, projEnergyTex);
      bindAdditiveSprite(this.matProjHaloAcid, projAcidTex);
      bindAdditiveSprite(this.matProjHaloBfc, projBfcTex);

      // Converging windup telegraph star-flare & floor warning ring textures
      const teleFlareGreenTex = buildTelegraphFlareTexture(
        scene,
        "hb-tex-tele-flare-green",
        "green",
      );
      const teleFlareRedTex = buildTelegraphFlareTexture(scene, "hb-tex-tele-flare-red", "red");
      const teleGroundGreenTex = buildFloorWarningRingTexture(
        scene,
        "hb-tex-tele-ground-green",
        "green",
      );
      const teleGroundRedTex = buildFloorWarningRingTexture(scene, "hb-tex-tele-ground-red", "red");
      this.textures.push(teleFlareGreenTex, teleFlareRedTex, teleGroundGreenTex, teleGroundRedTex);
      bindAdditiveSprite(this.matTeleFlareGreen, teleFlareGreenTex);
      bindAdditiveSprite(this.matTeleFlareRed, teleFlareRedTex);
      bindAdditiveSprite(this.matTeleGroundGreen, teleGroundGreenTex);
      bindAdditiveSprite(this.matTeleGroundRed, teleGroundRedTex);

      // Instanced white-alpha pickup & wake textures (multiplied by per-instance instancedBuffers.color;
      // emissiveColor stays Black so Babylon never blasts white over instancedBuffers.color!)
      const pickupRuneTex = buildPickupRuneTexture(scene, "hb-tex-pickup-rune");
      const pickupAuraTex = buildPickupAuraTexture(scene, "hb-tex-pickup-aura");
      const beaconGradTex = buildVerticalBeaconTexture(scene, "hb-tex-pickup-beam");
      const projWakeTex = buildProjectileWakeTexture(scene, "hb-tex-proj-wake");
      this.textures.push(pickupRuneTex, pickupAuraTex, beaconGradTex, projWakeTex);

      const bindTintedEmissiveSprite = (mat: StandardMaterial, tex: DynamicTexture): void => {
        mat.emissiveTexture = tex;
        mat.opacityTexture = tex;
        mat.emissiveColor = Color3.Black();
        mat.transparencyMode = StandardMaterial.MATERIAL_ALPHABLEND;
      };
      bindTintedEmissiveSprite(this.matPickupRune, pickupRuneTex);
      bindTintedEmissiveSprite(this.matPickupAura, pickupAuraTex);
      bindTintedEmissiveSprite(this.matPickupBeam, beaconGradTex);
      bindTintedEmissiveSprite(this.matProjWakeInstanced, projWakeTex);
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
    this.matSlayerMark = this.registerMaterial(
      createUnlitMaterial("hb-mat-ent-slayer-mark", scene, PALETTE.slayerMark, 1),
    );
    this.matShieldCyanAura = this.registerMaterial(
      createUnlitMaterial("hb-mat-thrown-shield-aura", scene, PALETTE.shieldCyan, 0.85, false),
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

  public setManagedProgressiveStreaming(enabled: boolean): void {
    this.managedProgressiveStreaming = enabled;
  }

  /**
   * Pre-instantiates Wave 1's 3 Imp Stalker and 2 Shield Soldier `.glb` rigs in the
   * pre-allocated enemy pool behind the loading overlay so clicking Play never stalls
   * instantiating skeletal meshes on Wave 1 frame 0.
   */
  public prewarmWave1EnemyRigs(): void {
    if (this.disposed) {
      return;
    }
    const wave1Specs: readonly EnemyKind[] = [
      "imp-stalker",
      "imp-stalker",
      "imp-stalker",
      "shield-soldier-metal",
      "shield-soldier-energy",
    ];
    for (let i = 0; i < wave1Specs.length; i += 1) {
      const kind = wave1Specs[i];
      const rig = this.enemyPool[i];
      if (!kind || !rig) {
        continue;
      }
      const att = this.ensureGlbForEnemyRig(rig, kind);
      if (att && !rig.inUse) {
        att.instance.root.setEnabled(false);
        this.stopRigAnimations(rig);
      }
    }
  }

  /**
   * Temporarily places pre-warmed Wave 1 enemy rigs, thrown Shield Saw, and Tier-1 pickups
   * in front of the warmup camera behind the opaque loading screen so skeletal skinning,
   * shadow-caster, and PBR shaders compile before the player enters Wave 1.
   */
  public setShaderWarmupActive(
    active: boolean,
    focusX = 0,
    focusY = 0,
    focusZ = 2,
    includeThrownShield = true,
  ): void {
    if (this.disposed || this.shaderWarmupActive === active) {
      return;
    }
    this.shaderWarmupActive = active;

    const warmupSlots: readonly {
      readonly poolIndex: number;
      readonly kind: EnemyKind;
      readonly offsetX: number;
      readonly offsetZ: number;
    }[] = [
      { poolIndex: 0, kind: "imp-stalker", offsetX: -1.8, offsetZ: -4.2 },
      { poolIndex: 3, kind: "shield-soldier-metal", offsetX: 1.8, offsetZ: -4.2 },
    ];

    const setRigWarmupOverlays = (rig: EnemyRig, enabled: boolean): void => {
      rig.telegraphOrbGreen.setEnabled(enabled);
      rig.telegraphOrbRed.setEnabled(enabled);
      rig.telegraphRingGreen.setEnabled(enabled);
      rig.telegraphRingRed.setEnabled(enabled);
      rig.telegraphFlareGreen.setEnabled(enabled);
      rig.telegraphFlareRed.setEnabled(enabled);
      rig.telegraphConvergeGreen.setEnabled(enabled);
      rig.telegraphConvergeRed.setEnabled(enabled);
      rig.telegraphGroundGreen.setEnabled(enabled);
      rig.telegraphGroundRed.setEnabled(enabled);
      rig.superheatWarmEmbers[0]?.setEnabled(enabled);
      rig.superheatHotEmbers[0]?.setEnabled(enabled);
      rig.hitSparks[0]?.setEnabled(enabled);
      rig.energyShieldDome.setEnabled(enabled);
      rig.moraleShieldDome.setEnabled(enabled);
      rig.moraleShieldRing.setEnabled(enabled);
      rig.dazeHalo.setEnabled(enabled);
      rig.burnAura.setEnabled(enabled);
      rig.shockRing.setEnabled(enabled);
    };

    if (active) {
      for (let i = 0; i < warmupSlots.length; i += 1) {
        const slot = warmupSlots[i];
        if (!slot) {
          continue;
        }
        const rig = this.enemyPool[slot.poolIndex];
        if (!rig) {
          continue;
        }
        const att = this.ensureGlbForEnemyRig(rig, slot.kind);
        rig.root.position.set(focusX + slot.offsetX, focusY, focusZ + slot.offsetZ);
        rig.root.rotation.y = 0;
        rig.root.setEnabled(true);
        if (att) {
          att.instance.root.setEnabled(true);
        }
        if (i === 0) {
          setRigWarmupOverlays(rig, true);
        }
      }

      if (includeThrownShield && this.thrownGlbInst) {
        this.thrownShieldRoot.position.set(focusX, focusY + 1.2, focusZ - 3.2);
        this.thrownShieldRoot.setEnabled(true);
      } else {
        this.thrownShieldRoot.setEnabled(false);
      }

      // Warm up instanced projectile, pickup aura/beam, and hazard pool shaders behind loading screen
      const proj0 = this.projectilePool[0];
      if (proj0 && !proj0.inUse) {
        proj0.root.position.set(focusX, focusY + 1.3, focusZ - 3.4);
        proj0.root.setEnabled(true);
        proj0.halo.material = this.matProjHaloParry;
        proj0.halo.setEnabled(true);
      }
      const proj1 = this.projectilePool[1];
      if (proj1 && !proj1.inUse) {
        proj1.root.position.set(focusX - 0.6, focusY + 1.3, focusZ - 3.4);
        proj1.root.setEnabled(true);
        proj1.halo.material = this.matProjHaloRed;
        proj1.halo.setEnabled(true);
      }
      const proj2 = this.projectilePool[2];
      if (proj2 && !proj2.inUse) {
        proj2.root.position.set(focusX + 0.6, focusY + 1.3, focusZ - 3.4);
        proj2.root.setEnabled(true);
        proj2.halo.material = this.matProjHaloEnergy;
        proj2.halo.setEnabled(true);
      }
      const pk0 = this.pickupPool[0];
      if (pk0 && !pk0.inUse) {
        pk0.root.position.set(focusX, focusY + 0.5, focusZ - 3.0);
        pk0.root.setEnabled(true);
      }
      const hz0 = this.hazardPool[0];
      if (hz0 && !hz0.inUse) {
        hz0.root.position.set(focusX, focusY + 0.04, focusZ - 3.5);
        hz0.root.setEnabled(true);
      }

      let pickupIdx = 0;
      for (const pool of this.pickupGlbPools.values()) {
        const slot = pool[0];
        if (slot && !slot.inUse) {
          slot.instance.root.position.set(
            focusX - 1.5 + pickupIdx * 0.9,
            focusY + 0.75,
            focusZ - 2.8,
          );
          slot.instance.root.setEnabled(true);
          pickupIdx += 1;
        }
      }
      return;
    }

    for (let i = 0; i < warmupSlots.length; i += 1) {
      const slot = warmupSlots[i];
      if (!slot) {
        continue;
      }
      const rig = this.enemyPool[slot.poolIndex];
      if (!rig || rig.inUse) {
        continue;
      }
      setRigWarmupOverlays(rig, false);
      rig.root.setEnabled(false);
      for (let j = 0; j < rig.glbList.length; j += 1) {
        rig.glbList[j]?.instance.root.setEnabled(false);
      }
    }
    this.thrownShieldRoot.setEnabled(false);
    for (let i = 0; i < 3; i += 1) {
      const proj = this.projectilePool[i];
      if (proj && !proj.inUse) {
        proj.root.setEnabled(false);
      }
    }
    const pk0 = this.pickupPool[0];
    if (pk0 && !pk0.inUse) {
      pk0.root.setEnabled(false);
    }
    const hz0 = this.hazardPool[0];
    if (hz0 && !hz0.inUse) {
      hz0.root.setEnabled(false);
    }
    for (const pool of this.pickupGlbPools.values()) {
      for (let i = 0; i < pool.length; i += 1) {
        const slot = pool[i];
        if (slot && !slot.inUse) {
          slot.instance.root.setEnabled(false);
        }
      }
    }
  }

  /**
   * Incrementally upgrades a single newly-loaded entity/pickup/shield `.glb` model.
   * Returns `true` if any live entity or pool was upgraded.
   */
  public upgradeLoadedModel(id: HellbreakerModelId): boolean {
    if (this.disposed || !this.catalog.isLoaded(id)) {
      return false;
    }
    if (!TRACKED_ENTITY_MODEL_IDS.includes(id)) {
      return false;
    }

    let upgraded = false;
    if (!this.upgradedModelIds.has(id)) {
      this.upgradedModelIds.add(id);
    }

    if (id === "vm-shield-saw" && !this.thrownGlbInst) {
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
        upgraded = true;
      }
      return upgraded;
    }

    for (let i = 0; i < ALL_PICKUP_KINDS.length; i += 1) {
      const kind = ALL_PICKUP_KINDS[i];
      if (!kind || PICKUP_MODEL_ID_BY_KIND[kind] !== id || this.pickupGlbPoolReady.has(kind)) {
        continue;
      }
      const style = PICKUP_VISUAL_STYLES[kind];
      const pool: PickupGlbSlot[] = [];
      for (let pIdx = 0; pIdx < style.glbPoolSize; pIdx += 1) {
        const inst = this.catalog.instantiate(id, {
          namePrefix: `hb-pickup-glb-${kind}-${String(pIdx)}`,
          maxSimultaneousLights: MAX_SIMULTANEOUS_LIGHTS,
        });
        if (!inst) {
          continue;
        }
        inst.root.scaling.set(style.glbScale, style.glbScale, style.glbScale);
        inst.root.setEnabled(false);
        this.modelInstances.push(inst);
        pool.push({ kind, instance: inst, inUse: false });
      }
      this.pickupGlbPools.set(kind, pool);
      this.pickupGlbPoolReady.add(kind);
      return pool.length > 0;
    }

    for (let i = 0; i < this.enemyPool.length; i += 1) {
      const rig = this.enemyPool[i];
      if (!rig || !rig.inUse || rig.activeKind === null) {
        continue;
      }
      if (ENEMY_VISUAL_SPECS[rig.activeKind].modelId !== id) {
        continue;
      }
      if (this.ensureGlbForEnemyRig(rig, rig.activeKind)) {
        upgraded = true;
      }
    }
    return upgraded;
  }

  public onModelsLoaded(): void {
    if (this.disposed) {
      return;
    }
    if (this.catalog.getLoadedCount() === 0) {
      return;
    }

    for (let i = 0; i < TRACKED_ENTITY_MODEL_IDS.length; i += 1) {
      const modelId = TRACKED_ENTITY_MODEL_IDS[i];
      if (modelId && this.catalog.isLoaded(modelId)) {
        this.upgradeLoadedModel(modelId);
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
          // Snap deterministically to a crisp representative pose (stride for Walk, strike for Attack, rest for Idle).
          // Babylon RuntimeAnimation caches `_enableBlending` at start() time, so stop & restart with
          // blending disabled before goToFrame() to guarantee zero stale bind/clip pose bleed.
          const wasLooping = activeClip.loopAnimation;
          const prevSpeed = activeClip.speedRatio;
          const prevBlending = activeClip.enableBlending;
          activeClip.stop();
          activeClip.enableBlending = false;
          activeClip.start(wasLooping, prevSpeed);
          const targetFrac =
            att.activeAnimClip === "walk" ? 0.25 : att.activeAnimClip === "attack" ? 0.5 : 0;
          activeClip.goToFrame(from + span * targetFrac);
          activeClip.enableBlending = prevBlending;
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
      this.hideRigOverlays(rig);
      rig.deathCollapseTimer = 0;
      rig.activeEnemyId = null;
      rig.inUse = false;
      if (rig.root.isEnabled()) {
        rig.root.setEnabled(false);
      }
    }
    for (let i = 0; i < this.projectilePool.length; i += 1) {
      const rig = this.projectilePool[i];
      if (rig) {
        rig.inUse = false;
        if (rig.root.isEnabled()) {
          rig.root.setEnabled(false);
        }
      }
    }
    for (let i = 0; i < this.pickupPool.length; i += 1) {
      const rig = this.pickupPool[i];
      if (!rig) {
        continue;
      }
      this.releasePickupGlb(rig);
      rig.inUse = false;
      if (rig.root.isEnabled()) {
        rig.root.setEnabled(false);
      }
    }
    for (let i = 0; i < this.hazardPool.length; i += 1) {
      const rig = this.hazardPool[i];
      if (rig) {
        rig.inUse = false;
        if (rig.root.isEnabled()) {
          rig.root.setEnabled(false);
        }
      }
    }
  }

  public sync(snapshot: SimSnapshot, dtSec: number): void {
    if (this.disposed) {
      return;
    }

    if (this.shaderWarmupActive) {
      return;
    }

    // Check per-archetype loaded state so standalone tests never stay stuck on fallback
    if (!this.managedProgressiveStreaming) {
      for (let i = 0; i < TRACKED_ENTITY_MODEL_IDS.length; i += 1) {
        const modelId = TRACKED_ENTITY_MODEL_IDS[i];
        if (modelId && this.catalog.isLoaded(modelId) && !this.upgradedModelIds.has(modelId)) {
          this.onModelsLoaded();
          break;
        }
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
    this.pickupGlbPools.clear();
    this.pickupGlbPoolReady.clear();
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
      CreateSphere("hb-enemy-tele-orb-g-proto", { diameter: 0.28, segments: 8 }, this.scene),
    );
    teleOrbGreenProto.material = this.matTeleOrbGreen;
    teleOrbGreenProto.setEnabled(false);

    const teleOrbRedProto = this.trackMesh(
      CreateSphere("hb-enemy-tele-orb-r-proto", { diameter: 0.28, segments: 8 }, this.scene),
    );
    teleOrbRedProto.material = this.matTeleOrbRed;
    teleOrbRedProto.setEnabled(false);

    const teleRingGreenProto = this.trackMesh(
      CreateTorus(
        "hb-enemy-tele-ring-g-proto",
        { diameter: 0.56, thickness: 0.018, tessellation: 24 },
        this.scene,
      ),
    );
    teleRingGreenProto.material = this.matTeleRingGreen;
    teleRingGreenProto.setEnabled(false);

    const teleRingRedProto = this.trackMesh(
      CreateTorus(
        "hb-enemy-tele-ring-r-proto",
        { diameter: 0.56, thickness: 0.018, tessellation: 24 },
        this.scene,
      ),
    );
    teleRingRedProto.material = this.matTeleRingRed;
    teleRingRedProto.setEnabled(false);

    const teleFlareGreenProto = this.trackMesh(
      CreatePlane("hb-enemy-tele-flare-g-proto", { size: 1.08 }, this.scene),
    );
    teleFlareGreenProto.material = this.matTeleFlareGreen;
    teleFlareGreenProto.setEnabled(false);

    const teleFlareRedProto = this.trackMesh(
      CreatePlane("hb-enemy-tele-flare-r-proto", { size: 1.08 }, this.scene),
    );
    teleFlareRedProto.material = this.matTeleFlareRed;
    teleFlareRedProto.setEnabled(false);

    const teleConvergeGreenProto = this.trackMesh(
      CreateTorus(
        "hb-enemy-tele-converge-g-proto",
        { diameter: 0.86, thickness: 0.016, tessellation: 24 },
        this.scene,
      ),
    );
    teleConvergeGreenProto.material = this.matTeleRingGreen;
    teleConvergeGreenProto.setEnabled(false);

    const teleConvergeRedProto = this.trackMesh(
      CreateTorus(
        "hb-enemy-tele-converge-r-proto",
        { diameter: 0.86, thickness: 0.016, tessellation: 24 },
        this.scene,
      ),
    );
    teleConvergeRedProto.material = this.matTeleRingRed;
    teleConvergeRedProto.setEnabled(false);

    const teleGroundGreenProto = this.trackMesh(
      CreatePlane("hb-enemy-tele-ground-g-proto", { size: 2.0 }, this.scene),
    );
    teleGroundGreenProto.material = this.matTeleGroundGreen;
    teleGroundGreenProto.setEnabled(false);

    const teleGroundRedProto = this.trackMesh(
      CreatePlane("hb-enemy-tele-ground-r-proto", { size: 2.0 }, this.scene),
    );
    teleGroundRedProto.material = this.matTeleGroundRed;
    teleGroundRedProto.setEnabled(false);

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

      // 1. Converging windup telegraph (incandescent core + star-flare + contracting ring + floor warning)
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
      const telegraphFlareGreen = makeInst(
        teleFlareGreenProto,
        `hb-enemy-tele-flare-g-${String(i)}`,
        root,
      );
      telegraphFlareGreen.billboardMode = Mesh.BILLBOARDMODE_ALL;
      const telegraphFlareRed = makeInst(
        teleFlareRedProto,
        `hb-enemy-tele-flare-r-${String(i)}`,
        root,
      );
      telegraphFlareRed.billboardMode = Mesh.BILLBOARDMODE_ALL;
      const telegraphConvergeGreen = makeInst(
        teleConvergeGreenProto,
        `hb-enemy-tele-converge-g-${String(i)}`,
        root,
      );
      const telegraphConvergeRed = makeInst(
        teleConvergeRedProto,
        `hb-enemy-tele-converge-r-${String(i)}`,
        root,
      );
      const telegraphGroundGreen = makeInst(
        teleGroundGreenProto,
        `hb-enemy-tele-ground-g-${String(i)}`,
        root,
      );
      telegraphGroundGreen.rotation.x = Math.PI * 0.5;
      const telegraphGroundRed = makeInst(
        teleGroundRedProto,
        `hb-enemy-tele-ground-r-${String(i)}`,
        root,
      );
      telegraphGroundRed.rotation.x = Math.PI * 0.5;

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
        telegraphFlareGreen,
        telegraphFlareRed,
        telegraphConvergeGreen,
        telegraphConvergeRed,
        telegraphGroundGreen,
        telegraphGroundRed,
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
        lastTelegraphGround: false,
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
      rig.telegraphFlareGreen.setEnabled(false);
      rig.telegraphConvergeGreen.setEnabled(false);
    }
    if (rig.telegraphOrbRed.isEnabled()) {
      rig.telegraphOrbRed.setEnabled(false);
      rig.telegraphRingRed.setEnabled(false);
      rig.telegraphFlareRed.setEnabled(false);
      rig.telegraphConvergeRed.setEnabled(false);
    }
    if (rig.telegraphGroundGreen.isEnabled()) {
      rig.telegraphGroundGreen.setEnabled(false);
    }
    if (rig.telegraphGroundRed.isEnabled()) {
      rig.telegraphGroundRed.setEnabled(false);
    }
    rig.lastTelegraph = "none";
    rig.lastTelegraphGround = false;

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
      // Vagary pulsing Acid Sac weakpoint (joint-driven when bound, fallback to sub-meshes; intensifies on windup)
      if (!att.joints.acidSac && att.acidSacMeshes.length > 0) {
        const isVagaryWindup = e.aiState === "windup-green" || e.aiState === "windup-red";
        const sacPulse =
          1 + Math.sin(clock * (isVagaryWindup ? 15.0 : 6.5)) * (isVagaryWindup ? 0.14 : 0.06);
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
    // 1. Converging Progress-Driven Windup Telegraph (Green Hell Surge vs Molten Red) + Floor Warning Ring
    const teleMode: "none" | "green" | "red" =
      e.aiState === "windup-green" ? "green" : e.aiState === "windup-red" ? "red" : "none";
    const showGroundWarning = teleMode !== "none" && hasFloorWarningRing(e.kind);
    if (teleMode !== rig.lastTelegraph || showGroundWarning !== rig.lastTelegraphGround) {
      rig.lastTelegraph = teleMode;
      rig.lastTelegraphGround = showGroundWarning;
      const showGreen = teleMode === "green";
      const showRed = teleMode === "red";
      rig.telegraphOrbGreen.setEnabled(showGreen);
      rig.telegraphRingGreen.setEnabled(showGreen);
      rig.telegraphFlareGreen.setEnabled(showGreen);
      rig.telegraphConvergeGreen.setEnabled(showGreen);
      rig.telegraphGroundGreen.setEnabled(showGreen && showGroundWarning);

      rig.telegraphOrbRed.setEnabled(showRed);
      rig.telegraphRingRed.setEnabled(showRed);
      rig.telegraphFlareRed.setEnabled(showRed);
      rig.telegraphConvergeRed.setEnabled(showRed);
      rig.telegraphGroundRed.setEnabled(showRed && showGroundWarning);
    }
    if (teleMode !== "none") {
      const windupSec = Math.max(0.15, ENEMY_ARCHETYPES[e.kind].windupSec);
      const windupProgress = clamp(1 - e.stateTimer / windupSec, 0, 1);

      // Archetype-specific weapon / hand / cannon anchor
      let orbX: number;
      let orbY: number;
      let orbZ: number;
      if (e.kind === "imp-stalker") {
        orbX = 0.24;
        orbY = h * 0.68;
        orbZ = r + 0.36;
      } else if (e.kind === "shield-soldier-metal" || e.kind === "shield-soldier-energy") {
        orbX = 0.38;
        orbY = h * 0.62;
        orbZ = r + 0.46;
      } else if (e.kind === "hell-knight" || e.kind === "leader-demon") {
        orbX = r * 0.56;
        orbY = h * 0.78;
        orbZ = r + 0.36;
      } else if (e.kind === "mancubus") {
        orbX = 0;
        orbY = h * 0.58;
        orbZ = r + 0.62;
      } else if (e.kind === "vagary-champion") {
        orbX = r * 0.54;
        orbY = h * 0.66;
        orbZ = r + 0.52;
      } else {
        // hell-titan raised right war-club / strike fist
        orbX = r * 0.85;
        orbY = h * 0.72;
        orbZ = r + 1.15;
      }

      const baseScale =
        e.kind === "hell-titan"
          ? 1.65
          : e.kind === "vagary-champion"
            ? 1.15
            : Math.min(1.05, Math.max(0.76, r * 0.82));
      const accelFreq = 18 + windupProgress * 26;
      const pulse = 1 + Math.sin(clock * accelFreq) * (0.12 + windupProgress * 0.08);
      // High-frequency 36 Hz imminent-strike strobe flash when > 75% wound up
      const finalStrobe =
        windupProgress > 0.75 ? (Math.sin(clock * 36 * Math.PI * 2) > 0 ? 1.24 : 0.9) : 1.0;

      const orbScale = baseScale * (0.78 + windupProgress * 0.36) * pulse * finalStrobe;
      const flareScale = baseScale * (0.58 + windupProgress * 0.54) * finalStrobe;
      const convergeScale = baseScale * (1.02 - windupProgress * 0.62);
      const innerRingScale = baseScale * (0.86 - windupProgress * 0.24) * pulse;

      const orb = teleMode === "green" ? rig.telegraphOrbGreen : rig.telegraphOrbRed;
      const ring = teleMode === "green" ? rig.telegraphRingGreen : rig.telegraphRingRed;
      const flare = teleMode === "green" ? rig.telegraphFlareGreen : rig.telegraphFlareRed;
      const converge = teleMode === "green" ? rig.telegraphConvergeGreen : rig.telegraphConvergeRed;

      orb.position.set(orbX, orbY, orbZ);
      orb.scaling.set(orbScale, orbScale, orbScale);

      flare.position.set(orbX, orbY, orbZ);
      flare.scaling.set(flareScale, flareScale, 1);

      ring.position.set(orbX, orbY, orbZ);
      ring.scaling.set(innerRingScale, innerRingScale, innerRingScale);
      ring.rotation.set(Math.PI * 0.5, 0, clock * (5.2 + windupProgress * 4.5));

      converge.position.set(orbX, orbY, orbZ);
      converge.scaling.set(convergeScale, convergeScale, convergeScale);
      converge.rotation.set(Math.PI * 0.5, 0, -clock * (5.8 + windupProgress * 6.5));

      if (showGroundWarning) {
        const ground = teleMode === "green" ? rig.telegraphGroundGreen : rig.telegraphGroundRed;
        const groundRadius =
          e.kind === "hell-titan"
            ? 6.4
            : e.kind === "vagary-champion"
              ? 3.4
              : e.kind === "mancubus"
                ? 2.6
                : e.kind === "leader-demon"
                  ? 2.5
                  : 2.3;
        const groundFwd =
          e.kind === "hell-titan" ? r * 0.75 : e.kind === "vagary-champion" ? r * 0.6 : r * 0.5;
        const gScale = groundRadius * (0.72 + windupProgress * 0.32) * (finalStrobe > 1 ? 1.08 : 1);
        ground.position.set(0, 0.04, groundFwd);
        ground.scaling.set(gScale, gScale, 1);
        ground.rotation.set(Math.PI * 0.5, 0, clock * (teleMode === "green" ? 1.8 : -1.4));
      }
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
      // On initial spawn (prevClip === null), start without blending so we snap cleanly onto
      // the seeded Idle/Walk/Attack pose rather than blending from any stale glTF load pose.
      const prevBlending = targetClip.enableBlending;
      if (prevClip === null) {
        targetClip.enableBlending = false;
      }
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
      if (prevClip === null) {
        targetClip.enableBlending = prevBlending;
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
    // Shared GPU-instanced prototypes (per-instance Color4 via instancedBuffers.color)
    const coreProto = this.trackMesh(
      CreateSphere("hb-proj-core-proto", { diameter: 0.24, segments: 8 }, this.scene),
    );
    coreProto.material = this.matProjCoreInstanced;
    coreProto.registerInstancedBuffer("color", 4);
    coreProto.instancedBuffers.color = new Color4(1, 1, 1, 1);
    coreProto.setEnabled(false);

    const shellProto = this.trackMesh(
      CreateSphere("hb-proj-shell-proto", { diameter: 0.44, segments: 4 }, this.scene),
    );
    shellProto.material = this.matProjShellInstanced;
    shellProto.registerInstancedBuffer("color", 4);
    shellProto.instancedBuffers.color = new Color4(1, 1, 1, 0.72);
    shellProto.setEnabled(false);

    const wakeProto = this.trackMesh(
      CreateCylinder(
        "hb-proj-wake-proto",
        {
          height: 1.0,
          diameterTop: 0.02,
          diameterBottom: 0.34,
          tessellation: 10,
          cap: Mesh.NO_CAP,
        },
        this.scene,
      ),
    );
    wakeProto.material = this.matProjWakeInstanced;
    wakeProto.registerInstancedBuffer("color", 4);
    wakeProto.instancedBuffers.color = new Color4(1, 1, 1, 0.85);
    wakeProto.setEnabled(false);

    const ringProto = this.trackMesh(
      CreateTorus(
        "hb-proj-ring-proto",
        { diameter: 0.76, thickness: 0.02, tessellation: 24 },
        this.scene,
      ),
    );
    ringProto.material = this.matProjRingInstanced;
    ringProto.registerInstancedBuffer("color", 4);
    ringProto.instancedBuffers.color = new Color4(1, 1, 1, 0.78);
    ringProto.setEnabled(false);

    const boltProto = this.trackMesh(
      CreateCylinder(
        "hb-proj-bolt-proto",
        { height: 1.1, diameterTop: 0.06, diameterBottom: 0.22, tessellation: 6 },
        this.scene,
      ),
    );
    boltProto.material = this.matProjBoltInstanced;
    boltProto.registerInstancedBuffer("color", 4);
    boltProto.instancedBuffers.color = new Color4(1, 1, 1, 1);
    boltProto.setEnabled(false);

    const makeProjInst = (
      proto: Mesh,
      name: string,
      parent: TransformNode,
      color: Color4,
    ): InstancedMesh => {
      const inst = proto.createInstance(name);
      inst.isPickable = false;
      inst.parent = parent;
      inst.instancedBuffers.color = color;
      this.disposables.push(inst);
      return inst;
    };

    for (let i = 0; i < MAX_PROJECTILE_POOL; i += 1) {
      const root = this.trackNode(new TransformNode(`hb-proj-${String(i)}`, this.scene));
      root.setEnabled(false);

      // Layer 1: Compact incandescent energy nucleus (GPU-instanced)
      const coreColor = new Color4(1, 1, 1, 1);
      const core = makeProjInst(coreProto, `hb-proj-core-${String(i)}`, root, coreColor);

      // Layer 2: Additive faceted outer plasma/flame shell counter-spinning along local Z
      const shellColor = new Color4(1, 0.45, 0.15, 0.72);
      const outerShell = makeProjInst(shellProto, `hb-proj-shell-${String(i)}`, root, shellColor);
      outerShell.scaling.set(1, 1, 1.28);

      // Layer 3: Bespoke additive billboarded corona halo (preserves BILLBOARDMODE_ALL on hb-proj-halo-*)
      const halo = this.trackMesh(
        CreatePlane(`hb-proj-halo-${String(i)}`, { size: 1.48 }, this.scene),
      );
      halo.parent = root;
      halo.billboardMode = Mesh.BILLBOARDMODE_ALL;
      halo.material = this.matProjHaloRed;

      // Layer 4: Tapered velocity-aligned additive wake cone pointing backward along -Z
      const wakeColor = new Color4(1, 0.4, 0.12, 0.62);
      const wakeTail = makeProjInst(wakeProto, `hb-proj-wake-${String(i)}`, root, wakeColor);
      wakeTail.rotation.x = -Math.PI * 0.5;
      wakeTail.position.set(0, 0, -0.6);

      // Layer 5: Dual counter-rotating tilted orbital energy rune rings
      const runeRingColor = new Color4(0.48, 1.0, 0.62, 0.88);
      const runeRing = makeProjInst(ringProto, `hb-proj-ring-${String(i)}`, root, runeRingColor);
      runeRing.setEnabled(false);

      const runeRing2Color = new Color4(0.84, 1.0, 0.9, 0.76);
      const runeRing2 = makeProjInst(ringProto, `hb-proj-ring2-${String(i)}`, root, runeRing2Color);
      runeRing2.setEnabled(false);

      const boltColor = new Color4(0.48, 1.0, 0.62, 1);
      const boltBody = makeProjInst(boltProto, `hb-proj-bolt-${String(i)}`, root, boltColor);
      boltBody.rotation.x = Math.PI * 0.5;
      boltBody.setEnabled(false);

      this.projectilePool.push({
        root,
        core,
        coreColor,
        outerShell,
        shellColor,
        halo,
        wakeTail,
        wakeColor,
        runeRing,
        runeRingColor,
        runeRing2,
        runeRing2Color,
        boltBody,
        boltColor,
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

      // Orient EVERY moving projectile cleanly along its velocity vector (+Z forward, wake cone trails -Z)
      const horizSpeed = Math.hypot(proj.vx, proj.vz);
      const speed = Math.hypot(horizSpeed, proj.vy);
      if (horizSpeed > 0.01) {
        rig.root.rotation.set(-Math.atan2(proj.vy, horizSpeed), Math.atan2(proj.vx, proj.vz), 0);
      } else if (Math.abs(proj.vy) > 0.01) {
        rig.root.rotation.set(proj.vy > 0 ? -Math.PI * 0.5 : Math.PI * 0.5, 0, 0);
      } else {
        rig.root.rotation.set(0, 0, 0);
      }

      // Respect proj.radius scaling so Hell Titan (0.72m) & Mancubus/Vagary (0.44m) volleys read massive
      const scaleBase = Math.max(0.55, proj.radius / 0.36);
      const pulse = 1 + Math.sin(clock * 18 + proj.id) * 0.09;
      const mult =
        proj.kind === "bfc-bolt"
          ? 1.85
          : proj.kind === "reflected-surge"
            ? 1.28
            : proj.kind === "chainshot-ball"
              ? 1.25
              : 1.0;
      const s = scaleBase * pulse * mult;
      rig.root.scaling.set(s, s, s);

      // 24 Hz incandescent core pulse
      if (rig.core.isEnabled()) {
        const corePulse = 1 + Math.sin(clock * 24 + proj.id * 1.7) * 0.16;
        rig.core.scaling.set(corePulse, corePulse, corePulse);
      }

      // Counter-spinning outer additive plasma/flame shell along local Z
      if (rig.outerShell.isEnabled()) {
        const shellScale = 1 + Math.cos(clock * 16 + proj.id) * 0.1;
        rig.outerShell.rotation.set(clock * 3.4, clock * 2.1, -clock * 9.0 + proj.id);
        rig.outerShell.scaling.set(shellScale, shellScale, shellScale * 1.32);
      }

      // Velocity-scaled wake cone stretching backward along -Z
      if (rig.wakeTail.isEnabled()) {
        const speedMul =
          proj.kind === "reflected-surge" || proj.kind === "bfc-bolt" ? 0.115 : 0.088;
        const tailLen = clamp(speed * speedMul, 0.72, 2.4);
        const tailWidth = proj.kind === "acid-glob" ? 0.85 : 1.0;
        rig.wakeTail.position.set(0, 0, -tailLen * 0.5);
        rig.wakeTail.scaling.set(tailWidth, tailLen, tailWidth);
      }

      // Subtle counter-rotating arcane orbital rings (strictly on green-surge/reflected-surge/plasma/bfc/chainshot)
      if (rig.runeRing.isEnabled()) {
        const rScale =
          proj.kind === "plasma-enemy" ? 0.8 : proj.kind === "reflected-surge" ? 0.86 : 0.96;
        rig.runeRing.scaling.set(rScale, rScale, rScale);
        rig.runeRing.rotation.set(clock * 6.0 + proj.id, clock * 4.4, 0.45);
      }
      if (rig.runeRing2.isEnabled()) {
        const r2Scale = proj.kind === "reflected-surge" ? 1.02 : 1.12;
        rig.runeRing2.rotation.set(-clock * 5.2 + proj.id * 0.7, -clock * 6.2, -0.72);
        rig.runeRing2.scaling.set(r2Scale, r2Scale, r2Scale);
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
    rig.outerShell.setEnabled(true);
    rig.halo.setEnabled(true);
    rig.wakeTail.setEnabled(true);
    rig.runeRing.setEnabled(false);
    rig.runeRing2.setEnabled(false);
    rig.boltBody.setEnabled(false);

    switch (kind) {
      case "green-surge":
        // Vivid unmistakable emerald-green parryable Hell Surge with sleek counter-rotating arcane rings
        rig.coreColor.set(0.88, 1.0, 0.92, 1.0);
        rig.shellColor.set(0.18, 0.96, 0.44, 0.72);
        rig.wakeColor.set(0.16, 0.94, 0.42, 0.88);
        rig.runeRingColor.set(0.38, 0.96, 0.56, 0.78);
        rig.runeRing2Color.set(0.62, 0.98, 0.76, 0.56);
        rig.halo.material = this.matProjHaloParry;
        rig.runeRing.setEnabled(true);
        rig.runeRing2.setEnabled(true);
        break;
      case "reflected-surge":
        // Supercharged emerald parried reflection with slim translucent rings so reticle stays razor-clear
        rig.coreColor.set(0.92, 1.0, 0.95, 1.0);
        rig.shellColor.set(0.34, 0.96, 0.58, 0.7);
        rig.wakeColor.set(0.28, 0.96, 0.54, 0.88);
        rig.runeRingColor.set(0.52, 1.0, 0.72, 0.76);
        rig.runeRing2Color.set(0.24, 0.92, 0.52, 0.54);
        rig.halo.material = this.matProjHaloParry;
        rig.runeRing.setEnabled(true);
        rig.runeRing2.setEnabled(true);
        break;
      case "red-fire":
        // Roaring molten fireball: gold-amber nucleus + crimson-orange flame shell + trailing fire streak (zero geometric rings!)
        rig.coreColor.set(1.0, 0.88, 0.48, 1.0);
        rig.shellColor.set(1.0, 0.32, 0.06, 0.76);
        rig.wakeColor.set(1.0, 0.36, 0.08, 0.92);
        rig.halo.material = this.matProjHaloRed;
        break;
      case "plasma-enemy":
        // Electric cyan core + crackling cyan-violet shell & subtle plasma collar ring
        rig.coreColor.set(0.84, 0.98, 1.0, 1.0);
        rig.shellColor.set(0.32, 0.78, 0.96, 0.72);
        rig.wakeColor.set(0.56, 0.38, 0.98, 0.85);
        rig.runeRingColor.set(0.38, 0.82, 0.98, 0.58);
        rig.halo.material = this.matProjHaloEnergy;
        rig.runeRing.setEnabled(true);
        break;
      case "acid-glob":
        // Toxic glowing bile-green core + venomous mottled caustic shell + bile wake (zero geometric rings)
        rig.coreColor.set(0.76, 0.94, 0.32, 1.0);
        rig.shellColor.set(0.42, 0.74, 0.14, 0.62);
        rig.wakeColor.set(0.38, 0.68, 0.12, 0.78);
        rig.halo.material = this.matProjHaloAcid;
        break;
      case "chainshot-ball":
        rig.coreColor.set(1.0, charged ? 0.92 : 0.68, charged ? 0.52 : 0.22, 1.0);
        rig.shellColor.set(1.0, 0.46, 0.14, 0.76);
        rig.wakeColor.set(1.0, 0.36, 0.1, 0.68);
        rig.runeRingColor.set(1.0, charged ? 0.94 : 0.52, charged ? 0.7 : 0.18, 0.88);
        rig.runeRing2Color.set(1.0, 0.76, 0.32, 0.76);
        rig.halo.material = this.matProjHaloRed;
        rig.runeRing.setEnabled(true);
        rig.runeRing2.setEnabled(charged);
        break;
      case "bfc-bolt":
        rig.coreColor.set(0.92, 1.0, 0.96, 1.0);
        rig.shellColor.set(0.34, 1.0, 0.66, 0.85);
        rig.wakeColor.set(0.26, 0.92, 0.76, 0.82);
        rig.runeRingColor.set(0.48, 1.0, 0.68, 0.94);
        rig.runeRing2Color.set(0.44, 0.9, 1.0, 0.86);
        rig.boltColor.set(0.52, 1.0, 0.66, 1.0);
        rig.halo.material = this.matProjHaloBfc;
        rig.runeRing.setEnabled(true);
        rig.runeRing2.setEnabled(true);
        rig.boltBody.setEnabled(true);
        break;
      case "holy-dagger":
        rig.core.setEnabled(false);
        rig.outerShell.setEnabled(false);
        rig.wakeColor.set(1.0, 0.84, 0.4, 0.68);
        rig.boltColor.set(1.0, 0.84, 0.4, 1.0);
        rig.halo.material = this.matProjHaloParry;
        rig.boltBody.setEnabled(true);
        break;
      case "turret-bolt":
        rig.core.setEnabled(false);
        rig.outerShell.setEnabled(false);
        rig.halo.setEnabled(false);
        rig.wakeColor.set(1.0, 0.68, 0.24, 0.66);
        rig.boltColor.set(1.0, 0.88, 0.48, 1.0);
        rig.boltBody.setEnabled(true);
        break;
    }
  }

  private buildPickupPool(): void {
    // Shared GPU-instanced prototypes for ALL 4 pickup layers + procedural fallback shapes (1 draw call each!)
    const runeProto = this.trackMesh(
      CreatePlane("hb-pickup-rune-proto", { size: 1.05 }, this.scene),
    );
    runeProto.material = this.matPickupRune;
    runeProto.registerInstancedBuffer("color", 4);
    runeProto.instancedBuffers.color = new Color4(1, 1, 1, 0.85);
    runeProto.setEnabled(false);

    const auraProto = this.trackMesh(
      CreatePlane("hb-pickup-aura-proto", { size: 1.28 }, this.scene),
    );
    auraProto.material = this.matPickupAura;
    auraProto.registerInstancedBuffer("color", 4);
    auraProto.instancedBuffers.color = new Color4(1, 1, 1, 0.52);
    auraProto.setEnabled(false);

    const beamProto = this.trackMesh(
      CreateCylinder(
        "hb-pickup-beam-proto",
        {
          height: 1.55,
          diameterTop: 0.34,
          diameterBottom: 0.16,
          tessellation: 12,
          cap: Mesh.NO_CAP,
        },
        this.scene,
      ),
    );
    beamProto.material = this.matPickupBeam;
    beamProto.registerInstancedBuffer("color", 4);
    beamProto.instancedBuffers.color = new Color4(1, 1, 1, 0.72);
    beamProto.setEnabled(false);

    const moteProto = this.trackMesh(
      CreateBox("hb-pickup-mote-proto", { width: 0.055, height: 0.09, depth: 0.055 }, this.scene),
    );
    moteProto.material = this.matPickupMote;
    moteProto.registerInstancedBuffer("color", 4);
    moteProto.instancedBuffers.color = new Color4(1, 1, 1, 0.9);
    moteProto.setEnabled(false);

    // Instanced procedural fallback shape prototypes (eliminates 288 unique mesh bloat!)
    const makeFbProto = (mesh: Mesh): Mesh => {
      const tracked = this.trackMesh(mesh);
      tracked.material = this.matPickupFallback;
      tracked.registerInstancedBuffer("color", 4);
      tracked.instancedBuffers.color = new Color4(1, 1, 1, 1);
      tracked.setEnabled(false);
      return tracked;
    };

    const fbCrossVProto = makeFbProto(
      CreateBox(
        "hb-pickup-fb-cross-v-proto",
        { width: 0.16, height: 0.44, depth: 0.14 },
        this.scene,
      ),
    );
    const fbCrossHProto = makeFbProto(
      CreateBox(
        "hb-pickup-fb-cross-h-proto",
        { width: 0.44, height: 0.16, depth: 0.14 },
        this.scene,
      ),
    );
    const fbArmorProto = makeFbProto(
      CreateCylinder(
        "hb-pickup-fb-armor-proto",
        { height: 0.46, diameterTop: 0.12, diameterBottom: 0.42, tessellation: 6 },
        this.scene,
      ),
    );
    const fbShellProto = makeFbProto(
      CreateCylinder(
        "hb-pickup-fb-shell-proto",
        { height: 0.36, diameter: 0.14, tessellation: 8 },
        this.scene,
      ),
    );
    const fbCrateProto = makeFbProto(
      CreateBox("hb-pickup-fb-crate-proto", { width: 0.42, height: 0.3, depth: 0.32 }, this.scene),
    );
    const fbGemProto = makeFbProto(
      CreateCylinder(
        "hb-pickup-fb-gem-proto",
        { height: 0.54, diameterTop: 0.04, diameterBottom: 0.36, tessellation: 5 },
        this.scene,
      ),
    );
    const fbOrbProto = makeFbProto(
      CreateSphere("hb-pickup-fb-orb-proto", { diameter: 0.44, segments: 8 }, this.scene),
    );

    const makeColorInst = (
      proto: Mesh,
      name: string,
      parent: TransformNode,
      color: Color4,
    ): InstancedMesh => {
      const inst = proto.createInstance(name);
      inst.isPickable = false;
      inst.parent = parent;
      inst.instancedBuffers.color = color;
      this.disposables.push(inst);
      return inst;
    };

    for (let i = 0; i < MAX_PICKUP_POOL; i += 1) {
      const root = this.trackNode(new TransformNode(`hb-pickup-${String(i)}`, this.scene));
      root.setEnabled(false);

      // Layer 1: Grounded Floor Rune Disc pinned cleanly to floorY + 0.03 (NEVER bobs!)
      const runeColor = new Color4(1, 1, 1, 0.85);
      const runeDisc = makeColorInst(runeProto, `hb-pickup-rune-${String(i)}`, root, runeColor);
      runeDisc.position.set(0, 0.03, 0);
      runeDisc.rotation.x = Math.PI * 0.5;

      // Layer 2: Bobbing/spinning body pivot holding either pre-warmed .glb or instanced fallback
      const bodyPivot = this.trackNode(
        new TransformNode(`hb-pickup-body-${String(i)}`, this.scene),
      );
      bodyPivot.parent = root;
      bodyPivot.position.set(0, 0.48, 0);

      const fallbackRoot = this.trackNode(
        new TransformNode(`hb-pickup-fb-${String(i)}`, this.scene),
      );
      fallbackRoot.parent = bodyPivot;

      const fbCrossVColor = new Color4(1, 1, 1, 1);
      const fbCrossV = makeColorInst(
        fbCrossVProto,
        `hb-pickup-hp-v-${String(i)}`,
        fallbackRoot,
        fbCrossVColor,
      );
      fbCrossV.setEnabled(false);

      const fbCrossHColor = new Color4(1, 1, 1, 1);
      const fbCrossH = makeColorInst(
        fbCrossHProto,
        `hb-pickup-hp-h-${String(i)}`,
        fallbackRoot,
        fbCrossHColor,
      );
      fbCrossH.setEnabled(false);

      const fbArmorColor = new Color4(1, 1, 1, 1);
      const fbArmor = makeColorInst(
        fbArmorProto,
        `hb-pickup-armor-${String(i)}`,
        fallbackRoot,
        fbArmorColor,
      );
      fbArmor.setEnabled(false);

      const fbShellLColor = new Color4(1, 1, 1, 1);
      const fbShellL = makeColorInst(
        fbShellProto,
        `hb-pickup-shell-${String(i)}-l`,
        fallbackRoot,
        fbShellLColor,
      );
      fbShellL.position.set(-0.12, 0, 0);
      fbShellL.setEnabled(false);

      const fbShellRColor = new Color4(1, 1, 1, 1);
      const fbShellR = makeColorInst(
        fbShellProto,
        `hb-pickup-shell-${String(i)}-r`,
        fallbackRoot,
        fbShellRColor,
      );
      fbShellR.position.set(0.12, 0, 0);
      fbShellR.setEnabled(false);

      const fbCrateColor = new Color4(1, 1, 1, 1);
      const fbCrate = makeColorInst(
        fbCrateProto,
        `hb-pickup-crate-${String(i)}`,
        fallbackRoot,
        fbCrateColor,
      );
      fbCrate.setEnabled(false);

      const fbGemColor = new Color4(1, 1, 1, 1);
      const fbGem = makeColorInst(
        fbGemProto,
        `hb-pickup-gem-${String(i)}`,
        fallbackRoot,
        fbGemColor,
      );
      fbGem.setEnabled(false);

      const fbOrbColor = new Color4(1, 1, 1, 1);
      const fbOrb = makeColorInst(
        fbOrbProto,
        `hb-pickup-orb-${String(i)}`,
        fallbackRoot,
        fbOrbColor,
      );
      fbOrb.setEnabled(false);

      // Layer 3: Additive billboard radial aura halo echoing DOOM: The Dark Ages luminous pickup halos
      const auraColor = new Color4(1, 1, 1, 0.52);
      const auraHalo = makeColorInst(
        auraProto,
        `hb-pickup-aura-${String(i)}`,
        bodyPivot,
        auraColor,
      );
      auraHalo.billboardMode = Mesh.BILLBOARDMODE_ALL;

      // Layer 4A: Translucent tapered vertical light beacon shaft
      const beamColor = new Color4(1, 1, 1, 0.18);
      const beaconBeam = makeColorInst(beamProto, `hb-pickup-beam-${String(i)}`, root, beamColor);

      // Layer 4B: 2 GPU-instanced rising/orbiting energy motes per pickup (1 draw call for all 64 motes)
      const motes: InstancedMesh[] = [];
      const moteColors: Color4[] = [];
      for (let mIdx = 0; mIdx < PICKUP_MOTES_PER_RIG; mIdx += 1) {
        const mColor = new Color4(1, 1, 1, 0.85);
        const mote = makeColorInst(
          moteProto,
          `hb-pickup-mote-${String(i)}-${String(mIdx)}`,
          root,
          mColor,
        );
        motes.push(mote);
        moteColors.push(mColor);
      }

      this.pickupPool.push({
        root,
        bodyPivot,
        fallbackRoot,
        runeDisc,
        runeColor,
        auraHalo,
        auraColor,
        beaconBeam,
        beamColor,
        motes,
        moteColors,
        fbCrossV,
        fbCrossVColor,
        fbCrossH,
        fbCrossHColor,
        fbArmor,
        fbArmorColor,
        fbShellL,
        fbShellLColor,
        fbShellR,
        fbShellRColor,
        fbCrate,
        fbCrateColor,
        fbGem,
        fbGemColor,
        fbOrb,
        fbOrbColor,
        assignedGlb: null,
        inUse: false,
        lastKind: null,
        lastUsingGlb: false,
      });
    }
  }

  private releasePickupGlb(rig: PickupRig): void {
    const slot = rig.assignedGlb;
    if (!slot) {
      return;
    }
    slot.inUse = false;
    slot.instance.root.setEnabled(false);
    slot.instance.root.parent = null;
    rig.assignedGlb = null;
  }

  private acquirePickupGlb(kind: PickupKind): PickupGlbSlot | null {
    const pool = this.pickupGlbPools.get(kind);
    if (!pool) {
      return null;
    }
    for (let i = 0; i < pool.length; i += 1) {
      const slot = pool[i];
      if (slot && !slot.inUse) {
        slot.inUse = true;
        return slot;
      }
    }
    return null;
  }

  private syncPickups(pickups: readonly PickupState[], clock: number): void {
    const count = Math.min(pickups.length, this.pickupPool.length);

    // Pass 1: Release any pre-warmed .glb instances whose slot is no longer active or changed kind
    for (let i = 0; i < this.pickupPool.length; i += 1) {
      const rig = this.pickupPool[i];
      if (!rig) {
        continue;
      }
      const p = i < count ? pickups[i] : undefined;
      if (!p) {
        this.releasePickupGlb(rig);
        rig.inUse = false;
        if (rig.root.isEnabled()) {
          rig.root.setEnabled(false);
        }
      } else if (rig.assignedGlb && rig.assignedGlb.kind !== p.kind) {
        this.releasePickupGlb(rig);
      }
    }

    // Pass 2: Sync all active pickups (zero heap allocations!)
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

      const style = PICKUP_VISUAL_STYLES[p.kind];

      // Attach a pre-warmed .glb instance if available (never allocates in sync!)
      if (!rig.assignedGlb) {
        const glbSlot = this.acquirePickupGlb(p.kind);
        if (glbSlot) {
          glbSlot.instance.root.parent = rig.bodyPivot;
          glbSlot.instance.root.position.set(0, 0, 0);
          glbSlot.instance.root.rotation.set(0, 0, 0);
          glbSlot.instance.root.scaling.set(style.glbScale, style.glbScale, style.glbScale);
          glbSlot.instance.root.setEnabled(true);
          rig.assignedGlb = glbSlot;
        }
      }

      const usingGlb = rig.assignedGlb !== null;
      if (rig.lastKind !== p.kind || rig.lastUsingGlb !== usingGlb) {
        rig.lastKind = p.kind;
        rig.lastUsingGlb = usingGlb;
        this.applyPickupKind(rig, p.kind, usingGlb);
      }

      const floorY = p.floorY ?? getBaseFloorY(p.z);
      const vacuuming = p.vacuuming === true;
      const isDespawnWarn = p.life < PICKUP_DESPAWN_WARN_SEC;
      const blinkFreq = p.life < 1.5 ? 28 : 16;
      const blinkVisible = !isDespawnWarn || Math.sin(clock * blinkFreq + p.id) >= -0.15;

      // Root pinned strictly to floorY so Layer 1 floor rune disc NEVER floats or bobs!
      rig.root.position.set(p.x, floorY, p.z);

      // Layer 1: Grounded Floor Rune Disc at local y = 0.03
      const runeScale = vacuuming ? 0.52 : style.isRare ? 1.16 : 0.96;
      const runePulse = 1 + Math.sin(clock * 3.2 + p.id) * 0.05;
      rig.runeDisc.position.set(0, 0.03, 0);
      rig.runeDisc.rotation.set(Math.PI * 0.5, 0, clock * 0.9 + p.id);
      rig.runeDisc.scaling.set(runeScale * runePulse, runeScale * runePulse, 1);
      rig.runeColor.set(style.r, style.g, style.b, vacuuming ? 0.25 : blinkVisible ? 0.86 : 0.22);

      // Layer 2: Single smooth bobPhase bob + clean spin (fixes double-bobPhase wobble bug!)
      const localBodyY = Math.max(0.48, p.y - floorY + 0.48);
      const bob = vacuuming ? 0 : Math.sin(p.bobPhase) * 0.09;
      rig.bodyPivot.position.set(0, localBodyY + bob, 0);
      rig.bodyPivot.rotation.set(
        vacuuming ? 0.34 : 0,
        p.bobPhase * 0.85,
        vacuuming ? Math.sin(clock * 18 + p.id) * 0.14 : 0,
      );
      if (vacuuming) {
        rig.bodyPivot.scaling.set(0.76, 1.18, 0.76);
      } else {
        rig.bodyPivot.scaling.set(1, 1, 1);
      }
      if (rig.bodyPivot.isEnabled() !== blinkVisible) {
        rig.bodyPivot.setEnabled(blinkVisible);
      }

      // Layer 3: Luminous billboard radial aura halo around pickup body
      const auraPulse = (style.isRare ? 1.16 : 0.96) * (1 + Math.sin(clock * 4.5 + p.id) * 0.08);
      rig.auraHalo.scaling.set(auraPulse, auraPulse, 1);
      rig.auraColor.set(
        style.r,
        style.g,
        style.b,
        blinkVisible ? style.auraAlpha * (vacuuming ? 0.85 : 1.0) : 0.1,
      );

      // Layer 4A: Ultra-subtle open-ended wispy vertical light column (zero washout over .glb pickups)
      const showBeam = !vacuuming && blinkVisible;
      if (rig.beaconBeam.isEnabled() !== showBeam) {
        rig.beaconBeam.setEnabled(showBeam);
      }
      if (showBeam) {
        const beamPulse = 1 + Math.sin(clock * 2.8 + p.id * 1.3) * 0.06;
        const beamScaleY = style.beamHeight / 1.55;
        rig.beaconBeam.position.set(0, style.beamHeight * 0.5 + 0.1, 0);
        rig.beaconBeam.scaling.set(beamPulse, beamScaleY, beamPulse);
        rig.beamColor.set(style.r, style.g, style.b, style.beamAlpha);
      }

      // Layer 4B: 2 GPU-instanced rising/orbiting energy motes
      const showMotes = !vacuuming && blinkVisible;
      for (let mIdx = 0; mIdx < rig.motes.length; mIdx += 1) {
        const mote = rig.motes[mIdx];
        const mColor = rig.moteColors[mIdx];
        if (!mote || !mColor) {
          continue;
        }
        if (mote.isEnabled() !== showMotes) {
          mote.setEnabled(showMotes);
        }
        if (!showMotes) {
          continue;
        }
        const cycle = (clock * 0.72 + mIdx * 0.5 + p.id * 0.23) % 1;
        const angle = clock * 2.1 + mIdx * Math.PI + p.id * 1.1;
        const orbitR = (style.isRare ? 0.36 : 0.28) * (1 - cycle * 0.25);
        const riseY = 0.16 + cycle * (style.isRare ? 1.55 : 1.05);
        const env = cycle < 0.2 ? cycle / 0.2 : cycle > 0.75 ? (1 - cycle) / 0.25 : 1.0;
        const ms = Math.max(0.15, env * (style.isRare ? 1.1 : 0.85));
        mote.position.set(Math.cos(angle) * orbitR, riseY, Math.sin(angle) * orbitR);
        mote.rotation.set(clock * 3.5 + mIdx, angle, clock * 2.6);
        mote.scaling.set(ms, ms, ms);
        mColor.set(
          Math.min(1, style.r + 0.25),
          Math.min(1, style.g + 0.25),
          Math.min(1, style.b + 0.25),
          env * 0.88,
        );
      }
    }
  }

  private applyPickupKind(rig: PickupRig, kind: PickupKind, usingGlb: boolean): void {
    const style = PICKUP_VISUAL_STYLES[kind];
    rig.fallbackRoot.setEnabled(!usingGlb);

    rig.fbCrossV.setEnabled(false);
    rig.fbCrossH.setEnabled(false);
    rig.fbArmor.setEnabled(false);
    rig.fbShellL.setEnabled(false);
    rig.fbShellR.setEnabled(false);
    rig.fbCrate.setEnabled(false);
    rig.fbGem.setEnabled(false);
    rig.fbOrb.setEnabled(false);

    if (usingGlb) {
      return;
    }

    switch (style.fallbackShape) {
      case "health":
        rig.fbCrossV.setEnabled(true);
        rig.fbCrossH.setEnabled(true);
        rig.fbCrossVColor.set(style.r, style.g, style.b, 1);
        rig.fbCrossHColor.set(style.r, style.g, style.b, 1);
        break;
      case "armor":
        rig.fbArmor.setEnabled(true);
        rig.fbArmorColor.set(style.r, style.g, style.b, 1);
        break;
      case "shells":
        rig.fbShellL.setEnabled(true);
        rig.fbShellR.setEnabled(true);
        rig.fbShellLColor.set(style.r, style.g, style.b, 1);
        rig.fbShellRColor.set(style.r, style.g, style.b, 1);
        break;
      case "crate":
        rig.fbCrate.setEnabled(true);
        rig.fbCrateColor.set(style.r, style.g, style.b, 1);
        break;
      case "gem":
        rig.fbGem.setEnabled(true);
        rig.fbGemColor.set(style.r, style.g, style.b, 1);
        break;
      case "orb":
        rig.fbOrb.setEnabled(true);
        rig.fbOrbColor.set(style.r, style.g, style.b, 1);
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
      // Slice edge-first deep into the host's chest (center at 0.45 * radius so the front half
      // of the 0.86m saw disc is buried inside the torso and the spinning rear half juts out).
      const chestForward = embeddedHost.radius * 0.45;
      posX = embeddedHost.x + Math.sin(embeddedHost.yaw) * chestForward;
      posY = embeddedHost.y + embeddedHost.height * 0.58;
      posZ = embeddedHost.z + Math.cos(embeddedHost.yaw) * chestForward;
      this.thrownShieldRoot.position.set(posX, posY, posZ);
      // YXZ Euler order: Rz spins the saw disc in-plane around its local axle, Rx pitches the
      // disc ~76 deg edge-first into the chest (not flat facing the player), Ry aligns with host.
      this.thrownShieldRoot.rotation.set(
        -Math.PI * 0.5 + 0.24,
        embeddedHost.yaw,
        thrown.spinAngle * 1.4,
      );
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

    const baseAuraScale = embeddedHost !== null ? 0.82 : 1.0;
    const auraPulse = baseAuraScale * (1 + Math.sin(clock * 22) * 0.08);
    this.thrownAura.scaling.set(auraPulse, auraPulse, 1);
  }
}
