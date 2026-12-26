import "@babylonjs/core/Meshes/instancedMesh";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { Quaternion, Vector3 } from "@babylonjs/core/Maths/math.vector";
import type { AbstractMesh } from "@babylonjs/core/Meshes/abstractMesh";
import { CreateBox } from "@babylonjs/core/Meshes/Builders/boxBuilder";
import { CreateCylinder } from "@babylonjs/core/Meshes/Builders/cylinderBuilder";
import { CreateGround } from "@babylonjs/core/Meshes/Builders/groundBuilder";
import { CreatePlane } from "@babylonjs/core/Meshes/Builders/planeBuilder";
import { CreateSphere } from "@babylonjs/core/Meshes/Builders/sphereBuilder";
import { CreateTorus } from "@babylonjs/core/Meshes/Builders/torusBuilder";
import type { InstancedMesh } from "@babylonjs/core/Meshes/instancedMesh";
import type { Mesh } from "@babylonjs/core/Meshes/mesh";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import type { Scene } from "@babylonjs/core/scene";
import type { ModelInstance } from "../../shared/modelAssets.ts";
import { MAX_ACTIVE_ZOMBIES, MAX_ZOMBIE_CORPSES } from "./constants.ts";
import { createGoreTexturePack, type GoreTexturePack } from "./goreTextures.ts";
import type { ToxicModelCatalog } from "./modelCatalog.ts";
import type { ToxicCommandoSimulation } from "./simulation.ts";
import type {
  BloodBurstVfxState,
  BloodKind,
  EnemyKind,
  EnemySimState,
  ProjectileSimState,
  ToxicModelId,
} from "./types.ts";

const MAX_POOLED_ZOMBIES = MAX_ACTIVE_ZOMBIES + MAX_ZOMBIE_CORPSES;
const CORPSE_SINK_SEC = 1.8;
const MAX_POOLED_PROJECTILES = 16;
const MAX_POOLED_TRACERS = 24;
const MAX_POOLED_EXPLOSIONS = 12;
const MAX_POOLED_BLOOD_BURSTS = 24;
const DROPLETS_PER_BLOOD_BURST = 5;
const MAX_POOLED_BLOOD_DECALS = 48;
const BLOOD_DECAL_FADE_SEC = 2.5;

const UP_AXIS = new Vector3(0, 1, 0);
const RIGHT_FALLBACK_AXIS = new Vector3(1, 0, 0);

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
  crimson: Color3.FromHexString("#6E060C"),
  toxic: Color3.FromHexString("#28A81E"),
  molten: Color3.FromHexString("#B8220A"),
};

type ProjectileKind = ProjectileSimState["kind"];

const PROJECTILE_KINDS: readonly ProjectileKind[] = ["grenade", "fireball", "acid-spit"];

const PROJECTILE_KIND_SCALES: Readonly<Record<ProjectileKind, number>> = {
  grenade: 0.85,
  fireball: 1.85,
  "acid-spit": 1.15,
};

const PROJECTILE_KIND_CAPACITIES: Readonly<Record<ProjectileKind, number>> = {
  grenade: 10,
  fireball: 10,
  "acid-spit": 12,
};

const MAVERICK_STEER_PIVOT_NAMES: readonly string[] = ["WheelFLPivot", "WheelFRPivot"];
const MAVERICK_SPIN_WHEEL_NAMES: readonly string[] = ["WheelFL", "WheelFR", "WheelRL", "WheelRR"];

export interface ToxicEntitiesRendererOptions {
  readonly deferBuild?: boolean;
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
  eyesEnabled: boolean;
  nukerSacEnabled: boolean;
  spitterSacEnabled: boolean;
  burnEnabled: boolean;
  settledEnemyId: number | null;
  settledX: number;
  settledY: number;
  settledZ: number;
}

interface ProjectileSlot {
  readonly mesh: InstancedMesh;
  active: boolean;
}

interface TracerSlot {
  readonly mesh: Mesh;
  readonly mat: StandardMaterial;
  active: boolean;
  lastColorHex: string;
}

interface ExplosionSlot {
  readonly root: TransformNode;
  readonly coreMesh: Mesh;
  readonly coreMat: StandardMaterial;
  readonly fireMesh: Mesh;
  readonly fireMat: StandardMaterial;
  readonly smokeMesh: Mesh;
  readonly smokeMat: StandardMaterial;
  active: boolean;
  coreVisible: boolean;
  lastColorHex: string;
}

interface BloodDropletSlot {
  readonly mesh: InstancedMesh;
  active: boolean;
}

interface BloodMistSlot {
  readonly mesh: Mesh;
  readonly mat: StandardMaterial;
  active: boolean;
  lastKind: BloodKind | null;
}

interface BloodDecalSlot {
  readonly mesh: InstancedMesh;
  readonly baseY: number;
  active: boolean;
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
  private turretMuzzleFlash!: Mesh;
  private ammoBoxBeaconMesh!: Mesh;
  private ammoBoxBeaconMat!: StandardMaterial;
  private readonly ammoBoxReadyColor = Color3.FromHexString("#5CFF3B");
  private readonly ammoBoxCooldownColor = Color3.FromHexString("#475569");
  private ammoBoxReadyCached: boolean | null = null;
  private headlightConesNode!: TransformNode;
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
  private readonly zombieModelCursors: Record<RegularZombieKind, number> = {
    roamer: 0,
    sprinter: 0,
    nuker: 0,
    spitter: 0,
  };
  private zombiesUsingModels = false;

  // Slob Abomination Boss Rig
  private bossRoot!: TransformNode;
  private bossBodyPivot!: TransformNode;
  private readonly bossFallbacks: AbstractMesh[] = [];
  private readonly bossFallbackMaterials: StandardMaterial[] = [];
  private readonly bossPustuleAuras: Mesh[] = [];
  private bossPustuleAuraMat!: StandardMaterial;
  private readonly bossPustuleBaseColor = Color3.FromHexString("#FF1E26");
  private readonly bossPustuleCritColor = Color3.FromHexString("#FFF0F0");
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
  private readonly projectilePools: Record<ProjectileKind, ProjectileSlot[]> = {
    grenade: [],
    fireball: [],
    "acid-spit": [],
  };
  private readonly projectileCursors: Record<ProjectileKind, number> = {
    grenade: 0,
    fireball: 0,
    "acid-spit": 0,
  };
  private projectileMats!: Readonly<Record<ProjectileKind, StandardMaterial>>;
  private readonly tracerSlots: TracerSlot[] = [];
  private readonly explosionSlots: ExplosionSlot[] = [];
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
  private readonly bloodMistSlots: BloodMistSlot[] = [];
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

