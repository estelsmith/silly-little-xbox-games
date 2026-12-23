import { FreeCamera } from "@babylonjs/core/Cameras/freeCamera";
import { DirectionalLight } from "@babylonjs/core/Lights/directionalLight";
import { HemisphericLight } from "@babylonjs/core/Lights/hemisphericLight";
import { PointLight } from "@babylonjs/core/Lights/pointLight";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { DynamicTexture } from "@babylonjs/core/Materials/Textures/dynamicTexture";
import { Color3, Color4 } from "@babylonjs/core/Maths/math.color";
import { Matrix, Quaternion, Vector3 } from "@babylonjs/core/Maths/math.vector";
import { CreateBox } from "@babylonjs/core/Meshes/Builders/boxBuilder";
import { CreateCylinder } from "@babylonjs/core/Meshes/Builders/cylinderBuilder";
import { CreatePlane } from "@babylonjs/core/Meshes/Builders/planeBuilder";
import { CreateTorus } from "@babylonjs/core/Meshes/Builders/torusBuilder";
import type { Mesh } from "@babylonjs/core/Meshes/mesh";
import "@babylonjs/core/Meshes/thinInstanceMesh";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import type { Scene } from "@babylonjs/core/scene";
import type { ModelContainerLoader, ModelInstance } from "../../shared/modelAssets.ts";
import { getFloorHeightAt, type BarZone } from "./barLayout.ts";
import {
  BAR_BACKROOM_CEILING_Y,
  BAR_BACKROOM_DOOR_HALF_WIDTH,
  BAR_BACKROOM_DOOR_HEIGHT,
  BAR_BACKROOM_MAX_X,
  BAR_BACKROOM_MAX_Z,
  BAR_BACKROOM_MIN_X,
  BAR_BACKROOM_MIN_Z,
  BAR_COUNTER_HEIGHT,
  BAR_MAIN_CEILING_Y,
  BAR_MAIN_MAX_X,
  BAR_MAIN_MAX_Z,
  BAR_MAIN_MIN_X,
  BAR_MAIN_MIN_Z,
  BAR_MAIN_RIDGE_Y,
  BAR_MEZZANINE_NORTH_MIN_Z,
  BAR_MEZZANINE_RAILING_H,
  BAR_MEZZANINE_WEST_MAX_X,
  BAR_MEZZANINE_WEST_MIN_Z,
  BAR_MEZZANINE_Y,
  BAR_PALETTE,
  BAR_POOL_TABLE_HEIGHT,
  BAR_STAGE_HEIGHT,
  BAR_STAGE_MAX_X,
  BAR_STAGE_MAX_Z,
  BAR_STAGE_MIN_X,
  BAR_STAGE_MIN_Z,
  BAR_STAIRS_END_X,
  BAR_STAIRS_LANDING_MIN_X,
  BAR_STAIRS_MAX_Z,
  BAR_STAIRS_MIN_Z,
  BAR_STAIRS_START_X,
  BAR_TABLE_HEIGHT,
  BAR_TRUSS_Z_POSITIONS,
  MOOSE_HEAD_POS,
  PLAYER_EYE_HEIGHT,
  type PickupWeaponId,
  type WeaponId,
} from "./config.ts";
import { BarModelCatalog, type BarModelId } from "./modelCatalog.ts";
import type {
  BrawlSimulation,
  BrawlStateSnapshot,
  SimEvent,
  ThrownProjectileEntity,
  WorldPickupEntity,
} from "./simulation.ts";
import { VoxelFighterRig } from "./voxelFighter.ts";

export interface BarWorldRendererOptions {
  readonly modelLoader?: ModelContainerLoader;
}

export interface BarWorldStats {
  readonly activeBloodVoxels: number;
  readonly activeBloodDecals: number;
  readonly loadedModels: number;
  readonly totalModels: number;
  readonly modelsReady: boolean;
  readonly activeLights: number;
  readonly fighterCount: number;
  readonly pickupCount: number;
  readonly projectileCount: number;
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

interface StaticPropSlot {
  readonly id: string;
  readonly modelId: BarModelId;
  readonly root: TransformNode;
  readonly fallbackRoot: TransformNode;
  instance: ModelInstance | null;
}

interface PickupVisual {
  readonly id: string;
  readonly weaponId: PickupWeaponId;
  readonly isMooseMachete: boolean;
  readonly root: TransformNode;
  instance: ModelInstance | null;
  fallbackMesh: Mesh | null;
  usingCompiledModel: boolean;
}

interface ProjectileVisual {
  readonly id: string;
  readonly weaponId: PickupWeaponId;
  readonly root: TransformNode;
  instance: ModelInstance | null;
  fallbackMesh: Mesh | null;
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

const MAX_BLOOD_VOXELS = 280;
const MAX_BLOOD_DECALS = 420;
const VOXEL_GRAVITY = 17.5;
const VOXEL_RESTITUTION = 0.28;
const BASE_CAMERA_FOV = 0.96;
const BERSERK_CAMERA_FOV = 1.08;

const ZERO_SCALE_VEC = new Vector3(0, 0, 0);
const IDENTITY_QUAT = Quaternion.Identity();
const MENU_LOOK_TARGET = new Vector3(-1.4, 1.45, 1.2);
const SCRATCH_POS = new Vector3();
const SCRATCH_SCALE = new Vector3();
const SCRATCH_QUAT = new Quaternion();
const SCRATCH_MATRIX = new Matrix();

const BLOOD_PALETTE_RGB: readonly (readonly [number, number, number])[] = [
  [0.88, 0.09, 0.09], // #E01818 bright crimson
  [0.8, 0.065, 0.065], // #CC1111 classic PTTR blood red
  [0.6, 0.04, 0.04], // #9A0A0A deep crimson
];
const WOOD_PALETTE_RGB: readonly (readonly [number, number, number])[] = [
  [0.43, 0.27, 0.15],
  [0.31, 0.19, 0.12],
  [0.54, 0.36, 0.21],
];
const GLASS_PALETTE_RGB: readonly (readonly [number, number, number])[] = [
  [0.18, 0.59, 0.27],
  [0.32, 0.76, 0.42],
  [0.72, 0.88, 0.72],
];
const PARRY_SPARK_RGB: readonly [number, number, number] = [1.0, 0.84, 0.28];

const ZONE_LIGHT_PRESETS: Readonly<
  Record<
    BarZone,
    {
      readonly x: number;
      readonly y: number;
      readonly z: number;
      readonly color: Color3;
      readonly intensity: number;
    }
  >
> = {
  "main-hall": {
    x: 0.3,
    y: 2.5,
    z: 2.6,
    color: Color3.FromHexString("#52E082"),
    intensity: 0.78,
  },
  stage: {
    x: 9.2,
    y: 4.2,
    z: -5.2,
    color: Color3.FromHexString(BAR_PALETTE.stageSpotCyan),
    intensity: 1.05,
  },
  mezzanine: {
    x: 0.0,
    y: 5.2,
    z: 6.8,
    color: Color3.FromHexString("#FFD28A"),
    intensity: 0.82,
  },
  backroom: {
    x: 0.0,
    y: 2.7,
    z: 12.0,
    color: Color3.FromHexString("#EBF2F8"),
    intensity: 1.0,
  },
};

const FP_WEAPON_TRANSFORMS: Readonly<Record<PickupWeaponId, FpWeaponTransform>> = {
  "beer-bottle": {
    posX: 0.01,
    posY: 0.04,
    posZ: 0.02,
    rotX: 0.24,
    rotY: 0.12,
    rotZ: -0.1,
    scale: 1.18,
  },
  "broken-bottle": {
    posX: 0.01,
    posY: 0.04,
    posZ: 0.03,
    rotX: 0.32,
    rotY: 0.12,
    rotZ: -0.12,
    scale: 1.26,
  },
  "pool-cue": {
    posX: -0.02,
    posY: -0.14,
    posZ: 0.08,
    rotX: 0.45,
    rotY: 0.15,
    rotZ: 0.16,
    scale: 0.98,
  },
  "baseball-bat": {
    posX: 0.0,
    posY: -0.04,
    posZ: 0.04,
    rotX: 0.28,
    rotY: 0.14,
    rotZ: 0.16,
    scale: 1.06,
  },
  "kitchen-cleaver": {
    posX: -0.02,
    posY: 0.06,
    posZ: 0.04,
    rotX: 0.28,
    rotY: 0.54,
    rotZ: 0.32,
    scale: 1.18,
  },
  machete: {
    posX: -0.01,
    posY: 0.04,
    posZ: 0.05,
    rotX: 0.28,
    rotY: 0.58,
    rotZ: 0.36,
    scale: 1.12,
  },
  katana: {
    posX: -0.02,
    posY: -0.02,
    posZ: 0.06,
    rotX: 0.3,
    rotY: 0.56,
    rotZ: 0.34,
    scale: 1.08,
  },
  "bar-stool": {
    posX: -0.08,
    posY: -0.14,
    posZ: 0.18,
    rotX: 0.52,
    rotY: 0.25,
    rotZ: 0.24,
    scale: 0.82,
  },
  "wooden-chair": {
    posX: -0.1,
    posY: -0.18,
    posZ: 0.22,
    rotX: 0.44,
    rotY: 0.2,
    rotZ: 0.18,
    scale: 0.76,
  },
};

const MEZZANINE_PILLARS: readonly { readonly x: number; readonly z: number }[] = [
  { x: -8.8, z: 5.2 },
  { x: -4.0, z: 5.2 },
  { x: 0.5, z: 5.2 },
  { x: 4.7, z: 5.2 },
  { x: 10.7, z: 5.2 },
  { x: -8.8, z: 0.5 },
  { x: -8.8, z: -4.0 },
  { x: -8.8, z: -7.4 },
];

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

function canCreateNeonTexture(scene: Scene): boolean {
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

export class BarWorldRenderer {
  private readonly scene: Scene;
  private readonly sim: BrawlSimulation;
  private readonly catalog: BarModelCatalog;
  private readonly camera: FreeCamera;

  // Strictly 4 active scene lights
  private readonly hemiLight: HemisphericLight;
  private readonly keyLight: DirectionalLight;
  private readonly barWarmLight: PointLight;
  private readonly zoneAccentLight: PointLight;

  // Resource tracking for strict disposal
  private readonly materials: StandardMaterial[] = [];
  private readonly textures: DynamicTexture[] = [];
  private readonly staticMeshes: Mesh[] = [];
  private readonly staticNodes: TransformNode[] = [];
  private readonly staticPropSlots: StaticPropSlot[] = [];

  // Dynamic entity visual registries
  private readonly fighters = new Map<string, VoxelFighterRig>();
  private readonly pickups = new Map<string, PickupVisual>();
  private readonly projectiles = new Map<string, ProjectileVisual>();

  // Pickup target & Moose Machete highlight rings
  private readonly targetHighlightRing: Mesh;
  private readonly mooseGlintRing: Mesh;
  private readonly fallbackWeaponMat: StandardMaterial;

  // First-person chunky voxel viewmodel (parented to camera)
  private readonly fpRoot: TransformNode;
  private readonly fpLeftArmPivot: TransformNode;
  private readonly fpRightArmPivot: TransformNode;
  private readonly fpWeaponMount: TransformNode;
  private readonly fpKickLegPivot: TransformNode;
  private readonly fpSkinMat: StandardMaterial;
  private readonly fpSleeveMat: StandardMaterial;
  private readonly fpBaseSkinColor: Color3;
  private fpWeaponId: WeaponId = "fists";
  private fpWeaponInstance: ModelInstance | null = null;
  private fpWeaponFallback: Mesh | null = null;
  private fpWeaponUsingModel = false;
  private lastBerserkVisual = false;

  // 280-slot ThinInstance flying blood/splinter voxel pool
  private readonly voxelProto: Mesh;
  private readonly voxelSlots: VoxelParticleSlot[] = [];
  private readonly voxelMatrices: Float32Array;
  private readonly voxelColors: Float32Array;
  private voxelWriteCursor = 0;
  private activeVoxelCount = 0;

  // 420-slot ThinInstance persistent crimson floor/wall blood splatters
  private readonly decalProto: Mesh;
  private readonly decalMatrices: Float32Array;
  private readonly decalColors: Float32Array;
  private decalWriteCursor = 0;
  private activeDecalCount = 0;
  private decalsDirty = false;

  // Expanding crimson Shockwave ring
  private readonly shockwaveMesh: Mesh;
  private readonly shockwaveMat: StandardMaterial;
  private shockwaveTimer = 0;
  private shockwaveMaxRadius = 4.8;

  // Camera shake, menu flyby, and deterministic PRNG state
  private lastWorldRevision = -1;
  private animTime = 0;
  private shakeTrauma = 0;
  private rngState = 0x51a7c3d9;
  private disposed = false;

  constructor(scene: Scene, sim: BrawlSimulation, options: BarWorldRendererOptions = {}) {
    this.scene = scene;
    this.sim = sim;

    // Warm dark roadhouse ambient clear color
    scene.clearColor = new Color4(0.08, 0.06, 0.06, 1.0);
    scene.ambientColor = new Color3(0.14, 0.12, 0.1);

    // First-person camera (Babylon inputs detached — all input routes through src/shared/input.ts)
    this.camera = new FreeCamera(
      "bar-fp-camera",
      new Vector3(sim.playerX, sim.playerY + PLAYER_EYE_HEIGHT, sim.playerZ),
      scene,
    );
    this.camera.fov = BASE_CAMERA_FOV;
    this.camera.minZ = 0.08;
    this.camera.maxZ = 75;
    // Recompute upVector from (pitch, yaw, roll) every frame so decaying combat shakeRoll
    // while pitched up/down never leaves Babylon's cached upVector stuck tilted sideways.
    this.camera.updateUpVectorFromRotation = true;
    this.camera.inputs.clear();
    scene.activeCamera = this.camera;

    // ---- Strict 4-Light Rig ----
    this.hemiLight = new HemisphericLight("bar-hemi", new Vector3(0, 1, 0), scene);
    this.hemiLight.intensity = 0.68;
    this.hemiLight.diffuse = Color3.FromHexString("#F2E6CC");
    this.hemiLight.groundColor = Color3.FromHexString("#424852");

    this.keyLight = new DirectionalLight(
      "bar-key",
      new Vector3(-0.22, -1.0, 0.25).normalize(),
      scene,
    );
    this.keyLight.intensity = 0.55;
    this.keyLight.diffuse = Color3.FromHexString("#FFF2D9");

    this.barWarmLight = new PointLight("bar-warm-light", new Vector3(-5.6, 2.8, -0.5), scene);
    this.barWarmLight.intensity = 0.95;
    this.barWarmLight.range = 15;
    this.barWarmLight.diffuse = Color3.FromHexString("#FFB454");

    const initZone = ZONE_LIGHT_PRESETS["main-hall"];
    this.zoneAccentLight = new PointLight(
      "bar-zone-accent",
      new Vector3(initZone.x, initZone.y, initZone.z),
      scene,
    );
    this.zoneAccentLight.intensity = initZone.intensity;
    this.zoneAccentLight.range = 14;
    this.zoneAccentLight.diffuse = initZone.color.clone();

    // Shared fallback material for pickups/projectiles before .glb models finish loading
    this.fallbackWeaponMat = this.makeMat("bar-wp-fallback", "#9BA2AB");

    // ---- Model Catalog (all 12 compiled .glb models) ----
    this.catalog = new BarModelCatalog(scene, {
      ...(options.modelLoader ? { loader: options.modelLoader } : {}),
      onAllLoaded: () => {
        if (!this.disposed) {
          this.upgradeLoadedModels();
        }
      },
    });

    // ---- Build Complete Biker Bar 3D Interior ----
    this.buildBikerBarArchitecture();

    // ---- Build First-Person Chunky Voxel Viewmodel (pttr_ref_08.jpg) ----
    this.fpRoot = new TransformNode("fp-viewmodel-root", scene);
    this.fpRoot.parent = this.camera;

    this.fpSkinMat = this.makeMat("fp-skin-mat", "#DCA682");
    this.fpBaseSkinColor = this.fpSkinMat.diffuseColor.clone();
    this.fpSleeveMat = this.makeMat("fp-sleeve-mat", "#222936");

    this.fpLeftArmPivot = new TransformNode("fp-arm-left", scene);
    this.fpLeftArmPivot.parent = this.fpRoot;
    this.fpLeftArmPivot.scaling.setAll(0.85);
    this.fpRightArmPivot = new TransformNode("fp-arm-right", scene);
    this.fpRightArmPivot.parent = this.fpRoot;
    this.fpRightArmPivot.scaling.setAll(0.85);
    this.fpWeaponMount = new TransformNode("fp-weapon-mount", scene);
    this.fpWeaponMount.parent = this.fpRightArmPivot;
    this.fpWeaponMount.position.set(0.0, 0.04, 0.34);

    this.fpKickLegPivot = new TransformNode("fp-kick-leg", scene);
    this.fpKickLegPivot.parent = this.camera;
    this.fpKickLegPivot.setEnabled(false);

    this.buildFirstPersonViewmodel();

    // ---- Pickup Target & Moose Machete Highlight Rings ----
    const highlightMat = this.makeEmissiveMat("pickup-highlight-mat", "#FFCC33", 0.85);
    this.targetHighlightRing = CreateTorus(
      "pickup-target-ring",
      { diameter: 0.62, thickness: 0.035, tessellation: 18 },
      scene,
    );
    this.targetHighlightRing.material = highlightMat;
    this.targetHighlightRing.isPickable = false;
    this.targetHighlightRing.setEnabled(false);

    const mooseGlintMat = this.makeEmissiveMat("moose-machete-glint", "#FF3624", 0.75);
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

    // ---- 280-Slot ThinInstance Flying Blood & Splinter Voxel Pool ----
    const voxelMat = this.makeMat("vfx-voxel-mat", "#FFFFFF", 4);
    voxelMat.emissiveColor = new Color3(0.16, 0.01, 0.01);
    voxelMat.specularColor = new Color3(0.18, 0.08, 0.08);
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
        r: 0.8,
        g: 0.06,
        b: 0.06,
      });
      this.writeHiddenMatrix(this.voxelMatrices, i);
      this.writeColor4(this.voxelColors, i, 0.8, 0.06, 0.06, 1);
    }
    this.voxelProto.thinInstanceSetBuffer("matrix", this.voxelMatrices, 16, false);
    this.voxelProto.thinInstanceSetBuffer("color", this.voxelColors, 4, false);
    this.voxelProto.thinInstanceCount = MAX_BLOOD_VOXELS;

