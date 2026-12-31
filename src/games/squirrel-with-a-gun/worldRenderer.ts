import { FreeCamera } from "@babylonjs/core/Cameras/freeCamera";
import { DirectionalLight } from "@babylonjs/core/Lights/directionalLight";
import { HemisphericLight } from "@babylonjs/core/Lights/hemisphericLight";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { Color3, Color4 } from "@babylonjs/core/Maths/math.color";
import { Matrix, Quaternion, Vector3 } from "@babylonjs/core/Maths/math.vector";
import { CreateBox } from "@babylonjs/core/Meshes/Builders/boxBuilder";
import { CreateCylinder } from "@babylonjs/core/Meshes/Builders/cylinderBuilder";
import { CreateDisc } from "@babylonjs/core/Meshes/Builders/discBuilder";
import { CreateGround } from "@babylonjs/core/Meshes/Builders/groundBuilder";
import { CreateSphere } from "@babylonjs/core/Meshes/Builders/sphereBuilder";
import { CreateTorus } from "@babylonjs/core/Meshes/Builders/torusBuilder";
import type { AbstractMesh } from "@babylonjs/core/Meshes/abstractMesh";
import type { InstancedMesh } from "@babylonjs/core/Meshes/instancedMesh";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import "@babylonjs/core/Meshes/thinInstanceMesh";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import type { Node as BabylonNode } from "@babylonjs/core/node";
import { Scene } from "@babylonjs/core/scene";
import {
  runWideFovShaderWarmup,
  type ConcurrentQueueHandle,
  type WideFovWarmupPose,
} from "../../shared/babylonLoading.ts";
import type { ModelContainerLoader, ModelInstance } from "../../shared/modelAssets.ts";
import type { ModelCatalogLoadOptions } from "../../shared/modelCatalog.ts";
import {
  RELOAD_DURATION_SEC,
  WEAPON_ORDER,
  WEAPON_SPECS,
  type WeaponId,
  type WorldSolid,
} from "./config.ts";
import type { LevelDefinition, LevelId, LevelTheme } from "./levels.ts";
import { CORE_MODEL_IDS, SquirrelModelCatalog, type SquirrelModelId } from "./modelCatalog.ts";
import {
  clampCameraAgainstSolids,
  computeThirdPersonCamera,
  raycastWorldSolids,
  type AgentEntity,
  type BossTankEntity,
  type MovingPlatformEntity,
  type MutableThirdPersonCameraView,
  type MutableVec3,
  type ProjectileEntity,
  type PropaneTankEntity,
  type ShootTargetEntity,
  type SimEvent,
  type SlideChuteEntity,
  type SquirrelSimulation,
  type TankTreadId,
  type TrashBinEntity,
  type UmbrellaEntity,
  type WeaponPickupEntity,
} from "./simulation.ts";

export { clampCameraAgainstSolids };

const MAX_LIGHTS = 2;
const INITIAL_BROWN_ACORN_CAPACITY = 64;
const TRACER_POOL_SIZE = 18;
const PROJECTILE_POOL_SIZE = 16;
const EXPLOSION_POOL_SIZE = 6;
const PARTICLE_POOL_SIZE = 72;

const SQUIRREL_WARMUP_POSES: readonly WideFovWarmupPose[] = [
  // Pass 1: wide-FOV sweep from south cul-de-sac entrance looking north toward (0, 1.5, 4)
  { x: 0, y: 14, z: -34, yaw: 0, pitch: Math.atan2(12.5, 38) },
  // Pass 2: wide-FOV sweep from northeast looking back southwest toward (-4, 1.5, -14)
  {
    x: 22,
    y: 13,
    z: 24,
    yaw: Math.atan2(-26, -38),
    pitch: Math.atan2(11.5, Math.hypot(26, 38)),
  },
];

const WEAPON_MODEL_IDS: Readonly<Record<WeaponId, SquirrelModelId>> = {
  pistol: "weapon-pistol",
  smg: "weapon-smg",
  shotgun: "weapon-shotgun",
  rocket: "weapon-rocket",
};

const WEAPON_MUZZLE_LOCAL_Z: Readonly<Record<WeaponId, number>> = {
  pistol: 0.44,
  smg: 0.4,
  shotgun: 0.6,
  rocket: 0.56,
};

const TANK_TREAD_IDS: readonly TankTreadId[] = ["TreadFL", "TreadFR", "TreadBL", "TreadBR"];

const TANK_TREAD_MIRROR_SWAP: Readonly<Record<TankTreadId, TankTreadId>> = {
  TreadFL: "TreadFR",
  TreadFR: "TreadFL",
  TreadBL: "TreadBR",
  TreadBR: "TreadBL",
};

interface SquirrelRigRefs {
  readonly root: TransformNode;
  readonly tiltPivot: TransformNode;
  readonly modelWrap: TransformNode;
  readonly gunMount: TransformNode;
  readonly muzzleFlashRoot: TransformNode;
  fallbackRoot: TransformNode | null;
  fallbackGun: Mesh | null;
  modelInstance: ModelInstance | null;
  readonly weaponInstances: Partial<Record<WeaponId, ModelInstance>>;
  body: TransformNode | null;
  head: TransformNode | null;
  tail: TransformNode | null;
  armLeft: TransformNode | null;
  armRight: TransformNode | null;
  legLeft: TransformNode | null;
  legRight: TransformNode | null;
  gunSocket: TransformNode | null;
  lastWeaponId: WeaponId | null;
}

interface AgentVisual {
  readonly id: number;
  readonly root: TransformNode;
  readonly bodyPivot: TransformNode;
  readonly modelWrap: TransformNode;
  readonly weaponShoulder: TransformNode;
  readonly weaponHandOffset: TransformNode;
  fallbackRoot: TransformNode | null;
  fallbackGun: Mesh | null;
  readonly markerRoot: TransformNode;
  readonly markerStem: Mesh;
  readonly markerDot: Mesh;
  readonly aimLaser: Mesh;
  readonly bossRing: Mesh | null;
  modelInstance: ModelInstance | null;
  weaponInstance: ModelInstance | null;
  torso: TransformNode | null;
  head: TransformNode | null;
  armLeft: TransformNode | null;
  armRight: TransformNode | null;
  legLeft: TransformNode | null;
  legRight: TransformNode | null;
  weaponHand: TransformNode | null;
  ragdollRotX: number;
  ragdollRotZ: number;
  lastMarkerKind: "none" | "alert" | "stagger" | "boss";
}

interface GoldenAcornVisual {
  readonly id: number;
  readonly root: TransformNode;
  readonly spinner: TransformNode;
  fallbackMesh: Mesh | null;
  readonly haloRing: Mesh;
  readonly lockDomeMesh: Mesh | null;
  readonly lockDomeMat: StandardMaterial | null;
  modelInstance: ModelInstance | null;
}

interface BrownAcornBatchMesh {
  readonly mesh: Mesh;
  readonly localMat: Matrix;
  readonly localMatInv: Matrix;
  readonly isIdentityLocal: boolean;
  buffer: Float32Array;
  bufferCapacity: number;
}

interface WeaponPickupVisual {
  readonly id: string;
  readonly weaponId: WeaponId;
  readonly root: TransformNode;
  readonly spinner: TransformNode;
  fallbackMesh: Mesh | null;
  modelInstance: ModelInstance | null;
}

interface TrashBinVisual {
  readonly id: number;
  readonly root: TransformNode;
  fallbackMesh: Mesh | null;
  modelInstance: ModelInstance | null;
}

interface PropaneVisual {
  readonly id: number;
  readonly root: TransformNode;
}

interface UmbrellaVisual {
  readonly id: number;
  readonly root: TransformNode;
  readonly canopy: TransformNode;
}

interface ShootTargetVisual {
  readonly id: number;
  readonly root: TransformNode;
  readonly outerDisc: Mesh;
  readonly centerDot: Mesh;
  lit: boolean;
}

interface SlideChuteVisual {
  readonly id: number;
  readonly root: TransformNode;
  readonly rails: readonly Mesh[];
  completed: boolean;
}

interface MovingPlatformVisual {
  readonly id: string;
  readonly root: TransformNode;
}

interface BossTankVisual {
  readonly root: TransformNode;
  readonly modelWrap: TransformNode;
  fallbackRoot: TransformNode | null;
  fallbackTurret: TransformNode | null;
  fallbackBarrel: Mesh | null;
  fallbackHatchPivot: TransformNode | null;
  fallbackTreadMeshes: Record<TankTreadId, Mesh> | null;
  readonly aimLaser: Mesh;
  readonly hatchHalo: Mesh;
  modelInstance: ModelInstance | null;
  isMirroredGltf: boolean;
  hullPivot: TransformNode | null;
  turretPivot: TransformNode | null;
  barrelPivot: TransformNode | null;
  hatchPivot: TransformNode | null;
  barrelRestZ: number;
  recoilTimer: number;
  readonly treadNodes: Partial<Record<TankTreadId, TransformNode | null>>;
  readonly treadGlowMeshes: Partial<Record<TankTreadId, AbstractMesh[]>>;
}

interface TracerSlot {
  readonly mesh: InstancedMesh;
  active: boolean;
  age: number;
  lifetime: number;
}

interface ProjectileSlot {
  readonly mesh: Mesh;
  lastKind: ProjectileEntity["kind"] | null;
  active: boolean;
}

interface ExplosionSlot {
  readonly sphere: Mesh;
  readonly ring: Mesh;
  active: boolean;
  age: number;
  lifetime: number;
  maxRadius: number;
}

interface ParticleSlot {
  readonly mesh: InstancedMesh;
  active: boolean;
  vx: number;
  vy: number;
  vz: number;
  gravity: number;
  baseScale: number;
  age: number;
  lifetime: number;
}