  // Zero-allocation scratch math objects
  private readonly scratchDir = new Vector3();
  private readonly scratchRight = new Vector3();
  private readonly scratchUp = new Vector3();
  private readonly scratchVel = new Vector3();
  private readonly scratchQuat = new Quaternion();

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

    this.entitiesRoot = new TransformNode("toxic-entities-root", scene);
    this.ownedNodes.push(this.entitiesRoot);

    if (options.deferBuild) {
      return;
    }

    this.initializeBaseRigs();
    this.rebuildFromModels();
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
    const turretSteelMat = this.makeLitMat("maverick-turret-steel", "#262C33", {
      specular: 0.45,
      maxLights: 4,
    });
    const turretShieldMat = this.makeLitMat("maverick-turret-shield", "#3E482A", {
      specular: 0.28,
      maxLights: 4,
    });
    const turretBarrelMat = this.makeLitMat("maverick-turret-barrel", "#788594", {
      specular: 0.58,
      maxLights: 4,
    });
    const muzzleMat = this.makeEmissiveMat("maverick-turret-muzzle-mat", "#FFBC42");

    this.turretYawNode = new TransformNode("maverick-turret-yaw", scene);
    this.turretYawNode.parent = this.maverickChassis;
    this.turretYawNode.position.set(0, 2.3, -0.25);
    this.ownedNodes.push(this.turretYawNode);

    const turretRing = CreateCylinder(
      "maverick-turret-ring",
      { height: 0.14, diameter: 0.92, tessellation: 14 },
      scene,
    );
    turretRing.parent = this.turretYawNode;
    turretRing.material = turretSteelMat;
    turretRing.isPickable = false;
    this.ownedMeshes.push(turretRing);

    const turretShield = CreateBox(
      "maverick-turret-shield",
      { width: 0.72, height: 0.34, depth: 0.08 },
      scene,
    );
    turretShield.parent = this.turretYawNode;
    turretShield.position.set(0, 0.24, 0.36);
    turretShield.rotation.x = -0.18;
    turretShield.material = turretShieldMat;
    turretShield.isPickable = false;
    this.ownedMeshes.push(turretShield);

    this.turretPitchNode = new TransformNode("maverick-turret-pitch", scene);
    this.turretPitchNode.parent = this.turretYawNode;
    this.turretPitchNode.position.set(0, 0.18, 0);
    this.ownedNodes.push(this.turretPitchNode);

    const turretBreech = CreateBox(
      "maverick-turret-breech",
      { width: 0.34, height: 0.24, depth: 0.62 },
      scene,
    );
    turretBreech.parent = this.turretPitchNode;
    turretBreech.position.set(0, 0.02, 0.14);
    turretBreech.material = turretSteelMat;
    turretBreech.isPickable = false;
    this.ownedMeshes.push(turretBreech);

    const turretAmmoDrum = CreateBox(
      "maverick-turret-ammo-drum",
      { width: 0.24, height: 0.26, depth: 0.34 },
      scene,
    );
    turretAmmoDrum.parent = this.turretPitchNode;
    turretAmmoDrum.position.set(0.28, 0.0, 0.14);
    turretAmmoDrum.material = turretShieldMat;
    turretAmmoDrum.isPickable = false;
    this.ownedMeshes.push(turretAmmoDrum);

    for (const bx of [-0.08, 0.08]) {
      const jacket = CreateCylinder(
        `maverick-hmg-jacket-${String(bx)}`,
        { height: 0.56, diameterTop: 0.1, diameterBottom: 0.108, tessellation: 8 },
        scene,
      );
      jacket.parent = this.turretPitchNode;
      jacket.rotation.x = Math.PI * 0.5;
      jacket.position.set(bx, 0.04, 0.66);
      jacket.material = turretSteelMat;
      jacket.isPickable = false;
      this.ownedMeshes.push(jacket);

      const barrel = CreateCylinder(
        `maverick-hmg-barrel-${String(bx)}`,
        { height: 1.24, diameterTop: 0.062, diameterBottom: 0.076, tessellation: 8 },
        scene,
      );
      barrel.parent = this.turretPitchNode;
      barrel.rotation.x = Math.PI * 0.5;
      barrel.position.set(bx, 0.04, 0.94);
      barrel.material = turretBarrelMat;
      barrel.isPickable = false;
      this.ownedMeshes.push(barrel);
    }

    this.turretMuzzleFlash = CreateSphere(
      "maverick-turret-flash",
      { diameter: 0.44, segments: 6 },
      scene,
    );
    this.turretMuzzleFlash.parent = this.turretPitchNode;
    this.turretMuzzleFlash.position.set(0, 0.04, 1.62);
    this.turretMuzzleFlash.material = muzzleMat;
    this.turretMuzzleFlash.isPickable = false;
    this.turretMuzzleFlash.setEnabled(false);
    this.ownedMeshes.push(this.turretMuzzleFlash);

    // Rear tailgate mounted tactical ammo box (centered on rear steel bumper between fuel cans)
    const ammoCrateMat = this.makeLitMat("maverick-ammo-box-mat", "#3A4A28", {
      specular: 0.28,
      maxLights: 4,
    });
    const ammoLidMat = this.makeLitMat("maverick-ammo-lid-mat", "#2B381E", {
      specular: 0.32,
      maxLights: 4,
    });
    const ammoStripeMat = this.makeEmissiveMat("maverick-ammo-stripe-mat", "#F5A623");
    this.ammoBoxBeaconMat = this.makeEmissiveMat("maverick-ammo-beacon-mat", "#5CFF3B", {
      freeze: false,
    });

    const ammoBoxRoot = new TransformNode("maverick-ammo-box-root", scene);
    ammoBoxRoot.parent = this.maverickChassis;
    ammoBoxRoot.position.set(0, 1.18, -2.56);
    this.ownedNodes.push(ammoBoxRoot);

