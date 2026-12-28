import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import type { AbstractMesh } from "@babylonjs/core/Meshes/abstractMesh";
import { CreateBox } from "@babylonjs/core/Meshes/Builders/boxBuilder";
import { CreateCylinder } from "@babylonjs/core/Meshes/Builders/cylinderBuilder";
import { CreateDisc } from "@babylonjs/core/Meshes/Builders/discBuilder";
import { CreateSphere } from "@babylonjs/core/Meshes/Builders/sphereBuilder";
import { CreateTorus } from "@babylonjs/core/Meshes/Builders/torusBuilder";
import { InstancedMesh } from "@babylonjs/core/Meshes/instancedMesh";
import type { Mesh } from "@babylonjs/core/Meshes/mesh";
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

interface EnemyGlbAttachment {
  readonly modelId: HellbreakerModelId;
  readonly instance: ModelInstance;
  readonly metalShieldMeshes: readonly AbstractMesh[];
  readonly energyShieldMeshes: readonly AbstractMesh[];
  readonly acidSacMeshes: readonly AbstractMesh[];
  readonly baseOffsetX: number;
  readonly baseOffsetZ: number;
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
  readonly shadow: Mesh;
  // Orthogonal status & telegraph overlays (all unlit disableLighting = true except hitRim)
  readonly telegraphOrb: Mesh;
  readonly telegraphRing: Mesh;
  readonly superheatCage: Mesh;
  readonly energyShieldDome: Mesh;
  readonly moraleShieldDome: Mesh;
  readonly moraleShieldRing: Mesh;
  readonly dazeHalo: Mesh;
  readonly burnAura: Mesh;
  readonly shockRing: Mesh;
  readonly hitRimShell: Mesh;
  readonly fallbacks: Map<EnemyKind, EnemyFallbackBody>;
  readonly fallbackList: EnemyFallbackBody[];
  readonly glbByModelId: Map<HellbreakerModelId, EnemyGlbAttachment>;
  readonly glbList: EnemyGlbAttachment[];
  activeKind: EnemyKind | null;
  lastTelegraph: "none" | "green" | "red";
  lastSuperheatTier: 0 | 1 | 2;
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

interface HazardRig {
  readonly root: TransformNode;
  readonly outerDisc: Mesh;
  readonly innerDisc: Mesh;
  readonly rimTorus: Mesh;
  inUse: boolean;
  lastKind: "acid-pool" | "fissure-burn" | null;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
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
  private readonly matHitRim: StandardMaterial;

  // Unlit orthogonal emissive materials (disableLighting = true)
  private readonly matContactShadow: StandardMaterial;
  private readonly matParryCore: StandardMaterial;
  private readonly matParryHalo: StandardMaterial;
  private readonly matReflectedCore: StandardMaterial;
  private readonly matRedCore: StandardMaterial;
  private readonly matRedHalo: StandardMaterial;
  private readonly matSuperheatWarm: StandardMaterial;
  private readonly matSuperheatHot: StandardMaterial;
  private readonly matEnergyCore: StandardMaterial;
  private readonly matEnergyDome: StandardMaterial;
  private readonly matEnergyTowerPane: StandardMaterial;
  private readonly matMoraleDome: StandardMaterial;
  private readonly matMoraleRing: StandardMaterial;
  private readonly matDazeViolet: StandardMaterial;
  private readonly matAcidCore: StandardMaterial;
  private readonly matAcidPool: StandardMaterial;
  private readonly matFissureOuter: StandardMaterial;
  private readonly matFissureCore: StandardMaterial;
  private readonly matKnightVisor: StandardMaterial;
  private readonly matMancubusFurnace: StandardMaterial;
  private readonly matBurnFire: StandardMaterial;
  private readonly matChainIron: StandardMaterial;
  private readonly matBfcHalo: StandardMaterial;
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

  private lastLoadedModelCount = 0;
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
    this.matHitRim = this.registerMaterial(
      createLitMaterial("hb-mat-hit-rim", scene, "#3A322C", {
        specularHex: "#FFB070",
        specularPower: 42,
        emissiveHex: "#B85224",
        alpha: 0.42,
      }),
    );

