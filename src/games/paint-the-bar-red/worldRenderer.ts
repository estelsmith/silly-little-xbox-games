import { FreeCamera } from "@babylonjs/core/Cameras/freeCamera";
import { DirectionalLight } from "@babylonjs/core/Lights/directionalLight";
import { HemisphericLight } from "@babylonjs/core/Lights/hemisphericLight";
import { PointLight } from "@babylonjs/core/Lights/pointLight";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { Color3, Color4 } from "@babylonjs/core/Maths/math.color";
import { Matrix, Quaternion, Vector3 } from "@babylonjs/core/Maths/math.vector";
import { CreateBox } from "@babylonjs/core/Meshes/Builders/boxBuilder";
import { CreateTorus } from "@babylonjs/core/Meshes/Builders/torusBuilder";
import type { Mesh } from "@babylonjs/core/Meshes/mesh";
import "@babylonjs/core/Meshes/thinInstanceMesh";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import type { Scene } from "@babylonjs/core/scene";
import type { ModelContainerLoader, ModelInstance } from "../../shared/modelAssets.ts";
import { getFloorHeightAt, type BarZone } from "./barLayout.ts";
import {
  MOOSE_HEAD_POS,
  PLAYER_EYE_HEIGHT,
  type LevelId,
  type PickupWeaponId,
  type WeaponId,
} from "./config.ts";
import { buildLevelEnvironment, type LevelEnvironmentInstance } from "./levelEnvironments.ts";
import type { LevelDefinition } from "./levels.ts";
import { BarModelCatalog } from "./modelCatalog.ts";
import type {
  BrawlSimulation,
  BrawlStateSnapshot,
  SimEvent,
  ThrownProjectileEntity,
  WorldPickupEntity,
} from "./simulation.ts";
import { VoxelFighterRig, VoxelFighterSharedAssets } from "./voxelFighter.ts";