    const ammoBody = CreateBox(
      "maverick-ammo-box-body",
      { width: 0.62, height: 0.42, depth: 0.36 },
      scene,
    );
    ammoBody.parent = ammoBoxRoot;
    ammoBody.material = ammoCrateMat;
    ammoBody.isPickable = false;
    this.ownedMeshes.push(ammoBody);

    const ammoLid = CreateBox(
      "maverick-ammo-box-lid",
      { width: 0.66, height: 0.09, depth: 0.4 },
      scene,
    );
    ammoLid.parent = ammoBoxRoot;
    ammoLid.position.y = 0.24;
    ammoLid.material = ammoLidMat;
    ammoLid.isPickable = false;
    this.ownedMeshes.push(ammoLid);

    const ammoStripe = CreateBox(
      "maverick-ammo-box-stripe",
      { width: 0.48, height: 0.11, depth: 0.025 },
      scene,
    );
    ammoStripe.parent = ammoBoxRoot;
    ammoStripe.position.set(0, 0.01, -0.185);
    ammoStripe.material = ammoStripeMat;
    ammoStripe.isPickable = false;
    this.ownedMeshes.push(ammoStripe);

    for (const lx of [-0.19, 0.19]) {
      const latch = CreateBox(
        `maverick-ammo-latch-${String(lx)}`,
        { width: 0.065, height: 0.14, depth: 0.035 },
        scene,
      );
      latch.parent = ammoBoxRoot;
      latch.position.set(lx, 0.16, -0.19);
      latch.material = turretBarrelMat;
      latch.isPickable = false;
      this.ownedMeshes.push(latch);
    }

    this.ammoBoxBeaconMesh = CreateBox(
      "maverick-ammo-box-beacon",
      { width: 0.42, height: 0.065, depth: 0.1 },
      scene,
    );
    this.ammoBoxBeaconMesh.parent = ammoBoxRoot;
    this.ammoBoxBeaconMesh.position.set(0, 0.315, -0.04);
    this.ammoBoxBeaconMesh.material = this.ammoBoxBeaconMat;
    this.ammoBoxBeaconMesh.isPickable = false;
    this.ownedMeshes.push(this.ammoBoxBeaconMesh);

    // Translucent volumetric headlight cones slicing through twilight fog
    this.headlightConesNode = new TransformNode("maverick-headlight-cones", scene);
    this.headlightConesNode.parent = this.maverickChassis;
    this.ownedNodes.push(this.headlightConesNode);