    // Unlit orthogonal status, telegraph, projectile & hazard materials
    this.matContactShadow = this.registerMaterial(
      createUnlitMaterial("hb-mat-contact-shadow", scene, "#090808", 0.62),
    );
    this.matParryCore = this.registerMaterial(
      createUnlitMaterial("hb-mat-parry-core", scene, PALETTE.parryGreenCore, 1),
    );
    this.matParryHalo = this.registerMaterial(
      createUnlitMaterial("hb-mat-parry-halo", scene, PALETTE.parryGreenHalo, 0.56, false),
    );
    this.matReflectedCore = this.registerMaterial(
      createUnlitMaterial("hb-mat-reflected-core", scene, "#D4FFE2", 1),
    );
    this.matRedCore = this.registerMaterial(
      createUnlitMaterial("hb-mat-red-core", scene, PALETTE.redFireCore, 1),
    );
    this.matRedHalo = this.registerMaterial(
      createUnlitMaterial("hb-mat-red-halo", scene, PALETTE.redFireHalo, 0.6, false),
    );
    this.matSuperheatWarm = this.registerMaterial(
      createUnlitMaterial("hb-mat-superheat-warm", scene, "#FFB84D", 0.24, true),
    );
    this.matSuperheatHot = this.registerMaterial(
      createUnlitMaterial("hb-mat-superheat-hot", scene, PALETTE.superheatWhite, 0.34, true),
    );
    this.matEnergyCore = this.registerMaterial(
      createUnlitMaterial("hb-mat-energy-core", scene, PALETTE.plasmaCore, 1),
    );
    this.matEnergyDome = this.registerMaterial(
      createUnlitMaterial("hb-mat-energy-dome", scene, PALETTE.plasmaBlue, 0.42, false),
    );
    this.matEnergyTowerPane = this.registerMaterial(
      createUnlitMaterial("hb-mat-energy-tower-pane", scene, PALETTE.plasmaBlue, 0.72, false),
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
    this.matAcidPool = this.registerMaterial(
      createUnlitMaterial("hb-mat-acid-pool", scene, PALETTE.acidChartreuse, 0.78, false),
    );
    this.matFissureOuter = this.registerMaterial(
      createUnlitMaterial("hb-mat-fissure-outer", scene, PALETTE.hellRiftGlow, 0.74, false),
    );
    this.matFissureCore = this.registerMaterial(
      createUnlitMaterial("hb-mat-fissure-core", scene, PALETTE.hellRiftCore, 0.94, false),
    );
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
    this.matBfcHalo = this.registerMaterial(
      createUnlitMaterial("hb-mat-proj-bfc-halo", scene, PALETTE.plasmaBlue, 0.62, false),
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

  public onModelsLoaded(): void {
    if (this.disposed) {
      return;
    }
    const loadedNow = this.catalog.getLoadedCount();
    if (loadedNow === 0) {
      return;
    }
    this.lastLoadedModelCount = loadedNow;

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

    // 2. Refresh active enemy rigs so any newly loaded .glb attaches immediately
    for (let i = 0; i < this.enemyPool.length; i += 1) {
      const rig = this.enemyPool[i];
      if (!rig || !rig.inUse || rig.activeKind === null) {
        continue;
      }
      this.ensureGlbForEnemyRig(rig, rig.activeKind);
    }
  }

  public getThrownShieldWorldPos(): Vec3 {
    return this.thrownWorldPos;
  }

  public sync(snapshot: SimSnapshot, dtSec: number): void {
    if (this.disposed) {
      return;
    }

    const loadedCount = this.catalog.getLoadedCount();
    if (loadedCount > this.lastLoadedModelCount) {
      this.onModelsLoaded();
    }

    const safeDt = Number.isFinite(dtSec) && dtSec > 0 ? Math.min(dtSec, 0.1) : 0;
    const clock = snapshot.visualClockSec;
    const isTitle = snapshot.mode === "title";

    this.syncEnemies(isTitle ? EMPTY_ENEMIES : snapshot.enemies, clock);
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

    for (let i = 0; i < this.modelInstances.length; i += 1) {
      this.modelInstances[i]?.dispose();
    }
    this.modelInstances.length = 0;

    for (let i = this.disposables.length - 1; i >= 0; i -= 1) {
      this.disposables[i]?.dispose();
    }
    this.disposables.length = 0;

    for (let i = 0; i < this.materials.length; i += 1) {
      this.materials[i]?.dispose();
    }
    this.materials.length = 0;

    this.enemyPool.length = 0;
    this.projectilePool.length = 0;
    this.pickupPool.length = 0;
    this.hazardPool.length = 0;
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
    for (let i = 0; i < MAX_ENEMY_POOL; i += 1) {
      const root = this.trackNode(new TransformNode(`hb-enemy-${String(i)}`, this.scene));
      root.setEnabled(false);

      const bodyPivot = this.trackNode(new TransformNode(`hb-enemy-body-${String(i)}`, this.scene));
      bodyPivot.parent = root;

      // Grounded dark contact shadow disc (zero floating entities)
      const shadow = this.trackMesh(
        CreateDisc(`hb-enemy-shadow-${String(i)}`, { radius: 1.0, tessellation: 16 }, this.scene),
      );
      shadow.parent = root;
      shadow.position.y = 0.025;
      shadow.rotation.x = Math.PI * 0.5;
      shadow.material = this.matContactShadow;

      // 1. Telegraph orb + pulsing ring (Green Hell Surge vs Molten Red)
      const telegraphOrb = this.trackMesh(
        CreateSphere(`hb-enemy-tele-orb-${String(i)}`, { diameter: 0.52, segments: 8 }, this.scene),
      );
      telegraphOrb.parent = root;
      telegraphOrb.material = this.matParryCore;
      telegraphOrb.setEnabled(false);

      const telegraphRing = this.trackMesh(
        CreateTorus(
          `hb-enemy-tele-ring-${String(i)}`,
          { diameter: 1.65, thickness: 0.09, tessellation: 18 },
          this.scene,
        ),
      );
      telegraphRing.parent = root;
      telegraphRing.material = this.matParryHalo;
      telegraphRing.setEnabled(false);

      // 2. White-Hot / Amber Superheated Metal Glow Cage
      const superheatCage = this.trackMesh(
        CreateCylinder(
          `hb-enemy-superheat-${String(i)}`,
          { height: 1.0, diameterTop: 1.4, diameterBottom: 1.2, tessellation: 8 },
          this.scene,
        ),
      );
      superheatCage.parent = root;
      superheatCage.material = this.matSuperheatHot;
      superheatCage.setEnabled(false);

      // 3. Electric Blue Energy Shield Dome
      const energyShieldDome = this.trackMesh(
        CreateSphere(
          `hb-enemy-energy-shield-${String(i)}`,
          { diameter: 2.0, segments: 12 },
          this.scene,
        ),
      );
      energyShieldDome.parent = root;
      energyShieldDome.material = this.matEnergyDome;
      energyShieldDome.setEnabled(false);

      // 4. Golden Morale Shield Dome + Equatorial Halo Ring (Leader Demon)
      const moraleShieldDome = this.trackMesh(
        CreateSphere(
          `hb-enemy-morale-dome-${String(i)}`,
          { diameter: 2.35, segments: 12 },
          this.scene,
        ),
      );
      moraleShieldDome.parent = root;
      moraleShieldDome.material = this.matMoraleDome;
      moraleShieldDome.setEnabled(false);

      const moraleShieldRing = this.trackMesh(
        CreateTorus(
          `hb-enemy-morale-ring-${String(i)}`,
          { diameter: 2.5, thickness: 0.08, tessellation: 20 },
          this.scene,
        ),
      );
      moraleShieldRing.parent = root;
      moraleShieldRing.material = this.matMoraleRing;
      moraleShieldRing.setEnabled(false);

      // 5. Violet / Purple Dazed Halo (Glory Strike Ready)
      const dazeHalo = this.trackMesh(
        CreateTorus(
          `hb-enemy-daze-${String(i)}`,
          { diameter: 1.25, thickness: 0.1, tessellation: 18 },
          this.scene,
        ),
      );
      dazeHalo.parent = root;
      dazeHalo.material = this.matDazeViolet;
      dazeHalo.setEnabled(false);

      // 6. Burning Flame Aura & Shocked Electric Ring
      const burnAura = this.trackMesh(
        CreateCylinder(
          `hb-enemy-burn-${String(i)}`,
          { height: 1.1, diameterTop: 0.2, diameterBottom: 0.95, tessellation: 7 },
          this.scene,
        ),
      );
      burnAura.parent = root;
      burnAura.material = this.matBurnFire;
      burnAura.setEnabled(false);

      const shockRing = this.trackMesh(
        CreateTorus(
          `hb-enemy-shock-${String(i)}`,
          { diameter: 1.5, thickness: 0.06, tessellation: 16 },
          this.scene,
        ),
      );
      shockRing.parent = root;
      shockRing.material = this.matEnergyCore;
      shockRing.setEnabled(false);

      // 7. Lit Warm-Emissive Hit Flash Rim Shell (preserves armor shading on .glb & fallbacks)
      const hitRimShell = this.trackMesh(
        CreateCylinder(
          `hb-enemy-hit-rim-${String(i)}`,
          { height: 1.15, diameterTop: 1.35, diameterBottom: 1.15, tessellation: 8 },
          this.scene,
        ),
      );
      hitRimShell.parent = root;
      hitRimShell.material = this.matHitRim;
      hitRimShell.setEnabled(false);

      // Build lightweight procedural fallbacks for each archetype (created lazily on first use?
      // No — zero per-frame allocations! Pre-create lightweight fallback roots for all 8 kinds?
      // Wait: 24 * 8 would create many meshes; instead, create fallbacks per-slot ONLY for the kinds
      // that slot can serve, OR use 1 shared multi-archetype procedural silhouette per slot?
      // Even better: pre-allocate a tailored archetype-bucketed pool totaling 24 slots!)
      this.enemyPool.push({
        index: i,
        root,
        bodyPivot,
        shadow,
        telegraphOrb,
        telegraphRing,
        superheatCage,
        energyShieldDome,
        moraleShieldDome,
        moraleShieldRing,
        dazeHalo,
        burnAura,
        shockRing,
        hitRimShell,
        fallbacks: new Map<EnemyKind, EnemyFallbackBody>(),
        fallbackList: [],
        glbByModelId: new Map<HellbreakerModelId, EnemyGlbAttachment>(),
        glbList: [],
        activeKind: null,
        lastTelegraph: "none",
        lastSuperheatTier: 0,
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

    const attachment: EnemyGlbAttachment = {
      modelId: spec.modelId,
      instance: inst,
      metalShieldMeshes,
      energyShieldMeshes,
      acidSacMeshes,
      baseOffsetX,
      baseOffsetZ,
    };

    rig.glbByModelId.set(spec.modelId, attachment);
    rig.glbList.push(attachment);
    this.modelInstances.push(inst);
    return attachment;
  }

  private acquireEnemyRig(kind: EnemyKind): EnemyRig | null {
    // 1. Prefer an unused rig that already owns the exact fallback kind
    for (let i = 0; i < this.enemyPool.length; i += 1) {
      const rig = this.enemyPool[i];
      if (rig && !rig.inUse && rig.fallbacks.has(kind)) {
        return rig;
      }
    }
    // 2. Fallback to any unused rig (creating fallback body only if missing — never happens in normal waves)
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

  private syncEnemies(enemies: readonly EnemyState[], clock: number): void {
    for (let i = 0; i < this.enemyPool.length; i += 1) {
      const rig = this.enemyPool[i];
      if (rig) {
        rig.inUse = false;
      }
    }

    for (let i = 0; i < enemies.length; i += 1) {
      const e = enemies[i];
      if (!e || e.aiState === "dead" || e.hp <= 0) {
        continue;
      }
      const rig = this.acquireEnemyRig(e.kind);
      if (!rig) {
        continue;
      }
      rig.inUse = true;
      rig.activeKind = e.kind;
      this.syncSingleEnemyRig(rig, e, clock);
    }

    for (let i = 0; i < this.enemyPool.length; i += 1) {
      const rig = this.enemyPool[i];
      if (rig && !rig.inUse && rig.root.isEnabled()) {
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

    // Grounded contact shadow disc
    rig.shadow.scaling.set(r * 1.18, r * 1.18, 1);

    // Subtle walk bob, stagger tilt & attack lunge on bodyPivot
    const walkBob =
      e.aiState === "advance"
        ? Math.abs(Math.sin(e.walkPhase)) * (e.kind === "hell-titan" ? 0.25 : 0.08)
        : 0;
    const isEmbedded = e.aiState === "embedded";
    const isDazed = e.dazeTimer > 0 || e.aiState === "dazed";
    const isStaggered = e.aiState === "staggered" || isEmbedded || isDazed;
    const lungeZ = e.aiState === "attack" ? r * 0.22 : 0;
    const wobble = isEmbedded
      ? Math.sin(clock * 28) * 0.09
      : isStaggered
        ? Math.sin(clock * 12) * 0.06
        : 0;

    rig.bodyPivot.position.set(0, walkBob, lungeZ);
    rig.bodyPivot.rotation.set(isStaggered ? -0.1 : 0, 0, wobble);

    // Toggle .glb attachment vs procedural fallback
    const glb = this.ensureGlbForEnemyRig(rig, e.kind);
    const usingGlb = glb !== null;

    for (let i = 0; i < rig.glbList.length; i += 1) {
      const att = rig.glbList[i];
      if (!att) {
        continue;
      }
      const shouldEnable = usingGlb && att.modelId === spec.modelId;
      if (att.instance.root.isEnabled() !== shouldEnable) {
        att.instance.root.setEnabled(shouldEnable);
      }
      if (shouldEnable) {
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
        // Vagary pulsing Acid Sac weakpoint across all primitives
        if (att.acidSacMeshes.length > 0) {
          const sacPulse = 1 + Math.sin(clock * 6.5) * 0.06;
          for (let mIdx = 0; mIdx < att.acidSacMeshes.length; mIdx += 1) {
            const mesh = att.acidSacMeshes[mIdx];
            if (mesh) {
              mesh.scaling.set(sacPulse, sacPulse, sacPulse);
            }
          }
        }
      }
    }

    const hitFlash = e.hitFlashTimer > 0;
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
        // Simple limb swing
        const swing =
          e.aiState === "windup-green" || e.aiState === "windup-red"
            ? -0.95
            : e.aiState === "attack"
              ? 0.85
              : Math.sin(e.walkPhase) * 0.35;
        if (fb.leftArm) {
          fb.leftArm.rotation.x = swing;
        }
        if (fb.rightArm) {
          fb.rightArm.rotation.x =
            e.kind === "mancubus" || e.kind === "vagary-champion"
              ? Math.PI * 0.48 + swing * 0.15
              : -swing * 0.7;
        }
      }
    }

    // Lit warm-emissive hit-flash rim shell (visible on hit for .glb and fallback alike)
    if (rig.hitRimShell.isEnabled() !== hitFlash) {
      rig.hitRimShell.setEnabled(hitFlash);
    }
    if (hitFlash) {
      rig.hitRimShell.position.set(0, h * 0.56, 0);
      rig.hitRimShell.scaling.set(r * 1.08, h * 0.48, r * 1.08);
    }

    // --- 6 Orthogonal Status & Telegraph Overlays (V4) ---
    // 1. Green Hell Surge vs Molten Red Windup Telegraph
    const teleMode: "none" | "green" | "red" =
      e.aiState === "windup-green" ? "green" : e.aiState === "windup-red" ? "red" : "none";
    const showTele = teleMode !== "none";
    if (rig.telegraphOrb.isEnabled() !== showTele) {
      rig.telegraphOrb.setEnabled(showTele);
      rig.telegraphRing.setEnabled(showTele);
    }
    if (showTele) {
      if (teleMode !== rig.lastTelegraph) {
        rig.lastTelegraph = teleMode;
        rig.telegraphOrb.material = teleMode === "green" ? this.matParryCore : this.matRedCore;
        rig.telegraphRing.material = teleMode === "green" ? this.matParryHalo : this.matRedHalo;
      }
      const pulse = 1 + Math.sin(clock * 22) * 0.2;
      const orbY = h * 0.64;
      const orbZ = r + 0.34;
      const orbScale = Math.max(1, r * 0.9) * pulse;
      rig.telegraphOrb.position.set(0, orbY, orbZ);
      rig.telegraphOrb.scaling.set(orbScale, orbScale, orbScale);
      rig.telegraphRing.position.set(0, orbY, orbZ);
      rig.telegraphRing.scaling.set(orbScale * 0.85, orbScale * 0.85, orbScale * 0.85);
      rig.telegraphRing.rotation.set(Math.PI * 0.5, 0, clock * 5.2);
    }

    // 2. White-Hot Superheated Metal Glow Overlay (progressive warm ramp -> white-hot at superheated)
    const superheatTier: 0 | 1 | 2 = e.superheated
      ? 2
      : e.metalArmor > 0 && e.armorHeat >= 0.25
        ? 1
        : 0;
    const showSuperheat = superheatTier > 0;
    if (rig.superheatCage.isEnabled() !== showSuperheat) {
      rig.superheatCage.setEnabled(showSuperheat);
    }
    if (showSuperheat) {
      if (superheatTier !== rig.lastSuperheatTier) {
        rig.lastSuperheatTier = superheatTier;
        rig.superheatCage.material =
          superheatTier === 2 ? this.matSuperheatHot : this.matSuperheatWarm;
      }
      const heatPulse =
        superheatTier === 2
          ? 1.06 + Math.sin(clock * 20) * 0.08
          : 0.9 + clamp(e.armorHeat, 0, 1) * 0.14;
      rig.superheatCage.position.set(0, h * 0.56, 0);
      rig.superheatCage.scaling.set(
        r * 1.12 * heatPulse,
        h * 0.44 * heatPulse,
        r * 1.12 * heatPulse,
      );
      rig.superheatCage.rotation.y = clock * (superheatTier === 2 ? 3.5 : 1.2);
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
      const dazeScale = (isDazed ? 1.15 : 0.85) * Math.max(0.85, r * 0.95);
      rig.dazeHalo.position.set(0, h + 0.34 + Math.sin(clock * 8) * 0.06, 0);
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

  private buildProjectilePool(): void {
    for (let i = 0; i < MAX_PROJECTILE_POOL; i += 1) {
      const root = this.trackNode(new TransformNode(`hb-proj-${String(i)}`, this.scene));
      root.setEnabled(false);

      const core = this.trackMesh(
        CreateSphere(`hb-proj-core-${String(i)}`, { diameter: 0.46, segments: 8 }, this.scene),
      );
      core.parent = root;
      core.material = this.matRedCore;

      const halo = this.trackMesh(
        CreateSphere(`hb-proj-halo-${String(i)}`, { diameter: 0.76, segments: 8 }, this.scene),
      );
      halo.parent = root;
      halo.material = this.matRedHalo;

      const runeRing = this.trackMesh(
        CreateTorus(
          `hb-proj-ring-${String(i)}`,
          { diameter: 0.96, thickness: 0.08, tessellation: 14 },
          this.scene,
        ),
      );
      runeRing.parent = root;
      runeRing.material = this.matParryCore;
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
        rig.halo.material = this.matParryHalo;
        rig.runeRing.material = this.matParryCore;
        rig.runeRing.setEnabled(true);
        break;
      case "reflected-surge":
        rig.core.material = this.matReflectedCore;
        rig.halo.material = this.matParryHalo;
        rig.runeRing.material = this.matParryCore;
        rig.runeRing.setEnabled(true);
        break;
      case "red-fire":
        rig.core.material = this.matRedCore;
        rig.halo.material = this.matRedHalo;
        break;
      case "plasma-enemy":
        rig.core.material = this.matEnergyCore;
        rig.halo.material = this.matEnergyDome;
        break;
      case "acid-glob":
        rig.core.material = this.matAcidCore;
        rig.halo.material = this.matAcidPool;
        break;
      case "chainshot-ball":
        rig.core.material = charged ? this.matRedCore : this.matChainIron;
        rig.halo.material = this.matRedHalo;
        rig.runeRing.material = charged ? this.matSuperheatHot : this.matRedHalo;
        rig.runeRing.setEnabled(true);
        break;
      case "bfc-bolt":
        rig.core.material = this.matParryCore;
        rig.halo.material = this.matBfcHalo;
        rig.runeRing.material = this.matParryCore;
        rig.runeRing.setEnabled(true);
        rig.boltBody.material = this.matParryCore;
        rig.boltBody.setEnabled(true);
        break;
      case "holy-dagger":
        rig.core.setEnabled(false);
        rig.halo.material = this.matParryHalo;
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
    for (let i = 0; i < MAX_HAZARD_POOL; i += 1) {
      const root = this.trackNode(new TransformNode(`hb-hazard-${String(i)}`, this.scene));
      root.setEnabled(false);

      const outerDisc = this.trackMesh(
        CreateDisc(`hb-hazard-outer-${String(i)}`, { radius: 1.0, tessellation: 20 }, this.scene),
      );
      outerDisc.parent = root;
      outerDisc.position.y = 0.032;
      outerDisc.rotation.x = Math.PI * 0.5;
      outerDisc.material = this.matAcidPool;

      const innerDisc = this.trackMesh(
        CreateDisc(`hb-hazard-inner-${String(i)}`, { radius: 0.62, tessellation: 16 }, this.scene),
      );
      innerDisc.parent = root;
      innerDisc.position.y = 0.04;
      innerDisc.rotation.x = Math.PI * 0.5;
      innerDisc.material = this.matAcidCore;

      const rimTorus = this.trackMesh(
        CreateTorus(
          `hb-hazard-rim-${String(i)}`,
          { diameter: 1.92, thickness: 0.06, tessellation: 20 },
          this.scene,
        ),
      );
      rimTorus.parent = root;
      rimTorus.position.y = 0.045;
      rimTorus.material = this.matAcidCore;

      this.hazardPool.push({
        root,
        outerDisc,
        innerDisc,
        rimTorus,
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

      if (rig.lastKind !== hz.kind) {
        rig.lastKind = hz.kind;
        if (hz.kind === "acid-pool") {
          rig.outerDisc.material = this.matAcidPool;
          rig.innerDisc.material = this.matAcidCore;
          rig.rimTorus.material = this.matAcidCore;
        } else {
          rig.outerDisc.material = this.matFissureOuter;
          rig.innerDisc.material = this.matFissureCore;
          rig.rimTorus.material = this.matFissureCore;
        }
      }

      const lifeFrac = hz.maxLife > 0.01 ? clamp(hz.life / hz.maxLife, 0, 1) : 1;
      const fadeScale = lifeFrac < 0.18 ? lifeFrac / 0.18 : 1;
      const bubblePulse = 1 + Math.sin(clock * 6.4 + hz.id * 1.7) * 0.06;
      const r = Math.max(0.5, hz.radius) * fadeScale;

      rig.root.position.set(hz.x, hz.y, hz.z);
      rig.root.scaling.set(r, 1, r);
      rig.innerDisc.scaling.set(bubblePulse, bubblePulse, 1);
      rig.rimTorus.rotation.y = clock * 0.8 + hz.id;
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