export interface BarWorldRendererOptions {
  readonly modelLoader?: ModelContainerLoader;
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
const SCRATCH_MENU_TARGET = new Vector3();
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
  "pimp-cane": {
    posX: 0.055,
    posY: -0.448,
    posZ: -0.09,
    rotX: 0.24,
    rotY: 0.12,
    rotZ: 0.12,
    scale: 0.86,
  },
  nunchucks: {
    posX: 0.0,
    posY: 0.04,
    posZ: 0.05,
    rotX: 0.28,
    rotY: 0.42,
    rotZ: 0.14,
    scale: 1.12,
  },
  "police-baton": {
    posX: 0.0,
    posY: -0.1,
    posZ: 0.04,
    rotX: 0.36,
    rotY: 0.18,
    rotZ: 0.14,
    scale: 0.98,
  },
  "cafeteria-tray": {
    posX: -0.06,
    posY: 0.04,
    posZ: 0.14,
    rotX: 1.24,
    rotY: 0.22,
    rotZ: 0.26,
    scale: 1.05,
  },
  dumbbell: {
    posX: 0.0,
    posY: -0.04,
    posZ: 0.06,
    rotX: 0.18,
    rotY: Math.PI * 0.5 + 0.16,
    rotZ: 0.14,
    scale: 1.05,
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

export class BarWorldRenderer {
  private readonly scene: Scene;
  private readonly sim: BrawlSimulation;
  private readonly catalog: BarModelCatalog;
  private readonly camera: FreeCamera;

  // Strictly 4 active scene lights across all 3 scenarios
  private readonly hemiLight: HemisphericLight;
  private readonly keyLight: DirectionalLight;
  private readonly barWarmLight: PointLight;
  private readonly zoneAccentLight: PointLight;
  private readonly zoneLightColors: Record<BarZone, Color3>;

  // Persistent resource tracking (level architecture lives in `levelEnv` for zero-leak swaps)
  private readonly materials: StandardMaterial[] = [];
  private readonly fpMeshes: Mesh[] = [];
  private levelEnv: LevelEnvironmentInstance | null = null;
  private activeLevelId: LevelId;

  // Dynamic entity visual registries
  private readonly fighterSharedAssets: VoxelFighterSharedAssets;
  private readonly fighters = new Map<string, VoxelFighterRig>();
  private readonly pickups = new Map<string, PickupVisual>();
  private readonly projectiles = new Map<string, ProjectileVisual>();
  private readonly activePickupIds = new Set<string>();
  private readonly activeProjectileIds = new Set<string>();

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
  private voxelsMatrixDirty = false;
  private voxelsColorDirty = false;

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
    this.activeLevelId = sim.levelId;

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

    // ---- Strict 4-Light Rig (dynamically tuned per level) ----
    this.hemiLight = new HemisphericLight("bar-hemi", new Vector3(0, 1, 0), scene);
    this.keyLight = new DirectionalLight(
      "bar-key",
      new Vector3(-0.22, -1.0, 0.25).normalize(),
      scene,
    );
    this.barWarmLight = new PointLight("bar-warm-light", new Vector3(0, 3, 0), scene);
    this.zoneAccentLight = new PointLight("bar-zone-accent", new Vector3(0, 3, 0), scene);
    this.zoneLightColors = {
      "main-hall": Color3.White(),
      stage: Color3.White(),
      mezzanine: Color3.White(),
      backroom: Color3.White(),
    };
    this.applyLevelLighting(sim.level, true);

    // Shared fallback material for pickups/projectiles before .glb models finish loading
    this.fallbackWeaponMat = this.makeMat("bar-wp-fallback", "#9BA2AB");
    this.fallbackWeaponMat.freeze();

    // Shared frozen materials & wound prototypes for all 22–24 voxel fighters
    this.fighterSharedAssets = new VoxelFighterSharedAssets(scene);

    // ---- Model Catalog (lazily loads active level's .glb models, freeing unused level exclusives) ----
    this.catalog = new BarModelCatalog(scene, {
      ...(options.modelLoader ? { loader: options.modelLoader } : {}),
      initialLevelId: this.activeLevelId,
      onAllLoaded: () => {
        if (!this.disposed) {
          this.upgradeLoadedModels();
        }
      },
    });

    // ---- Build Active Level 3D Architecture (zero-leak isolated container) ----
    this.levelEnv = buildLevelEnvironment(sim.level, scene, this.catalog);

    // ---- Build First-Person Chunky Voxel Viewmodel ----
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
    this.mooseGlintRing.setEnabled(this.activeLevelId === "biker-bar");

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
    this.voxelProto.setEnabled(false);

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
    this.decalProto.setEnabled(false);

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

    // Spawn initial voxel fighters & world pickups immediately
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
      activeLevelId: this.activeLevelId,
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

    // Detect scenario switches and swap static 3D architecture with zero resource leaks
    if (this.sim.levelId !== this.activeLevelId) {
      this.rebuildLevelEnvironment();
    }

    // Flush transient blood voxels, decals, and rebuild entities on run reset / level switch
    if (snapshot.worldRevision !== this.lastWorldRevision) {
      this.lastWorldRevision = snapshot.worldRevision;
      this.flushBloodAndVfx();
      this.rebuildDynamicEntities();
    }

    // Step level-specific animations (e.g., Disco LED dance floor & spinning mirror ball)
    this.levelEnv?.update(this.animTime, dt);

    // Consume simulation events into crimson voxel bursts, splatters, shockwave & screen shake
    this.consumeEvents(events);

    // Update camera (menu scenic overview vs first-person brawler eye)
    this.updateCamera(snapshot, dt);

    // Smoothly tune dynamic 4th accent light to the player's current zone
    this.updateZoneAccentLight(snapshot.zone, dt);

    // Update all articulated voxel fighters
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

    // Flush thin-instance buffers at most once per frame & disable pools when empty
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
  }

  // ============================================================================
  // Per-Level Lighting & Zero-Leak Level Environment Swapping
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
  }