    // ---- 420-Slot ThinInstance Persistent Floor & Wall Blood Splatters ----
    const decalMat = this.makeMat("vfx-decal-mat", "#FFFFFF", 4);
    decalMat.emissiveColor = new Color3(0.24, 0.015, 0.015);
    decalMat.specularColor = new Color3(0.22, 0.04, 0.04);
    this.decalProto = CreateBox("vfx-decal-proto", { width: 1, height: 0.014, depth: 1 }, scene);
    this.decalProto.material = decalMat;
    this.decalProto.isPickable = false;
    this.decalProto.alwaysSelectAsActiveMesh = true;

    this.decalMatrices = new Float32Array(MAX_BLOOD_DECALS * 16);
    this.decalColors = new Float32Array(MAX_BLOOD_DECALS * 4);
    for (let i = 0; i < MAX_BLOOD_DECALS; i += 1) {
      this.writeHiddenMatrix(this.decalMatrices, i);
      this.writeColor4(this.decalColors, i, 0.8, 0.06, 0.06, 1);
    }
    this.decalProto.thinInstanceSetBuffer("matrix", this.decalMatrices, 16, false);
    this.decalProto.thinInstanceSetBuffer("color", this.decalColors, 4, false);
    this.decalProto.thinInstanceCount = MAX_BLOOD_DECALS;

    // ---- Expanding Crimson Shockwave Ring ----
    this.shockwaveMat = this.makeEmissiveMat("vfx-shockwave-mat", "#FF3018", 0.0);
    this.shockwaveMesh = CreateTorus(
      "vfx-shockwave-ring",
      { diameter: 2.0, thickness: 0.16, tessellation: 28 },
      scene,
    );
    this.shockwaveMesh.material = this.shockwaveMat;
    this.shockwaveMesh.isPickable = false;
    this.shockwaveMesh.setEnabled(false);

    // Spawn initial 22 voxel fighters & world pickups immediately
    this.rebuildDynamicEntities();
    this.lastWorldRevision = sim.worldRevision;

    // Upgrade any already-loaded models (e.g., synchronous mock loader)
    if (this.catalog.isReady()) {
      this.upgradeLoadedModels();
    }
  }

  getCamera(): FreeCamera {
    return this.camera;
  }

  getStats(): BarWorldStats {
    return {
      activeBloodVoxels: this.activeVoxelCount,
      activeBloodDecals: this.activeDecalCount,
      loadedModels: this.catalog.loadedModelCount,
      totalModels: this.catalog.totalCount,
      modelsReady: this.catalog.isReady(),
      activeLights: this.scene.lights.filter((l) => l.isEnabled()).length,
      fighterCount: this.fighters.size,
      pickupCount: this.pickups.size,
      projectileCount: this.projectiles.size,
    };
  }

  sync(snapshot: BrawlStateSnapshot, events: readonly SimEvent[], dtSec: number): void {
    if (this.disposed) {
      return;
    }

    const dt = Math.max(0, Math.min(0.1, dtSec));
    this.animTime += dt;

    // Flush transient blood voxels, decals, and rebuild entities on run reset
    if (snapshot.worldRevision !== this.lastWorldRevision) {
      this.lastWorldRevision = snapshot.worldRevision;
      this.flushBloodAndVfx();
      this.rebuildDynamicEntities();
    }

    // Consume simulation events into crimson voxel bursts, splatters, shockwave & screen shake
    this.consumeEvents(events);

    // Update camera (menu scenic overview vs first-person brawler eye)
    this.updateCamera(snapshot, dt);

    // Smoothly tune dynamic 4th accent light to the player's current bar zone
    this.updateZoneAccentLight(snapshot.zone, dt);

    // Update all 22 articulated voxel fighters
    for (const patron of this.sim.patrons) {
      const rig = this.fighters.get(patron.id);
      if (rig) {
        rig.update(patron, this.catalog, this.animTime, snapshot.brawlActive);
      }
    }

    // Sync world weapon pickups & target highlight ring
    this.syncPickups(snapshot);

    // Sync airborne thrown weapon projectiles
    this.syncProjectiles();

    // Update first-person voxel fists, held weapon, block stance, Berserk glow & Front Kick leg
    this.updateFirstPersonViewmodel(snapshot, dt);

    // Step flying blood & splinter voxel physics + Shockwave ring
    this.updateVoxelParticles(dt);
    this.updateShockwave(dt);

    // Flush decal thin-instance buffers if new splatters were stamped this frame
    if (this.decalsDirty) {
      this.decalProto.thinInstanceBufferUpdated("matrix");
      this.decalProto.thinInstanceBufferUpdated("color");
      this.decalsDirty = false;
    }
  }

  // ============================================================================
  // Material & Geometry Helpers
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

  private addStaticBox(
    name: string,
    width: number,
    height: number,
    depth: number,
    x: number,
    y: number,
    z: number,
    mat: StandardMaterial,
    rotX = 0,
    rotY = 0,
    rotZ = 0,
  ): Mesh {
    const mesh = CreateBox(name, { width, height, depth }, this.scene);
    mesh.position.set(x, y, z);
    if (rotX !== 0 || rotY !== 0 || rotZ !== 0) {
      mesh.rotation.set(rotX, rotY, rotZ);
    }
    mesh.material = mat;
    mesh.isPickable = false;
    mesh.freezeWorldMatrix();
    this.staticMeshes.push(mesh);
    return mesh;
  }

  private addStaticPropSlot(
    id: string,
    modelId: BarModelId,
    x: number,
    y: number,
    z: number,
    rotY: number,
    buildFallback: (parent: TransformNode) => void,
  ): void {
    const root = new TransformNode(`prop-slot-${id}`, this.scene);
    root.position.set(x, y, z);
    root.rotation.y = rotY;
    this.staticNodes.push(root);

    const fallbackRoot = new TransformNode(`prop-fallback-${id}`, this.scene);
    fallbackRoot.parent = root;
    this.staticNodes.push(fallbackRoot);
    buildFallback(fallbackRoot);

    this.staticPropSlots.push({
      id,
      modelId,
      root,
      fallbackRoot,
      instance: null,
    });
  }

  // ============================================================================
  // Biker Bar Architecture (pttr_ref_00.jpg + pttr_ref_02.jpg)
  // ============================================================================