function lerpNum(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function clampNum(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function wrapAngleRad(a: number): number {
  let out = a;
  while (out > Math.PI) out -= Math.PI * 2;
  while (out < -Math.PI) out += Math.PI * 2;
  return out;
}

function hexToColor3(hex: string): Color3 {
  return Color3.FromHexString(hex);
}

function hexToColor4(hex: string): Color4 {
  const c = Color3.FromHexString(hex);
  return new Color4(c.r, c.g, c.b, 1);
}

function findNamedChildNode(root: TransformNode, suffix: string): TransformNode | null {
  const nodes = root.getChildTransformNodes(false);
  for (const node of nodes) {
    if (
      node.name === suffix ||
      node.name.endsWith(`_${suffix}`) ||
      node.name.endsWith(`.${suffix}`)
    ) {
      node.rotationQuaternion = null;
      return node;
    }
  }
  const descendants: BabylonNode[] = root.getDescendants(false);
  for (const node of descendants) {
    if (
      node instanceof TransformNode &&
      (node.name === suffix || node.name.endsWith(`_${suffix}`) || node.name.endsWith(`.${suffix}`))
    ) {
      node.rotationQuaternion = null;
      return node;
    }
  }
  return null;
}

export interface SquirrelWorldRendererOptions {
  readonly modelLoader?: ModelContainerLoader;
  readonly deferBuild?: boolean;
}

export class SquirrelWorldRenderer {
  private readonly scene: Scene;
  private readonly sim: SquirrelSimulation;
  private readonly catalog: SquirrelModelCatalog;
  private readonly camera: FreeCamera;

  private readonly hemiLight: HemisphericLight;
  private readonly sunLight: DirectionalLight;

  // Persistent GPU resources (survive across level switches; disposed only in dispose())
  private readonly persistentMaterials: StandardMaterial[] = [];
  private readonly persistentMeshes: Mesh[] = [];
  private readonly persistentNodes: TransformNode[] = [];

  // Stage-scoped GPU resources (disposed & rebuilt cleanly on every level switch)
  private builtLevelId: LevelId | null = null;
  private builtLevelHadBossTank = false;
  private readonly stageMaterials: StandardMaterial[] = [];
  private readonly stageMeshes: Mesh[] = [];
  private readonly stageInstances: ModelInstance[] = [];
  private readonly stageNodes: TransformNode[] = [];

  // Lazy shared fallback materials for stage agents (only created when agent.glb isn't loaded yet)
  private agentFbSuitMat: StandardMaterial | null = null;
  private agentFbBossSuitMat: StandardMaterial | null = null;
  private agentFbSkinMat: StandardMaterial | null = null;

  private squirrel: SquirrelRigRefs | null = null;
  private persistentBuilt = false;
  private brownAcornFallbackProto: Mesh | null = null;
  private brownAcornFallbackBuf = new Float32Array(INITIAL_BROWN_ACORN_CAPACITY * 16);
  private brownAcornFallbackCapacity = INITIAL_BROWN_ACORN_CAPACITY;
  private brownAcornModelInstance: ModelInstance | null = null;
  private readonly brownAcornBatches: BrownAcornBatchMesh[] = [];

  private readonly agentVisuals = new Map<number, AgentVisual>();
  private readonly goldenAcornVisuals: GoldenAcornVisual[] = [];
  private readonly weaponPickupVisuals: WeaponPickupVisual[] = [];
  private readonly trashBinVisuals: TrashBinVisual[] = [];
  private readonly propaneVisuals: PropaneVisual[] = [];
  private readonly umbrellaVisuals: UmbrellaVisual[] = [];
  private readonly treeRoots: TransformNode[] = [];
  private readonly treeFallbacks: (Mesh | null)[] = [];
  private readonly shootTargetVisuals: ShootTargetVisual[] = [];
  private readonly slideChuteVisuals: SlideChuteVisual[] = [];
  private readonly movingPlatformVisuals: MovingPlatformVisual[] = [];
  private bossTankVisual: BossTankVisual | null = null;

  // Stage-scoped animated materials/nodes (nulled on disposeStageGeometry)
  private targetRedMat: StandardMaterial | null = null;
  private targetGreenMat: StandardMaterial | null = null;
  private slideDefaultRailMat: StandardMaterial | null = null;
  private slideGoldRailMat: StandardMaterial | null = null;
  private lavaMat: StandardMaterial | null = null;
  private waterMat: StandardMaterial | null = null;
  private flagPennant: Mesh | null = null;
  private skyCloudDeckRoot: TransformNode | null = null;

  private readonly markerAlertMat: StandardMaterial;
  private readonly markerStaggerMat: StandardMaterial;
  private readonly markerBossMat: StandardMaterial;
  private readonly aimLaserMat: StandardMaterial;
  private readonly tracerMat: StandardMaterial;
  private readonly muzzleMat: StandardMaterial;
  private readonly particleMat: StandardMaterial;
  private readonly projRocketMat: StandardMaterial;
  private readonly projTankShellMat: StandardMaterial;
  private readonly projAgentBulletMat: StandardMaterial;
  private readonly expSphereMat: StandardMaterial;
  private readonly expRingMat: StandardMaterial;
  private tracerProto: Mesh | null = null;
  private particleProto: Mesh | null = null;

  private readonly tracers: TracerSlot[] = [];
  private readonly projectileSlots: ProjectileSlot[] = [];
  private readonly explosions: ExplosionSlot[] = [];
  private readonly particles: ParticleSlot[] = [];
  private tracerCursor = 0;
  private explosionCursor = 0;
  private particleCursor = 0;

  private readonly activeAgentIdsScratch = new Set<number>();
  private readonly thirdPersonCamScratch: MutableThirdPersonCameraView = {
    camX: 0,
    camY: 0,
    camZ: 0,
    targetX: 0,
    targetY: 0,
    targetZ: 0,
    pivotX: 0,
    pivotY: 0,
    pivotZ: 0,
    fov: 0.92,
  };
  private readonly clampedCamScratch: MutableVec3 = { x: 0, y: 0, z: 0 };
  private readonly camTargetScratch = new Vector3();
  private readonly camLookScratch = new Vector3();
  private readonly tracerStartScratch = new Vector3();
  private readonly tracerEndScratch = new Vector3();
  private readonly acornScaleScratch = new Vector3(1, 1, 1);
  private readonly acornFallbackScaleScratch = new Vector3(0.62, 0.62, 0.62);
  private readonly acornPosScratch = new Vector3();
  private readonly acornRotScratch = new Quaternion();
  private readonly acornWorldMatScratch = new Matrix();
  private readonly acornTmpMatScratch = new Matrix();
  private readonly acornFinalMatScratch = new Matrix();

  private animClock = 0;
  private screenShake = 0;
  private lastWorldRevision = -1;
  private disposed = false;

  constructor(scene: Scene, sim: SquirrelSimulation, options: SquirrelWorldRendererOptions = {}) {
    this.scene = scene;
    this.sim = sim;
    this.lastWorldRevision = sim.worldRevision;

    // Camera (all input flows through SharedInput; disable Babylon's default camera inputs)
    this.camera = new FreeCamera("squirrel-cam", new Vector3(0, 2.2, -31), scene);
    this.camera.inputs.clear();
    this.camera.minZ = 0.12;
    this.camera.maxZ = 240;
    this.camera.fov = 0.94;
    scene.activeCamera = this.camera;

    // Exactly 2 scene lights (re-tinted per LevelTheme on stage rebuild)
    const hemi = new HemisphericLight("sun-hemi", new Vector3(0.2, 1.0, -0.25), scene);
    hemi.diffuse = new Color3(0.92, 0.96, 1.0);
    hemi.groundColor = new Color3(0.28, 0.36, 0.24);
    hemi.specular = new Color3(0.04, 0.04, 0.05);
    hemi.intensity = 0.54;
    this.hemiLight = hemi;

    const sun = new DirectionalLight("sun-dir", new Vector3(-0.46, -0.82, 0.34), scene);
    sun.diffuse = new Color3(1.0, 0.96, 0.88);
    sun.specular = new Color3(0.22, 0.2, 0.16);
    sun.intensity = 0.72;
    this.sunLight = sun;

    // Shared persistent emissive VFX & marker materials
    this.markerAlertMat = this.createPersistentMat("sq-marker-alert", new Color3(0, 0, 0), {
      emissive: new Color3(1.0, 0.24, 0.18),
      disableLighting: true,
    });
    this.markerStaggerMat = this.createPersistentMat("sq-marker-stagger", new Color3(0, 0, 0), {
      emissive: new Color3(1.0, 0.85, 0.15),
      disableLighting: true,
    });
    this.markerBossMat = this.createPersistentMat("sq-marker-boss", new Color3(0, 0, 0), {
      emissive: new Color3(1.0, 0.72, 0.12),
      disableLighting: true,
    });
    this.aimLaserMat = this.createPersistentMat("sq-aim-laser", new Color3(0, 0, 0), {
      emissive: new Color3(1.0, 0.18, 0.16),
      alpha: 0.78,
      disableLighting: true,
    });
    this.tracerMat = this.createPersistentMat("sq-tracer-mat", new Color3(0, 0, 0), {
      emissive: new Color3(1.0, 0.9, 0.35),
      alpha: 0.92,
      disableLighting: true,
    });
    this.muzzleMat = this.createPersistentMat("sq-muzzle-mat", new Color3(0, 0, 0), {
      emissive: new Color3(1.0, 0.76, 0.18),
      alpha: 0.95,
      disableLighting: true,
    });
    this.particleMat = this.createPersistentMat("sq-particle-mat", new Color3(0, 0, 0), {
      emissive: new Color3(1.0, 0.92, 0.65),
      alpha: 0.88,
      disableLighting: true,
    });
    this.projRocketMat = this.createPersistentMat("sq-proj-rocket-mat", new Color3(0, 0, 0), {
      emissive: new Color3(1.0, 0.45, 0.12),
      disableLighting: true,
    });
    this.projTankShellMat = this.createPersistentMat(
      "sq-proj-tank-shell-mat",
      new Color3(0, 0, 0),
      {
        emissive: new Color3(1.0, 0.34, 0.08),
        disableLighting: true,
      },
    );
    this.projAgentBulletMat = this.createPersistentMat(
      "sq-proj-agent-bullet-mat",
      new Color3(0, 0, 0),
      {
        emissive: new Color3(1.0, 0.2, 0.18),
        disableLighting: true,
      },
    );
    this.expSphereMat = this.createPersistentMat("sq-exp-sphere-mat", new Color3(0, 0, 0), {
      emissive: new Color3(1.0, 0.56, 0.12),
      alpha: 0.85,
      disableLighting: true,
    });
    this.expRingMat = this.createPersistentMat("sq-exp-ring-mat", new Color3(0, 0, 0), {
      emissive: new Color3(1.0, 0.92, 0.55),
      alpha: 0.9,
      disableLighting: true,
    });

    const deferBuild = options.deferBuild === true;

    // Load core .glb models + only stage-exclusive models needed for the initial stage
    this.catalog = new SquirrelModelCatalog(scene, {
      ...(options.modelLoader ? { loader: options.modelLoader } : {}),
      autoLoad: false,
    });

    if (!deferBuild) {
      this.loadAndMountModels(this.getRequiredModelsForLevel(sim.level));

      // Build persistent hero rig, ThinInstance brown acorn batcher, and instanced VFX pools
      this.buildPersistentSystems();

      // Build initial stage biome geometry & stage entities
      this.rebuildStageIfNeeded();

      if (this.catalog.getLoadedCount() > 0) {
        this.populatePersistentModels();
        this.populateStageModels();
      }

      this.update(0);
    }
  }

  getCamera(): FreeCamera {
    return this.camera;
  }

  getInitialModelCount(): number {
    return this.getRequiredModelsForLevel(this.sim.level).length;
  }

  startInitialModelLoad(
    options?: Omit<ModelCatalogLoadOptions<SquirrelModelId>, "ids">,
  ): ConcurrentQueueHandle<SquirrelModelId> {
    return this.catalog.load({
      ids: this.getRequiredModelsForLevel(this.sim.level),
      ...options,
    });
  }

  private loadAndMountModels(ids: readonly SquirrelModelId[]): void {
    void this.catalog.load({ ids }).promise.then((completed) => {
      if (!completed || this.disposed || !this.persistentBuilt) {
        return;
      }
      if (!this.sim.level.bossTank && this.catalog.isLoaded("boss-tank")) {
        this.catalog.unload("boss-tank");
      }
      this.populatePersistentModels();
      if (this.builtLevelId !== null) {
        this.populateStageModels();
      }
    });
  }

  buildPersistentSystems(): void {
    if (this.disposed || this.persistentBuilt) {
      return;
    }
    this.persistentBuilt = true;
    this.squirrel = this.createSquirrelRig();
    this.buildBrownAcornPool();
    const vfxProtos = this.buildVfxPools();
    this.tracerProto = vfxProtos.tracerProto;
    this.particleProto = vfxProtos.particleProto;
  }

  buildInitialStageAndPopulateModels(): void {
    if (this.disposed) {
      return;
    }
    this.buildPersistentSystems();
    this.rebuildStageIfNeeded(true);
    if (this.catalog.getLoadedCount() > 0) {
      this.populatePersistentModels();
      this.populateStageModels();
    }
  }

  runShaderWarmup(isCancelled?: () => boolean): void {
    if (this.disposed || this.scene.isDisposed || !this.persistentBuilt) {
      return;
    }
    this.update(0);
    runWideFovShaderWarmup(this.scene, this.camera, {
      warmupFov: 1.55,
      poses: SQUIRREL_WARMUP_POSES,
      ...(isCancelled ? { isCancelled } : {}),
      onAfterRestore: () => {
        this.animClock = 0;
        this.update(0);
      },
    });
  }

  private getRequiredModelsForLevel(level: LevelDefinition): SquirrelModelId[] {
    const ids: SquirrelModelId[] = [...CORE_MODEL_IDS];
    if (level.oakTrees.length > 0) {
      ids.push("oak-tree");
    }
    if (level.bossTank !== null) {
      ids.push("boss-tank");
    }
    return ids;
  }

  areModelsReady(): boolean {
    return this.catalog.isReady();
  }

  getLoadedModelCount(): number {
    return this.catalog.getLoadedCount();
  }

  getTotalModelCount(): number {
    return this.catalog.getTotalCount();
  }

  getBuiltLevelId(): LevelId | null {
    return this.builtLevelId;
  }

  private createMatInternal(
    name: string,
    diffuse: Color3,
    targetList: StandardMaterial[],
    opts: {
      readonly emissive?: Color3;
      readonly specular?: Color3;
      readonly alpha?: number;
      readonly disableLighting?: boolean;
      readonly backFaceCulling?: boolean;
      readonly dynamic?: boolean;
    } = {},
  ): StandardMaterial {
    const mat = new StandardMaterial(name, this.scene);
    mat.diffuseColor = diffuse;
    mat.specularColor = opts.specular ?? new Color3(0.04, 0.04, 0.04);
    if (opts.emissive) {
      mat.emissiveColor = opts.emissive;
    }
    if (opts.alpha !== undefined) {
      mat.alpha = opts.alpha;
    }
    if (opts.disableLighting) {
      mat.disableLighting = true;
    }
    if (opts.backFaceCulling !== undefined) {
      mat.backFaceCulling = opts.backFaceCulling;
    }
    mat.maxSimultaneousLights = MAX_LIGHTS;
    if (!opts.dynamic) {
      mat.freeze();
    }
    targetList.push(mat);
    return mat;
  }

  private createPersistentMat(
    name: string,
    diffuse: Color3,
    opts: {
      readonly emissive?: Color3;
      readonly specular?: Color3;
      readonly alpha?: number;
      readonly disableLighting?: boolean;
      readonly backFaceCulling?: boolean;
      readonly dynamic?: boolean;
    } = {},
  ): StandardMaterial {
    return this.createMatInternal(name, diffuse, this.persistentMaterials, opts);
  }

  private createStageMat(
    name: string,
    diffuse: Color3,
    opts: {
      readonly emissive?: Color3;
      readonly specular?: Color3;
      readonly alpha?: number;
      readonly disableLighting?: boolean;
      readonly backFaceCulling?: boolean;
      readonly dynamic?: boolean;
    } = {},
  ): StandardMaterial {
    return this.createMatInternal(name, diffuse, this.stageMaterials, opts);
  }

  private freezeHierarchy(root: TransformNode): void {
    root.computeWorldMatrix(true);
    root.freezeWorldMatrix();
    for (const child of root.getChildTransformNodes(false)) {
      child.computeWorldMatrix(true);
      child.freezeWorldMatrix();
    }
    for (const mesh of root.getChildMeshes(false)) {
      mesh.computeWorldMatrix(true);
      mesh.freezeWorldMatrix();
    }
  }

  private registerStageMesh(mesh: Mesh, material: StandardMaterial, freeze = true): Mesh {
    mesh.material = material;
    mesh.isPickable = false;
    if (freeze) {
      mesh.freezeWorldMatrix();
    }
    this.stageMeshes.push(mesh);
    return mesh;
  }

  private buildStageThinBoxBatch(
    name: string,
    matrices: readonly Matrix[],
    material: StandardMaterial,
    parent?: TransformNode,
  ): Mesh | null {
    if (matrices.length === 0) return null;
    const mesh = CreateBox(name, { size: 1 }, this.scene);
    const buf = new Float32Array(matrices.length * 16);
    for (let i = 0; i < matrices.length; i += 1) {
      matrices[i]?.copyToArray(buf, i * 16);
    }
    mesh.thinInstanceSetBuffer("matrix", buf, 16, true);
    mesh.thinInstanceRefreshBoundingInfo(false);
    if (parent) {
      mesh.parent = parent;
    }
    return this.registerStageMesh(mesh, material, !parent);
  }

  private applyLevelTheme(theme: LevelTheme): void {
    this.scene.clearColor = hexToColor4(theme.skyHex);
    this.scene.fogMode = Scene.FOGMODE_LINEAR;
    this.scene.fogColor = hexToColor3(theme.fogHex);
    this.scene.fogStart = theme.fogStart;
    this.scene.fogEnd = theme.fogEnd;
    this.scene.ambientColor = hexToColor3(theme.ambientHex);

    this.hemiLight.diffuse = hexToColor3(theme.hemiDiffuseHex);
    this.hemiLight.groundColor = hexToColor3(theme.hemiGroundHex);
    this.hemiLight.intensity = theme.hemiIntensity;

    this.sunLight.direction.set(theme.sunDir[0], theme.sunDir[1], theme.sunDir[2]);
    this.sunLight.diffuse = hexToColor3(theme.sunDiffuseHex);
    this.sunLight.intensity = theme.sunIntensity;
  }

  private disposeStageGeometry(): void {
    // Dispose ModelInstances first so AssetContainer instances detach cleanly
    for (const vis of this.agentVisuals.values()) {
      vis.modelInstance?.dispose();
      vis.weaponInstance?.dispose();
    }
    this.agentVisuals.clear();

    for (const gVis of this.goldenAcornVisuals) {
      gVis.modelInstance?.dispose();
    }
    this.goldenAcornVisuals.length = 0;

    for (const wp of this.weaponPickupVisuals) {
      wp.modelInstance?.dispose();
    }
    this.weaponPickupVisuals.length = 0;

    for (const bin of this.trashBinVisuals) {
      bin.modelInstance?.dispose();
    }
    this.trashBinVisuals.length = 0;

    if (this.bossTankVisual) {
      this.bossTankVisual.modelInstance?.dispose();
      this.bossTankVisual = null;
    }

    for (const inst of this.stageInstances) {
      inst.dispose();
    }
    this.stageInstances.length = 0;

    // Dispose stage meshes & root nodes
    for (const mesh of this.stageMeshes) {
      if (!mesh.isDisposed()) {
        mesh.dispose();
      }
    }
    this.stageMeshes.length = 0;

    for (const node of this.stageNodes) {
      if (!node.isDisposed()) {
        node.dispose();
      }
    }
    this.stageNodes.length = 0;

    for (const mat of this.stageMaterials) {
      mat.dispose();
    }
    this.stageMaterials.length = 0;

    this.propaneVisuals.length = 0;
    this.umbrellaVisuals.length = 0;
    this.treeRoots.length = 0;
    this.treeFallbacks.length = 0;
    this.shootTargetVisuals.length = 0;
    this.slideChuteVisuals.length = 0;
    this.movingPlatformVisuals.length = 0;

    this.targetRedMat = null;
    this.targetGreenMat = null;
    this.slideDefaultRailMat = null;
    this.slideGoldRailMat = null;
    this.lavaMat = null;
    this.waterMat = null;
    this.flagPennant = null;
    this.skyCloudDeckRoot = null;
    this.agentFbSuitMat = null;
    this.agentFbBossSuitMat = null;
    this.agentFbSkinMat = null;
  }

  private rebuildStageIfNeeded(skipLazyStageModels = false): void {
    if (this.sim.levelId === this.builtLevelId) {
      return;
    }
    const level = this.sim.level;
    const prevHadBossTank = this.builtLevelHadBossTank;
    this.builtLevelId = level.id;
    this.builtLevelHadBossTank = level.bossTank !== null;
    this.resetTransientVfx();
    this.disposeStageGeometry();

    // Release Stage 5's Boss Tank AssetContainer from VRAM when leaving Stage 5
    if (prevHadBossTank && !level.bossTank) {
      this.catalog.unload("boss-tank");
    }

    this.applyLevelTheme(level.theme);
    this.buildBiomeBackdrop(level);
    this.buildStageSolids(level.solids);
    this.buildStageEntities(level);

    if (this.catalog.getLoadedCount() > 0) {
      this.populateStageModels();
    }

    if (skipLazyStageModels) {
      return;
    }

    // Lazy-load stage-exclusive .glb models (oak-tree for Stages 1 & 3, boss-tank for Stage 5) on demand
    const missingStageModels: SquirrelModelId[] = [];
    if (level.oakTrees.length > 0 && !this.catalog.isLoaded("oak-tree")) {
      missingStageModels.push("oak-tree");
    }
    if (level.bossTank !== null && !this.catalog.isLoaded("boss-tank")) {
      missingStageModels.push("boss-tank");
    }
    if (missingStageModels.length > 0) {
      this.loadAndMountModels(missingStageModels);
    }
  }

  private buildBiomeBackdrop(level: LevelDefinition): void {
    switch (level.theme.biome) {
      case "suburb":
        this.buildSuburbBackdrop(level);
        break;
      case "bunker":
        this.buildBunkerBackdrop(level);
        break;
      case "waterpark":
        this.buildWaterparkBackdrop(level);
        break;
      case "sky":
        this.buildSkyBackdrop();
        break;
      case "hangar":
        this.buildHangarBackdrop(level);
        break;
    }
  }

  private buildSkyCloudsAndSun(
    cloudSpecs: readonly (readonly [number, number, number, number])[],
    sunPos: readonly [number, number, number],
  ): void {
    const cloudMat = this.createStageMat("sq-clouds-mat", new Color3(0, 0, 0), {
      emissive: new Color3(0.98, 0.99, 1.0),
      disableLighting: true,
    });
    const cloudMats: Matrix[] = [];
    for (const [cx, cy, cz, sc] of cloudSpecs) {
      cloudMats.push(
        Matrix.Compose(
          new Vector3(10 * sc, 2.8 * sc, 4.6 * sc),
          Quaternion.Identity(),
          new Vector3(cx, cy, cz),
        ),
        Matrix.Compose(
          new Vector3(6.2 * sc, 3.2 * sc, 4.0 * sc),
          Quaternion.Identity(),
          new Vector3(cx - 2.4 * sc, cy + 1.1 * sc, cz + 0.4),
        ),
        Matrix.Compose(
          new Vector3(5.6 * sc, 2.6 * sc, 3.6 * sc),
          Quaternion.Identity(),
          new Vector3(cx + 2.8 * sc, cy + 0.8 * sc, cz - 0.3),
        ),
      );
    }
    this.buildStageThinBoxBatch("sq-sky-clouds", cloudMats, cloudMat);

    const sunMat = this.createStageMat("sq-sun-disc-mat", new Color3(0, 0, 0), {
      emissive: new Color3(1.0, 0.95, 0.72),
      disableLighting: true,
    });
    const sunOrb = CreateSphere("sq-sun-orb", { diameter: 9.5, segments: 10 }, this.scene);
    sunOrb.position.set(sunPos[0], sunPos[1], sunPos[2]);
    this.registerStageMesh(sunOrb, sunMat);
  }

  private buildSuburbBackdrop(level: LevelDefinition): void {
    const scene = this.scene;
    const halfSize = level.arenaHalfSize;

    // Outer distant suburban grass skirt so horizon stays green
    const skirtMat = this.createStageMat("sq-skirt-mat", hexToColor3("#428a32"), {
      specular: Color3.Black(),
    });
    const skirt = CreateGround(
      "sq-outer-lawn",
      { width: 240, height: 240, subdivisions: 2 },
      scene,
    );
    skirt.position.y = -0.04;
    this.registerStageMesh(skirt, skirtMat);

    // Vibrant manicured inner suburban lawn (84 m x 84 m)
    const lawnMat = this.createStageMat("sq-lawn-mat", hexToColor3("#4ea33b"), {
      specular: Color3.Black(),
    });
    const lawn = CreateGround(
      "sq-main-lawn",
      { width: halfSize * 2, height: halfSize * 2, subdivisions: 2 },
      scene,
    );
    lawn.position.y = 0;
    this.registerStageMesh(lawn, lawnMat);

    // Crisp sunlit suburban asphalt cul-de-sac road + South Avenue + sidewalks + curbs
    const roadMat = this.createStageMat("sq-road-mat", hexToColor3("#7a8391"), {
      specular: Color3.Black(),
    });
    const curbMat = this.createStageMat("sq-curb-mat", hexToColor3("#c9d1dc"), {
      specular: Color3.Black(),
    });
    const drivewayMat = this.createStageMat("sq-driveway-mat", hexToColor3("#b5beca"), {
      specular: Color3.Black(),
    });

    const southAve = CreateBox("sq-south-ave", { width: 11.4, height: 0.04, depth: 32.0 }, scene);
    southAve.position.set(0, 0.012, -26.0);
    this.registerStageMesh(southAve, roadMat);

    for (const sx of [-1, 1]) {
      const walk = CreateBox(
        `sq-ave-walk-${String(sx)}`,
        { width: 2.0, height: 0.08, depth: 30.5 },
        scene,
      );
      walk.position.set(sx * 6.7, 0.036, -26.5);
      this.registerStageMesh(walk, curbMat);
    }

    const culSidewalk = CreateDisc("sq-cul-sidewalk", { radius: 13.4, tessellation: 40 }, scene);
    culSidewalk.rotation.x = Math.PI / 2;
    culSidewalk.position.set(0, 0.015, 0);
    this.registerStageMesh(culSidewalk, curbMat);

    const culRoad = CreateDisc("sq-cul-road", { radius: 12.1, tessellation: 40 }, scene);
    culRoad.rotation.x = Math.PI / 2;
    culRoad.position.set(0, 0.025, 0);
    this.registerStageMesh(culRoad, roadMat);

    const islandCurb = CreateDisc("sq-island-curb", { radius: 6.5, tessellation: 32 }, scene);
    islandCurb.rotation.x = Math.PI / 2;
    islandCurb.position.set(0, 0.034, 0);
    this.registerStageMesh(islandCurb, curbMat);

    const islandLawn = CreateDisc("sq-island-lawn", { radius: 6.1, tessellation: 32 }, scene);
    islandLawn.rotation.x = Math.PI / 2;
    islandLawn.position.set(0, 0.042, 0);
    this.registerStageMesh(islandLawn, lawnMat);

    const gazeboPlaza = CreateBox(
      "sq-gazebo-plaza",
      { width: 11.2, height: 0.04, depth: 11.2 },
      scene,
    );
    gazeboPlaza.position.set(0, 0.045, 0);
    this.registerStageMesh(gazeboPlaza, drivewayMat);

    const driveways: readonly { x: number; z: number; w: number; d: number }[] = [
      { x: -13.5, z: -10.0, w: 6.8, d: 4.8 },
      { x: 13.0, z: -8.0, w: 6.6, d: 4.8 },
      { x: -15.5, z: 14.5, w: 5.4, d: 7.4 },
      { x: 20.5, z: 13.5, w: 7.6, d: 6.4 },
    ];
    for (let i = 0; i < driveways.length; i += 1) {
      const dw = driveways[i];
      if (!dw) continue;
      const slab = CreateBox(
        `sq-driveway-${String(i)}`,
        { width: dw.w, height: 0.045, depth: dw.d },
        scene,
      );
      slab.position.set(dw.x, 0.02, dw.z);
      this.registerStageMesh(slab, drivewayMat);
    }

    const stripeMat = this.createStageMat("sq-lane-stripe-mat", hexToColor3("#ffffff"), {
      emissive: new Color3(0.95, 0.92, 0.78),
      disableLighting: true,
    });
    const dashMats: Matrix[] = [];
    for (let z = -39; z <= -14; z += 4.2) {
      dashMats.push(
        Matrix.Compose(
          new Vector3(0.22, 0.015, 2.0),
          Quaternion.Identity(),
          new Vector3(0, 0.036, z),
        ),
      );
    }
    this.buildStageThinBoxBatch("sq-lane-dashes", dashMats, stripeMat);

    const borderFenceMat = this.createStageMat("sq-perim-fence-mat", hexToColor3("#f3f5f8"));
    const edge = halfSize + 0.25;
    const perimMats: Matrix[] = [
      Matrix.Compose(
        new Vector3(halfSize * 2, 0.95, 0.32),
        Quaternion.Identity(),
        new Vector3(0, 0.475, edge),
      ),
      Matrix.Compose(
        new Vector3(halfSize * 2, 0.95, 0.32),
        Quaternion.Identity(),
        new Vector3(0, 0.475, -edge),
      ),
      Matrix.Compose(
        new Vector3(0.32, 0.95, halfSize * 2),
        Quaternion.Identity(),
        new Vector3(edge, 0.475, 0),
      ),
      Matrix.Compose(
        new Vector3(0.32, 0.95, halfSize * 2),
        Quaternion.Identity(),
        new Vector3(-edge, 0.475, 0),
      ),
    ];
    this.buildStageThinBoxBatch("sq-perim-fence", perimMats, borderFenceMat);

    // Distant lush green low-poly neighborhood treeline ring
    const distantTreeMat = this.createStageMat("sq-distant-trees-mat", hexToColor3("#3f8a36"));
    const treeMats: Matrix[] = [];
    let seed = 424242;
    const nextRand = (): number => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    const ringDist = halfSize + 7.5;
    for (let pos = -halfSize - 8; pos <= halfSize + 8; pos += 5.4) {
      for (const [tx, tz] of [
        [pos, ringDist],
        [pos, -ringDist],
        [ringDist, pos],
        [-ringDist, pos],
      ] as const) {
        if (Math.abs(tx) < 9.5 && tz < -halfSize) continue;
        const h = 6.2 + nextRand() * 4.5;
        const w = 3.2 + nextRand() * 1.8;
        treeMats.push(
          Matrix.Compose(
            new Vector3(w, h, w),
            Quaternion.FromEulerAngles(0, nextRand() * Math.PI, 0),
            new Vector3(tx + (nextRand() - 0.5) * 2.2, h * 0.5, tz + (nextRand() - 0.5) * 2.2),
          ),
        );
      }
    }
    if (treeMats.length > 0) {
      const cone = CreateCylinder(
        "sq-distant-treeline",
        { height: 1, diameterTop: 0.14, diameterBottom: 1.0, tessellation: 6 },
        scene,
      );
      const buf = new Float32Array(treeMats.length * 16);
      for (let i = 0; i < treeMats.length; i += 1) {
        treeMats[i]?.copyToArray(buf, i * 16);
      }
      cone.thinInstanceSetBuffer("matrix", buf, 16, true);
      cone.thinInstanceRefreshBoundingInfo(false);
      this.registerStageMesh(cone, distantTreeMat);
    }

    this.buildSkyCloudsAndSun(
      [
        [-32, 34, 46, 1.3],
        [26, 38, 52, 1.5],
        [-55, 30, -10, 1.2],
        [56, 32, -8, 1.35],
        [0, 40, 62, 1.6],
        [-28, 36, -54, 1.2],
        [34, 34, -50, 1.25],
      ],
      [52, 68, -42],
    );
  }

  private buildBunkerBackdrop(level: LevelDefinition): void {
    const scene = this.scene;
    const half = level.arenaHalfSize;

    // Glowing molten orange lava floor at y = 0 (emissive animates per frame)
    const lavaMat = this.createStageMat("sq-bunker-lava-mat", new Color3(0, 0, 0), {
      emissive: hexToColor3("#ff5a1f"),
      disableLighting: true,
      dynamic: true,
    });
    this.lavaMat = lavaMat;
    const lavaFloor = CreateGround(
      "sq-bunker-lava-floor",
      { width: half * 2 + 12, height: half * 2 + 12, subdivisions: 2 },
      scene,
    );
    lavaFloor.position.y = 0;
    this.registerStageMesh(lavaFloor, lavaMat);

    // Bright yellow-orange magma glow veins + dark cooled basalt crust strips across the lava floor
    const magmaBrightMat = this.createStageMat("sq-bunker-magma-veins", new Color3(0, 0, 0), {
      emissive: hexToColor3("#ffb703"),
      disableLighting: true,
    });
    const crustMat = this.createStageMat("sq-bunker-crust-mat", hexToColor3("#3a1b16"), {
      emissive: new Color3(0.18, 0.04, 0.01),
    });
    const veinMats: Matrix[] = [];
    const crustMats: Matrix[] = [];
    for (let pos = -half + 4; pos <= half - 4; pos += 8) {
      veinMats.push(
        Matrix.Compose(
          new Vector3(half * 2, 0.03, 0.45),
          Quaternion.Identity(),
          new Vector3(0, 0.02, pos),
        ),
        Matrix.Compose(
          new Vector3(0.45, 0.03, half * 2),
          Quaternion.Identity(),
          new Vector3(pos, 0.02, 0),
        ),
      );
      crustMats.push(
        Matrix.Compose(
          new Vector3(3.6, 0.06, 2.8),
          Quaternion.FromEulerAngles(0, pos * 0.27, 0),
          new Vector3(pos + 2.5, 0.03, -pos * 0.7),
        ),
      );
    }
    this.buildStageThinBoxBatch("sq-bunker-lava-veins", veinMats, magmaBrightMat);
    this.buildStageThinBoxBatch("sq-bunker-lava-crust", crustMats, crustMat);

    // Industrial dark concrete enclosure walls, heavy columns & overhead steel rafters
    const wallMat = this.createStageMat("sq-bunker-outer-wall", hexToColor3("#334155"));
    const steelMat = this.createStageMat("sq-bunker-steel", hexToColor3("#475569"));
    const amberLightMat = this.createStageMat("sq-bunker-amber-lights", new Color3(0, 0, 0), {
      emissive: hexToColor3("#fb923c"),
      disableLighting: true,
    });
    const hazardMat = this.createStageMat("sq-bunker-hazard-band", hexToColor3("#facc15"), {
      emissive: new Color3(0.28, 0.22, 0.02),
    });

    const wallEdge = half + 1.2;
    const wallH = 19.0;
    const wallSpan = half * 2 + 3.0;
    const outerWalls: Matrix[] = [
      Matrix.Compose(
        new Vector3(wallSpan, wallH, 1.4),
        Quaternion.Identity(),
        new Vector3(0, wallH * 0.5, wallEdge),
      ),
      Matrix.Compose(
        new Vector3(wallSpan, wallH, 1.4),
        Quaternion.Identity(),
        new Vector3(0, wallH * 0.5, -wallEdge),
      ),
      Matrix.Compose(
        new Vector3(1.4, wallH, wallSpan),
        Quaternion.Identity(),
        new Vector3(wallEdge, wallH * 0.5, 0),
      ),
      Matrix.Compose(
        new Vector3(1.4, wallH, wallSpan),
        Quaternion.Identity(),
        new Vector3(-wallEdge, wallH * 0.5, 0),
      ),
    ];
    this.buildStageThinBoxBatch("sq-bunker-perimeter", outerWalls, wallMat);

    const rafterMats: Matrix[] = [];
    const lightMats: Matrix[] = [];
    const hazardMats: Matrix[] = [];
    for (let z = -half + 6; z <= half - 6; z += 10) {
      // Overhead steel ceiling beams spanning X
      rafterMats.push(
        Matrix.Compose(
          new Vector3(wallSpan, 0.9, 0.9),
          Quaternion.Identity(),
          new Vector3(0, 17.6, z),
        ),
      );
      // Side buttress columns
      for (const sx of [-1, 1]) {
        rafterMats.push(
          Matrix.Compose(
            new Vector3(1.4, 18.0, 1.4),
            Quaternion.Identity(),
            new Vector3(sx * (wallEdge - 0.8), 9.0, z),
          ),
        );
      }
      // Overhead amber industrial ceiling strip lights
      for (const lx of [-18, 0, 18]) {
        lightMats.push(
          Matrix.Compose(
            new Vector3(6.2, 0.22, 0.45),
            Quaternion.Identity(),
            new Vector3(lx, 17.0, z),
          ),
        );
      }
    }
    // Perimeter yellow hazard band along bunker walls
    for (const sz of [-1, 1]) {
      hazardMats.push(
        Matrix.Compose(
          new Vector3(wallSpan - 1.5, 0.45, 0.16),
          Quaternion.Identity(),
          new Vector3(0, 2.2, sz * (wallEdge - 0.72)),
        ),
      );
    }
    for (const sx of [-1, 1]) {
      hazardMats.push(
        Matrix.Compose(
          new Vector3(0.16, 0.45, wallSpan - 1.5),
          Quaternion.Identity(),
          new Vector3(sx * (wallEdge - 0.72), 2.2, 0),
        ),
      );
    }
    this.buildStageThinBoxBatch("sq-bunker-rafters", rafterMats, steelMat);
    this.buildStageThinBoxBatch("sq-bunker-lights", lightMats, amberLightMat);
    this.buildStageThinBoxBatch("sq-bunker-wall-hazard", hazardMats, hazardMat);
  }

  private buildWaterparkBackdrop(level: LevelDefinition): void {
    const scene = this.scene;
    const half = level.arenaHalfSize;

    // Distant warm resort sand perimeter skirt
    const sandMat = this.createStageMat("sq-wp-sand-mat", hexToColor3("#e9d5a1"), {
      specular: Color3.Black(),
    });
    const sandSkirt = CreateGround(
      "sq-wp-sand-skirt",
      { width: 240, height: 240, subdivisions: 2 },
      scene,
    );
    sandSkirt.position.y = -0.05;
    this.registerStageMesh(sandSkirt, sandMat);

    // Shimmering bright turquoise resort pool surface at y = 0 (emissive animates per frame)
    const waterMat = this.createStageMat("sq-wp-water-mat", hexToColor3("#18b8d8"), {
      emissive: new Color3(0.06, 0.3, 0.42),
      specular: new Color3(0.55, 0.88, 0.98),
      dynamic: true,
    });
    this.waterMat = waterMat;
    const pool = CreateGround(
      "sq-wp-pool-water",
      { width: half * 2, height: half * 2, subdivisions: 2 },
      scene,
    );
    pool.position.y = 0;
    this.registerStageMesh(pool, waterMat);

    // Crisp white resort pool coping border wall around the perimeter
    const copingMat = this.createStageMat("sq-wp-coping-mat", hexToColor3("#f8fafc"));
    const edge = half + 0.6;
    const copingMats: Matrix[] = [
      Matrix.Compose(
        new Vector3(half * 2 + 2.4, 1.0, 1.2),
        Quaternion.Identity(),
        new Vector3(0, 0.5, edge),
      ),
      Matrix.Compose(
        new Vector3(half * 2 + 2.4, 1.0, 1.2),
        Quaternion.Identity(),
        new Vector3(0, 0.5, -edge),
      ),
      Matrix.Compose(
        new Vector3(1.2, 1.0, half * 2 + 2.4),
        Quaternion.Identity(),
        new Vector3(edge, 0.5, 0),
      ),
      Matrix.Compose(
        new Vector3(1.2, 1.0, half * 2 + 2.4),
        Quaternion.Identity(),
        new Vector3(-edge, 0.5, 0),
      ),
    ];
    this.buildStageThinBoxBatch("sq-wp-pool-coping", copingMats, copingMat);

    // Bright white floating water ripple rings around pool rings and slide splash zones
    const rippleMat = this.createStageMat("sq-wp-ripple-mat", new Color3(0, 0, 0), {
      emissive: new Color3(0.88, 0.98, 1.0),
      alpha: 0.64,
      disableLighting: true,
    });
    const rippleSpots: { x: number; z: number; r: number }[] = [];
    for (const umb of level.umbrellas) {
      if (umb.visualKind === "pool-ring") {
        rippleSpots.push({ x: umb.x, z: umb.z, r: umb.radius * 2.55 });
      }
    }
    for (const chute of level.slideChutes) {
      rippleSpots.push({ x: chute.endX, z: chute.endZ, r: 4.4 });
    }
    if (rippleSpots.length > 0) {
      const rippleBatch = CreateTorus(
        "sq-wp-ripples",
        { diameter: 1.0, thickness: 0.032, tessellation: 24 },
        scene,
      );
      const buf = new Float32Array(rippleSpots.length * 16);
      for (let i = 0; i < rippleSpots.length; i += 1) {
        const spot = rippleSpots[i];
        if (!spot) continue;
        Matrix.Compose(
          new Vector3(spot.r, 0.18, spot.r),
          Quaternion.Identity(),
          new Vector3(spot.x, 0.04, spot.z),
        ).copyToArray(buf, i * 16);
      }
      rippleBatch.thinInstanceSetBuffer("matrix", buf, 16, true);
      rippleBatch.thinInstanceRefreshBoundingInfo(false);
      this.registerStageMesh(rippleBatch, rippleMat);
    }

    this.buildSkyCloudsAndSun(
      [
        [-34, 34, 48, 1.4],
        [30, 38, 52, 1.5],
        [-54, 32, -8, 1.3],
        [54, 34, -12, 1.4],
        [0, 42, 64, 1.7],
      ],
      [48, 66, -40],
    );
  }

  private buildSkyBackdrop(): void {
    const scene = this.scene;

    // Upper stratosphere clouds & bright golden sun
    this.buildSkyCloudsAndSun(
      [
        [-38, 36, 48, 1.5],
        [32, 40, 56, 1.65],
        [-58, 32, 4, 1.35],
        [58, 34, -4, 1.4],
        [0, 44, 68, 1.8],
        [-30, 38, -52, 1.3],
      ],
      [46, 62, -46],
    );

    // Drifting low-poly fluffy white cloud sea far below the sky islands (y = -9..-5)
    const cloudDeckRoot = new TransformNode("sq-sky-cloud-deck", scene);
    this.stageNodes.push(cloudDeckRoot);
    this.skyCloudDeckRoot = cloudDeckRoot;

    const lowerCloudMat = this.createStageMat("sq-sky-lower-clouds-mat", hexToColor3("#ffffff"), {
      emissive: new Color3(0.62, 0.76, 0.92),
    });
    const puffMats: Matrix[] = [];
    let seed = 918273;
    const nextRand = (): number => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    for (let i = 0; i < 42; i += 1) {
      const cx = (nextRand() - 0.5) * 124;
      const cz = (nextRand() - 0.5) * 124;
      const cy = -6.8 + nextRand() * 3.8;
      const sc = 0.95 + nextRand() * 1.4;
      puffMats.push(
        Matrix.Compose(
          new Vector3(11.5 * sc, 2.6 * sc, 6.2 * sc),
          Quaternion.FromEulerAngles(0, nextRand() * Math.PI, 0),
          new Vector3(cx, cy, cz),
        ),
        Matrix.Compose(
          new Vector3(6.8 * sc, 2.8 * sc, 5.0 * sc),
          Quaternion.Identity(),
          new Vector3(cx + 2.8 * sc, cy + 0.9 * sc, cz - 0.6),
        ),
      );
    }
    this.buildStageThinBoxBatch("sq-sky-cloud-puffs", puffMats, lowerCloudMat, cloudDeckRoot);
  }

  private buildHangarBackdrop(level: LevelDefinition): void {
    const scene = this.scene;
    const half = level.arenaHalfSize;

    // Industrial dark concrete military hangar floor at y = 0
    const floorMat = this.createStageMat("sq-hangar-floor-mat", hexToColor3("#3b4452"), {
      specular: new Color3(0.14, 0.14, 0.16),
    });
    const floor = CreateGround(
      "sq-hangar-floor",
      { width: half * 2 + 4, height: half * 2 + 4, subdivisions: 2 },
      scene,
    );
    floor.position.y = 0;
    this.registerStageMesh(floor, floorMat);

    // Painted yellow/black octagonal/circular hazard patrol track & outer warning ring
    const hazardYellowMat = this.createStageMat("sq-hangar-hazard-yellow", new Color3(0, 0, 0), {
      emissive: hexToColor3("#facc15"),
      disableLighting: true,
    });
    const hazardDarkMat = this.createStageMat("sq-hangar-hazard-dark", hexToColor3("#111827"), {
      specular: Color3.Black(),
    });
    const yellowTrackMats: Matrix[] = [];
    const darkTrackMats: Matrix[] = [];
    const segments = 24;
    for (let i = 0; i < segments; i += 1) {
      const ang = (i / segments) * Math.PI * 2;
      const rot = Quaternion.FromEulerAngles(0, -ang, 0);
      const isYellow = i % 2 === 0;
      const targetList = isYellow ? yellowTrackMats : darkTrackMats;
      // Inner and outer patrol track curb strips framing Tank's r = 9.5 m orbit
      for (const r of [7.2, 11.8, 17.0]) {
        const arcLen = ((Math.PI * 2 * r) / segments) * 0.92;
        targetList.push(
          Matrix.Compose(
            new Vector3(0.45, 0.024, arcLen),
            rot,
            new Vector3(Math.cos(ang) * r, 0.015, Math.sin(ang) * r),
          ),
        );
      }
    }
    this.buildStageThinBoxBatch("sq-hangar-track-yellow", yellowTrackMats, hazardYellowMat);
    this.buildStageThinBoxBatch("sq-hangar-track-dark", darkTrackMats, hazardDarkMat);

    // Warm golden overhead spotlight pool discs on the hangar floor
    const spotPoolMat = this.createStageMat("sq-hangar-spot-pool", new Color3(0, 0, 0), {
      emissive: hexToColor3("#fde68a"),
      alpha: 0.24,
      disableLighting: true,
    });
    const spotPositions: readonly (readonly [number, number, number])[] = [
      [0, 0, 10.5],
      [-9.5, -9.5, 7.2],
      [9.5, -9.5, 7.2],
      [-9.5, 9.5, 7.2],
      [9.5, 9.5, 7.2],
    ];
    if (spotPositions.length > 0) {
      const spotBatch = CreateDisc("sq-hangar-spots", { radius: 1.0, tessellation: 28 }, scene);
      const spotRot = Quaternion.FromEulerAngles(Math.PI * 0.5, 0, 0);
      const buf = new Float32Array(spotPositions.length * 16);
      for (let i = 0; i < spotPositions.length; i += 1) {
        const sp = spotPositions[i];
        if (!sp) continue;
        Matrix.Compose(
          new Vector3(sp[2], sp[2], 1),
          spotRot,
          new Vector3(sp[0], 0.025, sp[1]),
        ).copyToArray(buf, i * 16);
      }
      spotBatch.thinInstanceSetBuffer("matrix", buf, 16, true);
      spotBatch.thinInstanceRefreshBoundingInfo(false);
      this.registerStageMesh(spotBatch, spotPoolMat);
    }

    // Overhead dark steel roof trusses & warm amber hangar ceiling fixtures
    const trussMat = this.createStageMat("sq-hangar-truss-mat", hexToColor3("#2f3846"));
    const lampMat = this.createStageMat("sq-hangar-lamp-mat", new Color3(0, 0, 0), {
      emissive: hexToColor3("#ffdf9e"),
      disableLighting: true,
    });
    const trussMats: Matrix[] = [];
    const lampMats: Matrix[] = [];
    const span = half * 2;
    for (let z = -24; z <= 24; z += 12) {
      trussMats.push(
        Matrix.Compose(
          new Vector3(span, 0.85, 0.85),
          Quaternion.Identity(),
          new Vector3(0, 13.8, z),
        ),
      );
      for (const sx of [-1, 1]) {
        trussMats.push(
          Matrix.Compose(
            new Vector3(1.1, 14.0, 1.1),
            Quaternion.Identity(),
            new Vector3(sx * 30.2, 7.0, z),
          ),
        );
      }
      for (const lx of [-14, 0, 14]) {
        lampMats.push(
          Matrix.Compose(
            new Vector3(5.4, 0.24, 0.55),
            Quaternion.Identity(),
            new Vector3(lx, 13.2, z),
          ),
        );
      }
    }
    this.buildStageThinBoxBatch("sq-hangar-trusses", trussMats, trussMat);
    this.buildStageThinBoxBatch("sq-hangar-lamps", lampMats, lampMat);
  }

  private buildStageSolids(solids: readonly WorldSolid[]): void {
    const scene = this.scene;
    const matCache = new Map<string, StandardMaterial>();
    const getColorMat = (hex: string): StandardMaterial => {
      const existing = matCache.get(hex);
      if (existing) return existing;
      const mat = this.createStageMat(`sq-solid-${hex.replace("#", "")}`, hexToColor3(hex));
      matCache.set(hex, mat);
      return mat;
    };

    const trimWhiteMat = this.createStageMat("sq-arch-trim-white", hexToColor3("#f8fafc"));
    const glassMat = this.createStageMat("sq-arch-window-glass", hexToColor3("#87cefa"), {
      emissive: new Color3(0.14, 0.28, 0.42),
      specular: new Color3(0.65, 0.75, 0.85),
    });
    const doorWoodMat = this.createStageMat("sq-arch-door-wood", hexToColor3("#6b3f23"));
    const brassMat = this.createStageMat("sq-arch-brass", hexToColor3("#f0b429"), {
      emissive: new Color3(0.18, 0.12, 0.02),
    });
    const steelLegMat = this.createStageMat("sq-catwalk-leg", hexToColor3("#26303d"));
    const skyUnderMat = this.createStageMat("sq-sky-island-under", hexToColor3("#e2e8f0"));

    const trimMats: Matrix[] = [];
    const glassMats: Matrix[] = [];
    const doorMats: Matrix[] = [];
    const brassMats: Matrix[] = [];
    const picketMats: Matrix[] = [];
    const legMats: Matrix[] = [];
    const skyUnderMats: Matrix[] = [];

    for (const solid of solids) {
      const w = solid.maxX - solid.minX;
      const h = solid.maxY - solid.minY;
      const d = solid.maxZ - solid.minZ;
      const cx = (solid.minX + solid.maxX) * 0.5;
      const cy = (solid.minY + solid.maxY) * 0.5;
      const cz = (solid.minZ + solid.maxZ) * 0.5;

      if (solid.kind === "fence") {
        const alongZ = d >= w;
        const length = alongZ ? d : w;
        const slats = Math.max(4, Math.round(length / 0.36));

        for (const railY of [solid.minY + 0.32, solid.minY + 0.82]) {
          picketMats.push(
            Matrix.Compose(
              new Vector3(alongZ ? 0.12 : w, 0.1, alongZ ? d : 0.12),
              Quaternion.Identity(),
              new Vector3(cx, railY, cz),
            ),
          );
        }
        for (let i = 0; i < slats; i += 1) {
          const t = slats === 1 ? 0.5 : i / (slats - 1);
          const px = alongZ ? cx : solid.minX + 0.12 + t * Math.max(0.05, w - 0.24);
          const pz = alongZ ? solid.minZ + 0.12 + t * Math.max(0.05, d - 0.24) : cz;
          picketMats.push(
            Matrix.Compose(
              new Vector3(alongZ ? 0.18 : 0.14, h, alongZ ? 0.14 : 0.18),
              Quaternion.Identity(),
              new Vector3(px, cy, pz),
            ),
          );
        }
        continue;
      }

      if (solid.kind === "flagpole") {
        // Tall gleaming white flagpole + golden finial + fluttering crimson/gold pennant
        const pole = CreateCylinder(
          `solid-${solid.id}`,
          { height: h, diameterTop: 0.14, diameterBottom: 0.24, tessellation: 10 },
          scene,
        );
        pole.position.set(cx, cy, cz);
        this.registerStageMesh(pole, trimWhiteMat);

        const finial = CreateSphere(
          `solid-${solid.id}-finial`,
          { diameter: 0.52, segments: 10 },
          scene,
        );
        finial.position.set(cx, solid.maxY + 0.15, cz);
        this.registerStageMesh(finial, brassMat);

        const pennantMat = this.createStageMat(
          `solid-${solid.id}-pennant-mat`,
          hexToColor3("#ef4444"),
          {
            emissive: new Color3(0.45, 0.06, 0.06),
          },
        );
        const pennant = CreateBox(
          `solid-${solid.id}-pennant`,
          { width: 2.2, height: 1.15, depth: 0.08 },
          scene,
        );
        pennant.position.set(cx + 1.15, solid.maxY - 0.72, cz);
        this.registerStageMesh(pennant, pennantMat, false);
        this.flagPennant = pennant;
        continue;
      }

      // Main collision-matched solid mesh
      const box = CreateBox(`solid-${solid.id}`, { width: w, height: h, depth: d }, scene);
      box.position.set(cx, cy, cz);
      this.registerStageMesh(box, getColorMat(solid.colorHex));

      if (solid.kind === "house-wall") {
        for (const sx of [-1, 1]) {
          for (const sz of [-1, 1]) {
            trimMats.push(
              Matrix.Compose(
                new Vector3(0.24, h + 0.02, 0.24),
                Quaternion.Identity(),
                new Vector3(cx + sx * (w * 0.5 - 0.04), cy, cz + sz * (d * 0.5 - 0.04)),
              ),
            );
          }
        }
        trimMats.push(
          Matrix.Compose(
            new Vector3(w + 0.12, 0.26, d + 0.12),
            Quaternion.Identity(),
            new Vector3(cx, solid.minY + 0.13, cz),
          ),
        );

        const floors = h >= 5.0 ? [1.75, 4.15] : [1.85];
        for (const wy of floors) {
          for (const sz of [-1, 1]) {
            const zFace = cz + sz * (d * 0.5 + 0.04);
            for (const ox of [-w * 0.28, w * 0.28]) {
              trimMats.push(
                Matrix.Compose(
                  new Vector3(1.85, 1.38, 0.12),
                  Quaternion.Identity(),
                  new Vector3(cx + ox, wy, zFace),
                ),
              );
              glassMats.push(
                Matrix.Compose(
                  new Vector3(1.52, 1.08, 0.14),
                  Quaternion.Identity(),
                  new Vector3(cx + ox, wy, zFace + sz * 0.02),
                ),
              );
            }
          }
          for (const sx of [-1, 1]) {
            const xFace = cx + sx * (w * 0.5 + 0.04);
            for (const oz of [-d * 0.26, d * 0.26]) {
              trimMats.push(
                Matrix.Compose(
                  new Vector3(0.12, 1.38, 1.75),
                  Quaternion.Identity(),
                  new Vector3(xFace, wy, cz + oz),
                ),
              );
              glassMats.push(
                Matrix.Compose(
                  new Vector3(0.14, 1.08, 1.42),
                  Quaternion.Identity(),
                  new Vector3(xFace + sx * 0.02, wy, cz + oz),
                ),
              );
            }
          }
        }

        const faceTowardX = Math.abs(cx) > Math.abs(cz);
        if (faceTowardX) {
          const dirX = cx < 0 ? 1 : -1;
          const xDoor = cx + dirX * (w * 0.5 + 0.05);
          trimMats.push(
            Matrix.Compose(
              new Vector3(0.14, 2.32, 1.38),
              Quaternion.Identity(),
              new Vector3(xDoor, 1.22, cz),
            ),
          );
          doorMats.push(
            Matrix.Compose(
              new Vector3(0.16, 2.15, 1.12),
              Quaternion.Identity(),
              new Vector3(xDoor + dirX * 0.02, 1.15, cz),
            ),
          );
          brassMats.push(
            Matrix.Compose(
              new Vector3(0.12, 0.12, 0.12),
              Quaternion.Identity(),
              new Vector3(xDoor + dirX * 0.09, 1.08, cz + 0.36),
            ),
          );
        } else {
          const dirZ = cz < 0 ? 1 : -1;
          const zDoor = cz + dirZ * (d * 0.5 + 0.05);
          trimMats.push(
            Matrix.Compose(
              new Vector3(1.38, 2.32, 0.14),
              Quaternion.Identity(),
              new Vector3(cx, 1.22, zDoor),
            ),
          );
          doorMats.push(
            Matrix.Compose(
              new Vector3(1.12, 2.15, 0.16),
              Quaternion.Identity(),
              new Vector3(cx, 1.15, zDoor + dirZ * 0.02),
            ),
          );
          brassMats.push(
            Matrix.Compose(
              new Vector3(0.12, 0.12, 0.12),
              Quaternion.Identity(),
              new Vector3(cx + 0.36, 1.08, zDoor + dirZ * 0.09),
            ),
          );
        }
      } else if (solid.kind === "roof" || solid.kind === "gazebo-roof") {
        trimMats.push(
          Matrix.Compose(
            new Vector3(w + 0.18, 0.12, d + 0.18),
            Quaternion.Identity(),
            new Vector3(cx, solid.minY + 0.06, cz),
          ),
        );
        if (solid.kind === "gazebo-roof") {
          brassMats.push(
            Matrix.Compose(
              new Vector3(w + 0.24, 0.14, d + 0.24),
              Quaternion.Identity(),
              new Vector3(cx, solid.maxY - 0.05, cz),
            ),
          );
        }
      } else if (solid.kind === "chimney") {
        trimMats.push(
          Matrix.Compose(
            new Vector3(w + 0.24, 0.18, d + 0.24),
            Quaternion.Identity(),
            new Vector3(cx, solid.maxY - 0.09, cz),
          ),
        );
      } else if (solid.kind === "awning") {
        const colH = Math.max(0.4, solid.minY - 0.5);
        const colY = 0.5 + colH * 0.5;
        for (const sx of [-1, 1]) {
          for (const sz of [-1, 1]) {
            trimMats.push(
              Matrix.Compose(
                new Vector3(0.16, colH, 0.16),
                Quaternion.Identity(),
                new Vector3(cx + sx * (w * 0.5 - 0.2), colY, cz + sz * (d * 0.5 - 0.2)),
              ),
            );
          }
        }
      } else if (solid.kind === "catwalk") {
        if (solid.accentHex) {
          brassMats.push(
            Matrix.Compose(
              new Vector3(w + 0.14, 0.14, d + 0.14),
              Quaternion.Identity(),
              new Vector3(cx, solid.maxY - 0.08, cz),
            ),
          );
        }
        // Grounded steel support pillars for elevated catwalks (except low under-deck ledge)
        if (solid.minY >= 1.5 && w >= 4.0 && d >= 4.0) {
          const legH = solid.minY;
          for (const sx of [-1, 1]) {
            for (const sz of [-1, 1]) {
              legMats.push(
                Matrix.Compose(
                  new Vector3(0.42, legH, 0.42),
                  Quaternion.Identity(),
                  new Vector3(cx + sx * (w * 0.5 - 0.55), legH * 0.5, cz + sz * (d * 0.5 - 0.55)),
                ),
              );
            }
          }
        }
      } else if (solid.kind === "pool-deck") {
        trimMats.push(
          Matrix.Compose(
            new Vector3(w + 0.16, 0.14, d + 0.16),
            Quaternion.Identity(),
            new Vector3(cx, solid.maxY - 0.07, cz),
          ),
        );
      } else if (solid.kind === "slide-tower") {
        trimMats.push(
          Matrix.Compose(
            new Vector3(w + 0.2, 0.22, d + 0.2),
            Quaternion.Identity(),
            new Vector3(cx, solid.maxY - 0.12, cz),
          ),
        );
      } else if (solid.kind === "cabana") {
        trimMats.push(
          Matrix.Compose(
            new Vector3(w + 0.42, 0.24, d + 0.42),
            Quaternion.Identity(),
            new Vector3(cx, solid.maxY - 0.12, cz),
          ),
        );
        for (const sx of [-1, 1]) {
          for (const sz of [-1, 1]) {
            trimMats.push(
              Matrix.Compose(
                new Vector3(0.22, h, 0.22),
                Quaternion.Identity(),
                new Vector3(cx + sx * (w * 0.5 - 0.14), cy, cz + sz * (d * 0.5 - 0.14)),
              ),
            );
          }
        }
      } else if (solid.kind === "diving-board") {
        brassMats.push(
          Matrix.Compose(
            new Vector3(w + 0.08, 0.08, d + 0.08),
            Quaternion.Identity(),
            new Vector3(cx, solid.maxY - 0.03, cz),
          ),
        );
      } else if (solid.kind === "sky-island") {
        // Golden sky trim bevel + stepped white cloud-stone underside base
        brassMats.push(
          Matrix.Compose(
            new Vector3(w + 0.26, 0.22, d + 0.26),
            Quaternion.Identity(),
            new Vector3(cx, solid.maxY - 0.12, cz),
          ),
        );
        skyUnderMats.push(
          Matrix.Compose(
            new Vector3(w * 0.78, 0.9, d * 0.78),
            Quaternion.Identity(),
            new Vector3(cx, solid.minY - 0.45, cz),
          ),
          Matrix.Compose(
            new Vector3(w * 0.48, 0.9, d * 0.48),
            Quaternion.Identity(),
            new Vector3(cx, solid.minY - 1.25, cz),
          ),
        );
      } else if (solid.kind === "cover-block") {
        brassMats.push(
          Matrix.Compose(
            new Vector3(w + 0.12, 0.2, d + 0.12),
            Quaternion.Identity(),
            new Vector3(cx, solid.maxY - 0.12, cz),
          ),
        );
      }
    }

    this.buildStageThinBoxBatch("sq-picket-fences", picketMats, trimWhiteMat);
    this.buildStageThinBoxBatch("sq-arch-trim", trimMats, trimWhiteMat);
    this.buildStageThinBoxBatch("sq-arch-glass", glassMats, glassMat);
    this.buildStageThinBoxBatch("sq-arch-doors", doorMats, doorWoodMat);
    this.buildStageThinBoxBatch("sq-arch-brass", brassMats, brassMat);
    this.buildStageThinBoxBatch("sq-catwalk-legs", legMats, steelLegMat);
    this.buildStageThinBoxBatch("sq-sky-underbases", skyUnderMats, skyUnderMat);
  }

  private buildStageEntities(level: LevelDefinition): void {
    const scene = this.scene;

    // 1. Oak trees (stage-specific; skip fallback primitives if oak-tree.glb is already loaded)
    if (level.oakTrees.length > 0) {
      const needOakFallback = !this.catalog.isLoaded("oak-tree");
      const trunkMat = needOakFallback
        ? this.createStageMat("sq-tree-fallback-trunk", hexToColor3("#6e472b"))
        : null;
      const canopyMat = needOakFallback
        ? this.createStageMat("sq-tree-fallback-canopy", hexToColor3("#4ea83a"))
        : null;
      for (let i = 0; i < level.oakTrees.length; i += 1) {
        const t = level.oakTrees[i];
        if (!t) continue;
        const root = new TransformNode(`sq-oak-root-${String(i)}`, scene);
        root.position.set(t.x, 0, t.z);
        root.rotation.y = t.yaw;
        root.scaling.setAll(t.scale);
        this.stageNodes.push(root);
        this.treeRoots.push(root);

        if (needOakFallback && trunkMat && canopyMat) {
          const fallback = CreateCylinder(
            `sq-oak-fb-${String(i)}`,
            { height: 2.6, diameterTop: 0.45, diameterBottom: 0.65, tessellation: 7 },
            scene,
          );
          fallback.parent = root;
          fallback.position.y = 1.3;
          fallback.material = trunkMat;
          fallback.isPickable = false;

          const crown = CreateSphere(
            `sq-oak-fb-crown-${String(i)}`,
            { diameter: 3.4, segments: 6 },
            scene,
          );
          crown.parent = fallback;
          crown.position.y = 2.1;
          crown.material = canopyMat;
          crown.isPickable = false;

          this.treeFallbacks.push(fallback);
        } else {
          this.treeFallbacks.push(null);
        }
      }
    }

    // 2. Agents
    for (const agent of this.sim.agents) {
      this.agentVisuals.set(agent.id, this.createAgentVisual(agent));
    }

    // 3. Golden Acorns + per-acorn lock domes (vault / target-group / agent-group / slides-all)
    const needGoldFallback = !this.catalog.isLoaded("golden-acorn");
    const goldFallbackMat = needGoldFallback
      ? this.createStageMat("sq-gold-fb-mat", hexToColor3("#fbbf24"), {
          emissive: new Color3(0.42, 0.3, 0.04),
        })
      : null;
    const goldHaloMat = this.createStageMat("sq-gold-halo-mat", new Color3(0, 0, 0), {
      emissive: new Color3(1.0, 0.86, 0.24),
      alpha: 0.72,
      disableLighting: true,
    });
    for (const g of this.sim.goldenAcorns) {
      const root = new TransformNode(`sq-golden-${String(g.id)}`, scene);
      root.position.set(g.x, g.y, g.z);

      const spinner = new TransformNode(`sq-golden-spin-${String(g.id)}`, scene);
      spinner.parent = root;
      spinner.scaling.setAll(1.35);

      let fallbackMesh: Mesh | null = null;
      if (needGoldFallback && goldFallbackMat) {
        fallbackMesh = CreateSphere(
          `sq-golden-fb-${String(g.id)}`,
          { diameter: 0.56, segments: 8 },
          scene,
        );
        fallbackMesh.parent = spinner;
        fallbackMesh.position.y = 0.32;
        fallbackMesh.material = goldFallbackMat;
        fallbackMesh.isPickable = false;
      }

      const haloRing = CreateTorus(
        `sq-golden-halo-${String(g.id)}`,
        { diameter: 1.05, thickness: 0.06, tessellation: 24 },
        scene,
      );
      haloRing.parent = root;
      haloRing.position.y = 0.25;
      haloRing.material = goldHaloMat;
      haloRing.isPickable = false;

      let lockDomeMesh: Mesh | null = null;
      let lockDomeMat: StandardMaterial | null = null;
      if (
        g.lockKind === "vault" ||
        g.lockKind === "target-group" ||
        g.lockKind === "agent-group" ||
        g.lockKind === "slides-all"
      ) {
        const isAqua = g.lockKind === "slides-all";
        lockDomeMat = this.createStageMat(`sq-lock-dome-mat-${String(g.id)}`, new Color3(0, 0, 0), {
          emissive: isAqua ? new Color3(0.12, 0.85, 1.0) : new Color3(0.95, 0.26, 0.18),
          alpha: 0.3,
          disableLighting: true,
          backFaceCulling: false,
          dynamic: true,
        });
        lockDomeMesh = CreateSphere(
          `sq-lock-dome-${String(g.id)}`,
          { diameter: 2.3, segments: 12 },
          scene,
        );
        lockDomeMesh.position.set(g.x, g.y + 0.3, g.z);
        this.registerStageMesh(lockDomeMesh, lockDomeMat, false);
      }

      this.stageNodes.push(root);
      this.goldenAcornVisuals.push({
        id: g.id,
        root,
        spinner,
        fallbackMesh,
        haloRing,
        lockDomeMesh,
        lockDomeMat,
        modelInstance: null,
      });
    }

    // 4. Weapon Pickup Pedestals
    if (this.sim.weaponPickups.length > 0) {
      const pickupRingMat = this.createStageMat("sq-pickup-ring-mat", new Color3(0, 0, 0), {
        emissive: new Color3(0.22, 0.85, 1.0),
        alpha: 0.72,
        disableLighting: true,
      });
      let pickupFbMat: StandardMaterial | null = null;
      for (const w of this.sim.weaponPickups) {
        const needFb = !this.catalog.isLoaded(WEAPON_MODEL_IDS[w.weaponId]);
        if (needFb && !pickupFbMat) {
          pickupFbMat = this.createStageMat("sq-pickup-fb-mat", hexToColor3("#334155"));
        }
        this.weaponPickupVisuals.push(
          this.createWeaponPickupVisual(w, pickupRingMat, needFb ? pickupFbMat : null),
        );
      }
    }

    // 5. Dynamic Trash Bins
    if (this.sim.trashBins.length > 0) {
      const needBinFb = !this.catalog.isLoaded("trash-bin");
      const binFbMat = needBinFb
        ? this.createStageMat("sq-bin-fb-mat", hexToColor3("#2d8a6e"))
        : null;
      for (const bin of this.sim.trashBins) {
        this.trashBinVisuals.push(this.createTrashBinVisual(bin, binFbMat));
      }
    }

    // 6. Explosive Red Propane Tanks
    if (this.sim.propaneTanks.length > 0) {
      const propaneRedMat = this.createStageMat("sq-propane-red", hexToColor3("#dc2626"), {
        specular: new Color3(0.35, 0.25, 0.25),
      });
      const propaneSilverMat = this.createStageMat("sq-propane-silver", hexToColor3("#d1d5db"));
      const propaneBandMat = this.createStageMat("sq-propane-band", hexToColor3("#facc15"));
      for (const tank of this.sim.propaneTanks) {
        this.propaneVisuals.push(
          this.createPropaneVisual(tank, propaneRedMat, propaneSilverMat, propaneBandMat),
        );
      }
    }

    // 7. Bounce Pads / Umbrellas / Pool Rings / Cloud Pads
    if (this.sim.umbrellas.length > 0) {
      const poleMat = this.createStageMat("sq-umb-pole", hexToColor3("#e2e8f0"));
      const trimMat = this.createStageMat("sq-umb-trim", hexToColor3("#f8fafc"));
      const steelPadMat = this.createStageMat("sq-pad-steel", hexToColor3("#334155"));
      const padColorCache = new Map<string, StandardMaterial>();
      const getPadColorMat = (hex: string, emissiveFactor = 0): StandardMaterial => {
        const key = `${hex}:${String(emissiveFactor)}`;
        const existing = padColorCache.get(key);
        if (existing) return existing;
        const base = hexToColor3(hex);
        const mat = this.createStageMat(
          `sq-pad-c-${hex.replace("#", "")}-${String(emissiveFactor)}`,
          base,
          {
            ...(emissiveFactor > 0
              ? {
                  emissive: new Color3(
                    base.r * emissiveFactor,
                    base.g * emissiveFactor,
                    base.b * emissiveFactor,
                  ),
                }
              : {}),
          },
        );
        padColorCache.set(key, mat);
        return mat;
      };
      for (const umb of this.sim.umbrellas) {
        this.umbrellaVisuals.push(
          this.createBouncePadVisual(umb, poleMat, trimMat, steelPadMat, getPadColorMat),
        );
      }
    }

    // 8. Shootable Target Panels (Secret Bunker)
    if (this.sim.shootTargets.length > 0) {
      this.targetRedMat = this.createStageMat("sq-target-red", new Color3(0, 0, 0), {
        emissive: hexToColor3("#ef4444"),
        disableLighting: true,
      });
      this.targetGreenMat = this.createStageMat("sq-target-green", new Color3(0, 0, 0), {
        emissive: hexToColor3("#22c55e"),
        disableLighting: true,
      });
      const targetFrameMat = this.createStageMat("sq-target-frame", hexToColor3("#1e293b"));
      const targetWhiteMat = this.createStageMat("sq-target-white", new Color3(0, 0, 0), {
        emissive: new Color3(0.95, 0.98, 1.0),
        disableLighting: true,
      });
      for (const target of this.sim.shootTargets) {
        this.shootTargetVisuals.push(
          this.createShootTargetVisual(target, targetFrameMat, targetWhiteMat, this.targetRedMat),
        );
      }
    }

    // 9. Sloped Water Slide Chutes (Splash Zone)
    if (this.sim.slideChutes.length > 0) {
      this.slideGoldRailMat = this.createStageMat("sq-slide-gold-rail", hexToColor3("#fbbf24"), {
        emissive: new Color3(0.65, 0.48, 0.06),
      });
      this.slideDefaultRailMat = this.createStageMat("sq-slide-white-rail", hexToColor3("#f8fafc"));
      const waterSheenMat = this.createStageMat("sq-slide-water-sheen", new Color3(0, 0, 0), {
        emissive: hexToColor3("#67e8f9"),
        alpha: 0.42,
        disableLighting: true,
      });
      for (const chute of this.sim.slideChutes) {
        this.slideChuteVisuals.push(
          this.createSlideChuteVisual(chute, this.slideDefaultRailMat, waterSheenMat),
        );
      }
    }

    // 10. Moving / Bobbing Sky Platforms (Platforms in the Sky)
    if (this.sim.movingPlatforms.length > 0) {
      const puffMat = this.createStageMat("sq-mp-cloud-puff", hexToColor3("#ffffff"), {
        emissive: new Color3(0.45, 0.56, 0.7),
      });
      for (const mp of this.sim.movingPlatforms) {
        this.movingPlatformVisuals.push(this.createMovingPlatformVisual(mp, puffMat));
      }
    }

    // 11. Father's Armored Tank Boss (Father's Tank Hangar)
    if (this.sim.bossTank) {
      this.bossTankVisual = this.createBossTankVisual(this.sim.bossTank);
    }
  }

  private createSquirrelRig(): SquirrelRigRefs {
    const scene = this.scene;
    const root = new TransformNode("sq-player-root", scene);
    const tiltPivot = new TransformNode("sq-player-tilt", scene);
    tiltPivot.parent = root;
    tiltPivot.position.set(0, 0.14, 0);

    const modelWrap = new TransformNode("sq-player-model-wrap", scene);
    modelWrap.parent = tiltPivot;
    modelWrap.position.set(0, -0.14, 0);

    const gunMount = new TransformNode("sq-player-gun-mount", scene);
    gunMount.parent = tiltPivot;
    gunMount.position.set(0.095, 0.055, 0.148);

    const fallbackRoot = new TransformNode("sq-player-fb-root", scene);
    fallbackRoot.parent = modelWrap;
    const furMat = this.createPersistentMat("sq-fb-fur", hexToColor3("#9e5c30"));
    const bellyMat = this.createPersistentMat("sq-fb-belly", hexToColor3("#f2e4cc"));

    const fbBody = CreateSphere("sq-fb-body", { diameter: 0.22, segments: 7 }, scene);
    fbBody.parent = fallbackRoot;
    fbBody.position.set(0, 0.16, 0);
    fbBody.scaling.set(0.85, 1.15, 0.9);
    fbBody.material = furMat;
    fbBody.isPickable = false;

    const fbHead = CreateSphere("sq-fb-head", { diameter: 0.16, segments: 7 }, scene);
    fbHead.parent = fallbackRoot;
    fbHead.position.set(0, 0.32, 0.05);
    fbHead.material = furMat;
    fbHead.isPickable = false;

    const fbTail = CreateSphere("sq-fb-tail", { diameter: 0.2, segments: 7 }, scene);
    fbTail.parent = fallbackRoot;
    fbTail.position.set(0, 0.28, -0.14);
    fbTail.scaling.set(0.75, 1.5, 0.85);
    fbTail.material = bellyMat;
    fbTail.isPickable = false;

    const gunFallbackMat = this.createPersistentMat("sq-fb-gun", hexToColor3("#2e394b"));
    const fallbackGun = CreateBox(
      "sq-fb-gun-mesh",
      { width: 0.08, height: 0.14, depth: 0.5 },
      scene,
    );
    fallbackGun.parent = gunMount;
    fallbackGun.position.set(0, 0.1, 0.15);
    fallbackGun.material = gunFallbackMat;
    fallbackGun.isPickable = false;

    const muzzleFlashRoot = new TransformNode("sq-muzzle-flash-root", scene);
    muzzleFlashRoot.parent = gunMount;
    muzzleFlashRoot.position.set(0, 0.14, 0.44);
    for (let i = 0; i < 3; i += 1) {
      const fin = CreateBox(
        `sq-muzzle-fin-${String(i)}`,
        { width: 0.24, height: 0.07, depth: 0.34 },
        scene,
      );
      fin.parent = muzzleFlashRoot;
      fin.position.z = 0.14;
      fin.rotation.z = (i * Math.PI) / 3;
      fin.material = this.muzzleMat;
      fin.isPickable = false;
    }
    muzzleFlashRoot.setEnabled(false);

    this.persistentNodes.push(root);

    return {
      root,
      tiltPivot,
      modelWrap,
      gunMount,
      muzzleFlashRoot,
      fallbackRoot,
      fallbackGun,
      modelInstance: null,
      weaponInstances: {},
      body: null,
      head: null,
      tail: null,
      armLeft: null,
      armRight: null,
      legLeft: null,
      legRight: null,
      gunSocket: null,
      lastWeaponId: null,
    };
  }

  private buildBrownAcornPool(): void {
    if (this.catalog.isLoaded("acorn")) {
      return;
    }
    const scene = this.scene;
    const brownFbMat = this.createPersistentMat("sq-brown-acorn-fb", hexToColor3("#b86b2b"), {
      emissive: new Color3(0.14, 0.07, 0.02),
    });
    const proto = CreateSphere("sq-acorn-fb-proto", { diameter: 0.34, segments: 6 }, scene);
    proto.material = brownFbMat;
    proto.isPickable = false;
    proto.alwaysSelectAsActiveMesh = true;
    proto.freezeWorldMatrix();
    proto.thinInstanceSetBuffer("matrix", this.brownAcornFallbackBuf, 16, false);
    proto.thinInstanceCount = 0;
    proto.setEnabled(false);
    this.brownAcornFallbackProto = proto;
  }

  private getAgentFallbackSuitMat(isBoss: boolean): StandardMaterial {
    if (isBoss) {
      this.agentFbBossSuitMat ??= this.createStageMat(
        "sq-agent-fb-boss-suit",
        hexToColor3("#161b26"),
      );
      return this.agentFbBossSuitMat;
    }
    this.agentFbSuitMat ??= this.createStageMat("sq-agent-fb-suit", hexToColor3("#222a3a"));
    return this.agentFbSuitMat;
  }

  private getAgentFallbackSkinMat(): StandardMaterial {
    this.agentFbSkinMat ??= this.createStageMat("sq-agent-fb-skin", hexToColor3("#e6b79a"));
    return this.agentFbSkinMat;
  }

  private createAgentVisual(agent: AgentEntity): AgentVisual {
    const scene = this.scene;
    const root = new TransformNode(`sq-agent-root-${String(agent.id)}`, scene);
    root.position.set(agent.x, agent.y, agent.z);
    root.rotation.y = agent.yaw;

    const bodyPivot = new TransformNode(`sq-agent-body-${String(agent.id)}`, scene);
    bodyPivot.parent = root;

    const modelWrap = new TransformNode(`sq-agent-wrap-${String(agent.id)}`, scene);
    modelWrap.parent = bodyPivot;

    const weaponShoulder = new TransformNode(`sq-agent-shoulder-${String(agent.id)}`, scene);
    weaponShoulder.parent = bodyPivot;
    weaponShoulder.position.set(0.245, 1.42, 0);

    const weaponHandOffset = new TransformNode(`sq-agent-hand-${String(agent.id)}`, scene);
    weaponHandOffset.parent = weaponShoulder;
    weaponHandOffset.position.set(0, -0.545, 0.055);
    weaponHandOffset.rotation.x = Math.PI * 0.5;

    let fallbackRoot: TransformNode | null = null;
    if (!this.catalog.isLoaded("agent")) {
      fallbackRoot = new TransformNode(`sq-agent-fb-${String(agent.id)}`, scene);
      fallbackRoot.parent = modelWrap;
      const suitMat = this.getAgentFallbackSuitMat(agent.isBoss);
      const fbTorso = CreateCylinder(
        `sq-agent-fb-body-${String(agent.id)}`,
        { height: 1.48, diameterTop: 0.44, diameterBottom: 0.4, tessellation: 8 },
        scene,
      );
      fbTorso.parent = fallbackRoot;
      fbTorso.position.y = 0.74;
      fbTorso.material = suitMat;
      fbTorso.isPickable = false;

      const fbHead = CreateSphere(
        `sq-agent-fb-head-${String(agent.id)}`,
        { diameter: 0.28, segments: 7 },
        scene,
      );
      fbHead.parent = fallbackRoot;
      fbHead.position.y = 1.66;
      fbHead.material = this.getAgentFallbackSkinMat();
      fbHead.isPickable = false;
    }

    let fallbackGun: Mesh | null = null;
    if (!this.catalog.isLoaded(WEAPON_MODEL_IDS[agent.weaponId])) {
      fallbackGun = CreateBox(
        `sq-agent-fb-gun-${String(agent.id)}`,
        { width: 0.06, height: 0.1, depth: 0.34 },
        scene,
      );
      fallbackGun.parent = weaponHandOffset;
      fallbackGun.position.set(0, 0.08, 0.14);
      fallbackGun.material = this.getAgentFallbackSuitMat(agent.isBoss);
      fallbackGun.isPickable = false;
    }

    const markerRoot = new TransformNode(`sq-agent-marker-${String(agent.id)}`, scene);
    markerRoot.parent = root;
    markerRoot.position.set(0, 2.28, 0);

    const markerStem = CreateBox(
      `sq-agent-mstem-${String(agent.id)}`,
      { width: 0.13, height: 0.38, depth: 0.13 },
      scene,
    );
    markerStem.parent = markerRoot;
    markerStem.position.y = 0.24;
    markerStem.material = this.markerAlertMat;
    markerStem.isPickable = false;

    const markerDot = CreateBox(
      `sq-agent-mdot-${String(agent.id)}`,
      { width: 0.13, height: 0.13, depth: 0.13 },
      scene,
    );
    markerDot.parent = markerRoot;
    markerDot.position.y = -0.02;
    markerDot.material = this.markerAlertMat;
    markerDot.isPickable = false;
    markerRoot.setEnabled(false);

    const aimLaser = CreateCylinder(
      `sq-agent-laser-${String(agent.id)}`,
      { height: 1, diameter: 0.045, tessellation: 6 },
      scene,
    );
    aimLaser.material = this.aimLaserMat;
    aimLaser.isPickable = false;
    aimLaser.setEnabled(false);
    this.stageMeshes.push(aimLaser);

    let bossRing: Mesh | null = null;
    if (agent.isBoss) {
      bossRing = CreateTorus(
        `sq-boss-ring-${String(agent.id)}`,
        { diameter: 1.35, thickness: 0.08, tessellation: 24 },
        scene,
      );
      bossRing.parent = root;
      bossRing.position.y = 0.06;
      bossRing.scaling.set(1, 0.35, 1);
      bossRing.material = this.markerBossMat;
      bossRing.isPickable = false;
    }

    this.stageNodes.push(root);

    return {
      id: agent.id,
      root,
      bodyPivot,
      modelWrap,
      weaponShoulder,
      weaponHandOffset,
      fallbackRoot,
      fallbackGun,
      markerRoot,
      markerStem,
      markerDot,
      aimLaser,
      bossRing,
      modelInstance: null,
      weaponInstance: null,
      torso: null,
      head: null,
      armLeft: null,
      armRight: null,
      legLeft: null,
      legRight: null,
      weaponHand: null,
      ragdollRotX: 0,
      ragdollRotZ: 0,
      lastMarkerKind: "none",
    };
  }

  private createWeaponPickupVisual(
    w: WeaponPickupEntity,
    ringMat: StandardMaterial,
    fbMat: StandardMaterial | null,
  ): WeaponPickupVisual {
    const scene = this.scene;
    const root = new TransformNode(`sq-wp-${w.id}`, scene);
    root.position.set(w.x, w.y, w.z);

    const ring = CreateTorus(
      `sq-wp-ring-${w.id}`,
      { diameter: 1.2, thickness: 0.07, tessellation: 22 },
      scene,
    );
    ring.parent = root;
    ring.position.y = 0.08;
    ring.scaling.set(1, 0.35, 1);
    ring.material = ringMat;
    ring.isPickable = false;

    root.computeWorldMatrix(true);
    root.freezeWorldMatrix();
    ring.computeWorldMatrix(true);
    ring.freezeWorldMatrix();

    const spinner = new TransformNode(`sq-wp-spin-${w.id}`, scene);
    spinner.parent = root;
    spinner.position.y = 0.65;

    let fallbackMesh: Mesh | null = null;
    if (fbMat) {
      fallbackMesh = CreateBox(
        `sq-wp-fb-${w.id}`,
        { width: 0.18, height: 0.24, depth: 0.65 },
        scene,
      );
      fallbackMesh.parent = spinner;
      fallbackMesh.material = fbMat;
      fallbackMesh.isPickable = false;
    }

    this.stageNodes.push(root);
    return {
      id: w.id,
      weaponId: w.weaponId,
      root,
      spinner,
      fallbackMesh,
      modelInstance: null,
    };
  }

  private createTrashBinVisual(
    bin: TrashBinEntity,
    fbMat: StandardMaterial | null,
  ): TrashBinVisual {
    const root = new TransformNode(`sq-bin-${String(bin.id)}`, this.scene);
    root.position.set(bin.x, bin.y, bin.z);

    let fallbackMesh: Mesh | null = null;
    if (fbMat) {
      fallbackMesh = CreateBox(
        `sq-bin-fb-${String(bin.id)}`,
        { width: 0.68, height: 1.02, depth: 0.78 },
        this.scene,
      );
      fallbackMesh.parent = root;
      fallbackMesh.position.y = 0.51;
      fallbackMesh.material = fbMat;
      fallbackMesh.isPickable = false;
    }

    this.stageNodes.push(root);
    return { id: bin.id, root, fallbackMesh, modelInstance: null };
  }

  private createPropaneVisual(
    tank: PropaneTankEntity,
    redMat: StandardMaterial,
    silverMat: StandardMaterial,
    bandMat: StandardMaterial,
  ): PropaneVisual {
    const scene = this.scene;
    const root = new TransformNode(`sq-propane-${String(tank.id)}`, scene);
    root.position.set(tank.x, tank.y, tank.z);

    const body = CreateCylinder(
      `sq-propane-body-${String(tank.id)}`,
      { height: 0.72, diameter: 0.46, tessellation: 10 },
      scene,
    );
    body.parent = root;
    body.position.y = 0.42;
    body.material = redMat;
    body.isPickable = false;

    const band = CreateCylinder(
      `sq-propane-band-${String(tank.id)}`,
      { height: 0.14, diameter: 0.48, tessellation: 10 },
      scene,
    );
    band.parent = root;
    band.position.y = 0.5;
    band.material = bandMat;
    band.isPickable = false;

    const base = CreateCylinder(
      `sq-propane-base-${String(tank.id)}`,
      { height: 0.08, diameter: 0.38, tessellation: 10 },
      scene,
    );
    base.parent = root;
    base.position.y = 0.04;
    base.material = silverMat;
    base.isPickable = false;

    const collar = CreateCylinder(
      `sq-propane-collar-${String(tank.id)}`,
      { height: 0.16, diameterTop: 0.24, diameterBottom: 0.26, tessellation: 8 },
      scene,
    );
    collar.parent = root;
    collar.position.y = 0.85;
    collar.material = silverMat;
    collar.isPickable = false;

    this.freezeHierarchy(root);
    this.stageNodes.push(root);
    return { id: tank.id, root };
  }

  private createBouncePadVisual(
    umb: UmbrellaEntity,
    poleMat: StandardMaterial,
    trimMat: StandardMaterial,
    steelPadMat: StandardMaterial,
    getColorMat: (hex: string, emissiveFactor?: number) => StandardMaterial,
  ): UmbrellaVisual {
    const scene = this.scene;
    const root = new TransformNode(`sq-umb-${String(umb.id)}`, scene);
    root.position.set(umb.x, umb.y, umb.z);

    const localCanopyY = Math.max(0.18, umb.canopyY - umb.y);
    const canopy = new TransformNode(`sq-umb-canopy-${String(umb.id)}`, scene);
    canopy.parent = root;
    canopy.position.y = localCanopyY;

    if (umb.visualKind === "pool-ring") {
      // Inflatable floating donut pool ring + bouncy water-trampoline inner cushion
      const ringMat = getColorMat(umb.colorHex, 0.18);
      const donut = CreateTorus(
        `sq-ring-torus-${String(umb.id)}`,
        { diameter: umb.radius * 1.55, thickness: umb.radius * 0.52, tessellation: 20 },
        scene,
      );
      donut.parent = canopy;
      donut.position.y = -0.14;
      donut.material = ringMat;
      donut.isPickable = false;

      const stripe = CreateTorus(
        `sq-ring-stripe-${String(umb.id)}`,
        { diameter: umb.radius * 1.56, thickness: umb.radius * 0.16, tessellation: 20 },
        scene,
      );
      stripe.parent = canopy;
      stripe.position.y = 0.04;
      stripe.material = trimMat;
      stripe.isPickable = false;

      const innerBounce = CreateCylinder(
        `sq-ring-inner-${String(umb.id)}`,
        { height: 0.14, diameter: umb.radius * 1.12, tessellation: 14 },
        scene,
      );
      innerBounce.parent = canopy;
      innerBounce.position.y = -0.18;
      innerBounce.material = trimMat;
      innerBounce.isPickable = false;
    } else if (umb.visualKind === "bounce-pad") {
      // Industrial bunker/hangar jump pad with steel frame + glowing yellow spring ring
      const padMat = getColorMat(umb.colorHex, 0.35);
      const base = CreateCylinder(
        `sq-bpad-base-${String(umb.id)}`,
        { height: 0.16, diameter: umb.radius * 1.95, tessellation: 8 },
        scene,
      );
      base.parent = root;
      base.position.y = 0.08;
      base.material = steelPadMat;
      base.isPickable = false;
      base.computeWorldMatrix(true);
      base.freezeWorldMatrix();

      const topPad = CreateCylinder(
        `sq-bpad-top-${String(umb.id)}`,
        { height: 0.16, diameter: umb.radius * 1.65, tessellation: 8 },
        scene,
      );
      topPad.parent = canopy;
      topPad.position.y = -0.04;
      topPad.material = padMat;
      topPad.isPickable = false;

      const glowRing = CreateTorus(
        `sq-bpad-ring-${String(umb.id)}`,
        { diameter: umb.radius * 1.72, thickness: 0.1, tessellation: 16 },
        scene,
      );
      glowRing.parent = canopy;
      glowRing.position.y = 0.02;
      glowRing.material = trimMat;
      glowRing.isPickable = false;
    } else if (umb.visualKind === "cloud-pad") {
      // Pastel bouncy pillow / bounce-castle sky pad
      const pillowMat = getColorMat(umb.colorHex, 0.22);
      const cushion = CreateCylinder(
        `sq-cpad-cushion-${String(umb.id)}`,
        {
          height: 0.34,
          diameterTop: umb.radius * 1.85,
          diameterBottom: umb.radius * 1.98,
          tessellation: 12,
        },
        scene,
      );
      cushion.parent = canopy;
      cushion.position.y = -0.12;
      cushion.material = pillowMat;
      cushion.isPickable = false;

      const rim = CreateTorus(
        `sq-cpad-rim-${String(umb.id)}`,
        { diameter: umb.radius * 1.82, thickness: 0.14, tessellation: 18 },
        scene,
      );
      rim.parent = canopy;
      rim.position.y = 0.02;
      rim.material = trimMat;
      rim.isPickable = false;
    } else {
      // Classic backyard patio umbrella
      const canopyMat = getColorMat(umb.colorHex, 0);
      const base = CreateCylinder(
        `sq-umb-base-${String(umb.id)}`,
        { height: 0.14, diameter: 0.65, tessellation: 8 },
        scene,
      );
      base.parent = root;
      base.position.y = 0.07;
      base.material = poleMat;
      base.isPickable = false;
      base.computeWorldMatrix(true);
      base.freezeWorldMatrix();

      const pole = CreateCylinder(
        `sq-umb-pole-${String(umb.id)}`,
        { height: localCanopyY, diameter: 0.11, tessellation: 8 },
        scene,
      );
      pole.parent = root;
      pole.position.y = localCanopyY * 0.5;
      pole.material = poleMat;
      pole.isPickable = false;
      pole.computeWorldMatrix(true);
      pole.freezeWorldMatrix();

      const dome = CreateCylinder(
        `sq-umb-dome-${String(umb.id)}`,
        { height: 0.44, diameterTop: 0.22, diameterBottom: umb.radius * 2, tessellation: 8 },
        scene,
      );
      dome.parent = canopy;
      dome.position.y = 0.08;
      dome.material = canopyMat;
      dome.isPickable = false;

      const rim = CreateTorus(
        `sq-umb-rim-${String(umb.id)}`,
        { diameter: umb.radius * 1.96, thickness: 0.08, tessellation: 16 },
        scene,
      );
      rim.parent = canopy;
      rim.position.y = -0.12;
      rim.material = trimMat;
      rim.isPickable = false;
    }

    root.computeWorldMatrix(true);
    root.freezeWorldMatrix();
    this.stageNodes.push(root);
    return { id: umb.id, root, canopy };
  }

  private createShootTargetVisual(
    target: ShootTargetEntity,
    frameMat: StandardMaterial,
    whiteMat: StandardMaterial,
    redMat: StandardMaterial,
  ): ShootTargetVisual {
    const scene = this.scene;
    const root = new TransformNode(`sq-target-${String(target.id)}`, scene);
    root.position.set(target.x, target.y, target.z);
    // Align local +Z with the inward-facing target normal
    root.rotation.y = Math.atan2(target.normalX, target.normalZ);

    const frame = CreateCylinder(
      `sq-target-frame-${String(target.id)}`,
      { height: 0.22, diameter: target.radius * 2.18, tessellation: 16 },
      scene,
    );
    frame.parent = root;
    frame.rotation.x = Math.PI * 0.5;
    frame.position.z = -0.05;
    frame.material = frameMat;
    frame.isPickable = false;

    const outerDisc = CreateCylinder(
      `sq-target-outer-${String(target.id)}`,
      { height: 0.14, diameter: target.radius * 1.92, tessellation: 16 },
      scene,
    );
    outerDisc.parent = root;
    outerDisc.rotation.x = Math.PI * 0.5;
    outerDisc.position.z = 0.04;
    outerDisc.material = redMat;
    outerDisc.isPickable = false;

    const innerRing = CreateCylinder(
      `sq-target-ring-${String(target.id)}`,
      { height: 0.16, diameter: target.radius * 1.24, tessellation: 16 },
      scene,
    );
    innerRing.parent = root;
    innerRing.rotation.x = Math.PI * 0.5;
    innerRing.position.z = 0.06;
    innerRing.material = whiteMat;
    innerRing.isPickable = false;

    const centerDot = CreateCylinder(
      `sq-target-dot-${String(target.id)}`,
      { height: 0.18, diameter: target.radius * 0.62, tessellation: 14 },
      scene,
    );
    centerDot.parent = root;
    centerDot.rotation.x = Math.PI * 0.5;
    centerDot.position.z = 0.08;
    centerDot.material = redMat;
    centerDot.isPickable = false;

    this.freezeHierarchy(root);
    this.stageNodes.push(root);
    return { id: target.id, root, outerDisc, centerDot, lit: false };
  }

  private createSlideChuteVisual(
    chute: SlideChuteEntity,
    railMat: StandardMaterial,
    waterSheenMat: StandardMaterial,
  ): SlideChuteVisual {
    const scene = this.scene;
    const dx = chute.endX - chute.startX;
    const dy = chute.endY - chute.startY;
    const dz = chute.endZ - chute.startZ;
    const len = Math.max(0.5, Math.hypot(dx, dy, dz));
    const horizLen = Math.max(0.1, Math.hypot(dx, dz));
    const yaw = Math.atan2(dx, dz);
    // In Babylon YXZ Euler order, +pitch tilts local +Z downward toward -Y
    const pitch = -Math.atan2(dy, horizLen);

    const root = new TransformNode(`sq-slide-${String(chute.id)}`, scene);
    root.position.set(
      (chute.startX + chute.endX) * 0.5,
      (chute.startY + chute.endY) * 0.5,
      (chute.startZ + chute.endZ) * 0.5,
    );
    root.rotation.set(pitch, yaw, 0);

    const deckMat = this.createStageMat(
      `sq-slide-deck-mat-${String(chute.id)}`,
      hexToColor3(chute.colorHex),
      { specular: new Color3(0.35, 0.35, 0.35) },
    );

    const deck = CreateBox(
      `sq-slide-deck-${String(chute.id)}`,
      { width: chute.width, height: 0.22, depth: len },
      scene,
    );
    deck.parent = root;
    deck.position.y = -0.11;
    deck.material = deckMat;
    deck.isPickable = false;

    const sheen = CreateBox(
      `sq-slide-sheen-${String(chute.id)}`,
      { width: chute.width * 0.64, height: 0.04, depth: len * 0.98 },
      scene,
    );
    sheen.parent = root;
    sheen.position.y = 0.02;
    sheen.material = waterSheenMat;
    sheen.isPickable = false;

    const rails: Mesh[] = [];
    for (const sx of [-1, 1]) {
      const rail = CreateBox(
        `sq-slide-rail-${String(chute.id)}-${String(sx)}`,
        { width: 0.24, height: 0.56, depth: len + 0.1 },
        scene,
      );
      rail.parent = root;
      rail.position.set(sx * (chute.width * 0.5 + 0.08), 0.2, 0);
      rail.material = railMat;
      rail.isPickable = false;
      rails.push(rail);
    }

    // Festive start gate arch bar at top of slide (also turns gold when completed!)
    const startArch = CreateBox(
      `sq-slide-arch-${String(chute.id)}`,
      { width: chute.width + 0.4, height: 0.26, depth: 0.26 },
      scene,
    );
    startArch.parent = root;
    startArch.position.set(0, 1.55, -len * 0.48);
    startArch.material = railMat;
    startArch.isPickable = false;
    rails.push(startArch);

    for (const sx of [-1, 1]) {
      const post = CreateBox(
        `sq-slide-post-${String(chute.id)}-${String(sx)}`,
        { width: 0.22, height: 1.4, depth: 0.22 },
        scene,
      );
      post.parent = root;
      post.position.set(sx * (chute.width * 0.5 + 0.08), 0.85, -len * 0.48);
      post.material = railMat;
      post.isPickable = false;
      rails.push(post);
    }

    this.freezeHierarchy(root);
    this.stageNodes.push(root);
    return { id: chute.id, root, rails, completed: false };
  }

  private createMovingPlatformVisual(
    mp: MovingPlatformEntity,
    puffMat: StandardMaterial,
  ): MovingPlatformVisual {
    const scene = this.scene;
    const root = new TransformNode(`sq-mp-${mp.id}`, scene);
    root.position.set(mp.x, mp.y, mp.z);

    const deckMat = this.createStageMat(`sq-mp-deck-${mp.id}`, hexToColor3(mp.colorHex));
    const accentBase = hexToColor3(mp.accentHex);
    const accentMat = this.createStageMat(`sq-mp-accent-${mp.id}`, accentBase, {
      emissive: new Color3(accentBase.r * 0.28, accentBase.g * 0.28, accentBase.b * 0.28),
    });

    const deck = CreateBox(
      `sq-mp-box-${mp.id}`,
      { width: mp.width, height: mp.height, depth: mp.depth },
      scene,
    );
    deck.parent = root;
    deck.material = deckMat;
    deck.isPickable = false;

    const rim = CreateBox(
      `sq-mp-rim-${mp.id}`,
      { width: mp.width + 0.2, height: 0.22, depth: mp.depth + 0.2 },
      scene,
    );
    rim.parent = root;
    rim.position.y = mp.height * 0.5 - 0.1;
    rim.material = accentMat;
    rim.isPickable = false;

    const cloudBase = CreateBox(
      `sq-mp-cloud-${mp.id}`,
      { width: mp.width * 0.72, height: 0.48, depth: mp.depth * 0.72 },
      scene,
    );
    cloudBase.parent = root;
    cloudBase.position.y = -(mp.height * 0.5 + 0.24);
    cloudBase.material = puffMat;
    cloudBase.isPickable = false;

    this.stageNodes.push(root);
    return { id: mp.id, root };
  }

  private createBossTankVisual(tank: BossTankEntity): BossTankVisual {
    const scene = this.scene;
    const root = new TransformNode("sq-boss-tank-root", scene);
    root.position.set(tank.x, tank.y, tank.z);
    root.rotation.y = tank.hullYaw;

    const modelWrap = new TransformNode("sq-boss-tank-wrap", scene);
    modelWrap.parent = root;

    // Fallback articulated tank rig (only built when boss-tank.glb is not yet loaded)
    let fallbackRoot: TransformNode | null = null;
    let fallbackTurret: TransformNode | null = null;
    let fallbackBarrel: Mesh | null = null;
    let fallbackHatchPivot: TransformNode | null = null;
    let fallbackTreadMeshes: Record<TankTreadId, Mesh> | null = null;

    if (!this.catalog.isLoaded("boss-tank")) {
      fallbackRoot = new TransformNode("sq-boss-tank-fb", scene);
      fallbackRoot.parent = modelWrap;

      const oliveMat = this.createStageMat("sq-tank-fb-olive", hexToColor3("#4a5946"));
      const darkMat = this.createStageMat("sq-tank-fb-dark", hexToColor3("#2b333d"));
      const greenGlowMat = this.createStageMat("sq-tank-fb-tread-glow", new Color3(0, 0, 0), {
        emissive: hexToColor3("#22ff66"),
        disableLighting: true,
      });
      const goldCoreMat = this.createStageMat("sq-tank-fb-core-gold", new Color3(0, 0, 0), {
        emissive: hexToColor3("#fbbf24"),
        disableLighting: true,
      });

      const fbHull = CreateBox("sq-tank-fb-hull", { width: 2.6, height: 1.15, depth: 4.3 }, scene);
      fbHull.parent = fallbackRoot;
      fbHull.position.set(0, 0.96, 0);
      fbHull.material = oliveMat;
      fbHull.isPickable = false;

      for (const sx of [-1, 1]) {
        const track = CreateBox(
          `sq-tank-fb-track-${String(sx)}`,
          { width: 0.55, height: 0.85, depth: 4.1 },
          scene,
        );
        track.parent = fallbackRoot;
        track.position.set(sx * 1.15, 0.44, 0);
        track.material = darkMat;
        track.isPickable = false;
      }

      fallbackTreadMeshes = {} as Record<TankTreadId, Mesh>;
      for (const tread of tank.treads) {
        const pod = CreateSphere(`sq-tank-fb-${tread.id}`, { diameter: 0.62, segments: 8 }, scene);
        pod.parent = fallbackRoot;
        pod.position.set(tread.localX, tread.localY, tread.localZ);
        pod.material = greenGlowMat;
        pod.isPickable = false;
        fallbackTreadMeshes[tread.id] = pod;
      }

      fallbackTurret = new TransformNode("sq-tank-fb-turret-pivot", scene);
      fallbackTurret.parent = fallbackRoot;
      fallbackTurret.position.set(0, 1.55, -0.15);

      const turretBox = CreateBox(
        "sq-tank-fb-turret-box",
        { width: 1.9, height: 0.68, depth: 2.1 },
        scene,
      );
      turretBox.parent = fallbackTurret;
      turretBox.position.set(0, 0.34, 0);
      turretBox.material = oliveMat;
      turretBox.isPickable = false;

      fallbackBarrel = CreateCylinder(
        "sq-tank-fb-barrel",
        { height: 2.4, diameter: 0.24, tessellation: 8 },
        scene,
      );
      fallbackBarrel.parent = fallbackTurret;
      fallbackBarrel.rotation.x = Math.PI * 0.5;
      fallbackBarrel.position.set(0, 0.34, 1.85);
      fallbackBarrel.material = darkMat;
      fallbackBarrel.isPickable = false;

      const cupolaCore = CreateCylinder(
        "sq-tank-fb-core",
        { height: 0.28, diameter: 0.72, tessellation: 10 },
        scene,
      );
      cupolaCore.parent = fallbackTurret;
      cupolaCore.position.set(0, 0.68, -0.1);
      cupolaCore.material = goldCoreMat;
      cupolaCore.isPickable = false;

      fallbackHatchPivot = new TransformNode("sq-tank-fb-hatch-pivot", scene);
      fallbackHatchPivot.parent = fallbackTurret;
      fallbackHatchPivot.position.set(0, 0.72, -0.55);

      const hatchLid = CreateCylinder(
        "sq-tank-fb-hatch-lid",
        { height: 0.14, diameter: 0.92, tessellation: 12 },
        scene,
      );
      hatchLid.parent = fallbackHatchPivot;
      hatchLid.position.set(0, 0.08, 0.45);
      hatchLid.material = darkMat;
      hatchLid.isPickable = false;
    }

    // Bright pulsing golden halo floating above the open hatch when stunned!
    const haloMat = this.createStageMat("sq-tank-hatch-halo-mat", new Color3(0, 0, 0), {
      emissive: new Color3(1.0, 0.85, 0.16),
      alpha: 0.85,
      disableLighting: true,
    });
    const hatchHalo = CreateTorus(
      "sq-tank-hatch-halo",
      { diameter: 1.5, thickness: 0.12, tessellation: 24 },
      scene,
    );
    hatchHalo.material = haloMat;
    hatchHalo.isPickable = false;
    hatchHalo.setEnabled(false);
    this.stageMeshes.push(hatchHalo);

    // Bright red cannon telegraph laser sight beam (visible during telegraph!)
    const aimLaser = CreateCylinder(
      "sq-tank-aim-laser",
      { height: 1, diameter: 0.11, tessellation: 8 },
      scene,
    );
    aimLaser.material = this.aimLaserMat;
    aimLaser.isPickable = false;
    aimLaser.setEnabled(false);
    this.stageMeshes.push(aimLaser);

    this.stageNodes.push(root);

    return {
      root,
      modelWrap,
      fallbackRoot,
      fallbackTurret,
      fallbackBarrel,
      fallbackHatchPivot,
      fallbackTreadMeshes,
      aimLaser,
      hatchHalo,
      modelInstance: null,
      isMirroredGltf: false,
      hullPivot: null,
      turretPivot: null,
      barrelPivot: null,
      hatchPivot: null,
      barrelRestZ: 0,
      recoilTimer: 0,
      treadNodes: {},
      treadGlowMeshes: {},
    };
  }

  private buildVfxPools(): { readonly tracerProto: Mesh; readonly particleProto: Mesh } {
    const scene = this.scene;

    // 1. Bullet tracer pool (1 shared prototype + 18 instances)
    const tracerProto = CreateBox(
      "sq-tracer-proto",
      { width: 0.055, height: 0.055, depth: 1.0 },
      scene,
    );
    tracerProto.material = this.tracerMat;
    tracerProto.isPickable = false;
    tracerProto.setEnabled(false);
    this.persistentMeshes.push(tracerProto);

    for (let i = 0; i < TRACER_POOL_SIZE; i += 1) {
      const inst = tracerProto.createInstance(`sq-tracer-${String(i)}`);
      inst.isPickable = false;
      inst.setEnabled(false);
      this.tracers.push({ mesh: inst, active: false, age: 0, lifetime: 0.09 });
    }

    // 2. Active projectile visuals (1 shared VBO/IBO prototype cloned into 16 slots sharing 3 frozen materials)
    const projProto = CreateSphere("sq-proj-proto", { diameter: 0.28, segments: 6 }, scene);
    projProto.material = this.projRocketMat;
    projProto.isPickable = false;
    projProto.setEnabled(false);
    this.persistentMeshes.push(projProto);

    for (let i = 0; i < PROJECTILE_POOL_SIZE; i += 1) {
      const mesh = projProto.clone(`sq-proj-${String(i)}`, null);
      mesh.material = this.projRocketMat;
      mesh.isPickable = false;
      mesh.setEnabled(false);
      this.persistentMeshes.push(mesh);
      this.projectileSlots.push({ mesh, lastKind: "rocket", active: false });
    }

    // 3. Explosion spheres & shockwave rings (shared prototypes & 2 frozen materials; alpha faded via mesh.visibility)
    const expSphereProto = CreateSphere(
      "sq-exp-sphere-proto",
      { diameter: 1.0, segments: 8 },
      scene,
    );
    expSphereProto.material = this.expSphereMat;
    expSphereProto.isPickable = false;
    expSphereProto.setEnabled(false);

    const expRingProto = CreateTorus(
      "sq-exp-ring-proto",
      { diameter: 1.0, thickness: 0.14, tessellation: 20 },
      scene,
    );
    expRingProto.material = this.expRingMat;
    expRingProto.isPickable = false;
    expRingProto.setEnabled(false);
    this.persistentMeshes.push(expSphereProto, expRingProto);

    for (let i = 0; i < EXPLOSION_POOL_SIZE; i += 1) {
      const sphere = expSphereProto.clone(`sq-exp-sphere-${String(i)}`, null);
      sphere.material = this.expSphereMat;
      sphere.isPickable = false;
      sphere.setEnabled(false);

      const ring = expRingProto.clone(`sq-exp-ring-${String(i)}`, null);
      ring.material = this.expRingMat;
      ring.isPickable = false;
      ring.setEnabled(false);

      this.persistentMeshes.push(sphere, ring);
      this.explosions.push({
        sphere,
        ring,
        active: false,
        age: 0,
        lifetime: 0.48,
        maxRadius: 4.2,
      });
    }

    // 4. Pooled spark/puff particles (1 shared prototype + 72 instances)
    const particleProto = CreateSphere(
      "sq-vfx-particle-proto",
      { diameter: 0.14, segments: 5 },
      scene,
    );
    particleProto.material = this.particleMat;
    particleProto.isPickable = false;
    particleProto.setEnabled(false);
    this.persistentMeshes.push(particleProto);

    for (let i = 0; i < PARTICLE_POOL_SIZE; i += 1) {
      const inst = particleProto.createInstance(`sq-vfx-p-${String(i)}`);
      inst.isPickable = false;
      inst.setEnabled(false);
      this.particles.push({
        mesh: inst,
        active: false,
        vx: 0,
        vy: 0,
        vz: 0,
        gravity: 9.8,
        baseScale: 1,
        age: 0,
        lifetime: 0.4,
      });
    }

    return { tracerProto, particleProto };
  }

  private populatePersistentModels(): void {
    if (!this.squirrel) {
      return;
    }
    // 1. Hero Squirrel articulated rig
    if (!this.squirrel.modelInstance && this.catalog.isLoaded("squirrel")) {
      const sqInst = this.catalog.instantiate("squirrel", { namePrefix: "hero-squirrel" });
      if (sqInst) {
        this.squirrel.fallbackRoot?.dispose(false, false);
        this.squirrel.fallbackRoot = null;
        sqInst.root.parent = this.squirrel.modelWrap;
        sqInst.root.position.set(0, 0, 0);
        sqInst.root.rotation.set(0, 0, 0);
        this.squirrel.modelInstance = sqInst;
        this.squirrel.body = findNamedChildNode(sqInst.root, "BodyPivot");
        this.squirrel.head = findNamedChildNode(sqInst.root, "HeadPivot");
        this.squirrel.tail = findNamedChildNode(sqInst.root, "TailPivot");
        this.squirrel.armLeft = findNamedChildNode(sqInst.root, "ArmLeftPivot");
        this.squirrel.armRight = findNamedChildNode(sqInst.root, "ArmRightPivot");
        this.squirrel.legLeft = findNamedChildNode(sqInst.root, "LegLeftPivot");
        this.squirrel.legRight = findNamedChildNode(sqInst.root, "LegRightPivot");
        this.squirrel.gunSocket = findNamedChildNode(sqInst.root, "GunSocket");
      }
    }

    // 2. Hero oversized weapons mounted on squirrelGunMount
    let newlyLoadedWeapon = false;
    for (const weaponId of WEAPON_ORDER) {
      if (this.squirrel.weaponInstances[weaponId]) continue;
      const wModelId = WEAPON_MODEL_IDS[weaponId];
      if (!this.catalog.isLoaded(wModelId)) continue;
      const inst = this.catalog.instantiate(wModelId, { namePrefix: `hero-${weaponId}` });
      if (inst) {
        newlyLoadedWeapon = true;
        inst.root.parent = this.squirrel.gunMount;
        inst.root.position.set(0, 0, 0);
        inst.root.rotation.set(0, 0, 0);
        inst.root.scaling.setAll(1.16);
        inst.root.setEnabled(weaponId === this.sim.player.equippedWeapon);
        this.squirrel.weaponInstances[weaponId] = inst;
      }
    }
    if (newlyLoadedWeapon) {
      this.squirrel.fallbackGun?.dispose(false, false);
      this.squirrel.fallbackGun = null;
      this.squirrel.lastWeaponId = null;
    }

    // 3. Single ThinInstance master for all Brown Acorns (replaces 96 nodes & disposes fallback sphere)
    if (!this.brownAcornModelInstance && this.catalog.isLoaded("acorn")) {
      const inst = this.catalog.instantiate("acorn", {
        namePrefix: "acorn-thin-master",
        doNotInstantiate: true,
      });
      if (inst) {
        inst.root.position.set(0, 0, 0);
        inst.root.rotation.set(0, 0, 0);
        inst.root.scaling.setAll(0.62);
        inst.root.computeWorldMatrix(true);
        const batches: BrownAcornBatchMesh[] = [];
        for (const child of inst.root.getChildMeshes(false)) {
          if (!(child instanceof Mesh)) continue;
          child.computeWorldMatrix(true);
          const localMat = child.getWorldMatrix().clone();
          const det = localMat.determinant();
          if (Math.abs(det) <= 1e-8) continue;
          const localMatInv = localMat.clone();
          localMatInv.invert();
          child.freezeWorldMatrix();
          child.alwaysSelectAsActiveMesh = true;
          const buffer = new Float32Array(INITIAL_BROWN_ACORN_CAPACITY * 16);
          child.thinInstanceSetBuffer("matrix", buffer, 16, false);
          child.thinInstanceCount = 0;
          child.setEnabled(false);
          batches.push({
            mesh: child,
            localMat,
            localMatInv,
            isIdentityLocal: localMat.isIdentity(),
            buffer,
            bufferCapacity: INITIAL_BROWN_ACORN_CAPACITY,
          });
        }
        if (batches.length > 0) {
          this.brownAcornModelInstance = inst;
          this.brownAcornBatches.push(...batches);
          if (this.brownAcornFallbackProto && !this.brownAcornFallbackProto.isDisposed()) {
            this.brownAcornFallbackProto.dispose(false, false);
          }
          this.brownAcornFallbackProto = null;
        } else {
          inst.dispose();
        }
      }
    }
  }

  private populateSingleAgentModel(agent: AgentEntity, vis: AgentVisual): void {
    if (!vis.modelInstance && this.catalog.isLoaded("agent")) {
      const inst = this.catalog.instantiate("agent", { namePrefix: `agent-${String(agent.id)}` });
      if (inst) {
        vis.fallbackRoot?.dispose(false, false);
        vis.fallbackRoot = null;
        inst.root.parent = vis.modelWrap;
        inst.root.position.set(0, 0, 0);
        inst.root.rotation.set(0, 0, 0);
        vis.modelInstance = inst;
        vis.torso = findNamedChildNode(inst.root, "TorsoPivot");
        vis.head = findNamedChildNode(inst.root, "HeadPivot");
        vis.armLeft = findNamedChildNode(inst.root, "ArmLeftPivot");
        vis.armRight = findNamedChildNode(inst.root, "ArmRightPivot");
        vis.legLeft = findNamedChildNode(inst.root, "LegLeftPivot");
        vis.legRight = findNamedChildNode(inst.root, "LegRightPivot");
        vis.weaponHand = findNamedChildNode(inst.root, "WeaponHand");
      }
    }

    if (!vis.weaponInstance) {
      const wId = WEAPON_MODEL_IDS[agent.weaponId];
      if (!this.catalog.isLoaded(wId)) {
        return;
      }
      const wInst = this.catalog.instantiate(wId, { namePrefix: `agent-w-${String(agent.id)}` });
      if (wInst) {
        vis.fallbackGun?.dispose(false, false);
        vis.fallbackGun = null;
        wInst.root.parent = vis.weaponHandOffset;
        wInst.root.position.set(0, 0, 0);
        wInst.root.rotation.set(0, 0, 0);
        wInst.root.scaling.setAll(0.74);
        vis.weaponInstance = wInst;
      }
    }
  }

  private populateStageModels(): void {
    // 1. Men-in-Black Agents + their weapons
    for (const agent of this.sim.agents) {
      const vis = this.agentVisuals.get(agent.id);
      if (vis) {
        this.populateSingleAgentModel(agent, vis);
      }
    }

    // 2. Golden Acorns
    if (this.catalog.isLoaded("golden-acorn")) {
      for (const gVis of this.goldenAcornVisuals) {
        if (gVis.modelInstance) continue;
        const inst = this.catalog.instantiate("golden-acorn", {
          namePrefix: `golden-acorn-${String(gVis.id)}`,
        });
        if (inst) {
          gVis.fallbackMesh?.dispose(false, false);
          gVis.fallbackMesh = null;
          inst.root.parent = gVis.spinner;
          inst.root.position.set(0, 0, 0);
          gVis.modelInstance = inst;
        }
      }
    }

    // 3. Weapon Pickup pedestals
    for (const wp of this.weaponPickupVisuals) {
      if (wp.modelInstance) continue;
      const wModelId = WEAPON_MODEL_IDS[wp.weaponId];
      if (!this.catalog.isLoaded(wModelId)) continue;
      const inst = this.catalog.instantiate(wModelId, { namePrefix: `pickup-${wp.id}` });
      if (inst) {
        wp.fallbackMesh?.dispose(false, false);
        wp.fallbackMesh = null;
        inst.root.parent = wp.spinner;
        inst.root.position.set(0, 0, 0);
        inst.root.scaling.setAll(1.25);
        wp.modelInstance = inst;
      }
    }

    // 4. Dynamic Trash Bins
    if (this.catalog.isLoaded("trash-bin")) {
      for (const bin of this.trashBinVisuals) {
        if (bin.modelInstance) continue;
        const inst = this.catalog.instantiate("trash-bin", {
          namePrefix: `trash-bin-${String(bin.id)}`,
        });
        if (inst) {
          bin.fallbackMesh?.dispose(false, false);
          bin.fallbackMesh = null;
          inst.root.parent = bin.root;
          inst.root.position.set(0, 0, 0);
          bin.modelInstance = inst;
        }
      }
    }

    // 5. Stage Oak Trees (frozen world matrices!)
    if (this.stageInstances.length === 0 && this.catalog.isLoaded("oak-tree")) {
      for (let i = 0; i < this.treeRoots.length; i += 1) {
        const treeRoot = this.treeRoots[i];
        const fallback = this.treeFallbacks[i];
        if (!treeRoot) continue;
        const inst = this.catalog.instantiate("oak-tree", { namePrefix: `oak-tree-${String(i)}` });
        if (inst) {
          fallback?.dispose(false, false);
          this.treeFallbacks[i] = null;
          inst.root.parent = treeRoot;
          inst.root.position.set(0, 0, 0);
          inst.freeze();
          this.stageInstances.push(inst);
        }
      }
    }

    // 6. Father's Armored Tank Boss (boss-tank.glb)
    if (
      this.bossTankVisual &&
      !this.bossTankVisual.modelInstance &&
      this.catalog.isLoaded("boss-tank")
    ) {
      const tv = this.bossTankVisual;
      const inst = this.catalog.instantiate("boss-tank", { namePrefix: "boss-tank" });
      if (inst) {
        tv.fallbackRoot?.dispose(false, false);
        tv.fallbackRoot = null;
        tv.fallbackTurret = null;
        tv.fallbackBarrel = null;
        tv.fallbackHatchPivot = null;
        tv.fallbackTreadMeshes = null;
        inst.root.parent = tv.modelWrap;
        inst.root.position.set(0, 0, 0);
        inst.root.rotation.set(0, 0, 0);
        tv.modelInstance = inst;
        tv.isMirroredGltf = inst.rootNodes.some(
          (n) => n instanceof TransformNode && n.scaling.z < 0,
        );
        tv.hullPivot = findNamedChildNode(inst.root, "HullPivot");
        tv.turretPivot = findNamedChildNode(inst.root, "TurretPivot");
        tv.barrelPivot = findNamedChildNode(inst.root, "BarrelPivot");
        tv.hatchPivot = findNamedChildNode(inst.root, "HatchPivot");
        tv.barrelRestZ = tv.barrelPivot ? tv.barrelPivot.position.z : 0;

        for (const simId of TANK_TREAD_IDS) {
          const lookupName = tv.isMirroredGltf ? TANK_TREAD_MIRROR_SWAP[simId] : simId;
          const node = findNamedChildNode(inst.root, lookupName);
          tv.treadNodes[simId] = node;
          if (node) {
            const glowMeshes = node
              .getChildMeshes(false)
              .filter((m) => m.name.includes("GlowCore") || m.name.includes("Glow"));
            tv.treadGlowMeshes[simId] = glowMeshes;
          }
        }
      }
    }
  }

  private resetTransientVfx(): void {
    this.screenShake = 0;
    for (const t of this.tracers) {
      t.active = false;
      t.mesh.setEnabled(false);
    }
    for (const p of this.projectileSlots) {
      p.active = false;
      p.mesh.setEnabled(false);
    }
    for (const e of this.explosions) {
      e.active = false;
      e.sphere.setEnabled(false);
      e.ring.setEnabled(false);
    }
    for (const pt of this.particles) {
      pt.active = false;
      pt.mesh.setEnabled(false);
    }
    for (const vis of this.agentVisuals.values()) {
      vis.ragdollRotX = 0;
      vis.ragdollRotZ = 0;
      vis.lastMarkerKind = "none";
      vis.markerRoot.setEnabled(false);
    }
    if (this.bossTankVisual) {
      this.bossTankVisual.recoilTimer = 0;
    }
  }

  private spawnTracer(
    ox: number,
    oy: number,
    oz: number,
    tx: number,
    ty: number,
    tz: number,
  ): void {
    const slot = this.tracers[this.tracerCursor];
    this.tracerCursor = (this.tracerCursor + 1) % this.tracers.length;
    if (!slot) return;

    const dx = tx - ox;
    const dy = ty - oy;
    const dz = tz - oz;
    const rawDist = Math.hypot(dx, dy, dz);
    if (rawDist < 0.05) return;
    const nx = dx / rawDist;
    const ny = dy / rawDist;
    const nz = dz / rawDist;
    const dist = Math.min(38, rawDist);

    this.tracerStartScratch.set(ox, oy, oz);
    this.tracerEndScratch.set(ox + nx * dist, oy + ny * dist, oz + nz * dist);
    slot.mesh.position.set(ox + nx * (dist * 0.5), oy + ny * (dist * 0.5), oz + nz * (dist * 0.5));
    slot.mesh.scaling.set(1, 1, dist);
    slot.mesh.lookAt(this.tracerEndScratch);
    slot.mesh.setEnabled(true);
    slot.active = true;
    slot.age = 0;
    slot.lifetime = 0.085;
  }

  private spawnExplosion(x: number, y: number, z: number, radius: number): void {
    const slot = this.explosions[this.explosionCursor];
    this.explosionCursor = (this.explosionCursor + 1) % this.explosions.length;
    if (!slot) return;

    slot.active = true;
    slot.age = 0;
    slot.lifetime = 0.48;
    slot.maxRadius = Math.max(1.8, radius * 0.9);
    slot.sphere.position.set(x, y, z);
    slot.ring.position.set(x, Math.max(0.15, y * 0.45), z);
    slot.sphere.scaling.setAll(0.4);
    slot.ring.scaling.set(0.5, 0.25, 0.5);
    slot.sphere.visibility = 1.0;
    slot.ring.visibility = 1.0;
    slot.sphere.setEnabled(true);
    slot.ring.setEnabled(true);
    this.spawnParticleBurst(x, y, z, 14, 7.2, 1.35);
  }

  private spawnParticleBurst(
    x: number,
    y: number,
    z: number,
    count: number,
    speed: number,
    scale = 1.0,
    gravity = 11.0,
  ): void {
    for (let i = 0; i < count; i += 1) {
      const slot = this.particles[this.particleCursor];
      this.particleCursor = (this.particleCursor + 1) % this.particles.length;
      if (!slot) continue;
      const angle = (i / Math.max(1, count)) * Math.PI * 2 + this.animClock * 1.7;
      const ring = 0.45 + ((i * 37) % 10) * 0.06;
      slot.active = true;
      slot.age = 0;
      slot.lifetime = 0.28 + ((i * 19) % 10) * 0.025;
      slot.baseScale = scale * (0.75 + ((i * 13) % 5) * 0.14);
      slot.gravity = gravity;
      slot.vx = Math.cos(angle) * speed * ring;
      slot.vy = speed * (0.35 + ((i * 29) % 10) * 0.06);
      slot.vz = Math.sin(angle) * speed * ring;
      slot.mesh.position.set(x, y, z);
      slot.mesh.scaling.setAll(slot.baseScale);
      slot.mesh.setEnabled(true);
    }
  }

  handleEvents(events: readonly SimEvent[]): void {
    if (this.disposed || !this.persistentBuilt) {
      return;
    }
    for (const ev of events) {
      switch (ev.type) {
        case "weapon-fired": {
          const isHeavy = ev.weaponId === "shotgun" || ev.weaponId === "rocket";
          this.screenShake = Math.max(this.screenShake, isHeavy ? 0.24 : 0.09);
          if (ev.weaponId !== "rocket") {
            this.spawnTracer(ev.originX, ev.originY, ev.originZ, ev.hitX, ev.hitY, ev.hitZ);
          }
          this.spawnParticleBurst(
            ev.originX,
            ev.originY,
            ev.originZ,
            isHeavy ? 8 : 4,
            isHeavy ? 4.4 : 2.8,
            isHeavy ? 1.15 : 0.78,
            3.5,
          );
          break;
        }
        case "agent-hit":
          this.spawnParticleBurst(ev.x, ev.y, ev.z, ev.crit ? 8 : 5, 4.5, 0.9);
          break;
        case "takedown-impact":
          this.screenShake = Math.max(this.screenShake, 0.34);
          this.spawnExplosion(ev.x, ev.y, ev.z, 2.2);
          break;
        case "explosion":
          this.screenShake = Math.max(this.screenShake, 0.42);
          this.spawnExplosion(ev.x, ev.y, ev.z, ev.radius);
          break;
        case "acorn-pickup":
          this.spawnParticleBurst(
            ev.x,
            ev.y,
            ev.z,
            ev.golden ? 14 : 5,
            ev.golden ? 5.2 : 3.0,
            ev.golden ? 1.2 : 0.75,
            4.0,
          );
          break;
        case "umbrella-bounce":
          this.spawnParticleBurst(ev.x, ev.y + 0.15, ev.z, 7, 3.6, 0.9, 6.0);
          break;
        case "trash-bin-hit":
          this.spawnParticleBurst(ev.x, ev.y, ev.z, 6, 4.0, 0.85, 9.0);
          break;
        case "target-hit":
          if (ev.wingCleared) {
            this.screenShake = Math.max(this.screenShake, 0.2);
          }
          this.spawnParticleBurst(
            ev.x,
            ev.y,
            ev.z,
            ev.wingCleared ? 14 : 8,
            ev.wingCleared ? 5.4 : 4.0,
            ev.wingCleared ? 1.2 : 0.95,
            6.5,
          );
          break;
        case "water-splash":
          this.spawnParticleBurst(ev.x, ev.y + 0.18, ev.z, 10, 4.6, 1.0, 9.5);
          break;
        case "slide-complete":
          if (ev.allCompleted) {
            this.screenShake = Math.max(this.screenShake, 0.24);
          }
          this.spawnParticleBurst(
            ev.x,
            ev.y + 0.35,
            ev.z,
            ev.allCompleted ? 16 : 10,
            ev.allCompleted ? 5.8 : 4.4,
            ev.allCompleted ? 1.25 : 1.0,
            4.8,
          );
          break;
        case "hazard-respawn":
          this.screenShake = Math.max(this.screenShake, 0.24);
          this.spawnParticleBurst(ev.x, ev.y + 0.25, ev.z, 12, 4.8, 1.05, 5.5);
          break;
        case "tank-fire":
          this.screenShake = Math.max(this.screenShake, 0.28);
          if (this.bossTankVisual) {
            this.bossTankVisual.recoilTimer = 0.28;
          }
          this.spawnParticleBurst(ev.x, ev.y, ev.z, 10, 5.5, 1.3, 4.0);
          break;
        case "tank-tread-hit":
          if (ev.destroyed) {
            this.screenShake = Math.max(this.screenShake, 0.25);
            this.spawnExplosion(ev.x, ev.y, ev.z, 2.0);
          } else {
            this.spawnParticleBurst(ev.x, ev.y, ev.z, 7, 4.4, 0.95, 8.0);
          }
          break;
        case "tank-stunned":
          this.screenShake = Math.max(this.screenShake, 0.36);
          this.spawnExplosion(ev.x, ev.y + 0.2, ev.z, 2.8);
          break;
        case "tank-hatch-hit":
          if (ev.defeated) {
            this.screenShake = Math.max(this.screenShake, 0.5);
            this.spawnExplosion(ev.x, ev.y, ev.z, 5.2);
          } else if (ev.phaseCleared) {
            this.screenShake = Math.max(this.screenShake, 0.38);
            this.spawnExplosion(ev.x, ev.y, ev.z, 3.6);
          } else {
            this.spawnParticleBurst(ev.x, ev.y, ev.z, 8, 4.8, 1.05, 6.0);
          }
          break;
        case "player-damaged":
          this.screenShake = Math.max(this.screenShake, 0.26);
          break;
        default:
          break;
      }
    }
  }

  update(dtSeconds: number): void {
    if (this.disposed || !this.persistentBuilt) {
      return;
    }

    const dt = Math.max(0, Math.min(0.05, Number.isFinite(dtSeconds) ? dtSeconds : 0));

    // Rebuild biome & stage-scoped geometry cleanly whenever levelId changes
    this.rebuildStageIfNeeded();

    if (this.sim.worldRevision !== this.lastWorldRevision) {
      this.lastWorldRevision = this.sim.worldRevision;
      this.resetTransientVfx();
    }

    const animateWorld =
      this.sim.mode === "menu" ||
      (this.sim.mode === "playing" && !this.sim.frozen && !this.sim.debugPanelPaused);
    const vfxDt = animateWorld ? dt * this.sim.worldTimeScale : 0;
    this.animClock += animateWorld ? dt : 0;
    this.screenShake = Math.max(0, this.screenShake - dt * 1.85);

    this.updateBiomeAnimations();
    this.updateSquirrelRig();
    this.updateAgents(vfxDt);
    this.updateCollectiblesAndProps();
    this.updateStageMechanics(vfxDt);
    this.updateVfxPools(vfxDt);
    this.updateCamera();
  }

  private updateBiomeAnimations(): void {
    const t = this.animClock;
    if (this.lavaMat) {
      const pulse = 0.88 + Math.sin(t * 2.4) * 0.12;
      this.lavaMat.emissiveColor.set(1.0 * pulse, 0.35 * pulse, 0.12 * pulse);
    }
    if (this.waterMat) {
      const shimmer = 0.5 + Math.sin(t * 2.1) * 0.5;
      this.waterMat.emissiveColor.set(
        0.05 + shimmer * 0.04,
        0.28 + shimmer * 0.06,
        0.4 + shimmer * 0.07,
      );
    }
    if (this.flagPennant) {
      this.flagPennant.rotation.y = Math.sin(t * 5.2) * 0.2;
    }
    if (this.skyCloudDeckRoot) {
      this.skyCloudDeckRoot.position.x = Math.sin(t * 0.08) * 6.0;
    }
  }

  private updateSquirrelRig(): void {
    const sq = this.squirrel;
    if (!sq) {
      return;
    }
    const p = this.sim.player;

    sq.root.position.set(p.x, p.y, p.z);
    sq.root.rotation.y = p.facingYaw;

    if (sq.lastWeaponId !== p.equippedWeapon) {
      sq.lastWeaponId = p.equippedWeapon;
      for (const wId of WEAPON_ORDER) {
        sq.weaponInstances[wId]?.root.setEnabled(wId === p.equippedWeapon);
      }
      const muzzleZ = WEAPON_MUZZLE_LOCAL_Z[p.equippedWeapon];
      sq.muzzleFlashRoot.position.set(0, 0.14, muzzleZ);
    }

    const invert = p.jetpackInvertBlend;
    const dashSpin = p.dashTimer > 0 ? (1 - p.dashTimer / 0.22) * Math.PI * 2 : 0;
    const bitePitch = p.biteTimer > 0 ? Math.sin((p.biteTimer / 0.22) * Math.PI) * 0.52 : 0;

    sq.tiltPivot.rotation.x = invert * 1.56 + bitePitch;
    sq.tiltPivot.rotation.z = dashSpin;

    const spec = WEAPON_SPECS[p.equippedWeapon];
    const recoilFrac =
      p.recoilVisualTimer > 0
        ? Math.min(1, p.recoilVisualTimer / Math.max(0.12, spec.fireIntervalSec))
        : 0;
    const reloadSpin =
      p.reloadingTimer > 0 ? (1 - p.reloadingTimer / RELOAD_DURATION_SEC) * Math.PI * 2 : 0;

    const aimPitchOffset = invert > 0.25 ? 0.04 : clampNum(-p.pitch * 0.72, -0.75, 0.75);
    const gunSideOffset = lerpNum(0.095, 0.03, invert);
    sq.gunMount.position.set(gunSideOffset, 0.055 + recoilFrac * 0.025, 0.148 - recoilFrac * 0.065);
    sq.gunMount.rotation.x =
      aimPitchOffset - recoilFrac * (invert > 0.25 ? 0.1 : 0.26) + reloadSpin;

    const showFlash = p.muzzleFlashTimer > 0;
    sq.muzzleFlashRoot.setEnabled(showFlash);
    if (showFlash) {
      const flashScale =
        (p.equippedWeapon === "shotgun" || p.equippedWeapon === "rocket" ? 1.45 : 1.0) *
        (0.85 + Math.abs(Math.sin(this.animClock * 42)) * 0.35);
      sq.muzzleFlashRoot.scaling.setAll(flashScale);
      sq.muzzleFlashRoot.rotation.z = this.animClock * 24;
    }

    const speedXZ = Math.hypot(p.vx, p.vz);
    const runFactor = p.grounded ? Math.min(1, speedXZ / 5.5) : 0;
    const scurry = Math.sin(p.scurryPhase);

    if (sq.body) {
      sq.body.position.y = 0.125 + Math.abs(scurry) * 0.018 * runFactor;
    }
    if (sq.head) {
      sq.head.rotation.x = clampNum(-p.pitch * 0.35, -0.4, 0.35);
      sq.head.rotation.y = Math.sin(this.animClock * 2.2) * 0.08 * (1 - runFactor);
    }
    if (sq.tail) {
      sq.tail.rotation.x = p.grounded
        ? -0.08 + Math.sin(this.animClock * 5.2 + p.scurryPhase * 0.4) * 0.16
        : -0.35 - invert * 0.35 + Math.sin(this.animClock * 16) * 0.14;
      sq.tail.rotation.z = Math.sin(this.animClock * 4.1) * 0.14;
    }
    if (sq.legLeft && sq.legRight) {
      if (p.grounded) {
        sq.legLeft.rotation.x = scurry * 0.62 * runFactor;
        sq.legRight.rotation.x = -scurry * 0.62 * runFactor;
      } else {
        const kick = Math.sin(this.animClock * 18) * 0.5;
        sq.legLeft.rotation.x = 0.4 + kick;
        sq.legRight.rotation.x = 0.4 - kick;
      }
    }
    if (sq.armLeft && sq.armRight) {
      const armRecoil = recoilFrac * 0.32;
      sq.armLeft.rotation.x = -0.2 - armRecoil;
      sq.armRight.rotation.x = -0.2 - armRecoil;
    }
  }

  private updateAgents(dt: number): void {
    const p = this.sim.player;
    const solids = this.sim.level.solids;
    const activeIds = this.activeAgentIdsScratch;
    activeIds.clear();

    for (const agent of this.sim.agents) {
      activeIds.add(agent.id);
      let vis = this.agentVisuals.get(agent.id);
      if (!vis) {
        // Dynamically spawned reinforcement Agents (e.g., Tank Hangar Phase 2 & 3!)
        vis = this.createAgentVisual(agent);
        this.agentVisuals.set(agent.id, vis);
        if (this.catalog.getLoadedCount() > 0) {
          this.populateSingleAgentModel(agent, vis);
        }
      }

      vis.root.setEnabled(true);
      vis.root.position.set(agent.x, agent.y, agent.z);
      vis.root.rotation.y = agent.yaw;

      const showWeapon =
        agent.disarmedTimer <= 0 &&
        agent.state !== "defeated" &&
        agent.state !== "ragdoll_launched";
      vis.weaponShoulder.setEnabled(showWeapon);

      if (agent.state === "ragdoll_launched") {
        vis.ragdollRotX += agent.ragdollSpinX * dt;
        vis.ragdollRotZ += agent.ragdollSpinZ * dt;
        vis.bodyPivot.position.set(0, 0.9, 0);
        vis.bodyPivot.rotation.set(vis.ragdollRotX, 0, vis.ragdollRotZ);
        vis.modelWrap.position.set(0, -0.9, 0);
        vis.markerRoot.setEnabled(false);
        vis.lastMarkerKind = "none";
        vis.aimLaser.setEnabled(false);
        vis.bossRing?.setEnabled(false);
        continue;
      }

      if (agent.state === "defeated") {
        vis.bodyPivot.position.set(0, 0.16, 0);
        vis.bodyPivot.rotation.set(Math.PI * 0.48, 0, 0.25);
        vis.modelWrap.position.set(0, -0.1, 0);
        vis.markerRoot.setEnabled(false);
        vis.lastMarkerKind = "none";
        vis.aimLaser.setEnabled(false);
        vis.bossRing?.setEnabled(false);
        continue;
      }

      vis.bodyPivot.position.set(0, 0, 0);
      vis.bodyPivot.rotation.set(0, 0, 0);
      vis.modelWrap.position.set(0, 0, 0);
      vis.bossRing?.setEnabled(agent.isBoss);
      if (vis.bossRing) {
        const pulse = 1 + Math.sin(this.animClock * 4.0) * 0.08;
        vis.bossRing.scaling.set(pulse, 0.35, pulse);
      }

      const isMoving = agent.state === "patrol" || agent.state === "chase";
      const stride = isMoving
        ? Math.sin(this.animClock * (agent.state === "chase" ? 9.5 : 5.5) + agent.id)
        : 0;

      if (vis.legLeft && vis.legRight) {
        vis.legLeft.rotation.x = stride * 0.44;
        vis.legRight.rotation.x = -stride * 0.44;
      }

      if (agent.state === "staggered") {
        const panic = Math.sin(this.animClock * 14 + agent.id) * 0.2;
        if (vis.torso) vis.torso.rotation.x = -0.1;
        if (vis.armLeft) {
          vis.armLeft.rotation.x = -1.92 + panic;
          vis.armLeft.rotation.z = 0.58;
        }
        if (vis.armRight) {
          vis.armRight.rotation.x = -1.92 - panic;
          vis.armRight.rotation.z = -0.58;
        }
        vis.weaponShoulder.rotation.x = -1.92 - panic;
      } else if (agent.state === "aim_telegraph" || agent.state === "shoot") {
        if (vis.torso) vis.torso.rotation.x = 0.06;
        if (vis.armLeft) {
          vis.armLeft.rotation.x = -0.45;
          vis.armLeft.rotation.z = 0;
        }
        if (vis.armRight) {
          vis.armRight.rotation.x = -1.48;
          vis.armRight.rotation.z = 0;
        }
        vis.weaponShoulder.rotation.x = -1.48;
      } else {
        if (vis.torso) vis.torso.rotation.x = agent.state === "chase" ? 0.1 : 0;
        if (vis.armLeft) {
          vis.armLeft.rotation.x = -stride * 0.34;
          vis.armLeft.rotation.z = 0;
        }
        const restArmX = agent.state === "alert" ? -1.1 : -0.38 + stride * 0.22;
        if (vis.armRight) {
          vis.armRight.rotation.x = restArmX;
          vis.armRight.rotation.z = 0;
        }
        vis.weaponShoulder.rotation.x = restArmX;
      }

      if (agent.state === "aim_telegraph") {
        const ox = agent.x + Math.sin(agent.yaw) * 0.55;
        const oy = agent.y + 1.32;
        const oz = agent.z + Math.cos(agent.yaw) * 0.55;
        const tx = p.x;
        const ty = p.y + 0.24;
        const tz = p.z;
        const dx = tx - ox;
        const dy = ty - oy;
        const dz = tz - oz;
        const rawDist = Math.max(0.25, Math.hypot(dx, dy, dz));
        const nx = dx / rawDist;
        const ny = dy / rawDist;
        const nz = dz / rawDist;
        const wallT = raycastWorldSolids(ox, oy, oz, nx, ny, nz, rawDist, solids);
        const beamDist = Math.max(0.25, wallT ?? rawDist);
        const endX = ox + nx * beamDist;
        const endY = oy + ny * beamDist;
        const endZ = oz + nz * beamDist;

        vis.aimLaser.position.set(
          ox + nx * (beamDist * 0.5),
          oy + ny * (beamDist * 0.5),
          oz + nz * (beamDist * 0.5),
        );
        vis.aimLaser.scaling.set(1, beamDist, 1);
        this.tracerEndScratch.set(endX, endY, endZ);
        vis.aimLaser.lookAt(this.tracerEndScratch);
        vis.aimLaser.rotation.x += Math.PI * 0.5;
        vis.aimLaser.setEnabled(true);
      } else {
        vis.aimLaser.setEnabled(false);
      }

      const markerKind: AgentVisual["lastMarkerKind"] =
        agent.state === "staggered"
          ? "stagger"
          : agent.state === "alert" || agent.state === "aim_telegraph"
            ? "alert"
            : agent.isBoss
              ? "boss"
              : "none";

      if (markerKind !== vis.lastMarkerKind) {
        vis.lastMarkerKind = markerKind;
        vis.markerRoot.setEnabled(markerKind !== "none");
        const mat =
          markerKind === "stagger"
            ? this.markerStaggerMat
            : markerKind === "boss"
              ? this.markerBossMat
              : this.markerAlertMat;
        vis.markerStem.material = mat;
        vis.markerDot.material = mat;
      }
      if (markerKind !== "none") {
        vis.markerRoot.position.y = 2.26 + Math.sin(this.animClock * 6.5 + agent.id) * 0.08;
        vis.markerRoot.rotation.y = this.animClock * (markerKind === "stagger" ? 4.5 : 1.5);
      }
    }

    // Hide any extra reinforcement visuals if stage was reset without switching levelId
    for (const [id, vis] of this.agentVisuals) {
      if (!activeIds.has(id)) {
        vis.root.setEnabled(false);
        vis.aimLaser.setEnabled(false);
      }
    }
  }

  private updateCollectiblesAndProps(): void {
    const t = this.animClock;

    // 1. Golden Acorns & unified lock domes (via sim.isGoldenAcornUnlocked)
    for (const g of this.sim.goldenAcorns) {
      const vis = this.goldenAcornVisuals[g.id];
      if (!vis) continue;
      const unlocked = this.sim.isGoldenAcornUnlocked(g);
      // Boss-phase acorns remain hidden until their Tank phase unlocks them
      const visible = !g.collected && (g.lockKind !== "boss-phase" || unlocked);
      vis.root.setEnabled(visible);
      if (visible) {
        vis.root.position.set(g.x, g.y + Math.sin(t * 2.8 + g.id) * 0.14, g.z);
        vis.spinner.rotation.y = t * 1.9 + g.id;
        vis.haloRing.rotation.x = Math.PI * 0.5 + Math.sin(t * 2.2 + g.id) * 0.25;
        vis.haloRing.rotation.z = t * 1.4;
      }
      if (vis.lockDomeMesh) {
        const showDome = !g.collected && !unlocked;
        vis.lockDomeMesh.setEnabled(showDome);
        if (showDome && vis.lockDomeMat) {
          vis.lockDomeMat.alpha = 0.24 + Math.sin(t * 4.5 + g.id) * 0.07;
          vis.lockDomeMesh.rotation.y = t * 0.7;
        }
      }
    }

    // 2. Floating & Dynamic Brown Acorns (compacted ThinInstance batch — zero 96-slot limit!)
    const acorns = this.sim.brownAcorns;
    let activeAcornCount = 0;
    for (let i = 0; i < acorns.length; i += 1) {
      if (!acorns[i]?.collected) {
        activeAcornCount += 1;
      }
    }

    if (this.brownAcornBatches.length > 0) {
      if (activeAcornCount === 0) {
        for (const batch of this.brownAcornBatches) {
          batch.mesh.thinInstanceCount = 0;
          batch.mesh.setEnabled(false);
        }
      } else {
        for (const batch of this.brownAcornBatches) {
          if (activeAcornCount > batch.bufferCapacity) {
            const nextCap = Math.max(activeAcornCount, batch.bufferCapacity * 2);
            batch.buffer = new Float32Array(nextCap * 16);
            batch.bufferCapacity = nextCap;
            batch.mesh.thinInstanceSetBuffer("matrix", batch.buffer, 16, false);
          }
        }
        let slotIdx = 0;
        for (let i = 0; i < acorns.length; i += 1) {
          const entity = acorns[i];
          if (!entity || entity.collected) continue;
          const bob = entity.dynamic ? 0 : Math.sin(t * 3.1 + entity.bobPhase) * 0.12;
          const rotY = t * 2.2 + entity.bobPhase;
          Quaternion.FromEulerAnglesToRef(0, rotY, 0, this.acornRotScratch);
          this.acornPosScratch.set(entity.x, entity.y + bob, entity.z);
          Matrix.ComposeToRef(
            this.acornScaleScratch,
            this.acornRotScratch,
            this.acornPosScratch,
            this.acornWorldMatScratch,
          );
          const offset = slotIdx * 16;
          for (const batch of this.brownAcornBatches) {
            if (batch.isIdentityLocal) {
              this.acornWorldMatScratch.copyToArray(batch.buffer, offset);
            } else {
              // p * (M_local * M_world * M_localInv) * M_local = p * M_local * M_world
              batch.localMat.multiplyToRef(this.acornWorldMatScratch, this.acornTmpMatScratch);
              this.acornTmpMatScratch.multiplyToRef(batch.localMatInv, this.acornFinalMatScratch);
              this.acornFinalMatScratch.copyToArray(batch.buffer, offset);
            }
          }
          slotIdx += 1;
        }
        for (const batch of this.brownAcornBatches) {
          batch.mesh.thinInstanceCount = activeAcornCount;
          batch.mesh.thinInstanceBufferUpdated("matrix");
          batch.mesh.setEnabled(true);
        }
      }
    } else if (this.brownAcornFallbackProto) {
      const fb = this.brownAcornFallbackProto;
      if (activeAcornCount === 0) {
        fb.thinInstanceCount = 0;
        fb.setEnabled(false);
      } else {
        if (activeAcornCount > this.brownAcornFallbackCapacity) {
          const nextCap = Math.max(activeAcornCount, this.brownAcornFallbackCapacity * 2);
          this.brownAcornFallbackBuf = new Float32Array(nextCap * 16);
          this.brownAcornFallbackCapacity = nextCap;
          fb.thinInstanceSetBuffer("matrix", this.brownAcornFallbackBuf, 16, false);
        }
        let slotIdx = 0;
        for (let i = 0; i < acorns.length; i += 1) {
          const entity = acorns[i];
          if (!entity || entity.collected) continue;
          const bob = entity.dynamic ? 0 : Math.sin(t * 3.1 + entity.bobPhase) * 0.12;
          const rotY = t * 2.2 + entity.bobPhase;
          Quaternion.FromEulerAnglesToRef(0, rotY, 0, this.acornRotScratch);
          this.acornPosScratch.set(entity.x, entity.y + bob + 0.18 * 0.62, entity.z);
          Matrix.ComposeToRef(
            this.acornFallbackScaleScratch,
            this.acornRotScratch,
            this.acornPosScratch,
            this.acornWorldMatScratch,
          );
          this.acornWorldMatScratch.copyToArray(this.brownAcornFallbackBuf, slotIdx * 16);
          slotIdx += 1;
        }
        fb.thinInstanceCount = activeAcornCount;
        fb.thinInstanceBufferUpdated("matrix");
        fb.setEnabled(true);
      }
    }

    // 3. Weapon Pickup pedestals
    for (let i = 0; i < this.sim.weaponPickups.length; i += 1) {
      const entity = this.sim.weaponPickups[i];
      const vis = this.weaponPickupVisuals[i];
      if (!entity || !vis) continue;
      vis.root.setEnabled(!entity.collected);
      if (!entity.collected) {
        vis.spinner.position.y = 0.68 + Math.sin(t * 3.0 + i) * 0.1;
        vis.spinner.rotation.y = t * 1.8 + i;
      }
    }

    // 4. Dynamic Trash Bins
    for (let i = 0; i < this.sim.trashBins.length; i += 1) {
      const entity = this.sim.trashBins[i];
      const vis = this.trashBinVisuals[i];
      if (!entity || !vis) continue;
      vis.root.position.set(entity.x, entity.y, entity.z);
      vis.root.rotation.set(entity.rotX, 0, entity.rotZ);
    }

    // 5. Explosive Propane Tanks
    for (let i = 0; i < this.sim.propaneTanks.length; i += 1) {
      const entity = this.sim.propaneTanks[i];
      const vis = this.propaneVisuals[i];
      if (!entity || !vis) continue;
      vis.root.setEnabled(!entity.exploded);
    }

    // 6. Bouncy Umbrellas / Pool Rings / Bounce Pads / Cloud Pads
    for (let i = 0; i < this.sim.umbrellas.length; i += 1) {
      const entity = this.sim.umbrellas[i];
      const vis = this.umbrellaVisuals[i];
      if (!entity || !vis) continue;
      const squash = entity.squashTimer > 0 ? Math.sin((entity.squashTimer / 0.28) * Math.PI) : 0;
      vis.canopy.scaling.set(1 + squash * 0.22, 1 - squash * 0.34, 1 + squash * 0.22);
    }
  }

  private updateStageMechanics(dt: number): void {
    // 1. Shootable Target Panels (Secret Bunker: red -> bright emerald green!)
    for (let i = 0; i < this.sim.shootTargets.length; i += 1) {
      const entity = this.sim.shootTargets[i];
      const vis = this.shootTargetVisuals[i];
      if (!entity || !vis) continue;
      if (vis.lit !== entity.lit) {
        vis.lit = entity.lit;
        const mat = entity.lit ? this.targetGreenMat : this.targetRedMat;
        if (mat) {
          vis.outerDisc.material = mat;
          vis.centerDot.material = mat;
        }
      }
    }

    // 2. Water Slide Chutes (Splash Zone: side rails & gate arch turn gleaming GOLD!)
    for (let i = 0; i < this.sim.slideChutes.length; i += 1) {
      const entity = this.sim.slideChutes[i];
      const vis = this.slideChuteVisuals[i];
      if (!entity || !vis) continue;
      if (vis.completed !== entity.completed) {
        vis.completed = entity.completed;
        const mat = entity.completed ? this.slideGoldRailMat : this.slideDefaultRailMat;
        if (mat) {
          for (const rail of vis.rails) {
            rail.material = mat;
          }
        }
      }
    }

    // 3. Moving / Bobbing Sky Platforms (Platforms in the Sky)
    for (let i = 0; i < this.sim.movingPlatforms.length; i += 1) {
      const entity = this.sim.movingPlatforms[i];
      const vis = this.movingPlatformVisuals[i];
      if (!entity || !vis) continue;
      vis.root.position.set(entity.x, entity.y, entity.z);
    }

    // 4. Father's Armored Tank Boss (Father's Tank Hangar)
    if (this.sim.bossTank && this.bossTankVisual) {
      this.updateBossTank(this.sim.bossTank, this.bossTankVisual, dt);
    }
  }

  private updateBossTank(tank: BossTankEntity, tv: BossTankVisual, dt: number): void {
    tv.recoilTimer = Math.max(0, tv.recoilTimer - dt);
    const recoilNorm = tv.recoilTimer > 0 ? Math.sin((tv.recoilTimer / 0.28) * Math.PI) : 0;

    tv.root.position.set(tank.x, tank.y, tank.z);
    tv.root.rotation.y = tank.hullYaw;

    const relTurretYaw = wrapAngleRad(tank.turretYaw - tank.hullYaw);
    // Exact left-handed Babylon sign so rear-hinged hatch swings UP & BACK (~106 deg)
    const hatchAngleX = -tank.hatchOpenBlend * 1.85;

    if (tv.modelInstance) {
      if (tv.hullPivot) {
        tv.hullPivot.rotation.z = tank.state === "defeated" ? 0.08 : 0;
      }
      if (tv.turretPivot) {
        tv.turretPivot.rotation.y = tv.isMirroredGltf ? -relTurretYaw : relTurretYaw;
      }
      if (tv.barrelPivot) {
        tv.barrelPivot.position.z = tv.barrelRestZ - recoilNorm * 0.42;
      }
      if (tv.hatchPivot) {
        tv.hatchPivot.rotation.x = hatchAngleX;
      }
      for (const tread of tank.treads) {
        const glowMeshes = tv.treadGlowMeshes[tread.id];
        if (glowMeshes && glowMeshes.length > 0) {
          for (const m of glowMeshes) {
            m.setEnabled(!tread.destroyed);
          }
        } else {
          const node = tv.treadNodes[tread.id];
          node?.setEnabled(!tread.destroyed);
        }
      }
    } else if (
      tv.fallbackRoot &&
      tv.fallbackTurret &&
      tv.fallbackBarrel &&
      tv.fallbackHatchPivot &&
      tv.fallbackTreadMeshes
    ) {
      tv.fallbackRoot.rotation.z = tank.state === "defeated" ? 0.08 : 0;
      tv.fallbackTurret.rotation.y = relTurretYaw;
      tv.fallbackBarrel.position.z = 1.85 - recoilNorm * 0.42;
      tv.fallbackHatchPivot.rotation.x = hatchAngleX;
      for (const tread of tank.treads) {
        const pod = tv.fallbackTreadMeshes[tread.id];
        pod.setEnabled(!tread.destroyed);
      }
    }

    // Pulsing golden weak-point target halo floating above the open hatch when stunned!
    const isStunned = tank.state === "stunned_hatch_open";
    tv.hatchHalo.setEnabled(isStunned);
    if (isStunned) {
      const pulse = 1.0 + Math.sin(this.animClock * 7.5) * 0.14;
      tv.hatchHalo.position.set(
        tank.x,
        tank.y + 2.88 + Math.sin(this.animClock * 5.2) * 0.12,
        tank.z,
      );
      tv.hatchHalo.scaling.set(pulse, 0.35, pulse);
      tv.hatchHalo.rotation.y = this.animClock * 2.4;
    }

    // Telegraphed red cannon laser sightline (clipped against hangar solids!)
    const showLaser = tank.state !== "defeated" && tank.telegraphProgress > 0;
    if (showLaser) {
      const p = this.sim.player;
      const muzzleDist = tv.modelInstance ? 3.1 : 2.5;
      const ox = tank.x + Math.sin(tank.turretYaw) * muzzleDist;
      const oy = tank.y + 1.88;
      const oz = tank.z + Math.cos(tank.turretYaw) * muzzleDist;
      const dx = p.x - ox;
      const dy = p.y + 0.25 - oy;
      const dz = p.z - oz;
      const rawDist = Math.max(0.25, Math.hypot(dx, dy, dz));
      const nx = dx / rawDist;
      const ny = dy / rawDist;
      const nz = dz / rawDist;
      const wallT = raycastWorldSolids(ox, oy, oz, nx, ny, nz, rawDist, this.sim.level.solids);
      const beamDist = Math.max(0.25, wallT ?? rawDist);
      const endX = ox + nx * beamDist;
      const endY = oy + ny * beamDist;
      const endZ = oz + nz * beamDist;

      tv.aimLaser.position.set(
        ox + nx * (beamDist * 0.5),
        oy + ny * (beamDist * 0.5),
        oz + nz * (beamDist * 0.5),
      );
      tv.aimLaser.scaling.set(1, beamDist, 1);
      this.tracerEndScratch.set(endX, endY, endZ);
      tv.aimLaser.lookAt(this.tracerEndScratch);
      tv.aimLaser.rotation.x += Math.PI * 0.5;
      tv.aimLaser.setEnabled(true);
    } else {
      tv.aimLaser.setEnabled(false);
    }
  }

  private updateVfxPools(dt: number): void {
    // 1. Bullet tracers
    for (const slot of this.tracers) {
      if (!slot.active) continue;
      slot.age += dt;
      if (slot.age >= slot.lifetime) {
        slot.active = false;
        slot.mesh.setEnabled(false);
      }
    }

    // 2. Live projectiles (rockets + agent bullets + fiery tank shells)
    const projectiles = this.sim.projectiles;
    for (let i = 0; i < this.projectileSlots.length; i += 1) {
      const slot = this.projectileSlots[i];
      if (!slot) continue;
      const proj = projectiles[i];
      if (!proj) {
        if (slot.active) {
          slot.active = false;
          slot.mesh.setEnabled(false);
        }
        continue;
      }
      if (!slot.active) {
        slot.active = true;
        slot.mesh.setEnabled(true);
      }
      slot.mesh.position.set(proj.x, proj.y, proj.z);
      if (Math.hypot(proj.vx, proj.vy, proj.vz) > 0.01) {
        this.tracerEndScratch.set(proj.x + proj.vx, proj.y + proj.vy, proj.z + proj.vz);
        slot.mesh.lookAt(this.tracerEndScratch);
      }
      if (slot.lastKind !== proj.kind) {
        slot.lastKind = proj.kind;
        if (proj.kind === "tank-shell") {
          slot.mesh.scaling.set(1.55, 1.55, 2.5);
          slot.mesh.material = this.projTankShellMat;
        } else if (proj.kind === "rocket") {
          slot.mesh.scaling.set(1.2, 1.2, 2.2);
          slot.mesh.material = this.projRocketMat;
        } else {
          slot.mesh.scaling.set(0.6, 0.6, 1.3);
          slot.mesh.material = this.projAgentBulletMat;
        }
      }
    }

    // 3. Expanding explosions (shared frozen materials faded via per-mesh visibility)
    for (const exp of this.explosions) {
      if (!exp.active) continue;
      exp.age += dt;
      const p = exp.age / exp.lifetime;
      if (p >= 1) {
        exp.active = false;
        exp.sphere.setEnabled(false);
        exp.ring.setEnabled(false);
        continue;
      }
      const ease = 1 - (1 - p) * (1 - p);
      const r = 0.4 + ease * exp.maxRadius;
      exp.sphere.scaling.setAll(r);
      exp.ring.scaling.set(r * 1.4, 0.24, r * 1.4);
      const fade = Math.max(0, 1 - p);
      exp.sphere.visibility = fade;
      exp.ring.visibility = fade;
    }

    // 4. Pooled sparks & puffs
    const isVoid = this.sim.level.floorHazard === "void";
    for (const pt of this.particles) {
      if (!pt.active) continue;
      pt.age += dt;
      const p = pt.age / pt.lifetime;
      if (p >= 1) {
        pt.active = false;
        pt.mesh.setEnabled(false);
        continue;
      }
      pt.vy -= pt.gravity * dt;
      pt.mesh.position.x += pt.vx * dt;
      const nextY = pt.mesh.position.y + pt.vy * dt;
      pt.mesh.position.y = isVoid ? nextY : Math.max(0.05, nextY);
      pt.mesh.position.z += pt.vz * dt;
      const s = pt.baseScale * (1 - p * 0.75);
      pt.mesh.scaling.setAll(Math.max(0.05, s));
    }
  }

  private updateCamera(): void {
    const sim = this.sim;
    const p = sim.player;
    const solids = sim.level.solids;

    // 1. Title screen hero establishing shot (driven by active level's titleCamera preset!)
    if (sim.mode === "menu") {
      const preset = sim.level.titleCamera;
      const orbit = Math.sin(this.animClock * 0.35) * 0.22;
      this.camera.fov = preset.fov;
      this.camera.position.set(
        p.x + preset.camOffsetX + orbit,
        p.y + preset.camOffsetY,
        p.z + preset.camOffsetZ,
      );
      this.camLookScratch.set(
        p.x + preset.lookOffsetX,
        p.y + preset.lookOffsetY,
        p.z + preset.lookOffsetZ,
      );
      this.camera.setTarget(this.camLookScratch);
      return;
    }

    // 2. Dramatic close 3/4 front-side camera during Slow-Mo Takedown!
    const td = sim.activeTakedown;
    if (td) {
      const progress = clampNum(td.elapsed / td.duration, 0, 1);
      const camYaw = td.cameraYaw + progress * 0.16;
      const dist = lerpNum(2.85, 2.55, Math.sin(progress * Math.PI));
      const focusX = (p.x + td.targetX) * 0.5;
      const focusY = td.targetY + 1.08;
      const focusZ = (p.z + td.targetZ) * 0.5;

      const rawX = focusX - Math.sin(camYaw) * dist;
      const rawY = focusY + 0.06;
      const rawZ = focusZ - Math.cos(camYaw) * dist;
      const clamped = clampCameraAgainstSolids(
        focusX,
        focusY,
        focusZ,
        rawX,
        rawY,
        rawZ,
        solids,
        0.28,
        this.clampedCamScratch,
      );

      const shakeX = Math.sin(this.animClock * 58) * this.screenShake * 0.14;
      const shakeY = Math.cos(this.animClock * 64) * this.screenShake * 0.14;
      this.camera.fov = 0.84;
      this.camera.position.set(clamped.x + shakeX, clamped.y + shakeY, clamped.z);
      this.camLookScratch.set(focusX, focusY, focusZ);
      this.camera.setTarget(this.camLookScratch);
      return;
    }

    // 3. Dynamic over-the-shoulder 3rd-person camera (shared exact geometry with simulation crosshair convergence!)
    const view = computeThirdPersonCamera(p, solids, this.thirdPersonCamScratch);
    this.camera.fov = view.fov;

    const shakeX = Math.sin(this.animClock * 55) * this.screenShake * 0.12;
    const shakeY = Math.cos(this.animClock * 61) * this.screenShake * 0.12;
    this.camera.position.set(view.camX + shakeX, view.camY + shakeY, view.camZ);

    this.camTargetScratch.set(view.targetX, view.targetY, view.targetZ);
    this.camera.setTarget(this.camTargetScratch);
  }

  dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;

    // 1. Dispose all stage-scoped GPU resources
    this.disposeStageGeometry();
    this.builtLevelId = null;

    // 2. Dispose persistent hero & brown-acorn model instances
    if (this.squirrel) {
      this.squirrel.modelInstance?.dispose();
      for (const wId of WEAPON_ORDER) {
        this.squirrel.weaponInstances[wId]?.dispose();
      }
      this.squirrel = null;
    }
    this.brownAcornModelInstance?.dispose();
    this.brownAcornModelInstance = null;
    this.brownAcornBatches.length = 0;
    if (this.brownAcornFallbackProto && !this.brownAcornFallbackProto.isDisposed()) {
      this.brownAcornFallbackProto.dispose();
    }
    this.brownAcornFallbackProto = null;

    // 3. Dispose persistent tracers, particles, meshes, nodes & materials
    for (const tr of this.tracers) {
      tr.mesh.dispose();
    }
    if (this.tracerProto && !this.tracerProto.isDisposed()) {
      this.tracerProto.dispose();
    }
    this.tracerProto = null;
    for (const pt of this.particles) {
      pt.mesh.dispose();
    }
    if (this.particleProto && !this.particleProto.isDisposed()) {
      this.particleProto.dispose();
    }
    this.particleProto = null;
    for (const mesh of this.persistentMeshes) {
      if (!mesh.isDisposed()) {
        mesh.dispose();
      }
    }
    for (const node of this.persistentNodes) {
      if (!node.isDisposed()) {
        node.dispose();
      }
    }
    for (const mat of this.persistentMaterials) {
      mat.dispose();
    }

    this.hemiLight.dispose();
    this.sunLight.dispose();
    this.camera.dispose();
    this.catalog.dispose();
  }
}
