import { Constants } from "@babylonjs/core/Engines/constants";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { DynamicTexture } from "@babylonjs/core/Materials/Textures/dynamicTexture";
import { Texture } from "@babylonjs/core/Materials/Textures/texture";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { CreateBox } from "@babylonjs/core/Meshes/Builders/boxBuilder";
import { CreateCylinder } from "@babylonjs/core/Meshes/Builders/cylinderBuilder";
import { CreatePlane } from "@babylonjs/core/Meshes/Builders/planeBuilder";
import { CreateSphere } from "@babylonjs/core/Meshes/Builders/sphereBuilder";
import { CreateTorus } from "@babylonjs/core/Meshes/Builders/torusBuilder";
import "@babylonjs/core/Meshes/instancedMesh";
import type { InstancedMesh } from "@babylonjs/core/Meshes/instancedMesh";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import type { Scene } from "@babylonjs/core/scene";
import { ARENA_HALF_SIZE, PALETTE } from "./constants.ts";
import { getBaseFloorY } from "./simGeometry.ts";
import type {
  EnemyState,
  PickupKind,
  ProjectileKind,
  ProjectileState,
  ShieldRuneId,
  SimEvent,
  SimSnapshot,
  Vec3,
  WeaponId,
} from "./types.ts";

const MAX_SMOKE_PUFFS = 18;
const MAX_SHELL_CASINGS = 14;
const MAX_ARMOR_SHARDS = 16;
const MAX_GORE_CHUNKS = 14;
const MAX_GATE_DEBRIS = 16;
const RAIN_STREAK_COUNT = 40;
const EMBER_STREAK_COUNT = 48;
const MIST_CARD_COUNT = 6;
const FISSURE_SEGMENTS = 4;
const HOLY_DAGGER_STREAKS = 4;
const HEAVEN_ARC_SEGMENTS = 4;
const CHARGE_SPEEDLINES = 8;

type ParticleStyle =
  | "parry"
  | "parry-white"
  | "spark"
  | "blood"
  | "fire"
  | "daze"
  | "superheat"
  | "plasma"
  | "acid"
  | "wood"
  | "gold"
  | "sigil";

type ShockwaveStyle =
  | "parry"
  | "landing"
  | "embed"
  | "superheat"
  | "plasma"
  | "glory"
  | "sigil"
  | "gold"
  | "enemy-red"
  | "pickup-blue"
  | "acid";

type TracerStyle = "amber" | "cyan" | "molten" | "bfc" | "turret";
type TracerBucket = "amber" | "cyan" | "molten" | "bfc";

const PARTICLE_POOL_SIZES: Readonly<Record<ParticleStyle, number>> = {
  parry: 28,
  "parry-white": 16,
  spark: 28,
  blood: 18,
  fire: 28,
  daze: 16,
  superheat: 20,
  plasma: 22,
  acid: 18,
  wood: 14,
  gold: 18,
  sigil: 18,
};

const TRACER_POOL_SIZES: Readonly<Record<TracerBucket, number>> = {
  amber: 8,
  cyan: 6,
  molten: 4,
  bfc: 4,
};

const SHOCKWAVE_POOL_SIZES: Readonly<Record<ShockwaveStyle, number>> = {
  parry: 4,
  landing: 3,
  embed: 2,
  superheat: 2,
  plasma: 3,
  glory: 2,
  sigil: 2,
  gold: 2,
  "enemy-red": 3,
  "pickup-blue": 2,
  acid: 2,
};

interface VfxParticleSlot {
  readonly mesh: InstancedMesh;
  active: boolean;
  age: number;
  life: number;
  vx: number;
  vy: number;
  vz: number;
  gravity: number;
  baseScale: number;
  elongate: number;
  readonly style: ParticleStyle;
}

interface TracerSlot {
  readonly mesh: InstancedMesh;
  active: boolean;
  age: number;
  life: number;
  readonly bucket: TracerBucket;
  baseThickness: number;
}

interface ShockwaveSlot {
  readonly mesh: InstancedMesh;
  active: boolean;
  age: number;
  life: number;
  startScale: number;
  endScale: number;
  flatOnFloor: boolean;
  readonly style: ShockwaveStyle;
}

interface InstancedRingPool<T> {
  readonly slots: T[];
  cursor: number;
}

interface SmokePuffSlot {
  readonly mesh: InstancedMesh;
  active: boolean;
  age: number;
  life: number;
  vx: number;
  vy: number;
  vz: number;
  startScale: number;
  endScale: number;
}

interface PhysicalDebrisSlot {
  readonly mesh: InstancedMesh;
  active: boolean;
  age: number;
  life: number;
  vx: number;
  vy: number;
  vz: number;
  vrx: number;
  vry: number;
  vrz: number;
  gravity: number;
  bounce: number;
  halfHeight: number;
  scaleX: number;
  scaleY: number;
  scaleZ: number;
}

interface PlasmaSphereRig {
  readonly mesh: Mesh;
  active: boolean;
  age: number;
  life: number;
  maxRadius: number;
}

interface GroundFissureRig {
  readonly root: TransformNode;
  readonly plates: readonly Mesh[];
  active: boolean;
  age: number;
  life: number;
}

interface HolySwarmRig {
  readonly streaks: readonly Mesh[];
  readonly startX: number[];
  readonly startY: number[];
  readonly startZ: number[];
  targetX: number;
  targetY: number;
  targetZ: number;
  active: boolean;
  age: number;
  life: number;
}

interface HeavenSplitterRig {
  readonly root: TransformNode;
  readonly bolt: Mesh;
  readonly aura: Mesh;
  readonly arcs: readonly InstancedMesh[];
  readonly halo: Mesh;
  active: boolean;
  age: number;
  life: number;
}

interface AtmosphereStreak {
  readonly mesh: InstancedMesh;
  readonly angleOffset: number;
  readonly radius: number;
  readonly speed: number;
  readonly heightOffset: number;
  readonly isRain: boolean;
}