  private buildBikerBarArchitecture(): void {
    // Palette materials (strictly capped at maxSimultaneousLights <= 4; ceiling/roof <= 2)
    const concreteMat = this.makeMat("mat-concrete-floor", BAR_PALETTE.concreteFloor, 4);
    const concreteJointMat = this.makeMat("mat-concrete-joint", "#484C50", 2);
    const creamWallMat = this.makeMat("mat-upper-wall-cream", BAR_PALETTE.upperWallCream, 4);
    const wainscotMat = this.makeMat("mat-wainscot-olive", BAR_PALETTE.wainscotOlive, 4);
    const timberDarkMat = this.makeMat("mat-timber-dark", BAR_PALETTE.timberDark, 4);
    const timberTrussMat = this.makeMat("mat-timber-truss", BAR_PALETTE.timberDark, 2);
    const timberRailMat = this.makeMat("mat-timber-rail", BAR_PALETTE.timberRail, 4);
    const oakTableMat = this.makeMat("mat-oak-table", "#6D4527", 4);
    const mahoganyBarMat = this.makeMat("mat-mahogany-bar", "#4D2918", 4);
    const barTopMat = this.makeMat("mat-bar-top", "#2C180E", 4);
    const brassMat = this.makeMat("mat-brass", "#D6A744", 4);
    const roofDeckMat = this.makeMat("mat-roof-deck", BAR_PALETTE.roofDeck, 2);
    const steelGussetMat = this.makeMat("mat-steel-gusset", BAR_PALETTE.steelGusset, 2);
    const billiardHousingMat = this.makeMat("mat-billiard-housing", "#165C2E", 3);
    const poolFeltMat = this.makeMat("mat-pool-felt", BAR_PALETTE.poolFeltEmerald, 4);
    const kitchenWallMat = this.makeMat("mat-kitchen-wall", "#7C8185", 4);
    const kitchenFloorMat = this.makeMat("mat-kitchen-floor", "#474B4F", 4);
    const steelMat = this.makeMat("mat-stainless-steel", "#B2B8BE", 4);
    const steelBeamMat = this.makeMat("mat-steel-ibeam", "#8C939A", 2);
    const couchTealMat = this.makeMat("mat-couch-teal", BAR_PALETTE.kitchenCouchTeal, 4);
    const darkMetalMat = this.makeMat("mat-dark-metal", "#202226", 3);

    // Unlit emissive fixture materials (zero light-slot cost!)
    const whiteLampMat = this.makeEmissiveMat("mat-lamp-white", "#FFF8E6");
    const amberLanternMat = this.makeEmissiveMat("mat-lamp-amber", BAR_PALETTE.barLanternAmber);
    const greenShadeGlowMat = this.makeEmissiveMat(
      "mat-lamp-green",
      BAR_PALETTE.billiardShadeGreen,
    );
    const cyanStageGlowMat = this.makeEmissiveMat("mat-lamp-cyan", BAR_PALETTE.stageSpotCyan);
    const cyanConeMat = this.makeEmissiveMat("mat-stage-cone", BAR_PALETTE.stageSpotCyan, 0.13);
    const neonRedMat = this.makeEmissiveMat("mat-neon-red", "#FF2424");
    const neonAmberMat = this.makeEmissiveMat("mat-neon-amber", "#FFA828");

    // ---- 1. Main Hall Floor (Slate Concrete for vivid red blood contrast) ----
    const mainW = BAR_MAIN_MAX_X - BAR_MAIN_MIN_X;
    const mainD = BAR_MAIN_MAX_Z - BAR_MAIN_MIN_Z;
    this.addStaticBox("main-floor", mainW + 0.4, 0.14, mainD + 0.4, 0, -0.07, 0, concreteMat);

    // Subtle concrete floor grid seams (y = 0.001, well below blood decals at 0.008)
    for (let gx = -9; gx <= 9; gx += 3) {
      this.addStaticBox(
        `floor-seam-x-${String(gx)}`,
        0.04,
        0.002,
        mainD,
        gx,
        0.001,
        0,
        concreteJointMat,
      );
    }
    for (let gz = -6; gz <= 6; gz += 3) {
      this.addStaticBox(
        `floor-seam-z-${String(gz)}`,
        mainW,
        0.002,
        0.04,
        0,
        0.001,
        gz,
        concreteJointMat,
      );
    }

    // ---- 2. Main Hall Perimeter Walls (Olive Wainscoting + Rail + Cream Upper) ----
    const buildLayeredWall = (
      prefix: string,
      w: number,
      d: number,
      x: number,
      z: number,
      minY = 0,
      maxY = BAR_MAIN_CEILING_Y + 0.2,
    ): void => {
      if (minY < 1.35) {
        const baseH = 0.14;
        this.addStaticBox(`${prefix}-base`, w, baseH, d, x, baseH * 0.5, z, timberDarkMat);
        const wainH = 1.35 - baseH;
        this.addStaticBox(`${prefix}-wain`, w, wainH, d, x, baseH + wainH * 0.5, z, wainscotMat);
        this.addStaticBox(`${prefix}-rail`, w + 0.04, 0.09, d + 0.04, x, 1.39, z, timberRailMat);
      }
      const upperStart = Math.max(minY, 1.43);
      const upperH = maxY - upperStart;
      if (upperH > 0.05) {
        this.addStaticBox(
          `${prefix}-upper`,
          w,
          upperH,
          d,
          x,
          upperStart + upperH * 0.5,
          z,
          creamWallMat,
        );
      }
    };

    // South, West, East full walls
    buildLayeredWall("wall-south", mainW + 0.8, 0.4, 0, BAR_MAIN_MIN_Z - 0.2);
    buildLayeredWall("wall-west", 0.4, mainD + 0.8, BAR_MAIN_MIN_X - 0.2, 0);
    buildLayeredWall("wall-east", 0.4, mainD + 0.8, BAR_MAIN_MAX_X + 0.2, 0);

    // North Partition split cleanly around Backroom Double Doorway (X: -1.6..+1.6)
    const northSegW = BAR_MAIN_MAX_X - BAR_BACKROOM_DOOR_HALF_WIDTH;
    buildLayeredWall(
      "wall-north-west",
      northSegW + 0.4,
      0.34,
      -BAR_BACKROOM_DOOR_HALF_WIDTH - northSegW * 0.5 - 0.2,
      BAR_MAIN_MAX_Z + 0.17,
    );
    buildLayeredWall(
      "wall-north-east",
      northSegW + 0.4,
      0.34,
      BAR_BACKROOM_DOOR_HALF_WIDTH + northSegW * 0.5 + 0.2,
      BAR_MAIN_MAX_Z + 0.17,
    );
    buildLayeredWall(
      "wall-north-lintel",
      BAR_BACKROOM_DOOR_HALF_WIDTH * 2 + 0.1,
      0.34,
      0,
      BAR_MAIN_MAX_Z + 0.17,
      BAR_BACKROOM_DOOR_HEIGHT,
      BAR_MAIN_CEILING_Y + 0.2,
    );

    // Dark timber gable fill triangles (stepped dark panels on North/South above 6.4m up to ridge)
    for (const gz of [BAR_MAIN_MIN_Z - 0.15, BAR_MAIN_MAX_Z + 0.2]) {
      this.addStaticBox(`gable-lower-${String(gz)}`, mainW, 0.8, 0.24, 0, 6.9, gz, roofDeckMat);
      this.addStaticBox(
        `gable-upper-${String(gz)}`,
        mainW * 0.56,
        0.75,
        0.24,
        0,
        7.55,
        gz,
        roofDeckMat,
      );
    }

    // South Entrance Double Doors + Glowing EXIT Sign
    this.addStaticBox(
      "south-door-frame",
      2.9,
      2.55,
      0.16,
      0,
      1.275,
      BAR_MAIN_MIN_Z + 0.08,
      timberDarkMat,
    );
    this.addStaticBox(
      "south-door-l",
      1.25,
      2.38,
      0.1,
      -0.66,
      1.2,
      BAR_MAIN_MIN_Z + 0.13,
      timberRailMat,
    );
    this.addStaticBox(
      "south-door-r",
      1.25,
      2.38,
      0.1,
      0.66,
      1.2,
      BAR_MAIN_MIN_Z + 0.13,
      timberRailMat,
    );
    this.addStaticBox(
      "south-exit-glow",
      0.75,
      0.24,
      0.08,
      0,
      2.82,
      BAR_MAIN_MIN_Z + 0.1,
      neonRedMat,
    );

    // ---- 3. Exposed Dark-Timber Ceiling Trusses & Signature Steel Gusset Plates (pttr_ref_00.jpg!) ----
    const gussetPositions: { readonly x: number; readonly y: number; readonly z: number }[] = [];
    const halfSpan = BAR_MAIN_MAX_X;
    const rise = BAR_MAIN_RIDGE_Y - BAR_MAIN_CEILING_Y;
    const rafterLen = Math.hypot(halfSpan, rise);
    const rafterAngle = Math.atan2(rise, halfSpan);

    for (let ti = 0; ti < BAR_TRUSS_Z_POSITIONS.length; ti += 1) {
      const tz = BAR_TRUSS_Z_POSITIONS[ti];
      if (tz === undefined) continue;

      // Bottom horizontal tie chord
      this.addStaticBox(
        `truss-tie-${String(ti)}`,
        mainW,
        0.24,
        0.22,
        0,
        BAR_MAIN_CEILING_Y - 0.1,
        tz,
        timberTrussMat,
      );
      // Left & right pitched rafters climbing to ridge
      this.addStaticBox(
        `truss-rafter-l-${String(ti)}`,
        rafterLen,
        0.24,
        0.22,
        -halfSpan * 0.5,
        BAR_MAIN_CEILING_Y + rise * 0.5,
        tz,
        timberTrussMat,
        0,
        0,
        rafterAngle,
      );
      this.addStaticBox(
        `truss-rafter-r-${String(ti)}`,
        rafterLen,
        0.24,
        0.22,
        halfSpan * 0.5,
        BAR_MAIN_CEILING_Y + rise * 0.5,
        tz,
        timberTrussMat,
        0,
        0,
        -rafterAngle,
      );
      // King post & diagonal web braces
      this.addStaticBox(
        `truss-king-${String(ti)}`,
        0.18,
        rise,
        0.18,
        0,
        BAR_MAIN_CEILING_Y + rise * 0.5,
        tz,
        timberTrussMat,
      );
      for (const sx of [-1, 1]) {
        for (const frac of [0.25, 0.5, 0.75]) {
          const bx = sx * halfSpan * frac;
          const topY = BAR_MAIN_CEILING_Y + rise * (1 - frac);
          const strutH = Math.max(0.25, topY - BAR_MAIN_CEILING_Y);
          this.addStaticBox(
            `truss-web-${String(ti)}-${String(sx)}-${String(frac)}`,
            0.14,
            strutH,
            0.16,
            bx,
            BAR_MAIN_CEILING_Y + strutH * 0.5,
            tz,
            timberTrussMat,
            0,
            0,
            sx * 0.36,
          );
          // Steel gusset squares at bottom chord & upper rafter joints (signature pttr_ref_00.jpg look!)
          gussetPositions.push({ x: bx, y: BAR_MAIN_CEILING_Y - 0.1, z: tz });
          gussetPositions.push({ x: bx, y: topY - 0.04, z: tz });
        }
      }
      gussetPositions.push({ x: 0, y: BAR_MAIN_CEILING_Y - 0.1, z: tz });
      gussetPositions.push({ x: 0, y: BAR_MAIN_RIDGE_Y - 0.12, z: tz });
    }

    // Batch all ~84 steel gusset squares in 1 ThinInstance draw call
    const gussetProto = CreateBox(
      "truss-gusset-proto",
      { width: 0.38, height: 0.38, depth: 0.27 },
      this.scene,
    );
    gussetProto.material = steelGussetMat;
    gussetProto.isPickable = false;
    const gussetBuf = new Float32Array(gussetPositions.length * 16);
    for (let i = 0; i < gussetPositions.length; i += 1) {
      const gp = gussetPositions[i];
      if (!gp) continue;
      Matrix.TranslationToRef(gp.x, gp.y, gp.z, SCRATCH_MATRIX);
      SCRATCH_MATRIX.copyToArray(gussetBuf, i * 16);
    }
    gussetProto.thinInstanceSetBuffer("matrix", gussetBuf, 16, true);
    gussetProto.freezeWorldMatrix();
    this.staticMeshes.push(gussetProto);

    // Pitched dark charcoal roof deck & longitudinal purlins
    this.addStaticBox(
      "roof-deck-l",
      rafterLen + 0.5,
      0.16,
      mainD + 0.6,
      -halfSpan * 0.5,
      BAR_MAIN_CEILING_Y + rise * 0.5 + 0.22,
      0,
      roofDeckMat,
      0,
      0,
      rafterAngle,
    );
    this.addStaticBox(
      "roof-deck-r",
      rafterLen + 0.5,
      0.16,
      mainD + 0.6,
      halfSpan * 0.5,
      BAR_MAIN_CEILING_Y + rise * 0.5 + 0.22,
      0,
      roofDeckMat,
      0,
      0,
      -rafterAngle,
    );
    this.addStaticBox("roof-ridge-beam", 0.3, 0.32, mainD, 0, BAR_MAIN_RIDGE_Y, 0, timberTrussMat);

    // Emissive white ceiling light boxes (pttr_ref_00.jpg)
    const ceilingLamps: readonly (readonly [number, number])[] = [
      [-6.5, -5.0],
      [0.5, -5.0],
      [-6.5, 2.2],
      [2.2, 2.2],
      [0.0, 7.0],
      [-10.4, -1.0],
    ];
    for (let i = 0; i < ceilingLamps.length; i += 1) {
      const pos = ceilingLamps[i];
      if (!pos) continue;
      this.addStaticBox(
        `ceil-lamp-body-${String(i)}`,
        1.0,
        0.1,
        0.45,
        pos[0],
        6.08,
        pos[1],
        darkMetalMat,
      );
      this.addStaticBox(
        `ceil-lamp-glow-${String(i)}`,
        0.9,
        0.05,
        0.38,
        pos[0],
        6.01,
        pos[1],
        whiteLampMat,
      );
    }

    // ---- 4. Island Bar Counter (West) + Hanging Canopy + Warm Lanterns ----
    const buildBarSegment = (
      name: string,
      minX: number,
      maxX: number,
      minZ: number,
      maxZ: number,
    ): void => {
      const w = maxX - minX;
      const d = maxZ - minZ;
      const cx = (minX + maxX) * 0.5;
      const cz = (minZ + maxZ) * 0.5;
      this.addStaticBox(
        `${name}-body`,
        w - 0.06,
        BAR_COUNTER_HEIGHT - 0.1,
        d - 0.06,
        cx,
        (BAR_COUNTER_HEIGHT - 0.1) * 0.5,
        cz,
        mahoganyBarMat,
      );
      this.addStaticBox(
        `${name}-top`,
        w + 0.06,
        0.1,
        d + 0.06,
        cx,
        BAR_COUNTER_HEIGHT - 0.05,
        cz,
        barTopMat,
      );
    };
    buildBarSegment("bar-east", -4.0, -3.2, -3.2, 2.2);
    buildBarSegment("bar-west", -8.0, -7.2, -3.2, 2.2);
    buildBarSegment("bar-south", -7.2, -4.0, -3.2, -2.4);
    buildBarSegment("bar-north", -6.0, -4.0, 1.4, 2.2);

    // Brass footrail along outer East & South bar counter faces
    this.addStaticBox("bar-footrail-east", 0.06, 0.06, 5.5, -3.08, 0.2, -0.5, brassMat);
    this.addStaticBox("bar-footrail-south", 5.0, 0.06, 0.06, -5.6, 0.2, -3.32, brassMat);

    // Overhead dark-timber island bar canopy + 4 hanging rods + 4 warm amber lanterns (pttr_ref_00.jpg)
    this.addStaticBox("bar-canopy-frame", 5.4, 0.52, 6.0, -5.6, 3.36, -0.5, timberDarkMat);
    this.addStaticBox("bar-canopy-trim", 5.56, 0.1, 6.16, -5.6, 3.12, -0.5, timberRailMat);
    for (const [rx, rz] of [
      [-8.0, -3.2],
      [-3.2, -3.2],
      [-8.0, 2.2],
      [-3.2, 2.2],
    ] as const) {
      this.addStaticBox(
        `bar-canopy-rod-${String(rx)}-${String(rz)}`,
        0.06,
        2.75,
        0.06,
        rx,
        4.95,
        rz,
        darkMetalMat,
      );
    }
    for (const [lx, lz] of [
      [-6.8, -1.8],
      [-4.4, -1.8],
      [-6.8, 0.8],
      [-4.4, 0.8],
    ] as const) {
      this.addStaticBox(
        `bar-lantern-${String(lx)}-${String(lz)}`,
        0.28,
        0.28,
        0.28,
        lx,
        2.94,
        lz,
        amberLanternMat,
      );
    }

    // Center island liquor bottle shelf & draft beer tap tower
    this.addStaticBox("bar-island-rack", 0.7, 0.72, 2.6, -5.6, 0.36, -0.5, mahoganyBarMat);
    this.addStaticBox(
      "bar-tap-tower",
      0.18,
      0.42,
      0.55,
      -3.65,
      BAR_COUNTER_HEIGHT + 0.21,
      -0.5,
      brassMat,
    );

    // Decorative static bar stools along South & West edges (keeping East pickup stools clear)
    const stoolRedFallbackMat = this.makeMat("st-red-fallback", "#B81D24", 3);
    const staticStools: readonly (readonly [number, number])[] = [
      [-4.4, -3.8],
      [-6.6, -3.8],
      [-8.5, -1.8],
      [-8.5, 0.6],
    ];
    for (let i = 0; i < staticStools.length; i += 1) {
      const st = staticStools[i];
      if (!st) continue;
      this.addStaticPropSlot(
        `bar-stool-dec-${String(i)}`,
        "bar-stool",
        st[0],
        0,
        st[1],
        i * 0.7,
        (p) => {
          const seat = CreateCylinder(
            `st-seat-${String(i)}`,
            { diameter: 0.4, height: 0.12, tessellation: 8 },
            this.scene,
          );
          seat.parent = p;
          seat.position.y = 0.72;
          seat.material = stoolRedFallbackMat;
          seat.isPickable = false;
          this.staticMeshes.push(seat);
          const leg = CreateBox(
            `st-leg-${String(i)}`,
            { width: 0.28, height: 0.66, depth: 0.28 },
            this.scene,
          );
          leg.parent = p;
          leg.position.y = 0.33;
          leg.material = timberRailMat;
          leg.isPickable = false;
          this.staticMeshes.push(leg);
        },
      );
    }

    // ---- 5. Pool Tables A & B + 3 Iconic Glowing Green Billiard Lamps (pttr_ref_00.jpg!) ----
    for (const [idx, px] of [
      [0, -1.6],
      [1, 2.2],
    ] as const) {
      this.addStaticPropSlot(`pool-table-${String(idx)}`, "pool-table", px, 0, 2.6, 0, (p) => {
        const frame = CreateBox(
          `pt-frame-${String(idx)}`,
          { width: 2.6, height: 0.26, depth: 1.45 },
          this.scene,
        );
        frame.parent = p;
        frame.position.y = BAR_POOL_TABLE_HEIGHT - 0.13;
        frame.material = mahoganyBarMat;
        frame.isPickable = false;
        this.staticMeshes.push(frame);
        const felt = CreateBox(
          `pt-felt-${String(idx)}`,
          { width: 2.38, height: 0.04, depth: 1.24 },
          this.scene,
        );
        felt.parent = p;
        felt.position.y = BAR_POOL_TABLE_HEIGHT + 0.01;
        felt.material = poolFeltMat;
        felt.isPickable = false;
        this.staticMeshes.push(felt);
        for (const lx of [-1.05, 1.05]) {
          for (const lz of [-0.52, 0.52]) {
            const leg = CreateBox(
              `pt-leg-${String(idx)}-${String(lx)}-${String(lz)}`,
              { width: 0.16, height: 0.66, depth: 0.16 },
              this.scene,
            );
            leg.parent = p;
            leg.position.set(lx, 0.33, lz);
            leg.material = timberDarkMat;
            leg.isPickable = false;
            this.staticMeshes.push(leg);
          }
        }
      });
    }

    // 3 iconic glowing emerald hanging billiard shades spanning over the pool tables
    for (const [idx, lx] of [
      [0, -2.1],
      [1, 0.3],
      [2, 2.7],
    ] as const) {
      this.addStaticBox(
        `billiard-rod-${String(idx)}`,
        0.04,
        3.6,
        0.04,
        lx,
        4.45,
        2.6,
        darkMetalMat,
      );
      this.addStaticBox(
        `billiard-cap-${String(idx)}`,
        1.45,
        0.18,
        0.62,
        lx,
        2.62,
        2.6,
        billiardHousingMat,
      );
      this.addStaticBox(
        `billiard-shade-${String(idx)}`,
        1.65,
        0.14,
        0.76,
        lx,
        2.48,
        2.6,
        greenShadeGlowMat,
      );
    }

    // ---- 6. Long Wooden Tavern Tables (Main Floor + Mezzanine) ----
    const buildWoodenTable = (
      id: string,
      minX: number,
      maxX: number,
      minZ: number,
      maxZ: number,
      baseY: number,
    ): void => {
      const w = maxX - minX;
      const d = maxZ - minZ;
      const cx = (minX + maxX) * 0.5;
      const cz = (minZ + maxZ) * 0.5;
      this.addStaticBox(
        `${id}-top`,
        w,
        0.09,
        d,
        cx,
        baseY + BAR_TABLE_HEIGHT - 0.045,
        cz,
        oakTableMat,
      );
      this.addStaticBox(
        `${id}-apron`,
        w - 0.18,
        0.09,
        d - 0.18,
        cx,
        baseY + BAR_TABLE_HEIGHT - 0.13,
        cz,
        timberRailMat,
      );
      const legOffX = w * 0.5 - 0.16;
      const legOffZ = d * 0.5 - 0.14;
      for (const sx of [-1, 1]) {
        for (const sz of [-1, 1]) {
          this.addStaticBox(
            `${id}-leg-${String(sx)}-${String(sz)}`,
            0.1,
            BAR_TABLE_HEIGHT - 0.09,
            0.1,
            cx + sx * legOffX,
            baseY + (BAR_TABLE_HEIGHT - 0.09) * 0.5,
            cz + sz * legOffZ,
            timberDarkMat,
          );
        }
      }
    };

    buildWoodenTable("table-main-1", -5.1, -2.1, -5.525, -4.475, 0);
    buildWoodenTable("table-main-2", 0.1, 3.1, -4.925, -3.875, 0);
    buildWoodenTable("table-main-3", 4.3, 6.9, -1.125, -0.075, 0);
    buildWoodenTable("table-mezz-north", -2.0, 1.0, 6.7, 7.75, BAR_MEZZANINE_Y);
    buildWoodenTable("table-mezz-west", -11.2, -10.15, -4.2, -1.6, BAR_MEZZANINE_Y);

    // Decorative wooden chairs tucked neatly at non-patron / non-pickup spots
    const staticChairs: readonly {
      readonly x: number;
      readonly y: number;
      readonly z: number;
      readonly rotY: number;
    }[] = [
      { x: -2.8, y: 0, z: -6.05, rotY: 0 },
      { x: 0.7, y: 0, z: -3.35, rotY: Math.PI },
      { x: 4.8, y: 0, z: 0.45, rotY: Math.PI },
      { x: -1.1, y: BAR_MEZZANINE_Y, z: 6.15, rotY: 0 },
      { x: 0.4, y: BAR_MEZZANINE_Y, z: 8.2, rotY: Math.PI },
    ];
    for (let i = 0; i < staticChairs.length; i += 1) {
      const ch = staticChairs[i];
      if (!ch) continue;
      this.addStaticPropSlot(
        `chair-dec-${String(i)}`,
        "wooden-chair",
        ch.x,
        ch.y,
        ch.z,
        ch.rotY,
        (p) => {
          const seat = CreateBox(
            `ch-seat-${String(i)}`,
            { width: 0.44, height: 0.06, depth: 0.42 },
            this.scene,
          );
          seat.parent = p;
          seat.position.y = 0.46;
          seat.material = timberRailMat;
          seat.isPickable = false;
          this.staticMeshes.push(seat);
          const back = CreateBox(
            `ch-back-${String(i)}`,
            { width: 0.44, height: 0.48, depth: 0.06 },
            this.scene,
          );
          back.parent = p;
          back.position.set(0, 0.7, -0.18);
          back.material = timberDarkMat;
          back.isPickable = false;
          this.staticMeshes.push(back);
        },
      );
    }

    // ---- 7. Band Stage (Front-East) + Stage Amp + Mic Stand + Cyan Spotlight ----
    const stageW = BAR_STAGE_MAX_X - BAR_STAGE_MIN_X;
    const stageD = BAR_STAGE_MAX_Z - BAR_STAGE_MIN_Z;
    const stageCx = (BAR_STAGE_MIN_X + BAR_STAGE_MAX_X) * 0.5;
    const stageCz = (BAR_STAGE_MIN_Z + BAR_STAGE_MAX_Z) * 0.5;
    this.addStaticBox(
      "band-stage-deck",
      stageW,
      BAR_STAGE_HEIGHT,
      stageD,
      stageCx,
      BAR_STAGE_HEIGHT * 0.5,
      stageCz,
      timberDarkMat,
    );
    this.addStaticBox(
      "band-stage-trim",
      stageW + 0.08,
      0.08,
      stageD + 0.08,
      stageCx,
      BAR_STAGE_HEIGHT - 0.04,
      stageCz,
      timberRailMat,
    );
    // Stage step
    this.addStaticBox(
      "band-stage-step",
      0.38,
      BAR_STAGE_HEIGHT * 0.5,
      1.8,
      BAR_STAGE_MIN_X - 0.19,
      BAR_STAGE_HEIGHT * 0.25,
      stageCz,
      timberRailMat,
    );

    // Stage Amp + Leaning Guitar model
    this.addStaticPropSlot(
      "stage-amp-main",
      "stage-amp",
      10.95,
      BAR_STAGE_HEIGHT,
      -6.95,
      -Math.PI * 0.35,
      (p) => {
        const cab = CreateBox(
          "amp-fallback-cab",
          { width: 0.9, height: 1.2, depth: 0.5 },
          this.scene,
        );
        cab.parent = p;
        cab.position.y = 0.6;
        cab.material = darkMetalMat;
        cab.isPickable = false;
        this.staticMeshes.push(cab);
      },
    );

    // Mic stand & floor monitor wedges on stage
    this.addStaticBox(
      "stage-mic-base",
      0.32,
      0.04,
      0.32,
      8.15,
      BAR_STAGE_HEIGHT + 0.02,
      -5.2,
      darkMetalMat,
    );
    this.addStaticBox(
      "stage-mic-pole",
      0.035,
      1.48,
      0.035,
      8.15,
      BAR_STAGE_HEIGHT + 0.76,
      -5.2,
      steelMat,
    );
    this.addStaticBox(
      "stage-mic-head",
      0.07,
      0.09,
      0.14,
      8.2,
      BAR_STAGE_HEIGHT + 1.5,
      -5.2,
      darkMetalMat,
    );
    this.addStaticBox(
      "stage-monitor-1",
      0.45,
      0.28,
      0.55,
      7.85,
      BAR_STAGE_HEIGHT + 0.14,
      -3.7,
      darkMetalMat,
      0,
      0,
      -0.32,
    );
    this.addStaticBox(
      "stage-monitor-2",
      0.45,
      0.28,
      0.55,
      7.85,
      BAR_STAGE_HEIGHT + 0.14,
      -6.5,
      darkMetalMat,
      0,
      0,
      -0.32,
    );

    // Iconic Cyan Overhead Stage Spotlight Bulb & Subtle Volumetric Beam (pttr_ref_00.jpg!)
    this.addStaticBox("stage-spot-housing", 0.44, 0.3, 0.44, 9.4, 5.95, -5.2, darkMetalMat);
    this.addStaticBox("stage-spot-bulb", 0.36, 0.22, 0.36, 9.4, 5.78, -5.2, cyanStageGlowMat);
    const cone = CreateCylinder(
      "stage-spot-cone",
      { diameterTop: 0.42, diameterBottom: 3.6, height: 5.1, tessellation: 12 },
      this.scene,
    );
    cone.position.set(9.4, 3.22, -5.2);
    cone.material = cyanConeMat;
    cone.isPickable = false;
    cone.freezeWorldMatrix();
    this.staticMeshes.push(cone);

    // ---- 8. East Wall Moose Head Landmark (cradles Secret Machete!) ----
    this.addStaticPropSlot(
      "moose-head-wall",
      "moose-head",
      MOOSE_HEAD_POS.x,
      MOOSE_HEAD_POS.y,
      MOOSE_HEAD_POS.z,
      -Math.PI * 0.5,
      (p) => {
        const plaque = CreateBox(
          "moose-fb-plaque",
          { width: 0.7, height: 0.78, depth: 0.08 },
          this.scene,
        );
        plaque.parent = p;
        plaque.position.set(0, 0, -0.2);
        plaque.material = timberDarkMat;
        plaque.isPickable = false;
        this.staticMeshes.push(plaque);
        const head = CreateBox(
          "moose-fb-head",
          { width: 0.34, height: 0.36, depth: 0.55 },
          this.scene,
        );
        head.parent = p;
        head.position.set(0, 0.04, 0.12);
        head.material = oakTableMat;
        head.isPickable = false;
        this.staticMeshes.push(head);
      },
    );

    // ---- 9. Glowing Neon Roadhouse Wall Signs ----
    this.buildNeonSign(
      "neon-stage",
      "RED DEVIL",
      "#FF2424",
      "#1CA8FF",
      11.86,
      3.65,
      -5.2,
      Math.PI * 0.5,
      3.4,
      1.05,
      neonRedMat,
    );
    this.buildNeonSign(
      "neon-bar",
      "COLD BEER",
      "#FFA828",
      "#FF2424",
      -11.86,
      2.35,
      -0.5,
      -Math.PI * 0.5,
      2.8,
      0.88,
      neonAmberMat,
    );
    this.buildNeonSign(
      "neon-backroom",
      "BIKER BAR",
      "#FF2424",
      "#FFE066",
      0,
      3.42,
      BAR_MAIN_MAX_Z - 0.06,
      Math.PI,
      2.7,
      0.76,
      neonRedMat,
    );

    // ---- 10. Wooden Staircase & L-Shaped Mezzanine Balcony (pttr_ref_00.jpg!) ----
    // 14 walkable wooden steps climbing from X = 10.6 (y=0) -> X = 5.8 (y=3.2)
    const stepCount = 14;
    const stairRun = BAR_STAIRS_START_X - BAR_STAIRS_END_X;
    const stairWidth = BAR_STAIRS_MAX_Z - BAR_STAIRS_MIN_Z;
    const stairMidZ = (BAR_STAIRS_MIN_Z + BAR_STAIRS_MAX_Z) * 0.5;
    const stepDepthX = stairRun / stepCount;
    const stepRiseY = BAR_MEZZANINE_Y / stepCount;

    for (let s = 0; s < stepCount; s += 1) {
      const sx = BAR_STAIRS_START_X - (s + 0.5) * stepDepthX;
      const sy = (s + 1) * stepRiseY;
      this.addStaticBox(
        `stair-tread-${String(s)}`,
        stepDepthX + 0.05,
        0.09,
        stairWidth,
        sx,
        sy - 0.045,
        stairMidZ,
        oakTableMat,
      );
      this.addStaticBox(
        `stair-riser-${String(s)}`,
        0.06,
        stepRiseY,
        stairWidth - 0.08,
        sx + stepDepthX * 0.45,
        sy - stepRiseY * 0.5,
        stairMidZ,
        timberDarkMat,
      );
    }

    // Diagonal staircase stringer beams & sloped South handrail
    const stringerLen = Math.hypot(stairRun, BAR_MEZZANINE_Y);
    const stringerPitch = Math.atan2(BAR_MEZZANINE_Y, stairRun);
    const stairMidX = (BAR_STAIRS_START_X + BAR_STAIRS_END_X) * 0.5;
    for (const sz of [BAR_STAIRS_MIN_Z + 0.05, BAR_STAIRS_MAX_Z - 0.05]) {
      this.addStaticBox(
        `stair-stringer-${String(sz)}`,
        stringerLen,
        0.24,
        0.1,
        stairMidX,
        BAR_MEZZANINE_Y * 0.5 - 0.08,
        sz,
        timberDarkMat,
        0,
        0,
        -stringerPitch,
      );
    }
    // Sloped handrail on South (exposed) edge of stairs
    this.addStaticBox(
      "stair-handrail",
      stringerLen + 0.2,
      0.09,
      0.09,
      stairMidX,
      BAR_MEZZANINE_Y * 0.5 + 0.92,
      BAR_STAIRS_MIN_Z + 0.05,
      timberRailMat,
      0,
      0,
      -stringerPitch,
    );
    for (const frac of [0.05, 0.35, 0.65, 0.95]) {
      const px = BAR_STAIRS_START_X - stairRun * frac;
      const py = BAR_MEZZANINE_Y * frac;
      this.addStaticBox(
        `stair-post-${String(frac)}`,
        0.09,
        0.96,
        0.09,
        px,
        py + 0.48,
        BAR_STAIRS_MIN_Z + 0.05,
        timberDarkMat,
      );
    }
    // Under-stair dark timber storage enclosure (matches stairs-under-base collider)
    this.addStaticBox(
      "stairs-under-enclosure",
      7.7 - BAR_STAIRS_LANDING_MIN_X,
      1.25,
      stairWidth,
      (BAR_STAIRS_LANDING_MIN_X + 7.7) * 0.5,
      0.625,
      stairMidZ,
      timberDarkMat,
    );

    // L-Shaped Mezzanine Deck Slabs (y = 3.20m)
    const deckThick = 0.24;
    const deckY = BAR_MEZZANINE_Y - deckThick * 0.5;
    // North balcony deck (X: -12..+12, Z: 5.2..9.0)
    this.addStaticBox(
      "mezz-deck-north",
      mainW,
      deckThick,
      BAR_MAIN_MAX_Z - BAR_MEZZANINE_NORTH_MIN_Z,
      0,
      deckY,
      (BAR_MEZZANINE_NORTH_MIN_Z + BAR_MAIN_MAX_Z) * 0.5,
      timberDarkMat,
    );
    this.addStaticBox(
      "mezz-floor-north",
      mainW - 0.08,
      0.03,
      BAR_MAIN_MAX_Z - BAR_MEZZANINE_NORTH_MIN_Z - 0.06,
      0,
      BAR_MEZZANINE_Y - 0.015,
      (BAR_MEZZANINE_NORTH_MIN_Z + BAR_MAIN_MAX_Z) * 0.5,
      oakTableMat,
    );
    // West balcony deck (X: -12..-8.8, Z: -7.5..5.2)
    const westDeckW = BAR_MEZZANINE_WEST_MAX_X - BAR_MAIN_MIN_X;
    const westDeckD = BAR_MEZZANINE_NORTH_MIN_Z - BAR_MEZZANINE_WEST_MIN_Z;
    this.addStaticBox(
      "mezz-deck-west",
      westDeckW,
      deckThick,
      westDeckD,
      (BAR_MAIN_MIN_X + BAR_MEZZANINE_WEST_MAX_X) * 0.5,
      deckY,
      (BAR_MEZZANINE_WEST_MIN_Z + BAR_MEZZANINE_NORTH_MIN_Z) * 0.5,
      timberDarkMat,
    );
    this.addStaticBox(
      "mezz-floor-west",
      westDeckW - 0.06,
      0.03,
      westDeckD - 0.06,
      (BAR_MAIN_MIN_X + BAR_MEZZANINE_WEST_MAX_X) * 0.5,
      BAR_MEZZANINE_Y - 0.015,
      (BAR_MEZZANINE_WEST_MIN_Z + BAR_MEZZANINE_NORTH_MIN_Z) * 0.5,
      oakTableMat,
    );
    // Stair top landing pad (X: 4.8..5.8, Z: 3.7..5.2)
    this.addStaticBox(
      "mezz-stair-landing",
      BAR_STAIRS_END_X - BAR_STAIRS_LANDING_MIN_X,
      deckThick,
      stairWidth,
      (BAR_STAIRS_LANDING_MIN_X + BAR_STAIRS_END_X) * 0.5,
      deckY,
      stairMidZ,
      timberDarkMat,
    );

    // 8 Mezzanine Timber Support Columns
    for (let i = 0; i < MEZZANINE_PILLARS.length; i += 1) {
      const p = MEZZANINE_PILLARS[i];
      if (!p) continue;
      this.addStaticBox(
        `mezz-pillar-${String(i)}`,
        0.28,
        BAR_MEZZANINE_Y,
        0.28,
        p.x,
        BAR_MEZZANINE_Y * 0.5,
        p.z,
        timberDarkMat,
      );
    }

    // Mezzanine Wooden Spindle Railings (top/bottom rails + ThinInstance vertical balusters!)
    const spindlePositions: { readonly x: number; readonly z: number }[] = [];
    const railTopY = BAR_MEZZANINE_Y + BAR_MEZZANINE_RAILING_H - 0.04;
    const railBotY = BAR_MEZZANINE_Y + 0.08;
    const addRailingRun = (id: string, x0: number, z0: number, x1: number, z1: number): void => {
      const dx = x1 - x0;
      const dz = z1 - z0;
      const len = Math.hypot(dx, dz);
      const cx = (x0 + x1) * 0.5;
      const cz = (z0 + z1) * 0.5;
      const alongX = Math.abs(dx) >= Math.abs(dz);
      const w = alongX ? len : 0.1;
      const d = alongX ? 0.1 : len;
      this.addStaticBox(`${id}-top`, w, 0.09, d, cx, railTopY, cz, timberRailMat);
      this.addStaticBox(`${id}-bot`, w, 0.08, d, cx, railBotY, cz, timberDarkMat);
      // End newel posts
      this.addStaticBox(
        `${id}-post-a`,
        0.14,
        BAR_MEZZANINE_RAILING_H + 0.06,
        0.14,
        x0,
        BAR_MEZZANINE_Y + BAR_MEZZANINE_RAILING_H * 0.5,
        z0,
        timberDarkMat,
      );
      this.addStaticBox(
        `${id}-post-b`,
        0.14,
        BAR_MEZZANINE_RAILING_H + 0.06,
        0.14,
        x1,
        BAR_MEZZANINE_Y + BAR_MEZZANINE_RAILING_H * 0.5,
        z1,
        timberDarkMat,
      );

      const count = Math.max(2, Math.floor(len / 0.26));
      for (let i = 1; i < count; i += 1) {
        const t = i / count;
        spindlePositions.push({ x: x0 + dx * t, z: z0 + dz * t });
      }
    };

    addRailingRun(
      "rail-nw",
      BAR_MEZZANINE_WEST_MAX_X,
      BAR_MEZZANINE_NORTH_MIN_Z,
      BAR_STAIRS_LANDING_MIN_X,
      BAR_MEZZANINE_NORTH_MIN_Z,
    );
    addRailingRun(
      "rail-ne",
      6.2,
      BAR_MEZZANINE_NORTH_MIN_Z,
      BAR_MAIN_MAX_X - 0.15,
      BAR_MEZZANINE_NORTH_MIN_Z,
    );
    addRailingRun(
      "rail-land-w",
      BAR_STAIRS_LANDING_MIN_X,
      BAR_STAIRS_MIN_Z,
      BAR_STAIRS_LANDING_MIN_X,
      BAR_MEZZANINE_NORTH_MIN_Z,
    );
    addRailingRun(
      "rail-west",
      BAR_MEZZANINE_WEST_MAX_X,
      BAR_MEZZANINE_WEST_MIN_Z,
      BAR_MEZZANINE_WEST_MAX_X,
      BAR_MEZZANINE_NORTH_MIN_Z,
    );
    addRailingRun(
      "rail-ws",
      BAR_MAIN_MIN_X + 0.15,
      BAR_MEZZANINE_WEST_MIN_Z,
      BAR_MEZZANINE_WEST_MAX_X,
      BAR_MEZZANINE_WEST_MIN_Z,
    );

    // Batch all ~120 wooden railing spindles into 1 ThinInstance draw call!
    const spindleProto = CreateBox(
      "mezz-spindle-proto",
      { width: 0.055, height: BAR_MEZZANINE_RAILING_H - 0.14, depth: 0.055 },
      this.scene,
    );
    spindleProto.material = timberRailMat;
    spindleProto.isPickable = false;
    const spindleBuf = new Float32Array(spindlePositions.length * 16);
    const spindleY = BAR_MEZZANINE_Y + BAR_MEZZANINE_RAILING_H * 0.5;
    for (let i = 0; i < spindlePositions.length; i += 1) {
      const sp = spindlePositions[i];
      if (!sp) continue;
      Matrix.TranslationToRef(sp.x, spindleY, sp.z, SCRATCH_MATRIX);
      SCRATCH_MATRIX.copyToArray(spindleBuf, i * 16);
    }
    spindleProto.thinInstanceSetBuffer("matrix", spindleBuf, 16, true);
    spindleProto.freezeWorldMatrix();
    this.staticMeshes.push(spindleProto);

    // Warm glowing upper balcony wall sconces (iconic golden dots along mezzanine walls in pttr_ref_00.jpg)
    const sconces: readonly (readonly [number, number, number])[] = [
      [-8.0, 4.9, BAR_MAIN_MAX_Z - 0.06],
      [-2.0, 4.9, BAR_MAIN_MAX_Z - 0.06],
      [4.0, 4.9, BAR_MAIN_MAX_Z - 0.06],
      [9.5, 4.9, BAR_MAIN_MAX_Z - 0.06],
      [BAR_MAIN_MIN_X + 0.08, 4.9, -4.5],
      [BAR_MAIN_MIN_X + 0.08, 4.9, 1.5],
      [BAR_MAIN_MIN_X + 0.08, 4.9, 7.0],
    ];
    for (let i = 0; i < sconces.length; i += 1) {
      const sc = sconces[i];
      if (!sc) continue;
      this.addStaticBox(
        `mezz-sconce-${String(i)}`,
        0.22,
        0.24,
        0.14,
        sc[0],
        sc[1],
        sc[2],
        amberLanternMat,
      );
    }

    // ---- 11. Backroom / Kitchen (pttr_ref_02.jpg) ----
    const backW = BAR_BACKROOM_MAX_X - BAR_BACKROOM_MIN_X;
    const backD = BAR_BACKROOM_MAX_Z - BAR_BACKROOM_MIN_Z;
    const backCz = (BAR_BACKROOM_MIN_Z + BAR_BACKROOM_MAX_Z) * 0.5;

    // Floor, Ceiling, & Cool Gray Walls
    this.addStaticBox(
      "backroom-floor",
      backW + 0.4,
      0.14,
      backD + 0.4,
      0,
      -0.07,
      backCz,
      kitchenFloorMat,
    );
    this.addStaticBox(
      "backroom-ceil-deck",
      backW + 0.4,
      0.18,
      backD + 0.4,
      0,
      BAR_BACKROOM_CEILING_Y + 0.09,
      backCz,
      roofDeckMat,
    );
    this.addStaticBox(
      "backroom-wall-n",
      backW + 0.6,
      BAR_BACKROOM_CEILING_Y + 0.2,
      0.35,
      0,
      BAR_BACKROOM_CEILING_Y * 0.5,
      BAR_BACKROOM_MAX_Z + 0.175,
      kitchenWallMat,
    );
    this.addStaticBox(
      "backroom-wall-w",
      0.35,
      BAR_BACKROOM_CEILING_Y + 0.2,
      backD + 0.6,
      BAR_BACKROOM_MIN_X - 0.175,
      BAR_BACKROOM_CEILING_Y * 0.5,
      backCz,
      kitchenWallMat,
    );
    this.addStaticBox(
      "backroom-wall-e",
      0.35,
      BAR_BACKROOM_CEILING_Y + 0.2,
      backD + 0.6,
      BAR_BACKROOM_MAX_X + 0.175,
      BAR_BACKROOM_CEILING_Y * 0.5,
      backCz,
      kitchenWallMat,
    );

    // Double Doorway Frame & Two Ajar Wooden Swing Doors
    this.addStaticBox(
      "back-door-jamb-l",
      0.16,
      BAR_BACKROOM_DOOR_HEIGHT,
      0.38,
      -BAR_BACKROOM_DOOR_HALF_WIDTH,
      BAR_BACKROOM_DOOR_HEIGHT * 0.5,
      BAR_MAIN_MAX_Z + 0.17,
      timberDarkMat,
    );
    this.addStaticBox(
      "back-door-jamb-r",
      0.16,
      BAR_BACKROOM_DOOR_HEIGHT,
      0.38,
      BAR_BACKROOM_DOOR_HALF_WIDTH,
      BAR_BACKROOM_DOOR_HEIGHT * 0.5,
      BAR_MAIN_MAX_Z + 0.17,
      timberDarkMat,
    );
    this.addStaticBox(
      "back-door-header",
      BAR_BACKROOM_DOOR_HALF_WIDTH * 2 + 0.2,
      0.18,
      0.4,
      0,
      BAR_BACKROOM_DOOR_HEIGHT,
      BAR_MAIN_MAX_Z + 0.17,
      timberDarkMat,
    );
    // Open ajar doors swung into backroom
    this.addStaticBox(
      "back-door-leaf-l",
      1.35,
      2.52,
      0.08,
      -1.95,
      1.26,
      BAR_MAIN_MAX_Z + 0.78,
      timberRailMat,
      0,
      1.05,
      0,
    );
    this.addStaticBox(
      "back-door-leaf-r",
      1.35,
      2.52,
      0.08,
      1.95,
      1.26,
      BAR_MAIN_MAX_Z + 0.78,
      timberRailMat,
      0,
      -1.05,
      0,
    );

    // Exposed Backroom Timber Ceiling Joists + Iconic Steel I-Beam (pttr_ref_02.jpg!)
    for (let jz = 9.6; jz <= 14.6; jz += 0.82) {
      this.addStaticBox(
        `back-joist-${String(jz)}`,
        backW,
        0.16,
        0.14,
        0,
        BAR_BACKROOM_CEILING_Y - 0.08,
        jz,
        timberTrussMat,
      );
    }
    this.addStaticBox(
      "back-steel-ibeam",
      backW,
      0.26,
      0.24,
      0,
      BAR_BACKROOM_CEILING_Y - 0.22,
      12.0,
      steelBeamMat,
    );
    this.addStaticBox(
      "back-lamp-1",
      0.7,
      0.08,
      0.35,
      -2.0,
      BAR_BACKROOM_CEILING_Y - 0.16,
      11.4,
      whiteLampMat,
    );
    this.addStaticBox(
      "back-lamp-2",
      0.7,
      0.08,
      0.35,
      2.0,
      BAR_BACKROOM_CEILING_Y - 0.16,
      12.6,
      whiteLampMat,
    );

    // Stainless Steel Kitchen Prep Counter (West: X: -5.5..-4.1, Z: 10.2..13.2)
    this.addStaticBox("kitchen-counter-base", 1.32, 0.88, 2.94, -4.8, 0.44, 11.7, darkMetalMat);
    this.addStaticBox("kitchen-counter-top", 1.4, 0.08, 3.0, -4.8, 0.92, 11.7, steelMat);
    // Tall Stainless Refrigerator (X: -5.5..-4.1, Z: 13.2..14.6, H: 2.2)
    this.addStaticBox("kitchen-fridge", 1.36, 2.2, 1.36, -4.8, 1.1, 13.9, steelMat);
    this.addStaticBox("kitchen-fridge-handle", 0.06, 0.6, 0.06, -4.08, 1.35, 13.5, darkMetalMat);

    // Wooden Storage Shelves along North Wall (X: -3.2..2.2, Z: 14.1..15.0)
    for (const sy of [0.45, 1.05, 1.65, 2.08]) {
      this.addStaticBox(
        `kitchen-shelf-${String(sy)}`,
        5.4,
        0.07,
        0.88,
        -0.5,
        sy,
        14.55,
        oakTableMat,
      );
    }
    for (const sx of [-3.15, -0.5, 2.15]) {
      this.addStaticBox(
        `kitchen-shelf-post-${String(sx)}`,
        0.1,
        2.1,
        0.88,
        sx,
        1.05,
        14.55,
        timberDarkMat,
      );
    }

    // Iconic Worn Teal-Gray Backroom Lounge Couch (East: X: 3.8..5.3, Z: 10.4..13.4, pttr_ref_02.jpg!)
    this.addStaticBox("couch-base", 1.4, 0.42, 2.95, 4.55, 0.21, 11.9, couchTealMat);
    this.addStaticBox("couch-back", 0.34, 0.78, 2.95, 5.1, 0.56, 11.9, couchTealMat);
    this.addStaticBox("couch-arm-n", 1.4, 0.58, 0.26, 4.55, 0.36, 13.25, couchTealMat);
    this.addStaticBox("couch-arm-s", 1.4, 0.58, 0.26, 4.55, 0.36, 10.55, couchTealMat);
  }