    const coneMat = this.makeEmissiveMat("maverick-headlight-cone-mat", "#D8EEFF", {
      alpha: 0.12,
      backFaceCulling: false,
    });
    for (const sx of [-0.74, 0.74]) {
      const cone = CreateCylinder(
        `maverick-hl-cone-${String(sx)}`,
        { height: 12, diameterTop: 3.4, diameterBottom: 0.32, tessellation: 10 },
        scene,
      );
      cone.parent = this.headlightConesNode;
      cone.rotation.x = Math.PI * 0.5 + 0.08;
      cone.position.set(sx, 0.82, 8.1);
      cone.material = coneMat;
      cone.isPickable = false;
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

    this.bossPustuleAuraMat = this.makeEmissiveMat("slob-pustule-aura-mat", "#FF1E26", {
      alpha: 0.32,
      freeze: false,
    });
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
    this.projectileMats = {
      grenade: this.makeLitMat("proj-grenade-mat", "#4C5E34", {
        emissiveHex: "#C92424",
        maxLights: 2,
      }),
      fireball: this.makeEmissiveMat("proj-fireball-mat", "#FF661A"),
      "acid-spit": this.makeEmissiveMat("proj-acid-mat", "#5CFF3B"),
    };
    this.bloodDecalMats = {
      crimson: this.makeBloodDecalMat("blood-decal-crimson-mat", "crimson", {
        freeze: true,
        backFaceCulling: true,
        zOffset: -1.5,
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
  }

  private makeBloodDecalMat(
    name: string,
    kind: BloodKind,
    options: {
      readonly freeze: boolean;
      readonly backFaceCulling: boolean;
      readonly zOffset: number;
    },
  ): StandardMaterial {
    const mat = new StandardMaterial(name, this.scene);
    const tex = this.goreTextures?.[kind] ?? null;
    if (tex) {
      mat.diffuseTexture = tex;
      mat.useAlphaFromDiffuseTexture = true;
      mat.diffuseColor = Color3.White();
      mat.alpha = 0.94;
    } else {
      mat.diffuseColor = Color3.FromHexString(
        kind === "toxic" ? "#3ED628" : kind === "molten" ? "#B82210" : "#780810",
      );
      mat.alpha = 0.78;
    }
    if (kind === "crimson") {
      mat.specularColor = new Color3(0.42, 0.18, 0.18);
      mat.specularPower = 52;
      mat.emissiveColor = Color3.FromHexString("#220305");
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
    const burnMat = this.makeEmissiveMat("zombie-burn-mat", "#FF6A14", { alpha: 0.72 });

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

    // Shared flame halo prototype persists across fallback & .glb articulated zombie pools
    const burnProto = CreateCylinder(
      "z-burn-proto",
      { height: 1.4, diameterTop: 0.12, diameterBottom: 0.92, tessellation: 6 },
      this.scene,
    );
    burnProto.material = burnMat;
    burnProto.isVisible = false;
    burnProto.isPickable = false;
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
      burnHalo.position.y = 1.1;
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

    const pustuleC = CreateSphere("fb-boss-pustule-c", { diameter: 1.15, segments: 8 }, this.scene);
    pustuleC.parent = this.bossBodyPivot;
    pustuleC.position.set(0.08, 3.61, 0.46);
    pustuleC.material = pustuleMat;
    pustuleC.isPickable = false;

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

    // Subtle pulsing crimson weak-spot aura halos aligned to slob-boss.glb crimson raspberry clusters
    const auraOffsets: readonly [number, number, number][] = [
      [0.98, 3.63, 0.26],
      [0.08, 3.61, 0.46],
    ];
    for (let i = 0; i < auraOffsets.length; i += 1) {
      const off = auraOffsets[i];
      if (!off) continue;
      const aura = CreateSphere(
        `boss-pustule-aura-${String(i)}`,
        { diameter: 1.04, segments: 8 },
        this.scene,
      );
      aura.parent = this.bossBodyPivot;
      aura.position.set(off[0], off[1], off[2]);
      aura.material = this.bossPustuleAuraMat;
      aura.isPickable = false;
      this.ownedMeshes.push(aura);
      this.bossPustuleAuras.push(aura);
    }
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

    this.droneFallbacks.push(core, booms, finL, finR, eye);
  }

  private buildVfxPools(): void {
    // Instanced Projectile Pools (1 shared sphere prototype per kind -> max 3 draw calls!)
    for (const kind of PROJECTILE_KINDS) {
      const proto = CreateSphere(`proj-${kind}-proto`, { diameter: 0.36, segments: 7 }, this.scene);
      proto.material = this.projectileMats[kind];
      proto.isVisible = false;
      proto.isPickable = false;
      this.ownedMeshes.push(proto);

      const scale = PROJECTILE_KIND_SCALES[kind];
      const capacity = PROJECTILE_KIND_CAPACITIES[kind];
      const pool = this.projectilePools[kind];
      for (let i = 0; i < capacity; i += 1) {
        const inst = proto.createInstance(`proj-${kind}-${String(i)}`);
        inst.parent = this.entitiesRoot;
        inst.scaling.set(scale, scale, scale);
        inst.isPickable = false;
        inst.setEnabled(false);
        this.ownedMeshes.push(inst);
        pool.push({ mesh: inst, active: false });
      }
    }

    // 24 Pooled Bullet/Flame/Laser Tracers
    for (let i = 0; i < MAX_POOLED_TRACERS; i += 1) {
      const mat = this.makeEmissiveMat(`tracer-mat-${String(i)}`, "#FFD166", {
        alpha: 0.9,
        freeze: false,
      });
      const mesh = CreateCylinder(
        `tracer-slot-${String(i)}`,
        { height: 1, diameter: 1, tessellation: 5 },
        this.scene,
      );
      mesh.parent = this.entitiesRoot;
      mesh.material = mat;
      mesh.rotationQuaternion = new Quaternion();
      mesh.isPickable = false;
      mesh.setEnabled(false);
      this.ownedMeshes.push(mesh);
      this.tracerSlots.push({ mesh, mat, active: false, lastColorHex: "#FFD166" });
    }

    // 12 Pooled Multi-Layer Explosions (incandescent core + fiery fireball + rising smoke ring)
    for (let i = 0; i < MAX_POOLED_EXPLOSIONS; i += 1) {
      const root = new TransformNode(`explosion-slot-${String(i)}`, this.scene);
      root.parent = this.entitiesRoot;
      root.setEnabled(false);
      this.ownedNodes.push(root);

      const coreMat = this.makeEmissiveMat(`explosion-core-mat-${String(i)}`, "#FFF2CE", {
        alpha: 0.96,
        freeze: false,
      });
      const coreMesh = CreateSphere(
        `explosion-core-${String(i)}`,
        { diameter: 2, segments: 7 },
        this.scene,
      );
      coreMesh.parent = root;
      coreMesh.material = coreMat;
      coreMesh.isPickable = false;
      this.ownedMeshes.push(coreMesh);

      const fireMat = this.makeEmissiveMat(`explosion-mat-${String(i)}`, "#FF6B1A", {
        alpha: 0.82,
        freeze: false,
      });
      const fireMesh = CreateSphere(
        `explosion-fire-${String(i)}`,
        { diameter: 2, segments: 10 },
        this.scene,
      );
      fireMesh.parent = root;
      fireMesh.material = fireMat;
      fireMesh.isPickable = false;
      this.ownedMeshes.push(fireMesh);

      const smokeMat = this.makeEmissiveMat(`explosion-smoke-mat-${String(i)}`, "#1E1B1A", {
        alpha: 0.55,
        freeze: false,
      });
      const smokeMesh = CreateTorus(
        `explosion-smoke-${String(i)}`,
        { diameter: 1.55, thickness: 0.46, tessellation: 12 },
        this.scene,
      );
      smokeMesh.parent = root;
      smokeMesh.material = smokeMat;
      smokeMesh.isPickable = false;
      this.ownedMeshes.push(smokeMesh);

      this.explosionSlots.push({
        root,
        coreMesh,
        coreMat,
        fireMesh,
        fireMat,
        smokeMesh,
        smokeMat,
        active: false,
        coreVisible: true,
        lastColorHex: "#FF6B1A",
      });
    }
  }

  private buildBloodPools(): void {
    // 1. Instanced ballistic blood droplets & gore chunks per BloodKind (1 draw call per active kind!)
    const dropletSpecs: Readonly<
      Record<
        BloodKind,
        { readonly diffuse: string; readonly emissive: string; readonly specular: number }
      >
    > = {
      crimson: { diffuse: "#A80C16", emissive: "#5A040A", specular: 0.72 },
      toxic: { diffuse: "#4CE82E", emissive: "#289C14", specular: 0.58 },
      molten: { diffuse: "#FF3B14", emissive: "#C81E08", specular: 0.64 },
    };

    for (const kind of BLOOD_KINDS) {
      const spec = dropletSpecs[kind];
      const mat = this.makeLitMat(`blood-droplet-${kind}-mat`, spec.diffuse, {
        emissiveHex: spec.emissive,
        specular: spec.specular,
        maxLights: 2,
      });
      const proto = CreateSphere(
        `blood-droplet-${kind}-proto`,
        { diameter: 0.14, segments: 5 },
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

    // 2. Pooled expanding directional blood-mist puffs (36 slots)
    for (let i = 0; i < MAX_POOLED_BLOOD_BURSTS; i += 1) {
      const mat = this.makeEmissiveMat(`blood-mist-mat-${String(i)}`, "#6E060C", {
        alpha: 0.5,
        freeze: false,
      });
      const mesh = CreateSphere(
        `blood-mist-slot-${String(i)}`,
        { diameter: 1, segments: 6 },
        this.scene,
      );
      mesh.parent = this.entitiesRoot;
      mesh.material = mat;
      mesh.isPickable = false;
      mesh.setEnabled(false);
      this.ownedMeshes.push(mesh);
      this.bloodMistSlots.push({ mesh, mat, active: false, lastKind: null });
    }

    // 3. Instanced persistent ground blood & ichor splatter decals (1 prototype per BloodKind -> max 3 draw calls!)
    for (const kind of BLOOD_KINDS) {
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
        const decal = proto.createInstance(`blood-decal-${kind}-${String(i)}`);
        decal.parent = this.entitiesRoot;
        decal.position.y = baseY;
        decal.isPickable = false;
        decal.setEnabled(false);
        this.ownedMeshes.push(decal);
        pool.push({ mesh: decal, baseY, active: false });
      }
    }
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

        for (const fb of this.maverickFallbacks) fb.dispose();
        this.maverickFallbacks.length = 0;
        for (const node of this.maverickFallbackNodes) node.dispose();
        this.maverickFallbackNodes.length = 0;
        this.maverickFallbackWheelSteerPivots.length = 0;
        this.maverickFallbackWheelSpinNodes.length = 0;
        this.disposeFallbackMaterials(this.maverickFallbackMaterials);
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
        for (const fb of this.bossFallbacks) fb.dispose();
        this.bossFallbacks.length = 0;
        this.disposeFallbackMaterials(this.bossFallbackMaterials);
      }
    }

    // 3. Operator Drone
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
      burnHalo.position.y = 1.1;
      burnHalo.isPickable = false;
      burnHalo.setEnabled(false);

      pool.push({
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
        eyesEnabled: true,
        nukerSacEnabled: nukerSac !== null,
        spitterSacEnabled: spitterSac !== null,
        burnEnabled: false,
        settledEnemyId: null,
        settledX: 0,
        settledY: 0,
        settledZ: 0,
      });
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

  sync(sim: ToxicCommandoSimulation, _dtSec: number): void {
    if (this.disposed || !this.initialized) {
      return;
    }

    if (sim.worldRevision !== this.lastWorldRevision) {
      this.lastWorldRevision = sim.worldRevision;
      this.bossVisibleCached = null;
      this.droneVisibleCached = null;
      this.barricadeVisibleCached = null;
      this.ammoBoxReadyCached = null;
      if (this.maverickGoreVisible) {
        this.maverickGoreVisible = false;
        this.maverickGoreRoot.setEnabled(false);
      }
      for (const slot of this.zombieSlots) {
        if (slot.active) {
          slot.active = false;
          slot.root.setEnabled(false);
        }
      }
      for (const kind of REGULAR_ZOMBIE_KINDS) {
        for (const slot of this.zombieModelPools[kind]) {
          slot.settledEnemyId = null;
          if (slot.active) {
            slot.active = false;
            slot.root.setEnabled(false);
          }
        }
      }
      for (const kind of PROJECTILE_KINDS) {
        for (const proj of this.projectilePools[kind]) {
          if (proj.active) {
            proj.active = false;
            proj.mesh.setEnabled(false);
          }
        }
      }
      for (const kind of BLOOD_KINDS) {
        for (const drop of this.bloodDropletPools[kind]) {
          if (drop.active) {
            drop.active = false;
            drop.mesh.setEnabled(false);
          }
        }
      }
      for (const mist of this.bloodMistSlots) {
        if (mist.active) {
          mist.active = false;
          mist.mesh.setEnabled(false);
        }
      }
      for (const kind of BLOOD_KINDS) {
        for (const decal of this.bloodDecalPools[kind]) {
          if (decal.active) {
            decal.active = false;
            decal.mesh.setEnabled(false);
          }
        }
      }
    }

    const t = sim.visualTimeSec;

    this.syncMaverick(sim, t);
    this.syncEnemiesAndBoss(sim, t);
    this.syncDrone(sim, t);
    this.syncBarricade(sim, t);
    this.syncProjectiles(sim);
    this.syncTracers(sim);
    this.syncExplosions(sim);
    this.syncBloodBursts(sim);
    this.syncBloodDecals(sim);
  }

  private syncMaverick(sim: ToxicCommandoSimulation, t: number): void {
    const v = sim.vehicle;
    const mudSink = v.mudDepth * 0.14;
    this.maverickRoot.position.set(v.x, v.y - mudSink, v.z);
    this.maverickRoot.rotation.y = v.yaw;
    this.maverickChassis.rotation.set(v.pitchTilt, 0, v.rollTilt);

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
    if (this.turretMuzzleFlash.isEnabled() !== turretFiring) {
      this.turretMuzzleFlash.setEnabled(turretFiring);
    }
    if (turretFiring) {
      const s = 0.85 + Math.sin(t * 60) * 0.3;
      this.turretMuzzleFlash.scaling.set(s, s, s * 1.4);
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

    // Taut steel winch cable from front bullbar to winchTarget
    if (v.winchActive) {
      const bx = v.x + Math.sin(v.yaw) * 2.52;
      const by = 0.82 - mudSink;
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

    // Expanding EMP shockwave torus
    const empActive = v.empFlashSec > 0;
    if (this.empRingMesh.isEnabled() !== empActive) {
      this.empRingMesh.setEnabled(empActive);
    }
    if (empActive) {
      const progress = Math.max(0, Math.min(1, 1 - v.empFlashSec / 0.65));
      const radius = 1.6 + progress * 12.2;
      this.empRingMesh.position.set(v.x, 0.85, v.z);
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

      // Extinguish glowing orange zombie eyes once collapsed so alive threats stay unmistakable
      const eyesOn = p < 0.35;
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

    if (!slot.eyeLeft.isEnabled()) {
      slot.eyeLeft.setEnabled(true);
      slot.eyeRight.setEnabled(true);
    }

    slot.root.position.set(enemy.x, enemy.y, enemy.z);
    slot.root.rotation.set(0, enemy.yaw, 0);

    const swing = Math.sin(enemy.walkPhase);
    const crouchLean = kind === "sprinter" ? 0.3 : 0.1;
    const flinch = enemy.hitFlashSec > 0 ? 1.12 : 1.0;

    slot.bodyPivot.rotation.set(crouchLean, 0, swing * 0.09);
    slot.bodyPivot.scaling.set(flinch, flinch, flinch);
    slot.armLeft.rotation.set(-1.32 + swing * 0.24, 0, -0.08);
    slot.armRight.rotation.set(-1.32 - swing * 0.24, 0, 0.08);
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
      const bs = 0.85 + Math.sin(t * 24 + enemy.id) * 0.22;
      slot.burnHalo.scaling.set(bs, 0.9 + bs * 0.2, bs);
    }
  }

  private syncModelZombieSlot(slot: ModelZombieSlot, enemy: EnemySimState, t: number): void {
    if (enemy.kind === "slob-boss") {
      return;
    }

    if (!slot.active) {
      slot.active = true;
      slot.root.setEnabled(true);
    }

    const kind: RegularZombieKind = enemy.kind;
    const crouchLean =
      kind === "sprinter" ? 0.24 : kind === "spitter" ? 0.14 : kind === "nuker" ? 0.06 : 0.08;
    const armReach =
      kind === "sprinter" ? -0.92 : kind === "roamer" ? -0.78 : kind === "spitter" ? -0.72 : -0.62;

    if (slot.nukerSac) {
      const showNukerSac = enemy.alive;
      if (slot.nukerSacEnabled !== showNukerSac) {
        slot.nukerSacEnabled = showNukerSac;
        slot.nukerSac.setEnabled(showNukerSac);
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
        slot.settledZ === enemy.z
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

      // Extinguish glowing zombie eyes once collapsed so alive threats remain unmistakable
      const eyesOn = p < 0.35;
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
          armReach * (1 - easeFall) - 0.14 * easeFall,
          0,
          -0.08 - 0.48 * easeFall,
        );
      }
      if (slot.armRight) {
        slot.armRight.rotation.set(
          armReach * (1 - easeFall) - 0.1 * easeFall,
          0,
          0.08 + 0.44 * easeFall,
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
      } else {
        slot.settledEnemyId = null;
      }
      return;
    }

    slot.settledEnemyId = null;

    if (!slot.eyesEnabled) {
      slot.eyesEnabled = true;
      slot.eyeLeft?.setEnabled(true);
      slot.eyeRight?.setEnabled(true);
    }

    slot.root.position.set(enemy.x, enemy.y, enemy.z);
    slot.root.rotation.set(0, enemy.yaw, 0);

    const swing = Math.sin(enemy.walkPhase);
    const bob = Math.abs(Math.cos(enemy.walkPhase));
    const flinch = enemy.hitFlashSec > 0 ? 1.09 : 1.0;
    const armSwingAmp =
      kind === "sprinter" ? 0.34 : kind === "roamer" ? 0.24 : kind === "spitter" ? 0.2 : 0.18;
    const legStrideAmp =
      kind === "sprinter" ? 0.72 : kind === "roamer" ? 0.54 : kind === "spitter" ? 0.5 : 0.44;

    if (slot.bodyPivot) {
      slot.bodyPivot.rotation.set(crouchLean + bob * 0.04, swing * 0.06, swing * 0.08);
      slot.bodyPivot.scaling.set(flinch, flinch, flinch);
    }
    if (slot.head) {
      slot.head.rotation.set(
        -crouchLean * 0.48 + Math.sin(t * 4.8 + enemy.id) * 0.06,
        Math.sin(t * 2.5 + enemy.id * 1.7) * 0.13,
        Math.cos(t * 3.1 + enemy.id * 1.3) * 0.08,
      );
    }
    if (slot.armLeft) {
      slot.armLeft.rotation.set(armReach + swing * armSwingAmp, 0.06, -0.08);
    }
    if (slot.armRight) {
      slot.armRight.rotation.set(armReach - swing * armSwingAmp, -0.06, 0.08);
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

    const burning = enemy.burnSec > 0;
    if (slot.burnEnabled !== burning) {
      slot.burnEnabled = burning;
      slot.burnHalo.setEnabled(burning);
    }
    if (burning) {
      const bs = 0.85 + Math.sin(t * 24 + enemy.id) * 0.22;
      slot.burnHalo.scaling.set(bs, 0.9 + bs * 0.2, bs);
    }
  }

  private syncEnemiesAndBoss(sim: ToxicCommandoSimulation, t: number): void {
    let zombieIdx = 0;
    let bossVisible = false;
    const useModels = this.zombiesUsingModels;
    if (useModels) {
      this.zombieModelCursors.roamer = 0;
      this.zombieModelCursors.sprinter = 0;
      this.zombieModelCursors.nuker = 0;
      this.zombieModelCursors.spitter = 0;
    }

    // Pass 1: Prioritize alive enemies & Slob Boss
    for (let i = 0; i < sim.enemies.length; i += 1) {
      const enemy = sim.enemies[i];
      if (!enemy || !enemy.alive) {
        continue;
      }

      if (enemy.kind === "slob-boss") {
        bossVisible = true;
        this.bossRoot.position.set(enemy.x, enemy.y, enemy.z);
        this.bossRoot.rotation.y = enemy.yaw;

        // Hulking stride bob + lunge slam tilt
        const strideBob = Math.abs(Math.sin(enemy.walkPhase)) * 0.14;
        const slamTilt = enemy.attackCooldownSec > 1.05 ? 0.24 : 0.06;
        const flinchScale = enemy.hitFlashSec > 0 ? 1.04 : 1.0;
        this.bossBodyPivot.position.y = strideBob;
        this.bossBodyPivot.rotation.set(slamTilt, 0, Math.sin(enemy.walkPhase) * 0.07);
        this.bossBodyPivot.scaling.set(flinchScale, flinchScale, flinchScale);

        // Pulsing crimson pustule weak-spot aura
        const pustulePulse = 0.9 + Math.sin(t * 7.5) * 0.14 + (enemy.hitFlashSec > 0 ? 0.26 : 0);
        this.bossPustuleAuraMat.emissiveColor.copyFrom(
          enemy.hitFlashSec > 0 ? this.bossPustuleCritColor : this.bossPustuleBaseColor,
        );
        this.bossPustuleAuraMat.alpha = enemy.hitFlashSec > 0 ? 0.52 : 0.18;
        for (let a = 0; a < this.bossPustuleAuras.length; a += 1) {
          const aura = this.bossPustuleAuras[a];
          if (aura) {
            aura.scaling.set(pustulePulse, pustulePulse, pustulePulse);
          }
        }
        continue;
      }

      if (useModels) {
        const pool = this.zombieModelPools[enemy.kind];
        const idx = this.zombieModelCursors[enemy.kind];
        if (idx < pool.length) {
          this.zombieModelCursors[enemy.kind] = idx + 1;
          const slot = pool[idx];
          if (slot) {
            this.syncModelZombieSlot(slot, enemy, t);
          }
        }
      } else if (zombieIdx < this.zombieSlots.length) {
        const slot = this.zombieSlots[zombieIdx];
        zombieIdx += 1;
        if (slot) {
          this.syncRegularZombieSlot(slot, enemy, t);
        }
      }
    }

    // Pass 2: Render ragdoll & settled 30s zombie corpses
    for (let i = 0; i < sim.enemies.length; i += 1) {
      const enemy = sim.enemies[i];
      if (!enemy || enemy.alive || enemy.ragdollSec <= 0 || enemy.kind === "slob-boss") {
        continue;
      }
      if (useModels) {
        const pool = this.zombieModelPools[enemy.kind];
        const idx = this.zombieModelCursors[enemy.kind];
        if (idx < pool.length) {
          this.zombieModelCursors[enemy.kind] = idx + 1;
          const slot = pool[idx];
          if (slot) {
            this.syncModelZombieSlot(slot, enemy, t);
          }
        }
      } else if (zombieIdx < this.zombieSlots.length) {
        const slot = this.zombieSlots[zombieIdx];
        zombieIdx += 1;
        if (slot) {
          this.syncRegularZombieSlot(slot, enemy, t);
        }
      }
    }

    // Park unused zombie pool slots hidden offscreen
    if (useModels) {
      for (const kind of REGULAR_ZOMBIE_KINDS) {
        const pool = this.zombieModelPools[kind];
        const used = this.zombieModelCursors[kind];
        for (let i = used; i < pool.length; i += 1) {
          const slot = pool[i];
          if (slot && slot.active) {
            slot.active = false;
            slot.settledEnemyId = null;
            slot.root.setEnabled(false);
          }
        }
      }
    } else {
      for (let i = zombieIdx; i < this.zombieSlots.length; i += 1) {
        const slot = this.zombieSlots[i];
        if (slot && slot.active) {
          slot.active = false;
          slot.root.setEnabled(false);
        }
      }
    }

    if (this.bossVisibleCached !== bossVisible) {
      this.bossVisibleCached = bossVisible;
      this.bossRoot.setEnabled(bossVisible);
    }
  }

  private syncDrone(sim: ToxicCommandoSimulation, t: number): void {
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

  private syncBarricade(sim: ToxicCommandoSimulation, t: number): void {
    const b = sim.barricade;
    if (this.barricadeVisibleCached !== b.active) {
      this.barricadeVisibleCached = b.active;
      this.barricadeRoot.setEnabled(b.active);
    }
    if (!b.active) {
      return;
    }
    this.barricadeRoot.position.set(b.x, 0, b.z);
    this.barricadeRoot.rotation.y = b.yaw;
    this.barricadeFieldMat.alpha = 0.24 + Math.abs(Math.sin(t * 16)) * 0.22;
  }

  private syncProjectiles(sim: ToxicCommandoSimulation): void {
    this.projectileCursors.grenade = 0;
    this.projectileCursors.fireball = 0;
    this.projectileCursors["acid-spit"] = 0;

    const count = Math.min(sim.projectiles.length, MAX_POOLED_PROJECTILES);
    for (let i = 0; i < count; i += 1) {
      const proj = sim.projectiles[i];
      if (!proj) continue;
      const pool = this.projectilePools[proj.kind];
      const cursor = this.projectileCursors[proj.kind];
      if (cursor >= pool.length) {
        continue;
      }
      this.projectileCursors[proj.kind] = cursor + 1;
      const slot = pool[cursor];
      if (!slot) continue;

      if (!slot.active) {
        slot.active = true;
        slot.mesh.setEnabled(true);
      }
      slot.mesh.position.set(proj.x, proj.y, proj.z);
    }

    for (const kind of PROJECTILE_KINDS) {
      const pool = this.projectilePools[kind];
      const used = this.projectileCursors[kind];
      for (let i = used; i < pool.length; i += 1) {
        const slot = pool[i];
        if (slot && slot.active) {
          slot.active = false;
          slot.mesh.setEnabled(false);
        }
      }
    }
  }

  private syncTracers(sim: ToxicCommandoSimulation): void {
    const count = Math.min(sim.tracers.length, this.tracerSlots.length);
    for (let i = 0; i < count; i += 1) {
      const tr = sim.tracers[i];
      const slot = this.tracerSlots[i];
      if (!tr || !slot) continue;

      const ratio = tr.maxTtlSec > 0 ? Math.max(0, Math.min(1, tr.ttlSec / tr.maxTtlSec)) : 0;
      const thickness = 0.036 + ratio * 0.036;
      const ok = this.orientSegment(slot.mesh, tr.x0, tr.y0, tr.z0, tr.x1, tr.y1, tr.z1, thickness);
      if (slot.active !== ok) {
        slot.active = ok;
        slot.mesh.setEnabled(ok);
      }
      if (ok) {
        if (slot.lastColorHex !== tr.colorHex) {
          slot.lastColorHex = tr.colorHex;
          setColor3FromHex(tr.colorHex, slot.mat.emissiveColor);
        }
        slot.mat.alpha = Math.max(0.1, ratio * 0.92);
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

  private syncExplosions(sim: ToxicCommandoSimulation): void {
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
        setColor3FromHex(exp.colorHex, slot.fireMat.emissiveColor);
      }
      const remain = exp.maxTtlSec > 0 ? Math.max(0, Math.min(1, exp.ttlSec / exp.maxTtlSec)) : 0;
      const progress = 1 - remain;
      const fireScale = Math.max(0.4, exp.radius * (0.28 + progress * 0.85));

      slot.root.position.set(exp.x, exp.y, exp.z);

      // Layer 1: Incandescent white-hot inner flash core (peaks early, burns out sharply)
      const coreRemain = Math.max(0, 1 - progress * 2.15);
      const showCore = coreRemain > 0.02;
      if (slot.coreVisible !== showCore) {
        slot.coreVisible = showCore;
        slot.coreMesh.setEnabled(showCore);
      }
      if (showCore) {
        const coreScale = fireScale * (0.46 + progress * 0.24);
        slot.coreMesh.scaling.set(coreScale, coreScale, coreScale);
        slot.coreMat.alpha = Math.min(0.96, coreRemain * 1.15);
      }

      // Layer 2: Fiery expanding outer blast fireball
      slot.fireMesh.scaling.set(fireScale, fireScale, fireScale);
      slot.fireMat.alpha = Math.max(0.05, remain * 0.86);

      // Layer 3: Rising billowing dark smoke ring/puff
      const smokeScale = fireScale * (0.52 + progress * 0.68);
      slot.smokeMesh.position.set(0, progress * exp.radius * 0.52, 0);
      slot.smokeMesh.rotation.y = progress * 1.35 + exp.id * 0.7;
      slot.smokeMesh.scaling.set(smokeScale, smokeScale * 0.85, smokeScale);
      slot.smokeMat.alpha = Math.max(0.02, Math.sin(progress * Math.PI) * 0.68);
    }

    for (let i = count; i < this.explosionSlots.length; i += 1) {
      const slot = this.explosionSlots[i];
      if (slot && slot.active) {
        slot.active = false;
        slot.root.setEnabled(false);
      }
    }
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
      const rawPy = burst.y + vy * dtElapsed - gravity * dtElapsed * dtElapsed;
      const py = rawPy < 0.04 ? 0.04 : rawPy;
      const pz = burst.z + vz * dtElapsed;

      const cvy = rawPy <= 0.04 ? 0.05 : vy - 2 * gravity * dtElapsed;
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

      const chunkBoost = k < 2 ? 1.38 : 0.88;
      const baseSize = (0.58 + intensity * 0.42) * chunkBoost * (1 - u * 0.52);
      const stretch =
        rawPy <= 0.04 ? baseSize * 0.5 : baseSize * (1.75 + Math.min(2.6, curSpeed * 0.28));

      if (!dropSlot.active) {
        dropSlot.active = true;
        dropSlot.mesh.setEnabled(true);
      }
      dropSlot.mesh.position.set(px, py, pz);
      dropSlot.mesh.scaling.set(baseSize, stretch, baseSize);
    }

    this.bloodDropletCursors[burst.kind] = cursor;
  }

  private syncBloodBursts(sim: ToxicCommandoSimulation): void {
    this.bloodDropletCursors.crimson = 0;
    this.bloodDropletCursors.toxic = 0;
    this.bloodDropletCursors.molten = 0;

    const total = sim.bloodBursts.length;
    const count = Math.min(total, this.bloodMistSlots.length);
    const startIdx = total - count;

    for (let i = 0; i < count; i += 1) {
      const burst = sim.bloodBursts[startIdx + i];
      const mistSlot = this.bloodMistSlots[i];
      if (!burst || !mistSlot) continue;

      const maxTtl = burst.maxTtlSec > 0.01 ? burst.maxTtlSec : 0.45;
      const remain = Math.max(0, Math.min(1, burst.ttlSec / maxTtl));
      const u = 1 - remain;
      const dtElapsed = Math.max(0, maxTtl - burst.ttlSec);

      this.syncBloodBurstDroplets(burst, u, dtElapsed);

      if (!mistSlot.active) {
        mistSlot.active = true;
        mistSlot.mesh.setEnabled(true);
      }
      if (mistSlot.lastKind !== burst.kind) {
        mistSlot.lastKind = burst.kind;
        mistSlot.mat.emissiveColor.copyFrom(BLOOD_MIST_COLORS[burst.kind]);
      }

      const intensity = Math.max(0.25, Math.min(2, burst.intensity));
      const travel = 0.22 + u * 0.85 * intensity;
      const mistY = Math.max(0.14, burst.y + burst.dirY * travel - 0.34 * u * u);
      const mistScale = (0.3 + u * 0.92) * (0.65 + intensity * 0.45);
      mistSlot.mesh.position.set(
        burst.x + burst.dirX * travel,
        mistY,
        burst.z + burst.dirZ * travel,
      );
      mistSlot.mesh.scaling.set(mistScale, mistScale * 0.85, mistScale);
      mistSlot.mat.alpha = Math.max(0.02, remain * remain * 0.56);
    }

    for (let i = count; i < this.bloodMistSlots.length; i += 1) {
      const mistSlot = this.bloodMistSlots[i];
      if (mistSlot && mistSlot.active) {
        mistSlot.active = false;
        mistSlot.mesh.setEnabled(false);
      }
    }

    for (const kind of BLOOD_KINDS) {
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
  }

  private syncBloodDecals(sim: ToxicCommandoSimulation): void {
    this.bloodDecalCursors.crimson = 0;
    this.bloodDecalCursors.toxic = 0;
    this.bloodDecalCursors.molten = 0;

    const total = sim.bloodDecals.length;
    const count = Math.min(total, MAX_POOLED_BLOOD_DECALS);
    const startIdx = total - count;

    for (let i = 0; i < count; i += 1) {
      const decal = sim.bloodDecals[startIdx + i];
      if (!decal) continue;

      const pool = this.bloodDecalPools[decal.kind];
      const cursor = this.bloodDecalCursors[decal.kind];
      if (cursor >= pool.length) {
        continue;
      }
      this.bloodDecalCursors[decal.kind] = cursor + 1;
      const slot = pool[cursor];
      if (!slot) continue;

      if (!slot.active) {
        slot.active = true;
        slot.mesh.setEnabled(true);
      }

      // Fast 0.12s splash-in growth + smooth shrink-out over final 2.5s (3 instanced frozen materials!)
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

      const diameter = decal.radius * 2 * lifeScale;
      slot.mesh.position.set(decal.x, slot.baseY, decal.z);
      slot.mesh.rotation.y = decal.yaw;
      slot.mesh.scaling.set(diameter, 1, diameter);
    }

    for (const kind of BLOOD_KINDS) {
      const pool = this.bloodDecalPools[kind];
      const used = this.bloodDecalCursors[kind];
      for (let i = used; i < pool.length; i += 1) {
        const slot = pool[i];
        if (slot && slot.active) {
          slot.active = false;
          slot.mesh.setEnabled(false);
        }
      }
    }
  }

  dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;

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

    for (const kind of REGULAR_ZOMBIE_KINDS) {
      const pool = this.zombieModelPools[kind];
      for (const slot of pool) {
        slot.burnHalo.dispose();
        slot.instance.dispose();
      }
      pool.length = 0;
    }
    this.disposeZombieFallbacks();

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
    for (const kind of PROJECTILE_KINDS) {
      this.projectilePools[kind].length = 0;
    }
    this.tracerSlots.length = 0;
    this.explosionSlots.length = 0;
    for (const kind of BLOOD_KINDS) {
      this.bloodDropletPools[kind].length = 0;
      this.bloodDecalPools[kind].length = 0;
    }
    this.bloodMistSlots.length = 0;
  }
}