interface MistCard {
  readonly mesh: InstancedMesh;
  readonly baseAngle: number;
  readonly radius: number;
  readonly baseY: number;
  readonly speed: number;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function deterministicHash(seed: number): number {
  const x = Math.sin(seed * 127.1 + 311.7) * 43758.5453123;
  return x - Math.floor(x);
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

function buildSoftMistTexture(scene: Scene, name: string): DynamicTexture {
  const w = 256;
  const h = 128;
  const tex = new DynamicTexture(name, { width: w, height: h }, scene, true);
  const ctx = tex.getContext();
  if (typeof ctx.clearRect === "function") {
    ctx.clearRect(0, 0, w, h);
  }
  if (typeof ctx.createRadialGradient === "function") {
    // Layered soft wispy atmospheric fog lobes fading cleanly to zero alpha before card edges
    const lobes: readonly {
      readonly cx: number;
      readonly cy: number;
      readonly rx: number;
      readonly ry: number;
      readonly peak: number;
    }[] = [
      { cx: w * 0.5, cy: h * 0.58, rx: w * 0.42, ry: h * 0.36, peak: 0.42 },
      { cx: w * 0.3, cy: h * 0.54, rx: w * 0.25, ry: h * 0.3, peak: 0.32 },
      { cx: w * 0.72, cy: h * 0.56, rx: w * 0.24, ry: h * 0.28, peak: 0.3 },
      { cx: w * 0.46, cy: h * 0.44, rx: w * 0.22, ry: h * 0.24, peak: 0.26 },
    ];
    for (let i = 0; i < lobes.length; i += 1) {
      const lobe = lobes[i];
      if (!lobe) {
        continue;
      }
      ctx.save();
      ctx.translate(lobe.cx, lobe.cy);
      ctx.scale(1, lobe.ry / lobe.rx);
      const grad = ctx.createRadialGradient(0, 0, 2, 0, 0, lobe.rx);
      grad.addColorStop(0.0, `rgba(116, 134, 152, ${lobe.peak.toFixed(2)})`);
      grad.addColorStop(0.5, `rgba(92, 108, 126, ${(lobe.peak * 0.48).toFixed(2)})`);
      grad.addColorStop(1.0, "rgba(72, 86, 102, 0.0)");
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(0, 0, lobe.rx, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  } else {
    ctx.fillStyle = "rgba(104, 122, 138, 0.28)";
    ctx.fillRect(24, 24, w - 48, h - 48);
  }
  tex.hasAlpha = true;
  tex.wrapU = Texture.CLAMP_ADDRESSMODE;
  tex.wrapV = Texture.CLAMP_ADDRESSMODE;
  tex.update(true);
  return tex;
}

function buildSoftSmokePuffTexture(scene: Scene, name: string): DynamicTexture {
  const size = 128;
  const half = size * 0.5;
  const tex = new DynamicTexture(name, { width: size, height: size }, scene, true);
  const ctx = tex.getContext();
  if (typeof ctx.clearRect === "function") {
    ctx.clearRect(0, 0, size, size);
  }
  if (typeof ctx.createRadialGradient === "function") {
    const grad = ctx.createRadialGradient(half, half, 4, half, half, half * 0.92);
    grad.addColorStop(0.0, "rgba(154, 162, 170, 0.42)");
    grad.addColorStop(0.55, "rgba(118, 124, 132, 0.22)");
    grad.addColorStop(1.0, "rgba(86, 92, 98, 0.0)");
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(half, half, half * 0.92, 0, Math.PI * 2);
    ctx.fill();
  } else {
    ctx.fillStyle = "rgba(130, 138, 146, 0.3)";
    ctx.fillRect(16, 16, size - 32, size - 32);
  }
  tex.hasAlpha = true;
  tex.wrapU = Texture.CLAMP_ADDRESSMODE;
  tex.wrapV = Texture.CLAMP_ADDRESSMODE;
  tex.update(true);
  return tex;
}

function createUnlitMaterial(
  name: string,
  scene: Scene,
  emissiveHex: string,
  alpha = 1,
  backFaceCulling = true,
  additive = false,
): StandardMaterial {
  const mat = new StandardMaterial(name, scene);
  mat.disableLighting = true;
  mat.diffuseColor = Color3.Black();
  mat.specularColor = Color3.Black();
  mat.emissiveColor = Color3.FromHexString(emissiveHex);
  mat.alpha = alpha;
  mat.backFaceCulling = backFaceCulling;
  if (additive) {
    mat.alphaMode = Constants.ALPHA_ADD;
    mat.disableDepthWrite = true;
  }
  return mat;
}

function getProjectileTrailStyle(kind: ProjectileKind): ParticleStyle | null {
  switch (kind) {
    case "green-surge":
    case "reflected-surge":
    case "bfc-bolt":
      return "parry";
    case "red-fire":
    case "chainshot-ball":
      return "fire";
    case "plasma-enemy":
      return "plasma";
    case "acid-glob":
      return "acid";
    case "holy-dagger":
    case "turret-bolt":
      return null;
  }
}

function getPickupVfxStyles(kind: PickupKind): {
  readonly particle: ParticleStyle;
  readonly shockwave: ShockwaveStyle;
  readonly count: number;
  readonly endScale: number;
} {
  switch (kind) {
    case "health":
      return { particle: "plasma", shockwave: "pickup-blue", count: 8, endScale: 0.88 };
    case "armor":
      return { particle: "sigil", shockwave: "sigil", count: 8, endScale: 0.88 };
    case "shells":
      return { particle: "spark", shockwave: "gold", count: 8, endScale: 0.85 };
    case "universal-ammo":
      return { particle: "plasma", shockwave: "plasma", count: 9, endScale: 0.9 };
    case "gold":
      return { particle: "gold", shockwave: "gold", count: 8, endScale: 0.88 };
    case "ruby":
      return { particle: "fire", shockwave: "enemy-red", count: 9, endScale: 0.95 };
    case "wraithstone":
      return { particle: "daze", shockwave: "glory", count: 9, endScale: 0.95 };
    case "demonic-essence":
      return { particle: "superheat", shockwave: "superheat", count: 10, endScale: 1.0 };
    case "life-sigil":
      return { particle: "sigil", shockwave: "sigil", count: 10, endScale: 1.0 };
  }
}

function isBallisticWeapon(weaponId: WeaponId): boolean {
  return (
    weaponId === "combat-shotgun" ||
    weaponId === "super-shotgun" ||
    weaponId === "shredder" ||
    weaponId === "impaler"
  );
}

function getTracerStyleForWeapon(weaponId: WeaponId): {
  readonly style: TracerStyle;
  readonly thickness: number;
  readonly count: number;
} {
  switch (weaponId) {
    case "super-shotgun":
      return { style: "amber", thickness: 1.5, count: 3 };
    case "combat-shotgun":
      return { style: "amber", thickness: 1.15, count: 2 };
    case "shredder":
      return { style: "amber", thickness: 0.75, count: 1 };
    case "impaler":
      return { style: "amber", thickness: 1.4, count: 1 };
    case "accelerator":
    case "cycler":
      return { style: "cyan", thickness: 1.1, count: 1 };
    case "chainshot":
      return { style: "molten", thickness: 1.65, count: 1 };
    case "bfc":
      return { style: "bfc", thickness: 2.8, count: 3 };
  }
}

/**
 * Strictly capped, zero-alloc 3D VFX, atmosphere & world waypoint subsystem:
 * - 64 elongated particles, 12 weapon tracers, 8 shockwave rings, Plasma Overload sphere
 * - Dedicated rigs for all 4 Shield Runes (ground-fissure, holy-swarm, auto-turret, heaven-splitter)
 * - Shield Charge speedlines, embedded Shield Saw sparks, Glory Strike & Life Sigil blasts
 * - 40 diagonal rain streaks, 48 rising embers, 10 perimeter ash-mist cards, golden double-diamond waypoint
 * Flushed deterministically on `worldRevision`.
 */
export class HellbreakerVfx3d {
  private readonly scene: Scene;
  private readonly disposables: { dispose(): void }[] = [];
  private readonly materials: StandardMaterial[] = [];
  private readonly textures: DynamicTexture[] = [];

  // Particle & shockwave unlit materials (all disableLighting = true)
  private readonly matParry: StandardMaterial;
  private readonly matParryWhite: StandardMaterial;
  private readonly matSpark: StandardMaterial;
  private readonly matBlood: StandardMaterial;
  private readonly matFire: StandardMaterial;
  private readonly matDaze: StandardMaterial;
  private readonly matSuperheat: StandardMaterial;
  private readonly matPlasma: StandardMaterial;
  private readonly matAcid: StandardMaterial;
  private readonly matWood: StandardMaterial;
  private readonly matGold: StandardMaterial;
  private readonly matSigil: StandardMaterial;

  private readonly matRingParry: StandardMaterial;
  private readonly matRingLanding: StandardMaterial;
  private readonly matRingEmbed: StandardMaterial;
  private readonly matRingSuperheat: StandardMaterial;
  private readonly matRingPlasma: StandardMaterial;
  private readonly matRingGlory: StandardMaterial;
  private readonly matRingSigil: StandardMaterial;
  private readonly matRingGold: StandardMaterial;
  private readonly matRingEnemyRed: StandardMaterial;
  private readonly matRingPickupBlue: StandardMaterial;
  private readonly matRingAcid: StandardMaterial;

  private readonly matTracerAmber: StandardMaterial;
  private readonly matTracerCyan: StandardMaterial;
  private readonly matTracerMolten: StandardMaterial;
  private readonly matTracerBfc: StandardMaterial;
  private readonly matPlasmaSphere: StandardMaterial;
  private readonly matHeavenCore: StandardMaterial;
  private readonly matHeavenAura: StandardMaterial;
  private readonly matHeavenHalo: StandardMaterial;
  private readonly matWaypointGold: StandardMaterial;
  private readonly matGunSmoke: StandardMaterial;
  private readonly matBrassCasing: StandardMaterial;
  private readonly matMoltenShard: StandardMaterial;
  private readonly matGoreChunk: StandardMaterial;
  private readonly matGateIronDebris: StandardMaterial;

  // Strictly GPU-instanced pooled combat VFX
  private readonly particles: VfxParticleSlot[] = [];
  private readonly particlePools = new Map<ParticleStyle, InstancedRingPool<VfxParticleSlot>>();
  private readonly tracers: TracerSlot[] = [];
  private readonly tracerPools = new Map<TracerBucket, InstancedRingPool<TracerSlot>>();
  private readonly shockwaves: ShockwaveSlot[] = [];
  private readonly shockwavePools = new Map<ShockwaveStyle, InstancedRingPool<ShockwaveSlot>>();
  private readonly smokePuffs: SmokePuffSlot[] = [];
  private readonly shellCasings: PhysicalDebrisSlot[] = [];
  private readonly armorShards: PhysicalDebrisSlot[] = [];
  private readonly goreChunks: PhysicalDebrisSlot[] = [];
  private readonly gateDebris: PhysicalDebrisSlot[] = [];
  private readonly plasmaSphere: PlasmaSphereRig;
  private readonly groundFissure: GroundFissureRig;
  private readonly holySwarm: HolySwarmRig;
  private readonly heavenSplitter: HeavenSplitterRig;
  private readonly chargeSpeedlinesRoot: TransformNode;
  private readonly chargeLines: InstancedMesh[] = [];

  // Atmosphere & world waypoint
  private readonly atmosphereStreaks: AtmosphereStreak[] = [];
  private readonly mistCards: MistCard[] = [];
  private readonly waypointRoot: TransformNode;
  private readonly waypointOuter: Mesh;
  private readonly waypointInner: Mesh;

  // Scratch vectors & cursors (zero per-frame allocations)
  private readonly tmpVecA = new Vector3();
  private readonly tmpVecB = new Vector3();
  private readonly tmpVecC = new Vector3();
  private readonly tmpPosScratch: { x: number; y: number; z: number } = { x: 0, y: 0, z: 0 };

  private smokeCursor = 0;
  private casingCursor = 0;
  private armorShardCursor = 0;
  private goreCursor = 0;
  private gateDebrisCursor = 0;
  private seedCounter = 1;
  private embedSparkAccum = 0;
  private projectileTrailAccum = 0;
  private projectileTrailCursor = 0;
  private disposed = false;

  constructor(scene: Scene) {
    this.scene = scene;

    // Unlit emissive VFX materials (moderated additive alpha <= 0.72 to prevent white blowout; opaque for blood/wood)
    this.matParry = this.registerMaterial(
      createUnlitMaterial("hb-vfx-mat-parry", scene, "#28CC68", 0.68, true, true),
    );
    this.matParryWhite = this.registerMaterial(
      createUnlitMaterial("hb-vfx-mat-parry-white", scene, "#B8F29A", 0.68, true, true),
    );
    this.matSpark = this.registerMaterial(
      createUnlitMaterial("hb-vfx-mat-spark", scene, PALETTE.hellRiftCore, 0.7, true, true),
    );
    this.matBlood = this.registerMaterial(
      createUnlitMaterial("hb-vfx-mat-blood", scene, PALETTE.bloodDark, 0.94),
    );
    this.matFire = this.registerMaterial(
      createUnlitMaterial("hb-vfx-mat-fire", scene, PALETTE.hellRiftGlow, 0.68, true, true),
    );
    this.matDaze = this.registerMaterial(
      createUnlitMaterial("hb-vfx-mat-daze", scene, PALETTE.dazeViolet, 0.68, true, true),
    );
    this.matSuperheat = this.registerMaterial(
      createUnlitMaterial("hb-vfx-mat-superheat", scene, PALETTE.superheatWhite, 0.72, true, true),
    );
    this.matPlasma = this.registerMaterial(
      createUnlitMaterial("hb-vfx-mat-plasma", scene, PALETTE.plasmaCore, 0.68, true, true),
    );
    this.matAcid = this.registerMaterial(
      createUnlitMaterial("hb-vfx-mat-acid", scene, PALETTE.acidChartreuse, 0.64, true, true),
    );
    this.matWood = this.registerMaterial(
      createUnlitMaterial("hb-vfx-mat-wood", scene, PALETTE.bronze, 0.95),
    );
    this.matGold = this.registerMaterial(
      createUnlitMaterial("hb-vfx-mat-gold", scene, PALETTE.moraleGold, 0.7, true, true),
    );
    this.matSigil = this.registerMaterial(
      createUnlitMaterial("hb-vfx-mat-sigil", scene, PALETTE.sigilEmerald, 0.68, true, true),
    );

    // Sleek translucent additive shockwave rings (zero thick opaque cartoon donuts!)
    this.matRingParry = this.registerMaterial(
      createUnlitMaterial("hb-vfx-mat-ring-parry", scene, "#22C462", 0.28, false, true),
    );
    this.matRingLanding = this.registerMaterial(
      createUnlitMaterial("hb-vfx-mat-ring-landing", scene, "#FF9447", 0.34, false, true),
    );
    this.matRingEmbed = this.registerMaterial(
      createUnlitMaterial("hb-vfx-mat-ring-embed", scene, PALETTE.shieldCyan, 0.34, false, true),
    );
    this.matRingSuperheat = this.registerMaterial(
      createUnlitMaterial(
        "hb-vfx-mat-ring-superheat",
        scene,
        PALETTE.superheatWhite,
        0.38,
        false,
        true,
      ),
    );
    this.matRingPlasma = this.registerMaterial(
      createUnlitMaterial("hb-vfx-mat-ring-plasma", scene, PALETTE.plasmaBlue, 0.34, false, true),
    );
    this.matRingGlory = this.registerMaterial(
      createUnlitMaterial("hb-vfx-mat-ring-glory", scene, PALETTE.dazeViolet, 0.36, false, true),
    );
    this.matRingSigil = this.registerMaterial(
      createUnlitMaterial("hb-vfx-mat-ring-sigil", scene, PALETTE.sigilEmerald, 0.34, false, true),
    );
    this.matRingGold = this.registerMaterial(
      createUnlitMaterial("hb-vfx-mat-ring-gold", scene, PALETTE.moraleGold, 0.36, false, true),
    );
    this.matRingEnemyRed = this.registerMaterial(
      createUnlitMaterial("hb-vfx-mat-ring-enemy-red", scene, "#FF4818", 0.38, false, true),
    );
    this.matRingPickupBlue = this.registerMaterial(
      createUnlitMaterial("hb-vfx-mat-ring-pickup-blue", scene, "#2E9CFF", 0.34, false, true),
    );
    this.matRingAcid = this.registerMaterial(
      createUnlitMaterial("hb-vfx-mat-ring-acid", scene, PALETTE.acidChartreuse, 0.34, false, true),
    );

    this.matTracerAmber = this.registerMaterial(
      createUnlitMaterial("hb-vfx-mat-tracer-amber", scene, PALETTE.hellRiftCore, 0.94, false),
    );
    this.matTracerCyan = this.registerMaterial(
      createUnlitMaterial("hb-vfx-mat-tracer-cyan", scene, PALETTE.plasmaCore, 0.94, false),
    );
    this.matTracerMolten = this.registerMaterial(
      createUnlitMaterial("hb-vfx-mat-tracer-molten", scene, PALETTE.hellRiftGlow, 0.94, false),
    );
    this.matTracerBfc = this.registerMaterial(
      createUnlitMaterial("hb-vfx-mat-tracer-bfc", scene, PALETTE.parryGreenCore, 0.96, false),
    );
    this.matPlasmaSphere = this.registerMaterial(
      createUnlitMaterial("hb-vfx-mat-plasma-sphere", scene, PALETTE.plasmaBlue, 0.42, false),
    );
    this.matHeavenCore = this.registerMaterial(
      createUnlitMaterial("hb-vfx-mat-heaven-core", scene, "#E6FCFF", 0.94, false),
    );
    this.matHeavenAura = this.registerMaterial(
      createUnlitMaterial("hb-vfx-mat-heaven-aura", scene, "#5CD2EB", 0.42, false),
    );
    this.matHeavenHalo = this.registerMaterial(
      createUnlitMaterial("hb-vfx-mat-heaven-halo", scene, "#5CD2EB", 0.72, false),
    );
    this.matWaypointGold = this.registerMaterial(
      createUnlitMaterial("hb-vfx-mat-waypoint-gold", scene, PALETTE.waypointGold, 0.94, false),
    );
    this.matGunSmoke = this.registerMaterial(
      createUnlitMaterial("hb-vfx-mat-gun-smoke", scene, "#7B828A", 0.28, true),
    );
    this.matBrassCasing = this.registerMaterial(
      createUnlitMaterial("hb-vfx-mat-brass-casing", scene, "#E0B24A", 1, true),
    );
    this.matMoltenShard = this.registerMaterial(
      createUnlitMaterial("hb-vfx-mat-molten-shard", scene, "#FFDD98", 1, true),
    );
    this.matGoreChunk = this.registerMaterial(
      createUnlitMaterial("hb-vfx-mat-gore-chunk", scene, PALETTE.bloodDark, 1, true),
    );
    this.matGateIronDebris = this.registerMaterial(
      createUnlitMaterial("hb-vfx-mat-gate-debris", scene, "#4A4E56", 1, true),
    );

    const rainMat = this.registerMaterial(
      createUnlitMaterial("hb-vfx-mat-rain", scene, "#9CB3C7", 0.16, false),
    );
    const emberMat = this.registerMaterial(
      createUnlitMaterial("hb-vfx-mat-ember", scene, "#FF8533", 0.85, false),
    );
    const mistMat = this.registerMaterial(
      createUnlitMaterial("hb-vfx-mat-mist", scene, "#586878", 0.22, false),
    );

    // Upgrade atmospheric mist & gun smoke with soft radial-alpha textures (zero hard card borders!)
    if (canCreateProceduralTexture(scene)) {
      const mistTex = buildSoftMistTexture(scene, "hb-vfx-tex-mist");
      this.textures.push(mistTex);
      mistMat.emissiveTexture = mistTex;
      mistMat.opacityTexture = mistTex;
      mistMat.emissiveColor = Color3.Black();
      mistMat.alpha = 0.68;

      const smokeTex = buildSoftSmokePuffTexture(scene, "hb-vfx-tex-smoke");
      this.textures.push(smokeTex);
      this.matGunSmoke.emissiveTexture = smokeTex;
      this.matGunSmoke.opacityTexture = smokeTex;
      this.matGunSmoke.emissiveColor = Color3.Black();
      this.matGunSmoke.backFaceCulling = false;
      this.matGunSmoke.alpha = 0.82;
    }

    this.buildParticleAndTracerPools();
    this.buildPhysicalDebrisPools();
    this.plasmaSphere = this.buildPlasmaSphere();
    this.groundFissure = this.buildGroundFissureRig();
    this.holySwarm = this.buildHolySwarmRig();
    this.heavenSplitter = this.buildHeavenSplitterRig();

    const charge = this.buildChargeSpeedlines();
    this.chargeSpeedlinesRoot = charge.root;

    this.buildAtmosphere(rainMat, emberMat, mistMat);

    const wp = this.buildWorldWaypoint();
    this.waypointRoot = wp.root;
    this.waypointOuter = wp.outer;
    this.waypointInner = wp.inner;
  }

  /**
   * Temporarily activates 1 pooled slot per VFX material (particles, tracers, shockwaves,
   * gun smoke, brass casings, debris, plasma sphere, and Shield Runes) in front of the
   * warmup camera behind the opaque loading screen so every combat VFX shader compiles
   * before Wave 1 starts.
   */
  public setShaderWarmupActive(active: boolean, focusX = 0, focusY = 1.2, focusZ = 2): void {
    if (this.disposed) {
      return;
    }
    if (!active) {
      this.flush();
      return;
    }

    for (const pool of this.particlePools.values()) {
      const slot = pool.slots[0];
      if (slot) {
        slot.mesh.position.set(focusX, focusY, focusZ);
        slot.mesh.scaling.set(0.15, 0.15, 0.15);
        slot.mesh.setEnabled(true);
      }
    }
    for (const pool of this.tracerPools.values()) {
      const slot = pool.slots[0];
      if (slot) {
        slot.mesh.position.set(focusX, focusY, focusZ);
        slot.mesh.scaling.set(0.05, 0.05, 1.0);
        slot.mesh.setEnabled(true);
      }
    }
    for (const pool of this.shockwavePools.values()) {
      const slot = pool.slots[0];
      if (slot) {
        slot.mesh.position.set(focusX, focusY - 0.5, focusZ);
        slot.mesh.scaling.set(0.5, 0.5, 0.5);
        slot.mesh.setEnabled(true);
      }
    }
    const puff = this.smokePuffs[0];
    if (puff) {
      puff.mesh.position.set(focusX, focusY, focusZ);
      puff.mesh.setEnabled(true);
    }
    const debrisPools = [this.shellCasings, this.armorShards, this.goreChunks, this.gateDebris];
    for (let i = 0; i < debrisPools.length; i += 1) {
      const slot = debrisPools[i]?.[0];
      if (slot) {
        slot.mesh.position.set(focusX + (i - 1.5) * 0.25, focusY, focusZ);
        slot.mesh.setEnabled(true);
      }
    }
    this.plasmaSphere.mesh.position.set(focusX, focusY, focusZ);
    this.plasmaSphere.mesh.scaling.set(0.4, 0.4, 0.4);
    this.plasmaSphere.mesh.setEnabled(true);
    this.groundFissure.root.position.set(focusX, focusY - 1.1, focusZ);
    this.groundFissure.root.setEnabled(true);
    this.holySwarm.streaks[0]?.position.set(focusX, focusY, focusZ);
    this.holySwarm.streaks[0]?.setEnabled(true);
    this.heavenSplitter.root.position.set(focusX, focusY, focusZ);
    this.heavenSplitter.root.setEnabled(true);
    this.heavenSplitter.bolt.setEnabled(true);
    this.heavenSplitter.aura.setEnabled(true);
    this.heavenSplitter.halo.setEnabled(true);
  }

  public flush(): void {
    if (this.disposed) {
      return;
    }

    for (let i = 0; i < this.particles.length; i += 1) {
      const p = this.particles[i];
      if (p) {
        p.active = false;
        p.mesh.setEnabled(false);
      }
    }
    for (let i = 0; i < this.tracers.length; i += 1) {
      const tr = this.tracers[i];
      if (tr) {
        tr.active = false;
        tr.mesh.setEnabled(false);
      }
    }
    for (let i = 0; i < this.shockwaves.length; i += 1) {
      const sw = this.shockwaves[i];
      if (sw) {
        sw.active = false;
        sw.mesh.setEnabled(false);
      }
    }
    for (let i = 0; i < this.smokePuffs.length; i += 1) {
      const puff = this.smokePuffs[i];
      if (puff) {
        puff.active = false;
        puff.mesh.setEnabled(false);
      }
    }
    this.flushDebrisPool(this.shellCasings);
    this.flushDebrisPool(this.armorShards);
    this.flushDebrisPool(this.goreChunks);
    this.flushDebrisPool(this.gateDebris);

    this.plasmaSphere.active = false;
    this.plasmaSphere.mesh.setEnabled(false);

    this.groundFissure.active = false;
    this.groundFissure.root.setEnabled(false);

    this.holySwarm.active = false;
    for (let i = 0; i < this.holySwarm.streaks.length; i += 1) {
      this.holySwarm.streaks[i]?.setEnabled(false);
    }

    this.heavenSplitter.active = false;
    this.heavenSplitter.root.setEnabled(false);
    this.heavenSplitter.bolt.setEnabled(false);
    this.heavenSplitter.aura.setEnabled(false);
    for (let i = 0; i < this.heavenSplitter.arcs.length; i += 1) {
      this.heavenSplitter.arcs[i]?.setEnabled(false);
    }
    this.heavenSplitter.halo.setEnabled(false);

    this.chargeSpeedlinesRoot.setEnabled(false);
    this.embedSparkAccum = 0;
    this.projectileTrailAccum = 0;
    this.projectileTrailCursor = 0;
  }

  public handleEvents(
    events: readonly SimEvent[],
    snapshot: SimSnapshot,
    muzzleWorldPos?: Vec3 | null,
  ): void {
    if (this.disposed) {
      return;
    }

    for (let i = 0; i < events.length; i += 1) {
      const ev = events[i];
      if (!ev) {
        continue;
      }
      this.dispatchEvent(ev, snapshot, muzzleWorldPos ?? null);
    }
  }

  public update(snapshot: SimSnapshot, dtSec: number): void {
    if (this.disposed) {
      return;
    }

    const safeDt = Number.isFinite(dtSec) && dtSec > 0 ? Math.min(dtSec, 0.1) : 0;
    const clock = snapshot.visualClockSec;

    const eyeY = snapshot.player.y + (snapshot.simMode === "atlan" ? 4.8 : 1.75);
    this.updateParticles(safeDt, snapshot.player.x, eyeY, snapshot.player.z);
    this.updateTracers(safeDt);
    this.updateShockwaves(safeDt);
    this.updateSmokePuffs(safeDt);
    this.updatePhysicalDebrisPool(this.shellCasings, safeDt);
    this.updatePhysicalDebrisPool(this.armorShards, safeDt);
    this.updatePhysicalDebrisPool(this.goreChunks, safeDt);
    this.updatePhysicalDebrisPool(this.gateDebris, safeDt);
    this.updateSpecialRigs(safeDt, clock);
    this.updateEmbeddedShieldSparks(snapshot, safeDt);
    this.updateProjectileTrails(snapshot.projectiles, safeDt);
    this.updateChargeSpeedlines(snapshot, clock);
    this.updateAtmosphere(
      clock,
      snapshot.simMode === "atlan",
      snapshot.player.x,
      snapshot.player.z,
    );
    this.updateWorldWaypoint(snapshot, clock);
  }

  public dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;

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

    this.particles.length = 0;
    this.particlePools.clear();
    this.tracers.length = 0;
    this.tracerPools.clear();
    this.shockwaves.length = 0;
    this.shockwavePools.clear();
    this.smokePuffs.length = 0;
    this.shellCasings.length = 0;
    this.armorShards.length = 0;
    this.goreChunks.length = 0;
    this.gateDebris.length = 0;
    this.chargeLines.length = 0;
    this.atmosphereStreaks.length = 0;
    this.mistCards.length = 0;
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

  private nextRand(): number {
    this.seedCounter = (this.seedCounter + 1) % 100000;
    return deterministicHash(this.seedCounter * 1.37);
  }

  private getParticleMaterial(style: ParticleStyle): StandardMaterial {
    switch (style) {
      case "parry":
        return this.matParry;
      case "parry-white":
        return this.matParryWhite;
      case "spark":
        return this.matSpark;
      case "blood":
        return this.matBlood;
      case "fire":
        return this.matFire;
      case "daze":
        return this.matDaze;
      case "superheat":
        return this.matSuperheat;
      case "plasma":
        return this.matPlasma;
      case "acid":
        return this.matAcid;
      case "wood":
        return this.matWood;
      case "gold":
        return this.matGold;
      case "sigil":
        return this.matSigil;
    }
  }

  private getShockwaveMaterial(style: ShockwaveStyle): StandardMaterial {
    switch (style) {
      case "parry":
        return this.matRingParry;
      case "landing":
        return this.matRingLanding;
      case "embed":
        return this.matRingEmbed;
      case "superheat":
        return this.matRingSuperheat;
      case "plasma":
        return this.matRingPlasma;
      case "glory":
        return this.matRingGlory;
      case "sigil":
        return this.matRingSigil;
      case "gold":
        return this.matRingGold;
      case "enemy-red":
        return this.matRingEnemyRed;
      case "pickup-blue":
        return this.matRingPickupBlue;
      case "acid":
        return this.matRingAcid;
    }
  }

  private getTracerBucket(style: TracerStyle): TracerBucket {
    return style === "turret" ? "amber" : style;
  }

  private getTracerMaterial(bucket: TracerBucket): StandardMaterial {
    switch (bucket) {
      case "amber":
        return this.matTracerAmber;
      case "cyan":
        return this.matTracerCyan;
      case "molten":
        return this.matTracerMolten;
      case "bfc":
        return this.matTracerBfc;
    }
  }

  private buildParticleAndTracerPools(): void {
    // 1. Strictly GPU-instanced particle pools (1 draw call per active particle style!)
    const particleStyles: readonly ParticleStyle[] = [
      "parry",
      "parry-white",
      "spark",
      "blood",
      "fire",
      "daze",
      "superheat",
      "plasma",
      "acid",
      "wood",
      "gold",
      "sigil",
    ];
    let pIndex = 0;
    for (let sIdx = 0; sIdx < particleStyles.length; sIdx += 1) {
      const style = particleStyles[sIdx];
      if (!style) {
        continue;
      }
      const count = PARTICLE_POOL_SIZES[style];
      const proto = this.trackMesh(
        CreateBox(
          `hb-vfx-p-proto-${style}`,
          { width: 0.028, height: 0.028, depth: 0.2 },
          this.scene,
        ),
      );
      proto.material = this.getParticleMaterial(style);
      proto.setEnabled(false);

      const slots: VfxParticleSlot[] = [];
      for (let i = 0; i < count; i += 1) {
        const inst = proto.createInstance(`hb-vfx-p-${String(pIndex)}`);
        pIndex += 1;
        inst.isPickable = false;
        inst.setEnabled(false);
        this.disposables.push(inst);
        const slot: VfxParticleSlot = {
          mesh: inst,
          active: false,
          age: 0,
          life: 0.3,
          vx: 0,
          vy: 0,
          vz: 0,
          gravity: 12,
          baseScale: 1,
          elongate: 1,
          style,
        };
        slots.push(slot);
        this.particles.push(slot);
      }
      this.particlePools.set(style, { slots, cursor: 0 });
    }

    // 2. Strictly GPU-instanced weapon tracer pools (1 draw call per active tracer style!)
    const tracerBuckets: readonly TracerBucket[] = ["amber", "cyan", "molten", "bfc"];
    let tIndex = 0;
    for (let bIdx = 0; bIdx < tracerBuckets.length; bIdx += 1) {
      const bucket = tracerBuckets[bIdx];
      if (!bucket) {
        continue;
      }
      const count = TRACER_POOL_SIZES[bucket];
      const proto = this.trackMesh(
        CreateBox(
          `hb-vfx-tracer-proto-${bucket}`,
          { width: 0.045, height: 0.045, depth: 1.0 },
          this.scene,
        ),
      );
      proto.material = this.getTracerMaterial(bucket);
      proto.setEnabled(false);

      const slots: TracerSlot[] = [];
      for (let i = 0; i < count; i += 1) {
        const inst = proto.createInstance(`hb-vfx-tracer-${String(tIndex)}`);
        tIndex += 1;
        inst.isPickable = false;
        inst.setEnabled(false);
        this.disposables.push(inst);
        const slot: TracerSlot = {
          mesh: inst,
          active: false,
          age: 0,
          life: 0.09,
          bucket,
          baseThickness: 1,
        };
        slots.push(slot);
        this.tracers.push(slot);
      }
      this.tracerPools.set(bucket, { slots, cursor: 0 });
    }

    // 3. Strictly GPU-instanced slim shockwave rings (thickness 0.024, additive!)
    const shockwaveStyles: readonly ShockwaveStyle[] = [
      "parry",
      "landing",
      "embed",
      "superheat",
      "plasma",
      "glory",
      "sigil",
      "gold",
      "enemy-red",
      "pickup-blue",
      "acid",
    ];
    let rIndex = 0;
    for (let swIdx = 0; swIdx < shockwaveStyles.length; swIdx += 1) {
      const style = shockwaveStyles[swIdx];
      if (!style) {
        continue;
      }
      const count = SHOCKWAVE_POOL_SIZES[style];
      const proto = this.trackMesh(
        CreateTorus(
          `hb-vfx-ring-proto-${style}`,
          {
            diameter: 1.0,
            thickness: style === "parry" ? 0.016 : 0.02,
            tessellation: style === "parry" ? 36 : 28,
          },
          this.scene,
        ),
      );
      proto.material = this.getShockwaveMaterial(style);
      proto.setEnabled(false);

      const slots: ShockwaveSlot[] = [];
      for (let i = 0; i < count; i += 1) {
        const inst = proto.createInstance(`hb-vfx-ring-${String(rIndex)}`);
        rIndex += 1;
        inst.isPickable = false;
        inst.setEnabled(false);
        this.disposables.push(inst);
        const slot: ShockwaveSlot = {
          mesh: inst,
          active: false,
          age: 0,
          life: 0.3,
          startScale: 0.4,
          endScale: 3.2,
          flatOnFloor: true,
          style,
        };
        slots.push(slot);
        this.shockwaves.push(slot);
      }
      this.shockwavePools.set(style, { slots, cursor: 0 });
    }
  }

  private buildPhysicalDebrisPools(): void {
    // 1. Pooled soft radial-alpha billboarded gun smoke puffs (1 instanced draw call)
    const smokeProto = this.trackMesh(
      CreatePlane("hb-vfx-smoke-proto", { size: 0.42 }, this.scene),
    );
    smokeProto.billboardMode = Mesh.BILLBOARDMODE_ALL;
    smokeProto.material = this.matGunSmoke;
    smokeProto.setEnabled(false);
    for (let i = 0; i < MAX_SMOKE_PUFFS; i += 1) {
      const inst = smokeProto.createInstance(`hb-vfx-smoke-${String(i)}`);
      inst.isPickable = false;
      inst.setEnabled(false);
      this.disposables.push(inst);
      this.smokePuffs.push({
        mesh: inst,
        active: false,
        age: 0,
        life: 0.4,
        vx: 0,
        vy: 0,
        vz: 0,
        startScale: 0.35,
        endScale: 1.45,
      });
    }

    // 2. Pooled spinning brass shell casings (1 instanced draw call)
    const casingProto = this.trackMesh(
      CreateCylinder(
        "hb-vfx-casing-proto",
        { height: 0.095, diameter: 0.032, tessellation: 6 },
        this.scene,
      ),
    );
    casingProto.material = this.matBrassCasing;
    casingProto.setEnabled(false);
    this.populateDebrisPool(casingProto, "hb-vfx-casing", MAX_SHELL_CASINGS, this.shellCasings);

    // 3. Pooled tumbling white-hot molten armor shards (16 max, 1 instanced draw call)
    const shardProto = this.trackMesh(
      CreateBox("hb-vfx-armor-shard-proto", { width: 0.22, height: 0.07, depth: 0.34 }, this.scene),
    );
    shardProto.material = this.matMoltenShard;
    shardProto.setEnabled(false);
    this.populateDebrisPool(shardProto, "hb-vfx-armor-shard", MAX_ARMOR_SHARDS, this.armorShards);

    // 4. Pooled tumbling dark arterial gore/bone chunks (14 max, 1 instanced draw call)
    const goreProto = this.trackMesh(
      CreateBox("hb-vfx-gore-proto", { width: 0.16, height: 0.14, depth: 0.22 }, this.scene),
    );
    goreProto.material = this.matGoreChunk;
    goreProto.setEnabled(false);
    this.populateDebrisPool(goreProto, "hb-vfx-gore-chunk", MAX_GORE_CHUNKS, this.goreChunks);

    // 5. Pooled heavy forged-iron gate/barricade debris slabs (16 max, 1 instanced draw call)
    const gateProto = this.trackMesh(
      CreateBox("hb-vfx-gate-debris-proto", { width: 0.42, height: 0.18, depth: 0.56 }, this.scene),
    );
    gateProto.material = this.matGateIronDebris;
    gateProto.setEnabled(false);
    this.populateDebrisPool(gateProto, "hb-vfx-gate-debris", MAX_GATE_DEBRIS, this.gateDebris);
  }

  private populateDebrisPool(
    proto: Mesh,
    prefix: string,
    count: number,
    outPool: PhysicalDebrisSlot[],
  ): void {
    for (let i = 0; i < count; i += 1) {
      const inst = proto.createInstance(`${prefix}-${String(i)}`);
      inst.isPickable = false;
      inst.setEnabled(false);
      this.disposables.push(inst);
      outPool.push({
        mesh: inst,
        active: false,
        age: 0,
        life: 0.75,
        vx: 0,
        vy: 0,
        vz: 0,
        vrx: 0,
        vry: 0,
        vrz: 0,
        gravity: 18,
        bounce: 0.42,
        halfHeight: 0.08,
        scaleX: 1,
        scaleY: 1,
        scaleZ: 1,
      });
    }
  }

  private flushDebrisPool(pool: readonly PhysicalDebrisSlot[]): void {
    for (let i = 0; i < pool.length; i += 1) {
      const slot = pool[i];
      if (slot) {
        slot.active = false;
        slot.mesh.setEnabled(false);
      }
    }
  }

  private buildPlasmaSphere(): PlasmaSphereRig {
    const mesh = this.trackMesh(
      CreateSphere("hb-vfx-plasma-overload", { diameter: 2.0, segments: 14 }, this.scene),
    );
    mesh.material = this.matPlasmaSphere;
    mesh.setEnabled(false);
    return { mesh, active: false, age: 0, life: 0.38, maxRadius: 5.5 };
  }

  private buildGroundFissureRig(): GroundFissureRig {
    const root = this.trackNode(new TransformNode("hb-vfx-rune-fissure-root", this.scene));
    root.setEnabled(false);
    const plates: Mesh[] = [];
    for (let i = 0; i < FISSURE_SEGMENTS; i += 1) {
      const plate = this.trackMesh(
        CreateBox(
          `hb-vfx-rune-fissure-${String(i)}`,
          { width: 0.85, height: 0.12, depth: 2.2 },
          this.scene,
        ),
      );
      plate.parent = root;
      plate.position.set(0, 0.06, 1.4 + i * 2.35);
      plate.material = i % 2 === 0 ? this.matFire : this.matSpark;
      plate.setEnabled(false);
      plates.push(plate);
    }
    return { root, plates, active: false, age: 0, life: 0.58 };
  }

  private buildHolySwarmRig(): HolySwarmRig {
    const streaks: Mesh[] = [];
    const startX: number[] = [];
    const startY: number[] = [];
    const startZ: number[] = [];
    for (let i = 0; i < HOLY_DAGGER_STREAKS; i += 1) {
      const dagger = this.trackMesh(
        CreateCylinder(
          `hb-vfx-rune-holy-${String(i)}`,
          { height: 1.05, diameterTop: 0.04, diameterBottom: 0.2, tessellation: 5 },
          this.scene,
        ),
      );
      dagger.material = i % 2 === 0 ? this.matGold : this.matParry;
      dagger.setEnabled(false);
      streaks.push(dagger);
      startX.push(0);
      startY.push(0);
      startZ.push(0);
    }
    return {
      streaks,
      startX,
      startY,
      startZ,
      targetX: 0,
      targetY: 1,
      targetZ: 0,
      active: false,
      age: 0,
      life: 0.42,
    };
  }

  private buildHeavenSplitterRig(): HeavenSplitterRig {
    const root = this.trackNode(new TransformNode("hb-vfx-rune-heaven-root", this.scene));
    root.setEnabled(false);

    // Slim bright white-cyan core bolt (0.22m max diameter) keeping target & reticle readable
    const bolt = this.trackMesh(
      CreateCylinder(
        "hb-vfx-rune-heaven-bolt",
        { height: 22, diameterTop: 0.16, diameterBottom: 0.22, tessellation: 8 },
        this.scene,
      ),
    );
    bolt.parent = root;
    bolt.position.set(0, 11.0, 0);
    bolt.material = this.matHeavenCore;
    bolt.setEnabled(false);

    // Translucent cyan outer lightning aura (0.48m diameter, alpha 0.42)
    const aura = this.trackMesh(
      CreateCylinder(
        "hb-vfx-rune-heaven-aura",
        { height: 22, diameterTop: 0.36, diameterBottom: 0.48, tessellation: 10 },
        this.scene,
      ),
    );
    aura.parent = root;
    aura.position.set(0, 11.0, 0);
    aura.material = this.matHeavenAura;
    aura.setEnabled(false);

    // Jagged offset lightning arc segments crackling around the core beam (1 instanced draw call)
    const arcProto = this.trackMesh(
      CreateCylinder(
        "hb-vfx-rune-heaven-arc-proto",
        { height: 3.4, diameterTop: 0.07, diameterBottom: 0.13, tessellation: 6 },
        this.scene,
      ),
    );
    arcProto.material = this.matHeavenCore;
    arcProto.setEnabled(false);
    const arcs: InstancedMesh[] = [];
    for (let i = 0; i < HEAVEN_ARC_SEGMENTS; i += 1) {
      const seg = arcProto.createInstance(`hb-vfx-rune-heaven-arc-${String(i)}`);
      seg.isPickable = false;
      const sign = i % 2 === 0 ? 1 : -1;
      seg.parent = root;
      seg.position.set(sign * 0.2, 2.0 + i * 3.1, -sign * 0.14);
      seg.rotation.set(sign * 0.1, i * 0.9, -sign * 0.14);
      seg.setEnabled(false);
      this.disposables.push(seg);
      arcs.push(seg);
    }

    // Crisp ground impact halo ring hugging the basalt floor
    const halo = this.trackMesh(
      CreateTorus(
        "hb-vfx-rune-heaven-halo",
        { diameter: 2.0, thickness: 0.1, tessellation: 24 },
        this.scene,
      ),
    );
    halo.parent = root;
    halo.position.set(0, 0.1, 0);
    halo.material = this.matHeavenHalo;
    halo.setEnabled(false);

    return { root, bolt, aura, arcs, halo, active: false, age: 0, life: 0.42 };
  }

  private buildChargeSpeedlines(): { readonly root: TransformNode } {
    const root = this.trackNode(new TransformNode("hb-vfx-charge-lines-root", this.scene));
    root.setEnabled(false);
    const parryLineProto = this.trackMesh(
      CreateBox("hb-vfx-charge-proto-parry", { width: 0.04, height: 0.04, depth: 2.4 }, this.scene),
    );
    parryLineProto.material = this.matParry;
    parryLineProto.setEnabled(false);

    const plasmaLineProto = this.trackMesh(
      CreateBox(
        "hb-vfx-charge-proto-plasma",
        { width: 0.04, height: 0.04, depth: 2.4 },
        this.scene,
      ),
    );
    plasmaLineProto.material = this.matPlasma;
    plasmaLineProto.setEnabled(false);

    for (let i = 0; i < CHARGE_SPEEDLINES; i += 1) {
      const angle = (i / CHARGE_SPEEDLINES) * Math.PI * 2;
      const proto = i % 2 === 0 ? parryLineProto : plasmaLineProto;
      const line = proto.createInstance(`hb-vfx-charge-line-${String(i)}`);
      line.isPickable = false;
      line.parent = root;
      line.position.set(Math.cos(angle) * 1.4, Math.sin(angle) * 0.9 + 1.4, 2.2);
      this.disposables.push(line);
      this.chargeLines.push(line);
    }
    return { root };
  }

  private buildAtmosphere(
    rainMat: StandardMaterial,
    emberMat: StandardMaterial,
    mistMat: StandardMaterial,
  ): void {
    const rainProto = this.trackMesh(
      CreateBox("hb-rain-proto", { width: 0.024, height: 1.5, depth: 0.024 }, this.scene),
    );
    rainProto.material = rainMat;
    rainProto.setEnabled(false);

    for (let i = 0; i < RAIN_STREAK_COUNT; i += 1) {
      const streak = rainProto.createInstance(`hb-rain-${String(i)}`);
      streak.isPickable = false;
      streak.rotation.z = 0.22;
      this.disposables.push(streak);
      this.atmosphereStreaks.push({
        mesh: streak,
        angleOffset: deterministicHash(i * 11 + 1) * Math.PI * 2,
        radius: 3.5 + deterministicHash(i * 11 + 2) * (ARENA_HALF_SIZE - 5),
        speed: 14.5 + deterministicHash(i * 11 + 3) * 6.5,
        heightOffset: deterministicHash(i * 11 + 4) * 15,
        isRain: true,
      });
    }

    const emberProto = this.trackMesh(CreateBox("hb-ember-proto", { size: 0.09 }, this.scene));
    emberProto.material = emberMat;
    emberProto.setEnabled(false);

    for (let i = 0; i < EMBER_STREAK_COUNT; i += 1) {
      const ember = emberProto.createInstance(`hb-ember-${String(i)}`);
      ember.isPickable = false;
      this.disposables.push(ember);
      this.atmosphereStreaks.push({
        mesh: ember,
        angleOffset: deterministicHash(i * 17 + 7) * Math.PI * 2,
        radius: 5 + deterministicHash(i * 17 + 8) * (ARENA_HALF_SIZE - 4),
        speed: 1.15 + deterministicHash(i * 17 + 9) * 1.45,
        heightOffset: deterministicHash(i * 17 + 10) * 10,
        isRain: false,
      });
    }

    // 6 soft radial-alpha drifting low-lying battlefield mist/smoke planes (1 GPU draw call!)
    const mistProto = this.trackMesh(
      CreatePlane("hb-mist-proto", { width: 11.5, height: 3.4 }, this.scene),
    );
    mistProto.material = mistMat;
    mistProto.setEnabled(false);

    for (let i = 0; i < MIST_CARD_COUNT; i += 1) {
      const card = mistProto.createInstance(`hb-mist-${String(i)}`);
      card.isPickable = false;
      this.disposables.push(card);
      this.mistCards.push({
        mesh: card,
        baseAngle: (i / MIST_CARD_COUNT) * Math.PI * 2 + 0.35,
        radius: 8.5 + (i % 3) * 5.2,
        baseY: 1.05 + deterministicHash(i * 23 + 3) * 0.9,
        speed: 0.028 + deterministicHash(i * 23 + 4) * 0.025,
      });
    }
  }

  private buildWorldWaypoint(): {
    readonly root: TransformNode;
    readonly outer: Mesh;
    readonly inner: Mesh;
  } {
    const root = this.trackNode(new TransformNode("hb-vfx-waypoint-root", this.scene));
    root.setEnabled(false);

    // Golden Double-Diamond World Waypoint (#E8A338)
    const outer = this.trackMesh(
      CreateTorus(
        "hb-vfx-waypoint-outer",
        { diameter: 0.92, thickness: 0.075, tessellation: 4 },
        this.scene,
      ),
    );
    outer.parent = root;
    outer.rotation.x = Math.PI * 0.5;
    outer.material = this.matWaypointGold;

    const inner = this.trackMesh(
      CreateTorus(
        "hb-vfx-waypoint-inner",
        { diameter: 0.52, thickness: 0.07, tessellation: 4 },
        this.scene,
      ),
    );
    inner.parent = root;
    inner.rotation.x = Math.PI * 0.5;
    inner.material = this.matSpark;

    return { root, outer, inner };
  }

  private dispatchEvent(ev: SimEvent, snapshot: SimSnapshot, muzzleWorldPos: Vec3 | null): void {
    switch (ev.kind) {
      case "weapon-fire": {
        const cfg = getTracerStyleForWeapon(ev.weaponId);
        const origin = muzzleWorldPos ?? ev.origin;
        for (let t = 0; t < cfg.count; t += 1) {
          const jitter = t === 0 ? 0 : (this.nextRand() - 0.5) * 0.28;
          this.tmpPosScratch.x = ev.target.x + jitter;
          this.tmpPosScratch.y = ev.target.y + (t === 0 ? 0 : (this.nextRand() - 0.5) * 0.22);
          this.tmpPosScratch.z = ev.target.z + jitter;
          this.spawnTracer(origin, this.tmpPosScratch, cfg.style, cfg.thickness);
        }
        // Translucent gun smoke puffs anchored directly at active barrel tip
        this.spawnGunSmokePuffs(origin, snapshot.player.yaw, ev.weaponId === "bfc" ? 4 : 3);
        // Spinning brass shell casings ejected rightward from breech on ballistic firearms
        if (isBallisticWeapon(ev.weaponId)) {
          this.spawnBrassShellCasings(
            origin,
            snapshot.player.yaw,
            ev.weaponId === "super-shotgun" ? 2 : 1,
          );
        }
        if (ev.hit) {
          this.spawnParticleBurst(
            ev.target,
            ev.headshot ? 8 : 5,
            ev.weaponId === "bfc"
              ? "parry"
              : ev.weaponId === "accelerator" || ev.weaponId === "cycler"
                ? "plasma"
                : "spark",
            6.8,
            0.24,
            1.6,
          );
        }
        break;
      }
      case "shield-parry": {
        // Sleek translucent emerald shock rings (alpha 0.28 <= 0.55; vertical halo + floor-pinned wave) + exact 24 radial sparks!
        this.spawnShockwave(ev.position, "parry", 0.52, ev.heavy ? 2.65 : 2.35, 0.26, false);
        this.spawnShockwave(ev.position, "parry", 0.36, ev.heavy ? 2.4 : 2.1, 0.22, true);
        this.spawnParticleBurst(ev.position, 16, "parry", 10.8, 0.3, 1.8, 0.3);
        this.spawnParticleBurst(ev.position, 8, "parry-white", 12.0, 0.24, 1.95, 0.32);
        break;
      }
      case "shield-block": {
        const p = snapshot.player;
        const fx = p.x + Math.sin(p.yaw) * 1.1;
        const fz = p.z + Math.cos(p.yaw) * 1.1;
        this.tmpPosScratch.x = fx;
        this.tmpPosScratch.y = p.y + 1.45;
        this.tmpPosScratch.z = fz;
        this.spawnShockwave(
          this.tmpPosScratch,
          ev.guardBroken ? "enemy-red" : "embed",
          ev.guardBroken ? 0.5 : 0.35,
          ev.guardBroken ? 3.4 : 1.9,
          ev.guardBroken ? 0.32 : 0.22,
          false,
        );
        this.spawnParticleBurst(
          this.tmpPosScratch,
          ev.guardBroken ? 16 : 10,
          ev.guardBroken ? "fire" : "gold",
          ev.guardBroken ? 8.8 : 7.4,
          ev.guardBroken ? 0.32 : 0.26,
          ev.guardBroken ? 2.1 : 1.8,
        );
        break;
      }
      case "shield-embed": {
        this.spawnShockwave(ev.position, "embed", 0.45, 2.9, 0.28, false);
        this.spawnParticleBurst(ev.position, 10, "spark", 7.2, 0.3, 1.8);
        break;
      }
      case "shield-charge-start": {
        this.spawnShockwave(ev.origin, "embed", 0.6, 3.2, 0.26, false);
        this.spawnParticleBurst(ev.origin, 8, "parry", 6.0, 0.25, 1.8);
        break;
      }
      case "shield-charge-impact": {
        this.spawnShockwave(ev.position, "landing", 0.7, 5.2, 0.34, true);
        this.spawnParticleBurst(ev.position, 14, "spark", 8.8, 0.34, 2.0);
        if (ev.brokeBarricade) {
          this.spawnParticleBurst(ev.position, 12, "wood", 7.8, 0.44, 1.4);
        }
        break;
      }
      case "barricade-shatter": {
        this.spawnShockwave(ev.position, "landing", 0.6, 4.4, 0.34, true);
        this.spawnParticleBurst(ev.position, 16, "wood", 8.4, 0.48, 1.5);
        this.spawnParticleBurst(ev.position, 8, "spark", 6.5, 0.3, 1.4);
        this.spawnPhysicalDebrisBurst(this.gateDebris, "gate", ev.position, 8, 7.6, 0.85, 0.72);
        break;
      }
      case "gate-breached": {
        // Heavy tumbling forged-iron gate slabs + molten spark wave at the breached gate (z = +18 or -22)
        this.spawnShockwave(ev.position, "superheat", 0.9, 8.2, 0.46, true);
        this.spawnShockwave(ev.position, "landing", 0.8, 6.4, 0.38, false);
        this.spawnPhysicalDebrisBurst(this.gateDebris, "gate", ev.position, 16, 11.4, 1.15, 1.1);
        this.spawnPhysicalDebrisBurst(this.armorShards, "armor", ev.position, 8, 10.2, 0.82, 0.95);
        this.spawnParticleBurst(ev.position, 16, "spark", 11.2, 0.45, 2.2);
        this.spawnParticleBurst(ev.position, 12, "fire", 8.6, 0.42, 1.8);
        break;
      }
      case "melee-swing": {
        if (ev.hit) {
          const heavy = ev.comboStep >= 3 || ev.meleeId === "dreadmace";
          this.spawnParticleBurst(
            ev.position,
            heavy ? 12 : 7,
            ev.meleeId === "dreadmace" ? "fire" : "spark",
            heavy ? 8.2 : 6.0,
            0.28,
            1.6,
          );
          if (heavy) {
            this.spawnShockwave(ev.position, "landing", 0.5, 3.8, 0.28, false);
          }
        }
        break;
      }
      case "glory-strike": {
        this.spawnShockwave(ev.position, "glory", 0.5, 4.8, 0.36, false);
        this.spawnParticleBurst(ev.position, 14, "daze", 8.5, 0.36, 2.0);
        this.spawnParticleBurst(ev.position, 14, "blood", 7.8, 0.42, 1.5);
        this.spawnPhysicalDebrisBurst(this.goreChunks, "gore", ev.position, 10, 8.8, 0.86, 1.0);
        break;
      }
      case "armor-superheated": {
        this.spawnParticleBurst(ev.position, 10, "superheat", 5.8, 0.32, 1.5);
        break;
      }
      case "armor-shatter": {
        // Superheated Metal Shatter: 16 gravity-arcing tumbling white-hot molten armor shards!
        this.spawnShockwave(ev.position, "superheat", 0.6, 6.2, 0.38, true);
        this.spawnPhysicalDebrisBurst(this.armorShards, "armor", ev.position, 16, 10.6, 0.92, 1.05);
        this.spawnParticleBurst(ev.position, 18, "superheat", 11.2, 0.44, 2.4);
        this.spawnParticleBurst(ev.position, 12, "fire", 8.6, 0.38, 1.8);
        break;
      }
      case "plasma-overload": {
        // Plasma Energy Shield Overload: expanding electric-blue chain-lightning sphere!
        this.triggerPlasmaOverloadSphere(ev.position);
        this.spawnShockwave(ev.position, "plasma", 0.7, 6.4, 0.38, true);
        this.spawnParticleBurst(ev.position, 18, "plasma", 10.4, 0.4, 2.2);
        break;
      }
      case "pincushion-detonate": {
        this.spawnShockwave(ev.position, "landing", 0.5, 4.6, 0.32, false);
        this.spawnParticleBurst(
          ev.position,
          Math.min(18, 8 + ev.spikes * 2),
          "spark",
          9.6,
          0.36,
          2.1,
        );
        this.spawnParticleBurst(ev.position, 8, "blood", 7.2, 0.38, 1.4);
        break;
      }
      case "shield-rune-proc": {
        this.triggerShieldRuneVfx(ev.runeId, ev.origin, ev.target);
        break;
      }
      case "morale-shield-broken": {
        this.spawnShockwave(ev.position, "gold", 0.8, 6.8, 0.44, false);
        this.spawnParticleBurst(ev.position, 18, "gold", 10.0, 0.44, 2.0);
        break;
      }
      case "boss-phase-shift": {
        this.spawnShockwave(ev.position, "gold", 1.0, 7.6, 0.46, true);
        this.spawnParticleBurst(ev.position, 14, "acid", 9.2, 0.42, 1.8);
        break;
      }
      case "acid-pool-spawn": {
        this.spawnParticleBurst(ev.position, 10, "acid", 5.8, 0.36, 1.4);
        break;
      }
      case "life-sigil-revive": {
        this.spawnShockwave(ev.position, "sigil", 0.7, 7.2, 0.46, true);
        this.spawnParticleBurst(ev.position, 20, "sigil", 10.4, 0.46, 2.2);
        break;
      }
      case "player-land": {
        if (ev.heavy) {
          this.spawnShockwave(ev.position, "landing", 0.7, 5.4, 0.38, true);
          this.spawnParticleBurst(ev.position, 12, "fire", 7.2, 0.34, 1.6);
        }
        break;
      }
      case "player-damage": {
        const p = snapshot.player;
        const worldAngle = p.yaw + ev.angleRad;
        this.tmpPosScratch.x = p.x + Math.sin(worldAngle) * 1.2;
        this.tmpPosScratch.y = p.y + (snapshot.simMode === "atlan" ? 4.4 : 1.45);
        this.tmpPosScratch.z = p.z + Math.cos(worldAngle) * 1.2;
        this.spawnParticleBurst(this.tmpPosScratch, 4, "fire", 6.2, 0.22, 1.8);
        this.spawnParticleBurst(this.tmpPosScratch, 2, "spark", 7.0, 0.2, 1.9);
        break;
      }
      case "pickup-collected": {
        const cfg = getPickupVfxStyles(ev.pickupKind);
        const p = snapshot.player;
        const fwdX = Math.sin(p.yaw);
        const fwdZ = Math.cos(p.yaw);
        let outX: number;
        let outZ: number;
        let rawY: number;
        if (ev.position) {
          const dx = ev.position.x - p.x;
          const dz = ev.position.z - p.z;
          const horizDist = Math.hypot(dx, dz);
          if (horizDist < 1.85) {
            const dotFwd = horizDist > 0.05 ? (dx * fwdX + dz * fwdZ) / horizDist : 0;
            if (dotFwd > 0.35 && horizDist > 0.05) {
              outX = p.x + (dx / horizDist) * 1.85;
              outZ = p.z + (dz / horizDist) * 1.85;
            } else {
              outX = p.x + fwdX * 1.85;
              outZ = p.z + fwdZ * 1.85;
            }
          } else {
            outX = ev.position.x;
            outZ = ev.position.z;
          }
          rawY = ev.position.y;
        } else {
          outX = p.x + fwdX * 1.9;
          outZ = p.z + fwdZ * 1.9;
          rawY = getBaseFloorY(outZ) + 0.48;
        }
        const floorY = getBaseFloorY(outZ);
        this.tmpPosScratch.x = outX;
        this.tmpPosScratch.y = clamp(rawY, floorY + 0.22, floorY + 0.55);
        this.tmpPosScratch.z = outZ;
        this.spawnShockwave(this.tmpPosScratch, cfg.shockwave, 0.22, cfg.endScale, 0.22, true);
        this.spawnRisingSparkleBurst(this.tmpPosScratch, cfg.count, cfg.particle, 3.1, 0.32);
        break;
      }
      case "enemy-telegraph-green": {
        this.spawnShockwave(ev.position, "parry", 1.25, 0.3, 0.22, false);
        this.spawnConvergingChargeSparks(ev.position, 6, "parry", 0.72, 0.22);
        break;
      }
      case "enemy-telegraph-red": {
        const isMassive =
          ev.enemyKind === "hell-titan" ||
          ev.enemyKind === "mancubus" ||
          ev.enemyKind === "vagary-champion";
        this.spawnShockwave(
          ev.position,
          "enemy-red",
          isMassive ? 1.85 : 1.3,
          isMassive ? 0.45 : 0.3,
          0.24,
          false,
        );
        this.spawnConvergingChargeSparks(ev.position, 6, "fire", isMassive ? 1.05 : 0.72, 0.24);
        break;
      }
      case "enemy-roar": {
        const isHeavyVoice =
          ev.enemyKind === "mancubus" ||
          ev.enemyKind === "leader-demon" ||
          ev.enemyKind === "vagary-champion" ||
          ev.enemyKind === "hell-titan";
        if (isHeavyVoice) {
          const isTitan = ev.enemyKind === "hell-titan";
          this.spawnShockwave(ev.position, "enemy-red", 0.6, isTitan ? 5.8 : 3.8, 0.34, false);
          this.spawnParticleBurst(
            ev.position,
            isTitan ? 12 : 8,
            "fire",
            isTitan ? 9.4 : 7.0,
            0.36,
            1.9,
          );
        } else {
          this.spawnParticleBurst(ev.position, 4, "fire", 5.2, 0.26, 1.5);
        }
        break;
      }
      case "enemy-fireball": {
        const projKind: ProjectileKind =
          ev.projectileKind ?? (ev.isGreen ? "green-surge" : "red-fire");
        const isTitan = ev.enemyKind === "hell-titan";
        const isHeavy =
          isTitan || ev.enemyKind === "mancubus" || ev.enemyKind === "vagary-champion";
        if (projKind === "green-surge" || projKind === "reflected-surge") {
          this.spawnShockwave(
            ev.position,
            "parry",
            0.28,
            isTitan ? 2.4 : isHeavy ? 1.8 : 1.3,
            0.2,
            false,
          );
          this.spawnParticleBurst(
            ev.position,
            isHeavy ? 10 : 8,
            "parry",
            isHeavy ? 8.8 : 7.2,
            0.26,
            2.2,
          );
          this.spawnParticleBurst(ev.position, 2, "parry-white", 9.6, 0.2, 2.4);
        } else if (projKind === "plasma-enemy") {
          this.spawnShockwave(ev.position, "plasma", 0.26, isHeavy ? 1.7 : 1.25, 0.2, false);
          this.spawnParticleBurst(ev.position, isHeavy ? 10 : 8, "plasma", 7.8, 0.26, 2.1);
        } else if (projKind === "acid-glob") {
          this.spawnShockwave(ev.position, "acid", 0.3, isHeavy ? 1.9 : 1.35, 0.22, false);
          this.spawnParticleBurst(ev.position, isHeavy ? 10 : 8, "acid", 7.2, 0.28, 1.7);
        } else {
          this.spawnShockwave(
            ev.position,
            "enemy-red",
            0.3,
            isTitan ? 2.6 : isHeavy ? 1.9 : 1.35,
            0.22,
            false,
          );
          this.spawnParticleBurst(
            ev.position,
            isHeavy ? 8 : 6,
            "fire",
            isHeavy ? 8.8 : 7.0,
            0.28,
            2.0,
          );
          this.spawnParticleBurst(ev.position, 4, "spark", 8.2, 0.24, 2.1);
        }
        if (ev.enemyKind === "mancubus" || isTitan) {
          this.spawnWorldSmokePuffs(ev.position, 2, isTitan ? 1.8 : 1.25);
        }
        break;
      }
      case "enemy-melee-attack": {
        const isTitan = ev.enemyKind === "hell-titan";
        const ringStyle: ShockwaveStyle = ev.isGreen ? "parry" : "enemy-red";
        this.spawnShockwave(
          ev.position,
          ringStyle,
          isTitan ? 1.1 : 0.45,
          isTitan ? 11.5 : 4.4,
          isTitan ? 0.46 : 0.32,
          true,
        );
        this.spawnShockwave(
          ev.position,
          ringStyle,
          isTitan ? 0.95 : 0.4,
          isTitan ? 6.8 : 2.8,
          0.24,
          false,
        );
        this.spawnParticleBurst(
          ev.position,
          14,
          ev.isGreen ? "parry" : "fire",
          isTitan ? 12.5 : 9.2,
          0.32,
          2.5,
        );
        this.spawnParticleBurst(
          ev.position,
          4,
          ev.isGreen ? "parry-white" : "spark",
          isTitan ? 13.0 : 9.8,
          0.26,
          2.6,
        );
        if (isTitan) {
          this.spawnPhysicalDebrisBurst(this.gateDebris, "gate", ev.position, 6, 10.2, 0.95, 1.05);
        }
        break;
      }
      case "projectile-impact": {
        const floorFlat = ev.hitType === "floor";
        switch (ev.projectileKind) {
          case "red-fire": {
            this.spawnShockwave(ev.position, "enemy-red", 0.35, 2.4, 0.26, floorFlat);
            this.spawnParticleBurst(ev.position, 6, "fire", 7.8, 0.3, 2.0);
            this.spawnParticleBurst(ev.position, 4, "spark", 8.6, 0.24, 2.2);
            this.spawnWorldSmokePuffs(ev.position, 1, 1.0);
            break;
          }
          case "green-surge": {
            this.spawnShockwave(ev.position, "parry", 0.3, 2.2, 0.24, floorFlat);
            this.spawnParticleBurst(ev.position, 7, "parry", 8.4, 0.28, 2.3);
            this.spawnParticleBurst(ev.position, 3, "parry-white", 9.2, 0.22, 2.5);
            break;
          }
          case "reflected-surge": {
            this.spawnShockwave(ev.position, "parry", 0.45, 4.2, 0.32, false);
            this.spawnParticleBurst(ev.position, 10, "parry", 11.2, 0.34, 2.7);
            this.spawnParticleBurst(ev.position, 6, "parry-white", 12.2, 0.26, 2.9);
            break;
          }
          case "plasma-enemy": {
            this.spawnShockwave(ev.position, "plasma", 0.3, 2.2, 0.24, floorFlat);
            this.spawnParticleBurst(ev.position, 10, "plasma", 8.2, 0.28, 2.2);
            break;
          }
          case "acid-glob": {
            this.spawnShockwave(ev.position, "acid", 0.3, 2.4, 0.28, true);
            this.spawnParticleBurst(ev.position, 12, "acid", 6.8, 0.34, 1.6);
            break;
          }
          case "chainshot-ball": {
            this.spawnShockwave(ev.position, "superheat", 0.35, 2.6, 0.26, false);
            this.spawnParticleBurst(ev.position, 8, "fire", 8.8, 0.3, 2.0);
            this.spawnParticleBurst(ev.position, 4, "spark", 9.4, 0.24, 2.2);
            break;
          }
          case "bfc-bolt": {
            this.spawnShockwave(ev.position, "parry", 0.5, 4.5, 0.34, false);
            this.spawnParticleBurst(ev.position, 12, "parry", 11.6, 0.34, 2.6);
            this.spawnParticleBurst(ev.position, 4, "parry-white", 12.4, 0.26, 2.8);
            break;
          }
          case "holy-dagger": {
            this.spawnParticleBurst(ev.position, 6, "gold", 6.4, 0.24, 1.8);
            break;
          }
          case "turret-bolt": {
            this.spawnParticleBurst(ev.position, 6, "spark", 6.4, 0.22, 1.8);
            break;
          }
        }
        break;
      }
      case "enemy-hit": {
        // Dark arterial crimson blood/gore spray & physical tumbling gore/bone chunks (#7D1111)
        this.spawnParticleBurst(
          ev.position,
          ev.killed ? 14 : 6,
          "blood",
          ev.killed ? 7.8 : 5.4,
          0.36,
          1.4,
        );
        if (ev.killed) {
          this.spawnPhysicalDebrisBurst(this.goreChunks, "gore", ev.position, 7, 7.8, 0.78, 0.9);
        }
        if (ev.burningKill) {
          this.spawnParticleBurst(ev.position, 10, "fire", 6.8, 0.4, 1.6);
        }
        break;
      }
      case "atlan-punch": {
        if (ev.hit) {
          this.spawnShockwave(ev.position, "landing", 1.2, 8.5, 0.38, false);
          this.spawnParticleBurst(ev.position, 16, "spark", 12.0, 0.42, 2.2);
        }
        break;
      }
      case "atlan-perfect-dodge": {
        this.spawnShockwave(ev.position, "plasma", 1.0, 6.5, 0.34, true);
        this.spawnParticleBurst(ev.position, 12, "plasma", 9.0, 0.36, 2.0);
        break;
      }
      case "atlan-stomp": {
        this.spawnShockwave(ev.position, "sigil", 1.2, 10.0, 0.45, true);
        this.spawnParticleBurst(ev.position, 16, "fire", 10.5, 0.44, 1.8);
        break;
      }
      case "atlan-finisher": {
        this.spawnShockwave(ev.position, "gold", 1.5, 13.5, 0.52, false);
        this.spawnParticleBurst(ev.position, 24, "superheat", 14.0, 0.52, 2.6);
        break;
      }
      default:
        break;
    }
  }

  private triggerPlasmaOverloadSphere(pos: Vec3): void {
    this.plasmaSphere.active = true;
    this.plasmaSphere.age = 0;
    this.plasmaSphere.life = 0.38;
    this.plasmaSphere.maxRadius = 5.5;
    this.plasmaSphere.mesh.position.set(pos.x, Math.max(0.8, pos.y), pos.z);
    this.plasmaSphere.mesh.scaling.set(0.4, 0.4, 0.4);
    this.plasmaSphere.mesh.setEnabled(true);
  }

  private triggerShieldRuneVfx(runeId: ShieldRuneId, origin: Vec3, target: Vec3): void {
    if (runeId === "ground-fissure") {
      // Advancing molten ground crack beam from origin toward target (grounded on Zone 3 ramp/basin)
      this.groundFissure.active = true;
      this.groundFissure.age = 0;
      this.groundFissure.life = 0.58;
      this.groundFissure.root.position.set(origin.x, getBaseFloorY(origin.z) + 0.04, origin.z);
      const yaw = Math.atan2(target.x - origin.x, target.z - origin.z);
      this.groundFissure.root.rotation.y = yaw;
      this.groundFissure.root.setEnabled(true);
      for (let i = 0; i < this.groundFissure.plates.length; i += 1) {
        this.groundFissure.plates[i]?.setEnabled(false);
      }
      this.spawnShockwave(target, "landing", 0.6, 5.2, 0.4, true);
      this.spawnParticleBurst(target, 14, "fire", 8.5, 0.4, 1.8);
      return;
    }

    if (runeId === "holy-swarm") {
      // Emerald-gold homing dagger streaks arcing from origin to target
      this.holySwarm.active = true;
      this.holySwarm.age = 0;
      this.holySwarm.life = 0.42;
      this.holySwarm.targetX = target.x;
      this.holySwarm.targetY = Math.max(1.0, target.y);
      this.holySwarm.targetZ = target.z;
      for (let i = 0; i < this.holySwarm.streaks.length; i += 1) {
        const spreadAngle = (i - 1.5) * 0.55;
        this.holySwarm.startX[i] = origin.x + Math.cos(spreadAngle) * 0.9;
        this.holySwarm.startY[i] = origin.y + 0.35 + (i % 2) * 0.4;
        this.holySwarm.startZ[i] = origin.z + Math.sin(spreadAngle) * 0.9;
        const streak = this.holySwarm.streaks[i];
        if (streak) {
          streak.position.set(
            this.holySwarm.startX[i] ?? origin.x,
            this.holySwarm.startY[i] ?? origin.y,
            this.holySwarm.startZ[i] ?? origin.z,
          );
          streak.setEnabled(true);
        }
      }
      this.spawnParticleBurst(origin, 8, "gold", 6.4, 0.3, 1.8);
      return;
    }

    if (runeId === "auto-turret") {
      // Shoulder-side rapid tracer bursts + muzzle sparks
      for (let b = 0; b < 3; b += 1) {
        this.tmpPosScratch.x = target.x + (b - 1) * 0.25;
        this.tmpPosScratch.y = Math.max(0.8, target.y) + (b === 1 ? 0.12 : -0.08);
        this.tmpPosScratch.z = target.z + (b - 1) * 0.2;
        this.spawnTracer(origin, this.tmpPosScratch, "turret", 1.05);
      }
      this.spawnParticleBurst(origin, 6, "spark", 5.5, 0.22, 1.5);
      this.spawnParticleBurst(target, 8, "spark", 7.0, 0.26, 1.8);
      return;
    }

    // heaven-splitter: crisp slim sky-to-ground cyan bolt + jagged arcs + ground shock ring
    const floorY = getBaseFloorY(target.z);
    this.heavenSplitter.active = true;
    this.heavenSplitter.age = 0;
    this.heavenSplitter.life = 0.42;
    this.heavenSplitter.root.position.set(target.x, floorY, target.z);
    this.heavenSplitter.root.rotation.y = this.nextRand() * Math.PI * 2;
    this.heavenSplitter.root.setEnabled(true);
    this.heavenSplitter.bolt.scaling.set(1, 1, 1);
    this.heavenSplitter.bolt.setEnabled(true);
    this.heavenSplitter.aura.scaling.set(1, 1, 1);
    this.heavenSplitter.aura.setEnabled(true);
    for (let i = 0; i < this.heavenSplitter.arcs.length; i += 1) {
      const arc = this.heavenSplitter.arcs[i];
      if (arc) {
        arc.scaling.set(1, 1, 1);
        arc.setEnabled(true);
      }
    }
    this.heavenSplitter.halo.scaling.set(0.45, 0.4, 0.45);
    this.heavenSplitter.halo.setEnabled(true);
    this.tmpPosScratch.x = target.x;
    this.tmpPosScratch.y = floorY + 0.04;
    this.tmpPosScratch.z = target.z;
    this.spawnShockwave(this.tmpPosScratch, "gold", 0.5, 4.0, 0.38, true);
    this.spawnParticleBurst(target, 14, "plasma", 9.4, 0.38, 2.2);
  }

  private spawnGunSmokePuffs(origin: Vec3, playerYaw: number, count: number): void {
    const fwdX = Math.sin(playerYaw);
    const fwdZ = Math.cos(playerYaw);
    const rightX = Math.cos(playerYaw);
    const rightZ = -Math.sin(playerYaw);
    for (let i = 0; i < count; i += 1) {
      const slot = this.smokePuffs[this.smokeCursor];
      this.smokeCursor = (this.smokeCursor + 1) % this.smokePuffs.length;
      if (!slot) {
        continue;
      }
      const jitterR = (this.nextRand() - 0.5) * 0.16;
      const jitterU = (this.nextRand() - 0.3) * 0.12;
      const fwdSpd = 0.8 + this.nextRand() * 1.1;
      slot.active = true;
      slot.age = 0;
      slot.life = 0.32 + this.nextRand() * 0.22;
      slot.vx = fwdX * fwdSpd + rightX * (this.nextRand() - 0.5) * 0.7;
      slot.vy = 0.75 + this.nextRand() * 0.9;
      slot.vz = fwdZ * fwdSpd + rightZ * (this.nextRand() - 0.5) * 0.7;
      slot.startScale = 0.28 + this.nextRand() * 0.18;
      slot.endScale = 1.25 + this.nextRand() * 0.75;
      slot.mesh.position.set(
        origin.x + rightX * jitterR + fwdX * 0.05,
        origin.y + jitterU,
        origin.z + rightZ * jitterR + fwdZ * 0.05,
      );
      slot.mesh.scaling.set(slot.startScale, slot.startScale, slot.startScale);
      slot.mesh.setEnabled(true);
    }
  }

  private spawnWorldSmokePuffs(origin: Vec3, count: number, scaleMult = 1): void {
    for (let i = 0; i < count; i += 1) {
      const slot = this.smokePuffs[this.smokeCursor];
      this.smokeCursor = (this.smokeCursor + 1) % this.smokePuffs.length;
      if (!slot) {
        continue;
      }
      const theta = this.nextRand() * Math.PI * 2;
      const spd = 0.6 + this.nextRand() * 1.1;
      slot.active = true;
      slot.age = 0;
      slot.life = 0.34 + this.nextRand() * 0.22;
      slot.vx = Math.cos(theta) * spd;
      slot.vy = 0.7 + this.nextRand() * 0.85;
      slot.vz = Math.sin(theta) * spd;
      slot.startScale = (0.38 + this.nextRand() * 0.2) * scaleMult;
      slot.endScale = (1.45 + this.nextRand() * 0.65) * scaleMult;
      slot.mesh.position.set(
        origin.x + (this.nextRand() - 0.5) * 0.25,
        origin.y + (this.nextRand() - 0.3) * 0.2,
        origin.z + (this.nextRand() - 0.5) * 0.25,
      );
      slot.mesh.scaling.set(slot.startScale, slot.startScale, slot.startScale);
      slot.mesh.setEnabled(true);
    }
  }

  private spawnBrassShellCasings(origin: Vec3, playerYaw: number, count: number): void {
    const rightX = Math.cos(playerYaw);
    const rightZ = -Math.sin(playerYaw);
    const fwdX = Math.sin(playerYaw);
    const fwdZ = Math.cos(playerYaw);
    for (let i = 0; i < count; i += 1) {
      const slot = this.shellCasings[this.casingCursor];
      this.casingCursor = (this.casingCursor + 1) % this.shellCasings.length;
      if (!slot) {
        continue;
      }
      const sideSpd = 2.6 + this.nextRand() * 1.4;
      const backSpd = -0.6 - this.nextRand() * 0.8;
      slot.active = true;
      slot.age = 0;
      slot.life = 0.9 + this.nextRand() * 0.35;
      slot.vx = rightX * sideSpd + fwdX * backSpd;
      slot.vy = 2.2 + this.nextRand() * 1.3;
      slot.vz = rightZ * sideSpd + fwdZ * backSpd;
      slot.vrx = 14 + this.nextRand() * 12;
      slot.vry = 9 + this.nextRand() * 10;
      slot.vrz = 16 + this.nextRand() * 12;
      slot.gravity = 16;
      slot.bounce = 0.44;
      slot.halfHeight = 0.04;
      slot.scaleX = 1;
      slot.scaleY = 1;
      slot.scaleZ = 1;
      slot.mesh.position.set(
        origin.x - fwdX * 0.22 + rightX * (0.04 + i * 0.03),
        origin.y - 0.02,
        origin.z - fwdZ * 0.22 + rightZ * (0.04 + i * 0.03),
      );
      slot.mesh.rotation.set(this.nextRand() * 3, this.nextRand() * 3, this.nextRand() * 3);
      slot.mesh.scaling.set(1, 1, 1);
      slot.mesh.setEnabled(true);
    }
  }

  private spawnPhysicalDebrisBurst(
    pool: readonly PhysicalDebrisSlot[],
    kind: "armor" | "gore" | "gate",
    pos: Vec3,
    count: number,
    speed: number,
    life: number,
    scaleMult: number,
  ): void {
    const clampedCount = Math.min(count, pool.length);
    for (let i = 0; i < clampedCount; i += 1) {
      let cursor: number;
      if (kind === "armor") {
        cursor = this.armorShardCursor;
        this.armorShardCursor = (this.armorShardCursor + 1) % pool.length;
      } else if (kind === "gore") {
        cursor = this.goreCursor;
        this.goreCursor = (this.goreCursor + 1) % pool.length;
      } else {
        cursor = this.gateDebrisCursor;
        this.gateDebrisCursor = (this.gateDebrisCursor + 1) % pool.length;
      }
      const slot = pool[cursor];
      if (!slot) {
        continue;
      }

      const theta = (i / Math.max(1, clampedCount)) * Math.PI * 2 + (this.nextRand() - 0.5) * 0.55;
      const horizSpd = speed * (0.45 + this.nextRand() * 0.7);
      const upSpd = speed * (0.38 + this.nextRand() * 0.65);

      slot.active = true;
      slot.age = 0;
      slot.life = life * (0.72 + this.nextRand() * 0.48);
      slot.vx = Math.cos(theta) * horizSpd;
      slot.vy = upSpd;
      slot.vz = Math.sin(theta) * horizSpd;
      slot.vrx = (this.nextRand() - 0.5) * 20;
      slot.vry = (this.nextRand() - 0.5) * 18;
      slot.vrz = (this.nextRand() - 0.5) * 20;
      slot.gravity = kind === "gate" ? 20 : 18;
      slot.bounce = kind === "gore" ? 0.28 : 0.46;
      slot.halfHeight = kind === "gate" ? 0.14 : 0.06;
      slot.scaleX = scaleMult * (0.65 + this.nextRand() * 0.75);
      slot.scaleY = scaleMult * (0.65 + this.nextRand() * 0.7);
      slot.scaleZ = scaleMult * (0.7 + this.nextRand() * 0.8);

      const spread = kind === "gate" ? 1.8 : 0.35;
      slot.mesh.position.set(
        pos.x + (this.nextRand() - 0.5) * spread,
        Math.max(getBaseFloorY(pos.z) + 0.15, pos.y + (this.nextRand() - 0.3) * 0.9),
        pos.z + (this.nextRand() - 0.5) * spread,
      );
      slot.mesh.rotation.set(this.nextRand() * 6, this.nextRand() * 6, this.nextRand() * 6);
      slot.mesh.scaling.set(slot.scaleX, slot.scaleY, slot.scaleZ);
      slot.mesh.setEnabled(true);
    }
  }

  private spawnParticleBurst(
    pos: Vec3,
    count: number,
    style: ParticleStyle,
    speed: number,
    life: number,
    elongate: number,
    radialOffset = 0,
  ): void {
    const pool = this.particlePools.get(style);
    if (!pool || pool.slots.length === 0) {
      return;
    }
    const isParrySpark = style === "parry" || style === "parry-white";
    for (let i = 0; i < count; i += 1) {
      const slot = pool.slots[pool.cursor];
      pool.cursor = (pool.cursor + 1) % pool.slots.length;
      if (!slot) {
        continue;
      }

      const theta = isParrySpark
        ? (i / Math.max(1, count)) * Math.PI * 2 + (this.nextRand() - 0.5) * 0.26
        : this.nextRand() * Math.PI * 2;
      const up = isParrySpark ? -0.25 + this.nextRand() * 1.15 : 0.25 + this.nextRand() * 0.95;
      const spd =
        speed * (isParrySpark ? 0.65 + this.nextRand() * 0.55 : 0.45 + this.nextRand() * 0.7);

      slot.active = true;
      slot.age = 0;
      slot.life = life * (0.72 + this.nextRand() * 0.56);
      slot.vx = Math.cos(theta) * spd;
      slot.vy = up * spd;
      slot.vz = Math.sin(theta) * spd;
      slot.gravity = style === "blood" || style === "wood" ? 16 : isParrySpark ? 8 : 11;
      slot.baseScale = isParrySpark
        ? 0.4 + this.nextRand() * 0.22
        : style === "superheat"
          ? 1.0
          : 0.62 + this.nextRand() * 0.48;
      slot.elongate = elongate;

      let sx = pos.x;
      let sy = pos.y;
      let sz = pos.z;
      if (radialOffset > 0) {
        const invNorm = 1 / (Math.hypot(slot.vx, slot.vy, slot.vz) || 1);
        sx += slot.vx * invNorm * radialOffset;
        sy += slot.vy * invNorm * radialOffset;
        sz += slot.vz * invNorm * radialOffset;
      }
      slot.mesh.position.set(sx, sy, sz);
      slot.mesh.scaling.set(slot.baseScale, slot.baseScale, slot.baseScale * elongate);
      slot.mesh.rotation.set(
        -Math.atan2(slot.vy, Math.hypot(slot.vx, slot.vz) + 0.01),
        Math.atan2(slot.vx, slot.vz),
        0,
      );
      slot.mesh.setEnabled(true);
    }
  }

  private spawnRisingSparkleBurst(
    pos: Vec3,
    count: number,
    style: ParticleStyle,
    speed: number,
    life: number,
  ): void {
    const pool = this.particlePools.get(style);
    if (!pool || pool.slots.length === 0) {
      return;
    }
    for (let i = 0; i < count; i += 1) {
      const slot = pool.slots[pool.cursor];
      pool.cursor = (pool.cursor + 1) % pool.slots.length;
      if (!slot) {
        continue;
      }
      const theta = (i / Math.max(1, count)) * Math.PI * 2 + (this.nextRand() - 0.5) * 0.35;
      const radialSpd = speed * (0.24 + this.nextRand() * 0.34);
      const upSpd = speed * (0.55 + this.nextRand() * 0.55);

      slot.active = true;
      slot.age = 0;
      slot.life = life * (0.75 + this.nextRand() * 0.45);
      slot.vx = Math.cos(theta) * radialSpd;
      slot.vy = upSpd;
      slot.vz = Math.sin(theta) * radialSpd;
      slot.gravity = 2.6;
      slot.baseScale = 0.24 + this.nextRand() * 0.16;
      slot.elongate = 1.0 + this.nextRand() * 0.2;

      slot.mesh.position.set(
        pos.x + Math.cos(theta) * 0.22,
        pos.y + (this.nextRand() - 0.35) * 0.16,
        pos.z + Math.sin(theta) * 0.22,
      );
      slot.mesh.scaling.set(slot.baseScale, slot.baseScale, slot.baseScale * slot.elongate);
      slot.mesh.rotation.set(
        -Math.atan2(slot.vy, Math.hypot(slot.vx, slot.vz) + 0.01),
        Math.atan2(slot.vx, slot.vz),
        0,
      );
      slot.mesh.setEnabled(true);
    }
  }

  private spawnConvergingChargeSparks(
    pos: Vec3,
    count: number,
    style: ParticleStyle,
    radius: number,
    life: number,
  ): void {
    const pool = this.particlePools.get(style);
    if (!pool || pool.slots.length === 0) {
      return;
    }
    const safeLife = Math.max(0.12, life);
    for (let i = 0; i < count; i += 1) {
      const slot = pool.slots[pool.cursor];
      pool.cursor = (pool.cursor + 1) % pool.slots.length;
      if (!slot) {
        continue;
      }
      const theta = (i / Math.max(1, count)) * Math.PI * 2 + (this.nextRand() - 0.5) * 0.35;
      const elev = (this.nextRand() - 0.5) * 1.1;
      const cosElev = Math.cos(elev);
      const r = radius * (0.75 + this.nextRand() * 0.45);
      const ox = Math.cos(theta) * cosElev * r;
      const oy = Math.sin(elev) * r;
      const oz = Math.sin(theta) * cosElev * r;
      const invLife = 1 / safeLife;

      slot.active = true;
      slot.age = 0;
      slot.life = safeLife * (0.85 + this.nextRand() * 0.3);
      slot.vx = -ox * invLife;
      slot.vy = -oy * invLife;
      slot.vz = -oz * invLife;
      slot.gravity = 0;
      slot.baseScale = 0.75 + this.nextRand() * 0.4;
      slot.elongate = 2.2;

      slot.mesh.position.set(pos.x + ox, pos.y + oy, pos.z + oz);
      slot.mesh.scaling.set(slot.baseScale, slot.baseScale, slot.baseScale * slot.elongate);
      slot.mesh.rotation.set(
        -Math.atan2(slot.vy, Math.hypot(slot.vx, slot.vz) + 0.01),
        Math.atan2(slot.vx, slot.vz),
        0,
      );
      slot.mesh.setEnabled(true);
    }
  }

  public updateProjectileTrails(projectiles: readonly ProjectileState[], dtSec: number): void {
    if (this.disposed || projectiles.length === 0 || dtSec <= 0) {
      if (projectiles.length === 0) {
        this.projectileTrailAccum = 0;
      }
      return;
    }

    this.projectileTrailAccum += dtSec;
    if (this.projectileTrailAccum < 0.045) {
      return;
    }
    this.projectileTrailAccum = 0;

    let emitted = 0;
    const count = projectiles.length;
    for (let offset = 0; offset < count && emitted < 6; offset += 1) {
      const idx = (this.projectileTrailCursor + offset) % count;
      const proj = projectiles[idx];
      if (!proj) {
        continue;
      }
      const style = getProjectileTrailStyle(proj.kind);
      if (style === null) {
        continue;
      }
      this.emitProjectileTrailMote(proj, style);
      emitted += 1;
    }
    this.projectileTrailCursor = (this.projectileTrailCursor + Math.max(1, emitted)) % count;
  }

  private emitProjectileTrailMote(proj: ProjectileState, style: ParticleStyle): void {
    const pool = this.particlePools.get(style);
    if (!pool || pool.slots.length === 0) {
      return;
    }
    const slot = pool.slots[pool.cursor];
    pool.cursor = (pool.cursor + 1) % pool.slots.length;
    if (!slot) {
      return;
    }

    const spd = Math.hypot(proj.vx, proj.vy, proj.vz) || 1;
    const invSpd = 1 / spd;
    const backX = -proj.vx * invSpd;
    const backY = -proj.vy * invSpd;
    const backZ = -proj.vz * invSpd;
    const sizeScale = clamp(proj.radius / 0.36, 0.65, 1.25);
    const jitter = proj.radius * 0.38;
    const driftSpd = 1.4 + this.nextRand() * 1.4;

    slot.active = true;
    slot.age = 0;
    slot.life = 0.16 + this.nextRand() * 0.09;
    slot.vx = backX * driftSpd + (this.nextRand() - 0.5) * 1.2;
    slot.vy = backY * driftSpd + (this.nextRand() - 0.35) * 1.0;
    slot.vz = backZ * driftSpd + (this.nextRand() - 0.5) * 1.2;
    slot.gravity = style === "fire" || style === "acid" ? 4.2 : 1.8;
    slot.baseScale = (0.4 + this.nextRand() * 0.24) * sizeScale;
    slot.elongate = 1.45;

    slot.mesh.position.set(
      proj.x + backX * proj.radius * 0.65 + (this.nextRand() - 0.5) * jitter,
      proj.y + backY * proj.radius * 0.65 + (this.nextRand() - 0.5) * jitter,
      proj.z + backZ * proj.radius * 0.65 + (this.nextRand() - 0.5) * jitter,
    );
    slot.mesh.scaling.set(slot.baseScale, slot.baseScale, slot.baseScale * slot.elongate);
    slot.mesh.rotation.set(
      -Math.atan2(slot.vy, Math.hypot(slot.vx, slot.vz) + 0.01),
      Math.atan2(slot.vx, slot.vz),
      0,
    );
    slot.mesh.setEnabled(true);
  }

  private spawnTracer(origin: Vec3, target: Vec3, style: TracerStyle, thickness: number): void {
    const bucket = this.getTracerBucket(style);
    const pool = this.tracerPools.get(bucket);
    if (!pool || pool.slots.length === 0) {
      return;
    }
    const slot = pool.slots[pool.cursor];
    pool.cursor = (pool.cursor + 1) % pool.slots.length;
    if (!slot) {
      return;
    }

    this.tmpVecA.set(origin.x, origin.y, origin.z);
    this.tmpVecB.set(target.x, target.y, target.z);
    this.tmpVecB.subtractToRef(this.tmpVecA, this.tmpVecC);
    const len = this.tmpVecC.length();
    if (len < 0.1) {
      return;
    }

    slot.active = true;
    slot.age = 0;
    slot.life = style === "bfc" ? 0.16 : 0.085;
    slot.baseThickness = thickness;

    slot.mesh.position.set(
      (origin.x + target.x) * 0.5,
      (origin.y + target.y) * 0.5,
      (origin.z + target.z) * 0.5,
    );
    slot.mesh.scaling.set(thickness, thickness, len);
    slot.mesh.lookAt(this.tmpVecB);
    slot.mesh.setEnabled(true);
  }

  private spawnShockwave(
    pos: Vec3,
    style: ShockwaveStyle,
    startScale: number,
    endScale: number,
    life: number,
    flatOnFloor: boolean,
  ): void {
    const pool = this.shockwavePools.get(style);
    if (!pool || pool.slots.length === 0) {
      return;
    }
    const slot = pool.slots[pool.cursor];
    pool.cursor = (pool.cursor + 1) % pool.slots.length;
    if (!slot) {
      return;
    }

    slot.active = true;
    slot.age = 0;
    slot.life = life;
    slot.startScale = startScale;
    slot.endScale = endScale;
    slot.flatOnFloor = flatOnFloor;

    const floorY = getBaseFloorY(pos.z);
    slot.mesh.position.set(pos.x, flatOnFloor ? floorY + 0.06 : pos.y, pos.z);
    slot.mesh.rotation.set(flatOnFloor ? 0 : Math.PI * 0.5, 0, 0);
    slot.mesh.scaling.set(startScale, flatOnFloor ? 0.65 : startScale, startScale);
    slot.mesh.setEnabled(true);
  }

  private updateSmokePuffs(dtSec: number): void {
    for (let i = 0; i < this.smokePuffs.length; i += 1) {
      const puff = this.smokePuffs[i];
      if (!puff || !puff.active) {
        continue;
      }
      puff.age += dtSec;
      if (puff.age >= puff.life) {
        puff.active = false;
        puff.mesh.setEnabled(false);
        continue;
      }
      const t = puff.age / puff.life;
      const drag = Math.max(0.5, 1 - dtSec * 3.2);
      puff.vx *= drag;
      puff.vz *= drag;
      puff.mesh.position.x += puff.vx * dtSec;
      puff.mesh.position.y += puff.vy * dtSec;
      puff.mesh.position.z += puff.vz * dtSec;
      // Expand softly then pinch out cleanly at end of life
      const grow = lerp(puff.startScale, puff.endScale, Math.sin(t * Math.PI * 0.5));
      const fade = t > 0.68 ? (1 - t) / 0.32 : 1;
      const s = Math.max(0.05, grow * fade);
      puff.mesh.scaling.set(s, s, s);
    }
  }

  private updatePhysicalDebrisPool(pool: readonly PhysicalDebrisSlot[], dtSec: number): void {
    for (let i = 0; i < pool.length; i += 1) {
      const slot = pool[i];
      if (!slot || !slot.active) {
        continue;
      }
      slot.age += dtSec;
      if (slot.age >= slot.life) {
        slot.active = false;
        slot.mesh.setEnabled(false);
        continue;
      }
      slot.vy -= slot.gravity * dtSec;
      const nx = slot.mesh.position.x + slot.vx * dtSec;
      const nz = slot.mesh.position.z + slot.vz * dtSec;
      let ny = slot.mesh.position.y + slot.vy * dtSec;

      const floorY = getBaseFloorY(nz) + slot.halfHeight;
      if (ny < floorY) {
        ny = floorY;
        if (slot.vy < -1.2) {
          slot.vy = -slot.vy * slot.bounce;
          slot.vx *= 0.68;
          slot.vz *= 0.68;
          slot.vrx *= 0.65;
          slot.vry *= 0.65;
          slot.vrz *= 0.65;
        } else {
          slot.vy = 0;
          slot.vx *= 0.55;
          slot.vz *= 0.55;
        }
      }

      slot.mesh.position.set(nx, ny, nz);
      slot.mesh.rotation.x += slot.vrx * dtSec;
      slot.mesh.rotation.y += slot.vry * dtSec;
      slot.mesh.rotation.z += slot.vrz * dtSec;

      const t = slot.age / slot.life;
      if (t > 0.72) {
        const shrink = Math.max(0.08, (1 - t) / 0.28);
        slot.mesh.scaling.set(slot.scaleX * shrink, slot.scaleY * shrink, slot.scaleZ * shrink);
      }
    }
  }

  private updateParticles(dtSec: number, eyeX: number, eyeY: number, eyeZ: number): void {
    for (let i = 0; i < this.particles.length; i += 1) {
      const p = this.particles[i];
      if (!p || !p.active) {
        continue;
      }
      p.age += dtSec;
      if (p.age >= p.life) {
        p.active = false;
        p.mesh.setEnabled(false);
        continue;
      }
      p.vy -= p.gravity * dtSec;
      p.mesh.position.x += p.vx * dtSec;
      p.mesh.position.z += p.vz * dtSec;
      const floorY = getBaseFloorY(p.mesh.position.z) + 0.05;
      p.mesh.position.y = Math.max(floorY, p.mesh.position.y + p.vy * dtSec);
      const remain = 1 - p.age / p.life;
      const ageFade = remain * (0.45 + 0.55 * remain);
      const dx = p.mesh.position.x - eyeX;
      const dy = p.mesh.position.y - eyeY;
      const dz = p.mesh.position.z - eyeZ;
      const distSq = dx * dx + dy * dy + dz * dz;
      const nearFade = distSq < 2.25 ? clamp((Math.sqrt(distSq) - 0.55) / 0.95, 0.14, 1) : 1;
      const s = p.baseScale * ageFade * nearFade;
      p.mesh.scaling.set(s, s, s * p.elongate);
    }
  }

  private updateTracers(dtSec: number): void {
    for (let i = 0; i < this.tracers.length; i += 1) {
      const tr = this.tracers[i];
      if (!tr || !tr.active) {
        continue;
      }
      tr.age += dtSec;
      if (tr.age >= tr.life) {
        tr.active = false;
        tr.mesh.setEnabled(false);
        continue;
      }
      const fade = 1 - tr.age / tr.life;
      const w = Math.max(0.15, tr.baseThickness * fade);
      tr.mesh.scaling.x = w;
      tr.mesh.scaling.y = w;
    }
  }

  private updateShockwaves(dtSec: number): void {
    for (let i = 0; i < this.shockwaves.length; i += 1) {
      const sw = this.shockwaves[i];
      if (!sw || !sw.active) {
        continue;
      }
      sw.age += dtSec;
      if (sw.age >= sw.life) {
        sw.active = false;
        sw.mesh.setEnabled(false);
        continue;
      }
      const t = sw.age / sw.life;
      const s = lerp(sw.startScale, sw.endScale, 1 - (1 - t) * (1 - t));
      const yScale = sw.flatOnFloor ? Math.max(0.16, (1 - t) * 0.65) : s * (1 - t * 0.6);
      sw.mesh.scaling.set(s, yScale, s);
    }
  }

  private updateSpecialRigs(dtSec: number, clock: number): void {
    // 1. Plasma Overload expanding electric-blue sphere
    if (this.plasmaSphere.active) {
      this.plasmaSphere.age += dtSec;
      if (this.plasmaSphere.age >= this.plasmaSphere.life) {
        this.plasmaSphere.active = false;
        this.plasmaSphere.mesh.setEnabled(false);
      } else {
        const t = this.plasmaSphere.age / this.plasmaSphere.life;
        const r = lerp(0.5, this.plasmaSphere.maxRadius, 1 - (1 - t) * (1 - t));
        this.plasmaSphere.mesh.scaling.set(r, r, r);
        this.plasmaSphere.mesh.rotation.y = clock * 14;
      }
    }

    // 2. Ground Fissure advancing molten crack plates
    if (this.groundFissure.active) {
      this.groundFissure.age += dtSec;
      if (this.groundFissure.age >= this.groundFissure.life) {
        this.groundFissure.active = false;
        this.groundFissure.root.setEnabled(false);
      } else {
        const t = this.groundFissure.age / this.groundFissure.life;
        for (let i = 0; i < this.groundFissure.plates.length; i += 1) {
          const plate = this.groundFissure.plates[i];
          if (!plate) {
            continue;
          }
          const revealAt = i * 0.12;
          const visible = t >= revealAt;
          if (plate.isEnabled() !== visible) {
            plate.setEnabled(visible);
          }
          if (visible) {
            const fade = clamp(1 - (t - revealAt) / (1 - revealAt + 0.01), 0.1, 1);
            plate.scaling.set(1 + (1 - fade) * 0.4, fade, 1);
          }
        }
      }
    }

    // 3. Holy Swarm arcing emerald-gold homing daggers
    if (this.holySwarm.active) {
      this.holySwarm.age += dtSec;
      if (this.holySwarm.age >= this.holySwarm.life) {
        this.holySwarm.active = false;
        for (let i = 0; i < this.holySwarm.streaks.length; i += 1) {
          this.holySwarm.streaks[i]?.setEnabled(false);
        }
      } else {
        const t = this.holySwarm.age / this.holySwarm.life;
        for (let i = 0; i < this.holySwarm.streaks.length; i += 1) {
          const streak = this.holySwarm.streaks[i];
          if (!streak) {
            continue;
          }
          const sx = this.holySwarm.startX[i] ?? 0;
          const sy = this.holySwarm.startY[i] ?? 1;
          const sz = this.holySwarm.startZ[i] ?? 0;
          const arcLift = Math.sin(t * Math.PI) * (1.2 + (i % 2) * 0.6);
          const x = lerp(sx, this.holySwarm.targetX, t);
          const y = lerp(sy, this.holySwarm.targetY, t) + arcLift;
          const z = lerp(sz, this.holySwarm.targetZ, t);
          streak.position.set(x, y, z);
          streak.rotation.set(Math.PI * 0.5, clock * 8 + i, t * 4);
        }
      }
    }

    // 4. Heaven Splitter slim sky-to-ground cyan bolt + crackling arcs + ground shock ring
    if (this.heavenSplitter.active) {
      this.heavenSplitter.age += dtSec;
      if (this.heavenSplitter.age >= this.heavenSplitter.life) {
        this.heavenSplitter.active = false;
        this.heavenSplitter.root.setEnabled(false);
        this.heavenSplitter.bolt.setEnabled(false);
        this.heavenSplitter.aura.setEnabled(false);
        for (let i = 0; i < this.heavenSplitter.arcs.length; i += 1) {
          this.heavenSplitter.arcs[i]?.setEnabled(false);
        }
        this.heavenSplitter.halo.setEnabled(false);
      } else {
        const t = this.heavenSplitter.age / this.heavenSplitter.life;
        const coreW = Math.max(0.14, (1 - t) * (1 - t * 0.35));
        const auraW = Math.max(0.18, (1 - t) * 1.0);
        this.heavenSplitter.bolt.scaling.set(coreW, 1, coreW);
        this.heavenSplitter.aura.scaling.set(auraW, 1, auraW);
        this.heavenSplitter.root.rotation.y = clock * 26;
        for (let i = 0; i < this.heavenSplitter.arcs.length; i += 1) {
          const arc = this.heavenSplitter.arcs[i];
          if (arc) {
            arc.scaling.set(coreW, 1, coreW);
            arc.rotation.y = clock * 32 + i * 1.6;
          }
        }
        const haloS = lerp(0.45, 2.75, 1 - (1 - t) * (1 - t));
        this.heavenSplitter.halo.scaling.set(haloS, Math.max(0.16, (1 - t) * 0.45), haloS);
      }
    }
  }

  private updateEmbeddedShieldSparks(snapshot: SimSnapshot, dtSec: number): void {
    const thrown = snapshot.thrownShield;
    if (!thrown.active || thrown.embeddedEnemyId === null) {
      this.embedSparkAccum = 0;
      return;
    }

    this.embedSparkAccum += dtSec;
    if (this.embedSparkAccum < 0.055) {
      return;
    }
    this.embedSparkAccum = 0;

    let host: EnemyState | null = null;
    for (let i = 0; i < snapshot.enemies.length; i += 1) {
      const candidate = snapshot.enemies[i];
      if (
        candidate &&
        candidate.id === thrown.embeddedEnemyId &&
        candidate.aiState !== "dead" &&
        candidate.hp > 0
      ) {
        host = candidate;
        break;
      }
    }

    if (host !== null) {
      const fwd = host.radius + 0.14;
      this.tmpPosScratch.x = host.x + Math.sin(host.yaw) * fwd;
      this.tmpPosScratch.y = host.y + host.height * 0.56;
      this.tmpPosScratch.z = host.z + Math.cos(host.yaw) * fwd;
    } else {
      this.tmpPosScratch.x = thrown.x;
      this.tmpPosScratch.y = thrown.y;
      this.tmpPosScratch.z = thrown.z;
    }

    this.spawnParticleBurst(this.tmpPosScratch, 3, "spark", 5.8, 0.24, 1.8);
  }

  private updateChargeSpeedlines(snapshot: SimSnapshot, clock: number): void {
    const active = snapshot.mode === "playing" && snapshot.player.shieldCharge.active;
    if (this.chargeSpeedlinesRoot.isEnabled() !== active) {
      this.chargeSpeedlinesRoot.setEnabled(active);
    }
    if (!active) {
      return;
    }
    const p = snapshot.player;
    this.chargeSpeedlinesRoot.position.set(p.x, p.y, p.z);
    this.chargeSpeedlinesRoot.rotation.y = p.yaw;
    for (let i = 0; i < this.chargeLines.length; i += 1) {
      const line = this.chargeLines[i];
      if (!line) {
        continue;
      }
      const zCycle = 1.4 + ((clock * 16 + i * 0.45) % 2.6);
      line.position.z = zCycle;
    }
  }

  private updateAtmosphere(
    clock: number,
    isAtlan: boolean,
    centerX: number,
    centerZ: number,
  ): void {
    const heightSpan = isAtlan ? 24 : 15;
    const baseFloor = getBaseFloorY(centerZ);
    for (let i = 0; i < this.atmosphereStreaks.length; i += 1) {
      const s = this.atmosphereStreaks[i];
      if (!s) {
        continue;
      }
      if (s.isRain) {
        const y = baseFloor + heightSpan - ((clock * s.speed + s.heightOffset) % heightSpan);
        const angle = s.angleOffset + clock * 0.05;
        s.mesh.position.set(
          centerX + Math.cos(angle) * s.radius,
          y,
          centerZ + Math.sin(angle) * s.radius,
        );
      } else {
        const y = baseFloor + 0.4 + ((clock * s.speed + s.heightOffset) % 10.5);
        const angle = s.angleOffset + clock * 0.18 + Math.sin(clock * 0.9 + i) * 0.08;
        s.mesh.position.set(
          centerX + Math.cos(angle) * s.radius,
          y,
          centerZ + Math.sin(angle) * s.radius,
        );
        s.mesh.rotation.y = clock * 2.2 + i;
      }
    }

    for (let i = 0; i < this.mistCards.length; i += 1) {
      const card = this.mistCards[i];
      if (!card) {
        continue;
      }
      const a = card.baseAngle + clock * card.speed;
      const x = centerX + Math.cos(a) * card.radius;
      const z = centerZ + Math.sin(a) * card.radius;
      const localFloor = getBaseFloorY(z);
      card.mesh.position.set(x, localFloor + card.baseY + Math.sin(clock * 0.55 + i) * 0.18, z);
      card.mesh.rotation.y = Math.atan2(centerX - x, centerZ - z);
    }
  }

  private updateWorldWaypoint(snapshot: SimSnapshot, clock: number): void {
    const wp = snapshot.activeWaypoint;
    const show = wp !== null && snapshot.mode === "playing";
    if (this.waypointRoot.isEnabled() !== show) {
      this.waypointRoot.setEnabled(show);
    }
    if (!wp || !show) {
      return;
    }

    const hoverY = wp.y + 0.55 + Math.sin(clock * 3.4) * 0.16;
    this.waypointRoot.position.set(wp.x, hoverY, wp.z);

    // Fade/shrink slightly when near reticle center so aiming is never obstructed
    const p = snapshot.player;
    const dx = wp.x - p.x;
    const dy = hoverY - (p.y + (snapshot.simMode === "atlan" ? 4.8 : 1.75));
    const dz = wp.z - p.z;
    const dist = Math.hypot(dx, dy, dz) || 1;
    const cosPitch = Math.cos(p.pitch);
    const lookX = Math.sin(p.yaw) * cosPitch;
    const lookY = -Math.sin(p.pitch);
    const lookZ = Math.cos(p.yaw) * cosPitch;
    const dot = (dx * lookX + dy * lookY + dz * lookZ) / dist;
    const reticleShrink = dot > 0.96 ? 0.58 : 1.0;

    const scale = (wp.kind === "titan" ? 1.85 : wp.kind === "boss" ? 1.35 : 1.0) * reticleShrink;
    this.waypointRoot.scaling.set(scale, scale, scale);
    this.waypointOuter.rotation.y = clock * 1.9;
    this.waypointInner.rotation.y = -clock * 2.8;
  }
}