  private buildNeonSign(
    id: string,
    label: string,
    glowHex: string,
    accentHex: string,
    x: number,
    y: number,
    z: number,
    rotY: number,
    width: number,
    height: number,
    fallbackGlowMat: StandardMaterial,
  ): void {
    const backingMat = this.makeMat(`${id}-back`, "#151214", 2);
    this.addStaticBox(
      `${id}-frame`,
      width + 0.14,
      height + 0.14,
      0.08,
      x,
      y,
      z,
      backingMat,
      0,
      rotY,
      0,
    );

    // Top and bottom glowing neon tube rails
    const offsetX = Math.sin(rotY) * -0.05;
    const offsetZ = Math.cos(rotY) * -0.05;
    this.addStaticBox(
      `${id}-tube-top`,
      width,
      0.06,
      0.05,
      x + offsetX,
      y + height * 0.44,
      z + offsetZ,
      fallbackGlowMat,
      0,
      rotY,
      0,
    );
    this.addStaticBox(
      `${id}-tube-bot`,
      width,
      0.06,
      0.05,
      x + offsetX,
      y - height * 0.44,
      z + offsetZ,
      fallbackGlowMat,
      0,
      rotY,
      0,
    );

    if (canCreateNeonTexture(this.scene)) {
      const tex = new DynamicTexture(`${id}-tex`, { width: 512, height: 160 }, this.scene, false);
      const ctx = tex.getContext();
      ctx.fillStyle = "#120B0D";
      ctx.fillRect(0, 0, 512, 160);
      ctx.strokeStyle = accentHex;
      ctx.lineWidth = 8;
      ctx.strokeRect(10, 10, 492, 140);
      tex.drawText(
        label,
        null,
        106,
        "900 72px Impact, Arial Black, sans-serif",
        glowHex,
        null,
        true,
      );
      this.textures.push(tex);

      const signMat = new StandardMaterial(`${id}-face-mat`, this.scene);
      signMat.emissiveTexture = tex;
      signMat.diffuseColor = new Color3(0, 0, 0);
      signMat.specularColor = new Color3(0, 0, 0);
      signMat.disableLighting = true;
      this.materials.push(signMat);

      const plane = CreatePlane(
        `${id}-plane`,
        { width: width - 0.06, height: height - 0.14 },
        this.scene,
      );
      plane.position.set(x + offsetX * 1.15, y, z + offsetZ * 1.15);
      plane.rotation.y = rotY;
      plane.material = signMat;
      plane.isPickable = false;
      plane.freezeWorldMatrix();
      this.staticMeshes.push(plane);
    }
  }