  private rebuildLevelEnvironment(): void {
    if (this.levelEnv) {
      this.levelEnv.dispose();
      this.levelEnv = null;
    }

    // Dispose dynamic instances before catalog releases inactive level-exclusive containers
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

    this.activeLevelId = this.sim.levelId;
    this.catalog.setActiveLevel(this.activeLevelId);
    this.applyLevelLighting(this.sim.level, true);
    this.levelEnv = buildLevelEnvironment(this.sim.level, this.scene, this.catalog);
    if (this.catalog.isReady()) {
      this.levelEnv.upgradeCompiledModels(this.catalog);
    }
    this.mooseGlintRing.setEnabled(this.activeLevelId === "biker-bar");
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
  // First-Person Chunky Voxel Viewmodel (pttr_ref_08.jpg)
  // ============================================================================

  private buildFirstPersonViewmodel(): void {
    const cuffMat = this.makeMat("fp-cuff-mat", "#E8E0D2", 4);
    const bootMat = this.makeMat("fp-boot-mat", "#1A1717", 4);
    const bootToeMat = this.makeMat("fp-boot-toe-mat", "#36393F", 4);
    const jeansMat = this.makeMat("fp-jeans-mat", "#223045", 4);

    const buildFistArm = (side: "l" | "r", pivot: TransformNode): void => {
      const sign = side === "l" ? -1 : 1;
      const sleeve = CreateBox(
        `fp-sleeve-${side}`,
        { width: 0.135, height: 0.135, depth: 0.34 },
        this.scene,
      );
      sleeve.parent = pivot;
      sleeve.position.set(0, -0.02, -0.14);
      sleeve.material = this.fpSleeveMat;
      sleeve.isPickable = false;
      this.fpMeshes.push(sleeve);

      const cuff = CreateBox(
        `fp-cuff-${side}`,
        { width: 0.142, height: 0.142, depth: 0.055 },
        this.scene,
      );
      cuff.parent = pivot;
      cuff.position.set(0, -0.015, 0.04);
      cuff.material = cuffMat;
      cuff.isPickable = false;
      this.fpMeshes.push(cuff);

      const forearm = CreateBox(
        `fp-forearm-${side}`,
        { width: 0.118, height: 0.118, depth: 0.22 },
        this.scene,
      );
      forearm.parent = pivot;
      forearm.position.set(0, 0.0, 0.16);
      forearm.material = this.fpSkinMat;
      forearm.isPickable = false;
      this.fpMeshes.push(forearm);

      const palm = CreateBox(
        `fp-palm-${side}`,
        { width: 0.135, height: 0.13, depth: 0.135 },
        this.scene,
      );
      palm.parent = pivot;
      palm.position.set(0, 0.015, 0.32);
      palm.material = this.fpSkinMat;
      palm.isPickable = false;
      this.fpMeshes.push(palm);

      const knuckles = CreateBox(
        `fp-knuckles-${side}`,
        { width: 0.125, height: 0.085, depth: 0.065 },
        this.scene,
      );
      knuckles.parent = pivot;
      knuckles.position.set(-sign * 0.015, 0.03, 0.39);
      knuckles.material = this.fpSkinMat;
      knuckles.isPickable = false;
      this.fpMeshes.push(knuckles);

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
      this.fpMeshes.push(thumb);
    };

    buildFistArm("l", this.fpLeftArmPivot);
    buildFistArm("r", this.fpRightArmPivot);

    const shin = CreateBox("fp-kick-shin", { width: 0.18, height: 0.18, depth: 0.56 }, this.scene);
    shin.parent = this.fpKickLegPivot;
    shin.position.set(0, 0, -0.1);
    shin.material = jeansMat;
    shin.isPickable = false;
    this.fpMeshes.push(shin);

    const boot = CreateBox("fp-kick-boot", { width: 0.21, height: 0.28, depth: 0.2 }, this.scene);
    boot.parent = this.fpKickLegPivot;
    boot.position.set(0, 0.06, 0.24);
    boot.material = bootMat;
    boot.isPickable = false;
    this.fpMeshes.push(boot);

    const sole = CreateBox("fp-kick-sole", { width: 0.22, height: 0.3, depth: 0.05 }, this.scene);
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
      this.catalog.ensureModelLoaded(weaponId);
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

    const activeWeapon: WeaponId = snapshot.berserkActive ? "fists" : snapshot.equippedWeapon;
    this.syncFirstPersonWeapon(activeWeapon);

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

    const moveFactor = Math.min(1, this.sim.playerSpeed / 5.4);
    const walkBobX = Math.cos(this.sim.playerWalkPhase) * 0.024 * moveFactor;
    const walkBobY = Math.abs(Math.sin(this.sim.playerWalkPhase)) * 0.03 * moveFactor;
    const breathY = Math.sin(this.animTime * 2.4) * 0.007;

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

    if (activeWeapon !== "fists") {
      rx = 0.29 + walkBobX;
      ry = -0.24 - walkBobY + breathY;
      rz = 0.42;
      rRotX = -0.12;
      rRotY = -0.18;
      rRotZ = 0.1;
      ly -= 0.04;
    }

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
    this.shakeTrauma = Math.max(0, this.shakeTrauma - dtSec * 3.6);

    if (snapshot.mode === "menu") {
      // Per-level establishing scenic orbit overlooking the active scenario
      const mc = this.sim.level.menuCamera;
      const orbit = Math.sin(this.animTime * 0.22) * mc.orbitAmplitudeX;
      this.camera.upVector.set(0, 1, 0);
      this.camera.position.set(mc.posX + orbit, mc.posY, mc.posZ);
      SCRATCH_MENU_TARGET.set(mc.lookX, mc.lookY, mc.lookZ);
      this.camera.setTarget(SCRATCH_MENU_TARGET);
      this.camera.fov = BASE_CAMERA_FOV;
      return;
    }

    const shakeMag = this.shakeTrauma * this.shakeTrauma;
    const shakeX = Math.sin(this.animTime * 57) * 0.045 * shakeMag;
    const shakeY = Math.cos(this.animTime * 63) * 0.04 * shakeMag;
    const shakeRoll =
      snapshot.mode === "playing" ? Math.sin(this.animTime * 49) * 0.025 * shakeMag : 0;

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

  // ============================================================================
  // Dynamic Entity Sync (Fighters, Pickups, Projectiles, Compiled Model Upgrades)
  // ============================================================================

  private rebuildDynamicEntities(): void {
    // Pool/reset existing VoxelFighterRigs in place on same-level restarts to avoid
    // synchronous GPU geometry, material & DynamicTexture rebuild hitches.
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
      for (const patron of this.sim.patrons) {
        const rig = new VoxelFighterRig(this.scene, patron, this.fighterSharedAssets);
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
  }

  private upgradeLoadedModels(): void {
    // 1. Upgrade active level static architectural props
    this.levelEnv?.upgradeCompiledModels(this.catalog);

    // 2. Upgrade world weapon pickups
    for (const [, visual] of this.pickups) {
      if (!visual.usingCompiledModel && this.catalog.isLoaded(visual.weaponId)) {
        this.attachPickupMesh(visual);
      }
    }

    // 3. Upgrade fighter held weapons
    for (const patron of this.sim.patrons) {
      const rig = this.fighters.get(patron.id);
      if (rig) {
        rig.syncWeaponModel(patron.weaponId, this.catalog);
      }
    }

    // 4. Upgrade first-person held weapon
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
      if (visual.isMooseMachete) {
        // Cradled dramatically across the Moose Head antlers
        inst.root.rotation.set(0.25, 0, Math.PI * 0.5);
      } else if (visual.id === "wp-disco-machete") {
        // Wall-mounted trophy machete on the Disco VIP Office plaque
        inst.root.rotation.set(0.1, 0, Math.PI * 0.5);
      } else if (
        visual.weaponId === "pool-cue" ||
        visual.weaponId === "kitchen-cleaver" ||
        visual.weaponId === "pimp-cane" ||
        visual.weaponId === "police-baton" ||
        visual.weaponId === "nunchucks" ||
        visual.weaponId === "machete" ||
        visual.weaponId === "katana"
      ) {
        // Lay flat neatly across tables, counters, catwalks & floors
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
        visual.weaponId === "dumbbell"
          ? 0.06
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

    // Subtle pulsing crimson-gold beacon around the Moose-Head Secret Machete (Biker Bar only)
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
    this.voxelsColorDirty = true;
    this.voxelsMatrixDirty = true;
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
    this.voxelsColorDirty = true;
    this.voxelsMatrixDirty = true;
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
        const voxelYaw = Math.floor(this.nextRand() * 8) * (Math.PI * 0.25);
        Quaternion.RotationYawPitchRollToRef(voxelYaw, 0, 0, SCRATCH_QUAT);
      } else {
        const spread = isPrimary ? scale * 0.75 : scale * 1.55;
        const sz = (isPrimary ? scale : scale * 0.5) * (0.72 + this.nextRand() * 0.65);
        const sx = sz * (0.75 + this.nextRand() * 0.55);
        const oy = (this.nextRand() - 0.5) * spread * 1.4;
        const tang = (this.nextRand() - 0.5) * spread * 1.6;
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
    this.fighterSharedAssets.dispose();

    for (const [, visual] of this.pickups) {
      this.disposePickupVisual(visual);
    }
    this.pickups.clear();

    for (const [, visual] of this.projectiles) {
      this.disposeProjectileVisual(visual);
    }
    this.projectiles.clear();

    if (this.levelEnv) {
      this.levelEnv.dispose();
      this.levelEnv = null;
    }

    this.voxelProto.dispose(false, false);
    this.decalProto.dispose(false, false);
    this.shockwaveMesh.dispose(false, false);
    this.targetHighlightRing.dispose(false, false);
    this.mooseGlintRing.dispose(false, false);

    for (const mesh of this.fpMeshes) {
      mesh.dispose(false, false);
    }
    this.fpMeshes.length = 0;

    this.fpKickLegPivot.dispose(false, false);
    this.fpWeaponMount.dispose(false, false);
    this.fpRightArmPivot.dispose(false, false);
    this.fpLeftArmPivot.dispose(false, false);
    this.fpRoot.dispose(false, false);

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