  // ============================================================================
  // First-Person Chunky Voxel Viewmodel (pttr_ref_08.jpg)
  // ============================================================================

  private buildFirstPersonViewmodel(): void {
    const cuffMat = this.makeMat("fp-cuff-mat", "#E8E0D2", 4);
    const bootMat = this.makeMat("fp-boot-mat", "#1A1717", 4);
    const bootToeMat = this.makeMat("fp-boot-toe-mat", "#36393F", 4);
    const jeansMat = this.makeMat("fp-jeans-mat", "#223045", 4);

    const buildFistArm = (side: "l" | "r", pivot: TransformNode): void => {
      const sign = side === "l" ? -1 : 1;
      // Dark denim sleeve extending back toward shoulder
      const sleeve = CreateBox(
        `fp-sleeve-${side}`,
        { width: 0.135, height: 0.135, depth: 0.34 },
        this.scene,
      );
      sleeve.parent = pivot;
      sleeve.position.set(0, -0.02, -0.14);
      sleeve.material = this.fpSleeveMat;
      sleeve.isPickable = false;
      this.staticMeshes.push(sleeve);

      // Crisp light cuff band (iconic pttr_ref_08.jpg silhouette!)
      const cuff = CreateBox(
        `fp-cuff-${side}`,
        { width: 0.142, height: 0.142, depth: 0.055 },
        this.scene,
      );
      cuff.parent = pivot;
      cuff.position.set(0, -0.015, 0.04);
      cuff.material = cuffMat;
      cuff.isPickable = false;
      this.staticMeshes.push(cuff);

      // Chunky tan voxel forearm
      const forearm = CreateBox(
        `fp-forearm-${side}`,
        { width: 0.118, height: 0.118, depth: 0.22 },
        this.scene,
      );
      forearm.parent = pivot;
      forearm.position.set(0, 0.0, 0.16);
      forearm.material = this.fpSkinMat;
      forearm.isPickable = false;
      this.staticMeshes.push(forearm);

      // Chunky curled voxel fist (knuckle block + thumb block angled inward)
      const palm = CreateBox(
        `fp-palm-${side}`,
        { width: 0.135, height: 0.13, depth: 0.135 },
        this.scene,
      );
      palm.parent = pivot;
      palm.position.set(0, 0.015, 0.32);
      palm.material = this.fpSkinMat;
      palm.isPickable = false;
      this.staticMeshes.push(palm);

      const knuckles = CreateBox(
        `fp-knuckles-${side}`,
        { width: 0.125, height: 0.085, depth: 0.065 },
        this.scene,
      );
      knuckles.parent = pivot;
      knuckles.position.set(-sign * 0.015, 0.03, 0.39);
      knuckles.material = this.fpSkinMat;
      knuckles.isPickable = false;
      this.staticMeshes.push(knuckles);

      const thumb = CreateBox(
        `fp-thumb-${side}`,
        { width: 0.052, height: 0.065, depth: 0.095 },
        this.scene,
      );
      thumb.parent = pivot;
      thumb.position.set(-sign * 0.072, 0.032, 0.325);
      thumb.rotation.z = sign * 0.25;
      thumb.material = this.fpSkinMat;
      thumb.isPickable = false;
      this.staticMeshes.push(thumb);
    };

    buildFistArm("l", this.fpLeftArmPivot);
    buildFistArm("r", this.fpRightArmPivot);

    // Chunky Front-Kick Boot & Denim Leg
    const shin = CreateBox("fp-kick-shin", { width: 0.18, height: 0.18, depth: 0.56 }, this.scene);
    shin.parent = this.fpKickLegPivot;
    shin.position.set(0, 0, -0.1);
    shin.material = jeansMat;
    shin.isPickable = false;
    this.staticMeshes.push(shin);

    const boot = CreateBox("fp-kick-boot", { width: 0.21, height: 0.28, depth: 0.2 }, this.scene);
    boot.parent = this.fpKickLegPivot;
    boot.position.set(0, 0.06, 0.24);
    boot.material = bootMat;
    boot.isPickable = false;
    this.staticMeshes.push(boot);

    const sole = CreateBox("fp-kick-sole", { width: 0.22, height: 0.3, depth: 0.05 }, this.scene);
    sole.parent = this.fpKickLegPivot;
    sole.position.set(0, 0.06, 0.34);
    sole.material = bootToeMat;
    sole.isPickable = false;
    this.staticMeshes.push(sole);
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
      maxSimultaneousLights: 4,
    });
    if (inst) {
      inst.root.parent = this.fpWeaponMount;
      inst.root.position.set(xform.posX, xform.posY, xform.posZ);
      inst.root.rotation.set(xform.rotX, xform.rotY, xform.rotZ);
      inst.root.scaling.setAll(xform.scale);
      this.fpWeaponInstance = inst;
      this.fpWeaponUsingModel = true;
    } else {
      const fb = this.createFallbackWeaponBox(`fp-fb-${weaponId}`, weaponId);
      fb.parent = this.fpWeaponMount;
      fb.position.set(xform.posX, xform.posY + 0.2, xform.posZ);
      fb.rotation.set(xform.rotX, xform.rotY, xform.rotZ);
      this.fpWeaponFallback = fb;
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

  private updateFirstPersonViewmodel(snapshot: BrawlStateSnapshot, _dtSec: number): void {
    const showFp = snapshot.mode !== "menu";
    this.fpRoot.setEnabled(showFp);
    if (!showFp) {
      this.fpKickLegPivot.setEnabled(false);
      return;
    }

    // In Berserk mode, bare glowing super-fists take center stage
    const activeWeapon: WeaponId = snapshot.berserkActive ? "fists" : snapshot.equippedWeapon;
    this.syncFirstPersonWeapon(activeWeapon);

    // Berserk fiery crimson-gold fist glow
    if (snapshot.berserkActive !== this.lastBerserkVisual) {
      this.lastBerserkVisual = snapshot.berserkActive;
      if (snapshot.berserkActive) {
        this.fpSkinMat.emissiveColor.set(0.85, 0.22, 0.06);
        this.fpSkinMat.diffuseColor.set(1.0, 0.55, 0.28);
      } else {
        this.fpSkinMat.emissiveColor.set(0, 0, 0);
        this.fpSkinMat.diffuseColor.copyFrom(this.fpBaseSkinColor);
      }
    }

    // Movement bob & idle breathing
    const moveFactor = Math.min(1, this.sim.playerSpeed / 5.4);
    const walkBobX = Math.cos(this.sim.playerWalkPhase) * 0.024 * moveFactor;
    const walkBobY = Math.abs(Math.sin(this.sim.playerWalkPhase)) * 0.03 * moveFactor;
    const breathY = Math.sin(this.animTime * 2.4) * 0.007;

    // Neutral chunky combat fists stance framed cleanly in bottom-center viewport (pttr_ref_08.jpg!)
    let lx = -0.23 + walkBobX;
    let ly = -0.24 - walkBobY + breathY;
    let lz = 0.4;
    let lRotX = -0.18;
    let lRotY = 0.22;
    let lRotZ = -0.16;

    let rx = 0.23 + walkBobX;
    let ry = -0.24 - walkBobY + breathY;
    let rz = 0.4;
    let rRotX = -0.18;
    let rRotY = -0.22;
    let rRotZ = 0.16;

    // Slightly poise right hand higher when gripping a melee weapon
    if (activeWeapon !== "fists") {
      rx = 0.29 + walkBobX;
      ry = -0.24 - walkBobY + breathY;
      rz = 0.42;
      rRotX = -0.12;
      rRotY = -0.18;
      rRotZ = 0.1;
      // Lower off-hand subtly when holding a heavy weapon
      ly -= 0.04;
    }

    // Block / Parry Guard: both forearms cross protectively in front of screen
    if (snapshot.isBlocking) {
      lx = -0.15;
      ly = -0.15;
      lz = 0.44;
      lRotX = -0.58;
      lRotY = 0.68;
      lRotZ = -0.54;

      rx = 0.16;
      ry = -0.17;
      rz = 0.42;
      rRotX = -0.52;
      rRotY = -0.64;
      rRotZ = 0.48;
    } else if (snapshot.heavyChargeRatio > 0) {
      // Heavy Charge pull-back & intense tremble
      const c = smoothstep01(snapshot.heavyChargeRatio);
      const shake = Math.sin(this.animTime * 48) * 0.012 * c;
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
        // 3-hit unarmed combo: Left Jab (1) -> Right Cross (2) -> Heavy Right Hook (0/3)
        const leftStrike = !isHeavy && comboStep % 3 === 1;
        if (leftStrike) {
          lx = lerpNum(-0.23, -0.04, punchArc);
          ly = lerpNum(-0.24, -0.12, punchArc);
          lz = lerpNum(0.4, 0.78, punchArc);
          lRotX = lerpNum(-0.18, 0.08, punchArc);
          lRotY = lerpNum(0.22, -0.15, punchArc);
          lRotZ = lerpNum(-0.16, -0.62, punchArc);
        } else {
          const boost = isHeavy ? 1.2 : 1.0;
          rx = lerpNum(0.23, -0.06, punchArc);
          ry = lerpNum(-0.24, -0.1, punchArc);
          rz = lerpNum(0.4, 0.78 * boost, punchArc);
          rRotX = lerpNum(-0.18, 0.16, punchArc);
          rRotY = lerpNum(-0.22, 0.4, punchArc);
          rRotZ = lerpNum(0.16, 0.82, punchArc);
        }
      } else {
        // Snappy diagonal weapon cleave across center screen (upper-right -> lower-left)
        if (p < 0.2) {
          const w = smoothstep01(p / 0.2);
          rx = lerpNum(0.29, 0.42, w);
          ry = lerpNum(-0.24, -0.1, w);
          rz = lerpNum(0.42, 0.34, w);
          rRotX = lerpNum(-0.12, -0.42, w);
          rRotY = lerpNum(-0.18, 0.18, w);
          rRotZ = lerpNum(0.1, -0.32, w);
        } else if (p < 0.62) {
          const s = smoothstep01((p - 0.2) / 0.42);
          const fwd = Math.sin(s * Math.PI) * (isHeavy ? 0.32 : 0.22);
          rx = lerpNum(0.42, -0.18, s);
          ry = lerpNum(-0.1, -0.32, s);
          rz = lerpNum(0.34, 0.44, s) + fwd;
          rRotX = lerpNum(-0.42, 0.54, s);
          rRotY = lerpNum(0.18, -0.58, s);
          rRotZ = lerpNum(-0.32, 1.08, s);
        } else {
          const r = smoothstep01((p - 0.62) / 0.38);
          rx = lerpNum(-0.18, 0.29, r);
          ry = lerpNum(-0.32, -0.24, r);
          rz = lerpNum(0.44, 0.42, r);
          rRotX = lerpNum(0.54, -0.12, r);
          rRotY = lerpNum(-0.58, -0.18, r);
          rRotZ = lerpNum(1.08, 0.1, r);
        }
      }
    }

    this.fpLeftArmPivot.position.set(lx, ly, lz);
    this.fpLeftArmPivot.rotation.set(lRotX, lRotY, lRotZ);
    this.fpRightArmPivot.position.set(rx, ry, rz);
    this.fpRightArmPivot.rotation.set(rRotX, rRotY, rRotZ);

    // Front Kick chunky biker boot launching straight up from bottom-center!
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
  // Camera & Dynamic 4th Zone Light
  // ============================================================================

  private updateCamera(snapshot: BrawlStateSnapshot, dtSec: number): void {
    // Decay combat screen shake trauma
    this.shakeTrauma = Math.max(0, this.shakeTrauma - dtSec * 3.6);

    if (snapshot.mode === "menu") {
      // Smooth establishing South-East scenic orbit overlooking the entire bustling Biker Bar
      const orbit = Math.sin(this.animTime * 0.22) * 1.4;
      this.camera.upVector.set(0, 1, 0);
      this.camera.position.set(5.4 + orbit, 3.65, -7.85);
      this.camera.setTarget(MENU_LOOK_TARGET);
      this.camera.fov = BASE_CAMERA_FOV;
      return;
    }

    const shakeMag = this.shakeTrauma * this.shakeTrauma;
    const shakeX = Math.sin(this.animTime * 57) * 0.045 * shakeMag;
    const shakeY = Math.cos(this.animTime * 63) * 0.04 * shakeMag;
    const shakeRoll =
      snapshot.mode === "playing" ? Math.sin(this.animTime * 49) * 0.025 * shakeMag : 0;

    // Subtle first-person walk bob on camera eye
    const moveFactor = Math.min(1, this.sim.playerSpeed / 5.4);
    const camBobY = Math.sin(this.sim.playerWalkPhase * 2) * 0.026 * moveFactor;

    this.camera.position.set(
      snapshot.x + shakeX,
      snapshot.y + PLAYER_EYE_HEIGHT + camBobY + shakeY,
      snapshot.z,
    );
    // Babylon FreeCamera rotation: x = -pitch (positive pitch looks UP -> negative X rot), y = yaw
    this.camera.rotation.set(-snapshot.pitch, snapshot.yaw, shakeRoll);

    const targetFov = snapshot.berserkActive ? BERSERK_CAMERA_FOV : BASE_CAMERA_FOV;
    this.camera.fov = lerpNum(this.camera.fov, targetFov, Math.min(1, dtSec * 8));
  }

  private updateZoneAccentLight(zone: BarZone, dtSec: number): void {
    const preset = ZONE_LIGHT_PRESETS[zone];
    const alpha = Math.min(1, dtSec * 4.5);
    this.zoneAccentLight.position.x = lerpNum(this.zoneAccentLight.position.x, preset.x, alpha);
    this.zoneAccentLight.position.y = lerpNum(this.zoneAccentLight.position.y, preset.y, alpha);
    this.zoneAccentLight.position.z = lerpNum(this.zoneAccentLight.position.z, preset.z, alpha);
    Color3.LerpToRef(
      this.zoneAccentLight.diffuse,
      preset.color,
      alpha,
      this.zoneAccentLight.diffuse,
    );
    this.zoneAccentLight.intensity = lerpNum(
      this.zoneAccentLight.intensity,
      preset.intensity,
      alpha,
    );
  }

  // ============================================================================
  // Dynamic Entity Sync (Fighters, Pickups, Projectiles, Compiled Model Upgrades)
  // ============================================================================

  private rebuildDynamicEntities(): void {
    // Clear existing fighters
    for (const [, rig] of this.fighters) {
      rig.dispose();
    }
    this.fighters.clear();
    for (const patron of this.sim.patrons) {
      const rig = new VoxelFighterRig(this.scene, patron);
      rig.update(patron, this.catalog, this.animTime, this.sim.brawlActive);
      this.fighters.set(patron.id, rig);
    }

    // Clear existing pickups & projectiles
    for (const [, visual] of this.pickups) {
      this.disposePickupVisual(visual);
    }
    this.pickups.clear();
    for (const [, visual] of this.projectiles) {
      this.disposeProjectileVisual(visual);
    }
    this.projectiles.clear();
  }

  private upgradeLoadedModels(): void {
    // 1. Upgrade static architectural props (pool tables, moose head, stage amp, decorative chairs/stools)
    for (const slot of this.staticPropSlots) {
      if (slot.instance || !this.catalog.isLoaded(slot.modelId)) {
        continue;
      }
      const inst = this.catalog.instantiate(slot.modelId, {
        namePrefix: `static-${slot.id}`,
        maxSimultaneousLights: 4,
      });
      if (inst) {
        inst.root.parent = slot.root;
        inst.freeze();
        slot.instance = inst;
        slot.fallbackRoot.setEnabled(false);
      }
    }

    // 2. Upgrade world weapon pickups
    for (const [, visual] of this.pickups) {
      if (!visual.usingCompiledModel && this.catalog.isLoaded(visual.weaponId)) {
        this.attachPickupMesh(visual);
      }
    }

    // 3. Upgrade first-person held weapon & fighter weapons on next sync
    if (
      this.fpWeaponId !== "fists" &&
      !this.fpWeaponUsingModel &&
      this.catalog.isLoaded(this.fpWeaponId)
    ) {
      this.syncFirstPersonWeapon(this.fpWeaponId);
    }
  }

  private createFallbackWeaponBox(name: string, weaponId: PickupWeaponId): Mesh {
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
    } else if (weaponId === "bar-stool" || weaponId === "wooden-chair") {
      w = 0.44;
      h = 0.78;
      d = 0.44;
    } else if (weaponId === "katana" || weaponId === "machete") {
      w = 0.05;
      h = 0.85;
      d = 0.09;
    }
    const mesh = CreateBox(name, { width: w, height: h, depth: d }, this.scene);
    mesh.material = this.fallbackWeaponMat;
    mesh.isPickable = false;
    return mesh;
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
      maxSimultaneousLights: 4,
    });
    if (inst) {
      inst.root.parent = visual.root;
      if (visual.weaponId === "pool-cue" || visual.weaponId === "kitchen-cleaver") {
        // Lay flat across pool table / kitchen counter cleanly
        inst.root.rotation.set(Math.PI * 0.5, 0, 0);
        inst.root.position.y = 0.04;
      } else if (visual.isMooseMachete) {
        // Cradled dramatically across the Moose Head antlers
        inst.root.rotation.set(0.25, 0, Math.PI * 0.5);
      }
      visual.instance = inst;
      visual.usingCompiledModel = true;
    } else {
      const fb = this.createFallbackWeaponBox(`pickup-fb-${visual.id}`, visual.weaponId);
      fb.parent = visual.root;
      fb.position.y = visual.isMooseMachete ? 0 : 0.2;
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
    const activeIds = new Set<string>();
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

    // Remove collected pickups
    for (const [id, visual] of this.pickups) {
      if (!activeIds.has(id)) {
        this.disposePickupVisual(visual);
        this.pickups.delete(id);
      }
    }

    // Update target highlight ring beneath aimed pickup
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

    // Subtle pulsing crimson-gold beacon around the Moose-Head Secret Machete
    this.mooseGlintRing.setEnabled(mooseMachetePresent);
    if (mooseMachetePresent) {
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
    const activeIds = new Set<string>();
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
      maxSimultaneousLights: 4,
    });
    let fallbackMesh: Mesh | null = null;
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
  // Signature Paint the Town Red Blood & Destruction VFX
  // ============================================================================

  private nextRand(): number {
    // Deterministic Xorshift32 PRNG for reproducible voxel bursts & E2E frames
    let x = this.rngState | 0;
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    this.rngState = x;
    return ((x >>> 0) % 10000) / 10000;
  }

  private consumeEvents(events: readonly SimEvent[]): void {
    for (const ev of events) {
      switch (ev.type) {
        case "bloodBurst":
          this.spawnBloodBurst(ev.x, ev.y, ev.z, ev.dirX, ev.dirZ, ev.count, ev.heavy, ev.sharp);
          if (ev.heavy) {
            this.shakeTrauma = Math.min(1, this.shakeTrauma + 0.34);
          }
          break;
        case "bloodSplatter":
          this.stampBloodSplatter(
            ev.x,
            ev.y,
            ev.z,
            ev.normalX,
            ev.normalY,
            ev.normalZ,
            ev.scale,
            ev.count,
            ev.dirX ?? 0,
            ev.dirZ ?? 0,
          );
          break;
        case "weaponBreak":
          this.spawnDebrisBurst(ev.x, ev.y, ev.z, ev.material === "glass" ? "glass" : "wood", 14);
          this.shakeTrauma = Math.min(1, this.shakeTrauma + 0.28);
          break;
        case "parry":
          this.spawnParrySparks(ev.x, ev.y, ev.z);
          this.shakeTrauma = Math.min(1, this.shakeTrauma + 0.32);
          break;
        case "hit":
          if (ev.byPlayer) {
            this.shakeTrauma = Math.min(
              1,
              this.shakeTrauma + (ev.ko ? 0.45 : ev.heavy ? 0.3 : 0.16),
            );
          }
          break;
        case "kick":
          this.shakeTrauma = Math.min(1, this.shakeTrauma + 0.26);
          break;
        case "playerHurt":
          this.shakeTrauma = Math.min(1, this.shakeTrauma + (ev.blocked ? 0.18 : 0.48));
          break;
        case "shockwave":
          this.triggerShockwaveVisual(ev.x, ev.y, ev.z, ev.radius);
          this.shakeTrauma = Math.min(1, this.shakeTrauma + 0.72);
          break;
        case "berserkStart":
          this.shakeTrauma = Math.min(1, this.shakeTrauma + 0.52);
          break;
        default:
          break;
      }
    }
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
    const clamped = Math.max(4, Math.min(36, count));
    for (let i = 0; i < clamped; i += 1) {
      const slotIndex = this.voxelWriteCursor;
      this.voxelWriteCursor = (this.voxelWriteCursor + 1) % MAX_BLOOD_VOXELS;
      const slot = this.voxelSlots[slotIndex];
      if (!slot) continue;
      if (!slot.active) {
        this.activeVoxelCount += 1;
      }

      const spread = sharp ? 4.4 : 3.2;
      const speedFwd = (heavy ? 4.6 : 2.8) + this.nextRand() * 3.6;
      const angleOffset = (this.nextRand() - 0.5) * 1.4;
      const cosA = Math.cos(angleOffset);
      const sinA = Math.sin(angleOffset);
      const bdx = dirX * cosA - dirZ * sinA;
      const bdz = dirX * sinA + dirZ * cosA;

      const rgb = BLOOD_PALETTE_RGB[i % BLOOD_PALETTE_RGB.length] ?? [0.8, 0.06, 0.06];
      const cubeSize = (heavy ? 0.085 : 0.065) + this.nextRand() * 0.068;

      slot.active = true;
      slot.settled = false;
      slot.x = x + (this.nextRand() - 0.5) * 0.24;
      slot.y = y + (this.nextRand() - 0.5) * 0.24;
      slot.z = z + (this.nextRand() - 0.5) * 0.24;
      slot.vx = bdx * speedFwd + (this.nextRand() - 0.5) * spread;
      slot.vy = 2.0 + this.nextRand() * (heavy ? 4.8 : 3.4);
      slot.vz = bdz * speedFwd + (this.nextRand() - 0.5) * spread;
      slot.rotX = this.nextRand() * Math.PI * 2;
      slot.rotY = this.nextRand() * Math.PI * 2;
      slot.rotZ = this.nextRand() * Math.PI * 2;
      slot.angX = (this.nextRand() - 0.5) * 12;
      slot.angY = (this.nextRand() - 0.5) * 12;
      slot.angZ = (this.nextRand() - 0.5) * 12;
      slot.scaleX = cubeSize;
      slot.scaleY = cubeSize;
      slot.scaleZ = cubeSize;
      slot.age = 0;
      slot.lifetime = 5.5 + this.nextRand() * 3.5;
      slot.r = rgb[0];
      slot.g = rgb[1];
      slot.b = rgb[2];

      this.writeColor4(this.voxelColors, slotIndex, slot.r, slot.g, slot.b, 1);
      this.writeSlotMatrix(slot, slotIndex, 1);
    }
    this.voxelProto.thinInstanceBufferUpdated("color");
    this.voxelProto.thinInstanceBufferUpdated("matrix");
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
      const slotIndex = this.voxelWriteCursor;
      this.voxelWriteCursor = (this.voxelWriteCursor + 1) % MAX_BLOOD_VOXELS;
      const slot = this.voxelSlots[slotIndex];
      if (!slot) continue;
      if (!slot.active) {
        this.activeVoxelCount += 1;
      }

      const ang = this.nextRand() * Math.PI * 2;
      const spd = 2.2 + this.nextRand() * 4.2;
      const rgb = palette[i % palette.length] ?? [0.43, 0.27, 0.15];
      const baseSize = kind === "glass" ? 0.055 : 0.075;

      slot.active = true;
      slot.settled = false;
      slot.x = x + (this.nextRand() - 0.5) * 0.2;
      slot.y = y + (this.nextRand() - 0.5) * 0.2;
      slot.z = z + (this.nextRand() - 0.5) * 0.2;
      slot.vx = Math.cos(ang) * spd;
      slot.vy = 2.4 + this.nextRand() * 3.6;
      slot.vz = Math.sin(ang) * spd;
      slot.rotX = this.nextRand() * Math.PI;
      slot.rotY = this.nextRand() * Math.PI;
      slot.rotZ = this.nextRand() * Math.PI;
      slot.angX = (this.nextRand() - 0.5) * 16;
      slot.angY = (this.nextRand() - 0.5) * 16;
      slot.angZ = (this.nextRand() - 0.5) * 16;
      slot.scaleX = baseSize * (0.7 + this.nextRand() * 1.4);
      slot.scaleY = baseSize * 0.45;
      slot.scaleZ = baseSize * (1.2 + this.nextRand() * 1.8);
      slot.age = 0;
      slot.lifetime = 5.0 + this.nextRand() * 3.0;
      slot.r = rgb[0];
      slot.g = rgb[1];
      slot.b = rgb[2];

      this.writeColor4(this.voxelColors, slotIndex, slot.r, slot.g, slot.b, 1);
      this.writeSlotMatrix(slot, slotIndex, 1);
    }
    this.voxelProto.thinInstanceBufferUpdated("color");
    this.voxelProto.thinInstanceBufferUpdated("matrix");
  }

  private spawnParrySparks(x: number, y: number, z: number): void {
    for (let i = 0; i < 12; i += 1) {
      const slotIndex = this.voxelWriteCursor;
      this.voxelWriteCursor = (this.voxelWriteCursor + 1) % MAX_BLOOD_VOXELS;
      const slot = this.voxelSlots[slotIndex];
      if (!slot) continue;
      if (!slot.active) {
        this.activeVoxelCount += 1;
      }

      const ang = (i / 12) * Math.PI * 2 + this.nextRand() * 0.3;
      const spd = 3.2 + this.nextRand() * 3.5;

      slot.active = true;
      slot.settled = false;
      slot.x = x;
      slot.y = y;
      slot.z = z;
      slot.vx = Math.cos(ang) * spd;
      slot.vy = 1.6 + this.nextRand() * 2.8;
      slot.vz = Math.sin(ang) * spd;
      slot.rotX = 0;
      slot.rotY = ang;
      slot.rotZ = 0;
      slot.angX = 14;
      slot.angY = 10;
      slot.angZ = 12;
      slot.scaleX = 0.055;
      slot.scaleY = 0.055;
      slot.scaleZ = 0.055;
      slot.age = 0;
      slot.lifetime = 0.55 + this.nextRand() * 0.25;
      slot.r = PARRY_SPARK_RGB[0];
      slot.g = PARRY_SPARK_RGB[1];
      slot.b = PARRY_SPARK_RGB[2];

      this.writeColor4(this.voxelColors, slotIndex, slot.r, slot.g, slot.b, 1);
      this.writeSlotMatrix(slot, slotIndex, 1);
    }
    this.voxelProto.thinInstanceBufferUpdated("color");
    this.voxelProto.thinInstanceBufferUpdated("matrix");
  }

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
    // Paint bold primary crimson voxel pools + clustered satellite square drops (signature pttr_ref_00.jpg floor look!)
    const totalStamps = Math.max(1, Math.min(12, count * 2 + (isFloor ? 2 : 0)));

    for (let i = 0; i < totalStamps; i += 1) {
      const slotIndex = this.decalWriteCursor;
      this.decalWriteCursor = (this.decalWriteCursor + 1) % MAX_BLOOD_DECALS;
      if (this.activeDecalCount < MAX_BLOOD_DECALS) {
        this.activeDecalCount += 1;
      }

      const isPrimary = i < count;
      if (isFloor) {
        const primaryScale = Math.max(0.45, Math.min(1.2, scale * (0.75 + this.nextRand() * 0.45)));
        const dropScale = Math.max(0.16, scale * (0.24 + this.nextRand() * 0.28));
        const sz = isPrimary ? primaryScale : dropScale;
        const sx = sz * (0.8 + this.nextRand() * 0.45);
        const spread = isPrimary ? scale * 0.48 : scale * 1.15;
        const fwdBias = !isPrimary && hasDir ? 0.4 + this.nextRand() * 1.0 : 0;
        const ox = dirX * fwdBias + (this.nextRand() - 0.5) * spread * 2;
        const oz = dirZ * fwdBias + (this.nextRand() - 0.5) * spread * 2;
        const py = y + (slotIndex % 24) * 0.00045;
        SCRATCH_POS.set(x + ox, py, z + oz);
        SCRATCH_SCALE.set(sx, 1, sz);
        // Subtle 45°-stepped voxel rotation keeps floor pools crisp & blocky
        const voxelYaw = Math.floor(this.nextRand() * 8) * (Math.PI * 0.25);
        Quaternion.RotationYawPitchRollToRef(voxelYaw, 0, 0, SCRATCH_QUAT);
      } else {
        const spread = isPrimary ? scale * 0.75 : scale * 1.55;
        const sz = (isPrimary ? scale : scale * 0.5) * (0.72 + this.nextRand() * 0.65);
        const sx = sz * (0.75 + this.nextRand() * 0.55);
        // Wall splatter aligned flush against vertical wall plane
        const oy = (this.nextRand() - 0.5) * spread * 1.4;
        const tang = (this.nextRand() - 0.5) * spread * 1.6;
        // Tangent vector perpendicular to wall normal in XZ
        const tx = -normalZ;
        const tz = normalX;
        const wallOffset = 0.006 + (slotIndex % 10) * 0.0006;
        SCRATCH_POS.set(
          x + tx * tang + normalX * wallOffset,
          Math.max(0.18, y + oy),
          z + tz * tang + normalZ * wallOffset,
        );
        SCRATCH_SCALE.set(sx, 1, sz);
        const yaw = Math.atan2(normalX, normalZ);
        // Decal proto normal is +Y; pitch +PI/2 tilts +Y to +Z, then yaw aligns +Z with wall normal
        Quaternion.RotationYawPitchRollToRef(
          yaw,
          Math.PI * 0.5,
          this.nextRand() * Math.PI * 2,
          SCRATCH_QUAT,
        );
      }

      Matrix.ComposeToRef(SCRATCH_SCALE, SCRATCH_QUAT, SCRATCH_POS, SCRATCH_MATRIX);
      SCRATCH_MATRIX.copyToArray(this.decalMatrices, slotIndex * 16);

      const rgb = BLOOD_PALETTE_RGB[(slotIndex + i) % BLOOD_PALETTE_RGB.length] ?? [
        0.8, 0.06, 0.06,
      ];
      this.writeColor4(this.decalColors, slotIndex, rgb[0], rgb[1], rgb[2], 1);
      this.decalsDirty = true;
    }
  }

  private updateVoxelParticles(dtSec: number): void {
    if (this.activeVoxelCount === 0 || dtSec <= 0) {
      return;
    }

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
        slot.age > slot.lifetime - 0.9 ? clamp01((slot.lifetime - slot.age) / 0.9) : 1.0;

      if (!slot.settled) {
        slot.vy -= VOXEL_GRAVITY * dtSec;
        slot.x += slot.vx * dtSec;
        slot.y += slot.vy * dtSec;
        slot.z += slot.vz * dtSec;
        slot.rotX += slot.angX * dtSec;
        slot.rotY += slot.angY * dtSec;
        slot.rotZ += slot.angZ * dtSec;

        const floorY = getFloorHeightAt(slot.x, slot.z, slot.y + 0.12);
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
      this.voxelProto.thinInstanceBufferUpdated("matrix");
    }
  }

  private triggerShockwaveVisual(x: number, y: number, z: number, radius: number): void {
    this.shockwaveTimer = 0.42;
    this.shockwaveMaxRadius = Math.max(2.0, radius);
    this.shockwaveMesh.position.set(x, y, z);
    this.shockwaveMesh.scaling.set(0.35, 1, 0.35);
    this.shockwaveMat.alpha = 0.9;
    this.shockwaveMesh.setEnabled(true);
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
    const progress = 1 - this.shockwaveTimer / 0.42;
    const radiusScale = 0.35 + progress * this.shockwaveMaxRadius;
    this.shockwaveMesh.scaling.set(radiusScale, 1 + progress * 1.4, radiusScale);
    this.shockwaveMat.alpha = (1 - progress) * 0.85;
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
    this.voxelProto.thinInstanceBufferUpdated("matrix");

    for (let i = 0; i < MAX_BLOOD_DECALS; i += 1) {
      this.writeHiddenMatrix(this.decalMatrices, i);
    }
    this.activeDecalCount = 0;
    this.decalWriteCursor = 0;
    this.decalsDirty = false;
    this.decalProto.thinInstanceBufferUpdated("matrix");

    this.shockwaveTimer = 0;
    this.shockwaveMesh.setEnabled(false);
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
  // Strict Disposal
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

    for (const [, visual] of this.pickups) {
      this.disposePickupVisual(visual);
    }
    this.pickups.clear();

    for (const [, visual] of this.projectiles) {
      this.disposeProjectileVisual(visual);
    }
    this.projectiles.clear();

    for (const slot of this.staticPropSlots) {
      if (slot.instance) {
        slot.instance.dispose();
        slot.instance = null;
      }
    }
    this.staticPropSlots.length = 0;

    this.voxelProto.dispose(false, false);
    this.decalProto.dispose(false, false);
    this.shockwaveMesh.dispose(false, false);
    this.targetHighlightRing.dispose(false, false);
    this.mooseGlintRing.dispose(false, false);

    for (const mesh of this.staticMeshes) {
      mesh.dispose(false, false);
    }
    this.staticMeshes.length = 0;

    for (const node of this.staticNodes) {
      node.dispose(false, false);
    }
    this.staticNodes.length = 0;

    this.fpKickLegPivot.dispose(false, false);
    this.fpWeaponMount.dispose(false, false);
    this.fpRightArmPivot.dispose(false, false);
    this.fpLeftArmPivot.dispose(false, false);
    this.fpRoot.dispose(false, false);

    for (const tex of this.textures) {
      tex.dispose();
    }
    this.textures.length = 0;

    for (const mat of this.materials) {
      mat.dispose(false, false);
    }
    this.materials.length = 0;

    this.catalog.dispose();
    this.hemiLight.dispose();
    this.keyLight.dispose();
    this.barWarmLight.dispose();
    this.zoneAccentLight.dispose();
    this.camera.dispose();
  }
}
