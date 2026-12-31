import type { Camera } from "@babylonjs/core/Cameras/camera";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { CreateBox } from "@babylonjs/core/Meshes/Builders/boxBuilder";
import { CreateCylinder } from "@babylonjs/core/Meshes/Builders/cylinderBuilder";
import { CreateSphere } from "@babylonjs/core/Meshes/Builders/sphereBuilder";
import { CreateTorus } from "@babylonjs/core/Meshes/Builders/torusBuilder";
import type { Mesh } from "@babylonjs/core/Meshes/mesh";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import type { Scene } from "@babylonjs/core/scene";
import type { ModelInstance } from "../../shared/modelAssets.ts";
import { CUSTOMER_ROSTER, getBaseStrainDef } from "./constants.ts";
import type { ScheduleOneModelCatalog, ScheduleOneModelId } from "./modelCatalog.ts";
import { GROW_POT_PLACEMENTS, MIXING_STATIONS, PACKAGING_STATIONS } from "./townLayout.ts";
import type {
  CustomerAppearance,
  EffectId,
  GrowPotState,
  InventoryItem,
  PoliceOfficerState,
  ScheduleOneSnapshot,
  SimEvent,
} from "./types.ts";

export interface ScheduleOneEntitiesStats {
  readonly potCount: number;
  readonly visibleCustomerCount: number;
  readonly mutatedCustomerCount: number;
  readonly policeOfficerCount: number;
  readonly activeParticles: number;
  readonly activeViewmodelKind: string;
}

interface GrowPotRig {
  readonly id: string;
  readonly root: TransformNode;
  readonly rackAnchor: TransformNode;
  readonly plantAnchor: TransformNode;
  readonly soilMesh: Mesh;
  readonly soilMat: StandardMaterial;
  readonly budPipsRoot: TransformNode;
  readonly budPipMat: StandardMaterial;
  readonly highlightRing: Mesh;
  rackInstance: ModelInstance | null;
  rackFallbacks: Mesh[];
  plantInstance: ModelInstance | null;
  plantFallbacks: Mesh[];
  usingCompiledRack: boolean;
  usingCompiledPlant: boolean;
  lastWaterLevel: number;
  lastBaseStrainId: string | null;
  lastStage: GrowPotState["stage"] | null;
  lastPlantScale: number;
}

interface StationRig {
  readonly id: string;
  readonly kind: "mixing-station" | "packaging-station";
  readonly root: TransformNode;
  readonly highlightRing: Mesh;
  instance: ModelInstance | null;
  fallbacks: Mesh[];
  usingCompiled: boolean;
}

interface CustomerRig {
  readonly id: string;
  readonly seed: number;
  readonly root: TransformNode;
  readonly bodyRoot: TransformNode;
  readonly torsoMesh: Mesh;
  readonly leftArmPivot: TransformNode;
  readonly rightArmPivot: TransformNode;
  readonly leftLegPivot: TransformNode;
  readonly rightLegPivot: TransformNode;
  readonly headRoot: TransformNode;
  readonly normalEyesRoot: TransformNode;
  readonly cyclopsEyeRoot: TransformNode;
  readonly hairRoot: TransformNode;
  readonly baldGleamMesh: Mesh;
  readonly flameRoot: TransformNode;
  readonly flameCones: readonly Mesh[];
  readonly sootCloudMesh: Mesh;
  readonly eyeBeamsRoot: TransformNode;
  readonly dealIndicator: Mesh;
  readonly dealIndicatorMat: StandardMaterial;
  readonly skinMat: StandardMaterial;
  readonly shirtMat: StandardMaterial;
  readonly hairMat: StandardMaterial;
  readonly baseSkinColor: Color3;
  readonly baseHairColor: Color3;
  readonly heightScale: number;
  readonly hasHair: boolean;
  emberCooldown: number;
  lastEffectMask: number;
  lastHasDeal: boolean | null;
}

interface SharedPoliceMaterials {
  readonly uniformMat: StandardMaterial;
  readonly vestMat: StandardMaterial;
  readonly badgeMat: StandardMaterial;
  readonly skinMat: StandardMaterial;
  readonly shoeMat: StandardMaterial;
}

interface PoliceOfficerRig {
  readonly id: string;
  readonly root: TransformNode;
  readonly leftArmPivot: TransformNode;
  readonly rightArmPivot: TransformNode;
  readonly leftLegPivot: TransformNode;
  readonly rightLegPivot: TransformNode;
  readonly flashlightCone: Mesh;
  readonly flashlightMat: StandardMaterial;
  readonly alertPip: Mesh;
  readonly alertPipMat: StandardMaterial;
  lastFlashlightAlerted: boolean | null;
  lastAlertPursuit: boolean | null;
}

interface CruiserRig {
  readonly root: TransformNode;
  readonly modelAnchor: TransformNode;
  readonly redLightPod: Mesh;
  readonly blueLightPod: Mesh;
  readonly redPodMat: StandardMaterial;
  readonly bluePodMat: StandardMaterial;
  readonly headlightCones: TransformNode;
  instance: ModelInstance | null;
  fallbacks: Mesh[];
  usingCompiled: boolean;
  lastLightState: -1 | 0 | 1 | 2;
}

type ParticleColorKey = "water" | "soil" | "leaf" | "bud" | "cash" | "ember" | "spark";

interface ParticleSlot {
  active: boolean;
  readonly mesh: Mesh;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  age: number;
  lifetime: number;
  gravity: number;
  scale: number;
}

type ViewmodelKind =
  | "empty"
  | "watering-can"
  | "trim-shears"
  | "soil"
  | "seed"
  | "ingredient"
  | "baggie"
  | "jar"
  | "skateboard-held"
  | "phone";

const MAX_PARTICLES = 36;

// 10-bit effect bitmask constants for zero-alloc per-customer dirty tracking
const FX_SPICY = 1 << 0;
const FX_EXPLOSIVE = 1 << 1;
const FX_GLOWING = 1 << 2;
const FX_ANTI_GRAV = 1 << 3;
const FX_BALDING = 1 << 4;
const FX_CYCLOPEAN = 1 << 5;
const FX_CALORIE_DENSE = 1 << 6;
const FX_BRIGHT_EYED = 1 << 7;
const FX_ENERGIZING = 1 << 8;
const FX_GINGER = 1 << 9;

// Pre-allocated constant colors (zero per-frame allocations)
const COLOR_BLACK = new Color3(0, 0, 0);
const COLOR_SOIL_DRY = Color3.FromHexString("#6b4423");
const COLOR_SOIL_WET = Color3.FromHexString("#2b190d");
const COLOR_NEON_GREEN = Color3.FromHexString("#39ff14");
const COLOR_GINGER_HAIR = Color3.FromHexString("#f97316");
const COLOR_DEAL_GREEN = Color3.FromHexString("#22c55e");
const COLOR_TARGET_GOLD = Color3.FromHexString("#facc15");
const COLOR_FLASHLIGHT_NORMAL = Color3.FromHexString("#fef9c3");
const COLOR_FLASHLIGHT_ALERT = Color3.FromHexString("#fca5a5");
const COLOR_ALERT_AMBER = Color3.FromHexString("#f59e0b");
const COLOR_ALERT_RED = Color3.FromHexString("#ef4444");
const COLOR_SIREN_BLUE = Color3.FromHexString("#3b82f6");
const COLOR_SIREN_DIM = Color3.FromHexString("#1e293b");
const COLOR_SKIN_SPEC_NORMAL = new Color3(0.1, 0.1, 0.1);
const COLOR_SKIN_SPEC_BALD = new Color3(0.85, 0.85, 0.9);
const COLOR_ZERO_SPEC = new Color3(0.08, 0.08, 0.08);
const SCRATCH_COLOR = new Color3();

function setColorFromHex(hex: string, target: Color3): void {
  const raw = hex.startsWith("#") ? hex.slice(1) : hex;
  if (raw.length !== 6) {
    return;
  }
  const value = Number.parseInt(raw, 16);
  if (Number.isNaN(value)) {
    return;
  }
  target.set(((value >> 16) & 0xff) / 255, ((value >> 8) & 0xff) / 255, (value & 0xff) / 255);
}

function computeEffectMask(effects: readonly EffectId[]): number {
  let mask = 0;
  for (let i = 0; i < effects.length; i += 1) {
    const fx = effects[i];
    if (fx === "spicy") mask |= FX_SPICY;
    else if (fx === "explosive") mask |= FX_EXPLOSIVE;
    else if (fx === "glowing") mask |= FX_GLOWING;
    else if (fx === "anti-gravity") mask |= FX_ANTI_GRAV;
    else if (fx === "balding") mask |= FX_BALDING;
    else if (fx === "cyclopean") mask |= FX_CYCLOPEAN;
    else if (fx === "calorie-dense") mask |= FX_CALORIE_DENSE;
    else if (fx === "bright-eyed") mask |= FX_BRIGHT_EYED;
    else if (fx === "energizing") mask |= FX_ENERGIZING;
    else if (fx === "gingeritis") mask |= FX_GINGER;
  }
  return mask;
}

function getPlantStageScale(pot: GrowPotState): number {
  if (pot.stage === "empty" || pot.stage === "soiled") {
    return 0;
  }
  const p = Math.max(0, Math.min(1, pot.growthProgress));
  if (pot.stage === "seedling") {
    return 0.18 + p * 0.16;
  }
  if (pot.stage === "sprout") {
    return 0.36 + p * 0.22;
  }
  if (pot.stage === "vegetative") {
    return 0.62 + p * 0.24;
  }
  return 1.0;
}

export interface ScheduleOneEntities3DOptions {
  readonly deferBuild?: boolean;
}

export class ScheduleOneEntities3D {
  private readonly scene: Scene;
  private readonly catalog: ScheduleOneModelCatalog;
  private readonly entitiesRoot: TransformNode;
  private readonly materials: StandardMaterial[] = [];
  private readonly fallbackMaterials = new Map<ScheduleOneModelId, StandardMaterial[]>();
  private readonly meshes: Mesh[] = [];

  private readonly potRigs: GrowPotRig[] = [];
  private readonly stationRigs: StationRig[] = [];
  private readonly customerRigs = new Map<string, CustomerRig>();
  private readonly officerRigs = new Map<string, PoliceOfficerRig>();
  private cruiserRig: CruiserRig | null = null;
  private readonly particles: ParticleSlot[] = [];
  private readonly particleMats: Record<ParticleColorKey, StandardMaterial>;
  private particleCursor = 0;

  // Shared materials for character eyes/features/VFX
  private readonly eyeWhiteMat: StandardMaterial;
  private readonly eyePupilMat: StandardMaterial;
  private readonly darkFeatureMat: StandardMaterial;
  private readonly flameOuterMat: StandardMaterial;
  private readonly flameInnerMat: StandardMaterial;
  private readonly sootMat: StandardMaterial;
  private readonly eyeBeamMat: StandardMaterial;
  private readonly highlightRingMat: StandardMaterial;
  private readonly baldGleamMat: StandardMaterial;

  // First-person Viewmodel Rig (parented to camera)
  private readonly viewmodelRoot: TransformNode;
  private readonly handItemRoot: TransformNode;
  private readonly skateDeckRoot: TransformNode;
  private readonly vmNodes = new Map<ViewmodelKind, TransformNode>();
  private readonly vmTintMat: StandardMaterial;
  private readonly vmBudMat: StandardMaterial;
  private vmWaterCanInstance: ModelInstance | null = null;
  private vmWaterCanFallbacks: Mesh[] = [];
  private vmShearsInstance: ModelInstance | null = null;
  private vmShearsFallbacks: Mesh[] = [];
  private vmSkateHeldInstance: ModelInstance | null = null;
  private vmSkateHeldFallbacks: Mesh[] = [];
  private vmSkateRideInstance: ModelInstance | null = null;
  private vmSkateRideFallbacks: Mesh[] = [];
  private activeViewmodelKind: ViewmodelKind = "empty";
  private lastVmColorHex = "";
  private lastWorldRevision = -1;

  private animTime = 0;
  private lastVisibleCustomers = 0;
  private lastMutatedCustomers = 0;
  private built = false;
  private disposed = false;

  constructor(
    scene: Scene,
    camera: Camera,
    catalog: ScheduleOneModelCatalog,
    options: ScheduleOneEntities3DOptions = {},
  ) {
    this.scene = scene;
    this.catalog = catalog;
    this.entitiesRoot = new TransformNode("schedule-one-entities", scene);

    // Shared materials
    this.eyeWhiteMat = this.makeMat("npc-eye-white", "#ffffff", 3, new Color3(0.2, 0.2, 0.2));
    this.eyeWhiteMat.emissiveColor = new Color3(0.22, 0.22, 0.22);
    this.eyePupilMat = this.makeMat("npc-pupil", "#0f172a", 2);
    this.darkFeatureMat = this.makeMat("npc-dark-feat", "#1e1b18", 2);
    this.flameOuterMat = this.makeEmissiveMat("vfx-flame-outer", "#f97316", true);
    this.flameInnerMat = this.makeEmissiveMat("vfx-flame-inner", "#facc15", true);
    this.sootMat = this.makeMat("vfx-soot", "#1f2937", 2);
    this.sootMat.alpha = 0.78;
    this.eyeBeamMat = this.makeEmissiveMat("vfx-eyebeam", "#38bdf8");
    this.eyeBeamMat.alpha = 0.26;
    this.eyeBeamMat.backFaceCulling = false;
    this.eyeBeamMat.freeze();
    this.highlightRingMat = this.makeEmissiveMat("target-ring", "#38bdf8", true);
    this.baldGleamMat = this.makeEmissiveMat("bald-gleam", "#ffffff", true);

    this.particleMats = {
      water: this.makeEmissiveMat("particle-water", "#38bdf8", true),
      soil: this.makeEmissiveMat("particle-soil", "#6b4423", true),
      leaf: this.makeEmissiveMat("particle-leaf", "#4ade80", true),
      bud: this.makeEmissiveMat("particle-bud", "#a855f7", true),
      cash: this.makeEmissiveMat("particle-cash", "#22c55e", true),
      ember: this.makeEmissiveMat("particle-ember", "#f97316", true),
      spark: this.makeEmissiveMat("particle-spark", "#facc15", true),
    };

    this.vmTintMat = this.makeMat("vm-tint", "#4ade80", 4);
    this.vmBudMat = this.makeMat("vm-bud", "#4ade80", 4);

    // Build camera-parented first-person viewmodel root hierarchy
    this.viewmodelRoot = new TransformNode("fp-viewmodel-root", scene);
    this.viewmodelRoot.parent = camera;
    this.handItemRoot = new TransformNode("fp-hand-item-root", scene);
    this.handItemRoot.parent = this.viewmodelRoot;
    this.skateDeckRoot = new TransformNode("fp-skate-deck-root", scene);
    this.skateDeckRoot.parent = this.viewmodelRoot;

    if (!options.deferBuild) {
      this.build();
    }
  }

  public build(): void {
    if (this.disposed || this.built) {
      return;
    }
    this.built = true;

    // Build all persistent world entity rigs
    this.buildGrowPots();
    this.buildStations();
    this.buildCustomers();
    this.buildPoliceOfficers();
    this.cruiserRig = this.buildPoliceCruiser();
    this.buildParticlePool();
    this.buildViewmodelRig();

    // Swap in any already-loaded compiled .glb models
    this.refreshCompiledModels();
  }

  private makeMat(
    name: string,
    hex: string,
    maxLights = 3,
    specular = COLOR_ZERO_SPEC,
  ): StandardMaterial {
    const mat = new StandardMaterial(`emat-${name}`, this.scene);
    mat.diffuseColor = Color3.FromHexString(hex);
    mat.specularColor = specular.clone();
    mat.maxSimultaneousLights = maxLights;
    this.materials.push(mat);
    return mat;
  }

  private makeEmissiveMat(name: string, hex: string, freeze = false): StandardMaterial {
    const mat = new StandardMaterial(`eemat-${name}`, this.scene);
    mat.diffuseColor = COLOR_BLACK.clone();
    mat.specularColor = COLOR_BLACK.clone();
    mat.emissiveColor = Color3.FromHexString(hex);
    mat.disableLighting = true;
    if (freeze) {
      mat.freeze();
    }
    this.materials.push(mat);
    return mat;
  }

  private registerFallbackMaterial(modelId: ScheduleOneModelId, mat: StandardMaterial): void {
    let list = this.fallbackMaterials.get(modelId);
    if (!list) {
      list = [];
      this.fallbackMaterials.set(modelId, list);
    }
    list.push(mat);
  }

  private makeFallbackMat(
    modelId: ScheduleOneModelId,
    name: string,
    hex: string,
    maxLights = 4,
    specular = COLOR_ZERO_SPEC,
  ): StandardMaterial {
    const mat = new StandardMaterial(`emat-${name}`, this.scene);
    mat.diffuseColor = Color3.FromHexString(hex);
    mat.specularColor = specular.clone();
    mat.maxSimultaneousLights = maxLights;
    this.registerFallbackMaterial(modelId, mat);
    return mat;
  }

  private makeFallbackEmissiveMat(
    modelId: ScheduleOneModelId,
    name: string,
    hex: string,
  ): StandardMaterial {
    const mat = new StandardMaterial(`eemat-${name}`, this.scene);
    mat.diffuseColor = COLOR_BLACK.clone();
    mat.specularColor = COLOR_BLACK.clone();
    mat.emissiveColor = Color3.FromHexString(hex);
    mat.disableLighting = true;
    mat.freeze();
    this.registerFallbackMaterial(modelId, mat);
    return mat;
  }

  private disposeFallbackMaterials(modelId: ScheduleOneModelId): void {
    const mats = this.fallbackMaterials.get(modelId);
    if (!mats) {
      return;
    }
    for (const mat of mats) {
      mat.dispose();
    }
    this.fallbackMaterials.delete(modelId);
  }

  private trackMesh(mesh: Mesh, parent: TransformNode): Mesh {
    mesh.parent = parent;
    mesh.isPickable = false;
    this.meshes.push(mesh);
    return mesh;
  }

  private buildGrowPots(): void {
    const rackSteelMat = this.makeFallbackMat("grow-pot-rack", "fb-rack-steel", "#2b2f36", 4);
    const potBlackMat = this.makeFallbackMat("grow-pot-rack", "fb-pot-black", "#1c1e22", 4);
    const ledPurpleMat = this.makeFallbackEmissiveMat("grow-pot-rack", "fb-led-purple", "#d946ef");
    const leafMat = this.makeFallbackMat("plant-mature", "fb-plant-leaf", "#2d8a4e", 4);
    const stemMat = this.makeFallbackMat("plant-mature", "fb-plant-stem", "#4a3728", 4);

    for (const p of GROW_POT_PLACEMENTS) {
      const root = new TransformNode(`grow-pot-${p.id}`, this.scene);
      root.parent = this.entitiesRoot;
      root.position.set(p.x, p.y, p.z);
      root.rotation.y = p.yaw;
      root.computeWorldMatrix(true);
      root.freezeWorldMatrix();

      const rackAnchor = new TransformNode(`grow-pot-rack-${p.id}`, this.scene);
      rackAnchor.parent = root;
      rackAnchor.computeWorldMatrix(true);
      rackAnchor.freezeWorldMatrix();

      // Fallback grow pot + 4-post rack + blazing purple LED fixture
      const rackFallbacks: Mesh[] = [];
      const potMesh = CreateCylinder(
        `fb-pot-${p.id}`,
        { diameterTop: 0.62, diameterBottom: 0.44, height: 0.48, tessellation: 10 },
        this.scene,
      );
      potMesh.position.set(0, 0.24, 0);
      potMesh.material = potBlackMat;
      rackFallbacks.push(this.trackMesh(potMesh, rackAnchor));

      for (const [px, pz] of [
        [-0.46, -0.4],
        [0.46, -0.4],
        [0.46, 0.4],
        [-0.46, 0.4],
      ] as const) {
        const post = CreateBox(
          `fb-post-${p.id}-${String(px)}-${String(pz)}`,
          { width: 0.05, height: 1.9, depth: 0.05 },
          this.scene,
        );
        post.position.set(px, 0.95, pz);
        post.material = rackSteelMat;
        rackFallbacks.push(this.trackMesh(post, rackAnchor));
      }
      const ledBar = CreateBox(
        `fb-led-${p.id}`,
        { width: 0.62, height: 0.06, depth: 0.34 },
        this.scene,
      );
      ledBar.position.set(0, 1.62, 0);
      ledBar.material = ledPurpleMat;
      rackFallbacks.push(this.trackMesh(ledBar, rackAnchor));

      // Dynamic soil disc inside pot rim (tints based on waterLevel)
      const soilMat = this.makeMat(`soil-${p.id}`, "#6b4423", 4);
      const soilMesh = CreateCylinder(
        `pot-soil-${p.id}`,
        { diameter: 0.54, height: 0.08, tessellation: 12 },
        this.scene,
      );
      soilMesh.position.set(0, 0.44, 0);
      soilMesh.material = soilMat;
      soilMesh.setEnabled(false);
      this.trackMesh(soilMesh, root);

      // Plant anchor rising from soil surface
      const plantAnchor = new TransformNode(`pot-plant-${p.id}`, this.scene);
      plantAnchor.parent = root;
      plantAnchor.position.set(0, 0.46, 0);
      plantAnchor.setEnabled(false);

      // Procedural fallback botanical plant
      const plantFallbacks: Mesh[] = [];
      const stem = CreateCylinder(
        `fb-stem-${p.id}`,
        { diameterTop: 0.03, diameterBottom: 0.06, height: 0.95, tessellation: 6 },
        this.scene,
      );
      stem.position.set(0, 0.48, 0);
      stem.material = stemMat;
      plantFallbacks.push(this.trackMesh(stem, plantAnchor));

      for (let tier = 0; tier < 3; tier += 1) {
        const tierMesh = CreateCylinder(
          `fb-leaves-${p.id}-${String(tier)}`,
          {
            diameterTop: 0.14,
            diameterBottom: 0.66 - tier * 0.16,
            height: 0.28,
            tessellation: 6,
          },
          this.scene,
        );
        tierMesh.position.set(0, 0.28 + tier * 0.26, 0);
        tierMesh.rotation.y = tier * 0.55;
        tierMesh.material = leafMat;
        plantFallbacks.push(this.trackMesh(tierMesh, plantAnchor));
      }

      // Strain-colored flowering/mature bud highlight pips (work seamlessly over .glb OR fallback!)
      const budPipsRoot = new TransformNode(`pot-buds-${p.id}`, this.scene);
      budPipsRoot.parent = plantAnchor;
      const budPipMat = this.makeMat(`pot-bud-mat-${p.id}`, "#4ade80", 4);
      const budOffsets: readonly [number, number, number, number][] = [
        [0, 0.94, 0, 0.14],
        [0.16, 0.64, 0.1, 0.1],
        [-0.15, 0.62, -0.11, 0.1],
        [0.11, 0.48, -0.15, 0.095],
        [-0.14, 0.5, 0.13, 0.095],
      ];
      for (let b = 0; b < budOffsets.length; b += 1) {
        const bo = budOffsets[b];
        if (!bo) {
          continue;
        }
        const pip = CreateSphere(
          `pot-bud-pip-${p.id}-${String(b)}`,
          { diameter: bo[3], segments: 5 },
          this.scene,
        );
        pip.position.set(bo[0], bo[1], bo[2]);
        pip.scaling.set(1, 1.35, 1);
        pip.material = budPipMat;
        this.trackMesh(pip, budPipsRoot);
      }

      // Target highlight ring at pot base
      const highlightRing = CreateTorus(
        `pot-ring-${p.id}`,
        { diameter: 0.96, thickness: 0.055, tessellation: 18 },
        this.scene,
      );
      highlightRing.position.set(0, 0.04, 0);
      highlightRing.material = this.highlightRingMat;
      highlightRing.setEnabled(false);
      this.trackMesh(highlightRing, root);

      this.potRigs.push({
        id: p.id,
        root,
        rackAnchor,
        plantAnchor,
        soilMesh,
        soilMat,
        budPipsRoot,
        budPipMat,
        highlightRing,
        rackInstance: null,
        rackFallbacks,
        plantInstance: null,
        plantFallbacks,
        usingCompiledRack: false,
        usingCompiledPlant: false,
        lastWaterLevel: -1,
        lastBaseStrainId: null,
        lastStage: null,
        lastPlantScale: -1,
      });
    }
  }

  private buildStations(): void {
    const steelMat = this.makeFallbackMat("mixing-station", "fb-station-steel", "#94a3b8", 4);
    const whiteDeskMat = this.makeFallbackMat(
      "packaging-station",
      "fb-station-white",
      "#e2e8f0",
      4,
    );
    const jarRedMat = this.makeFallbackMat("packaging-station", "fb-station-jar", "#dc2626", 4);
    const ledGreenMat = this.makeFallbackEmissiveMat("mixing-station", "fb-station-led", "#22c55e");

    const addStation = (
      id: string,
      kind: "mixing-station" | "packaging-station",
      x: number,
      y: number,
      z: number,
      yaw: number,
    ): void => {
      const root = new TransformNode(`station-${id}`, this.scene);
      root.parent = this.entitiesRoot;
      root.position.set(x, y, z);
      root.rotation.y = yaw;
      root.computeWorldMatrix(true);
      root.freezeWorldMatrix();

      const fallbacks: Mesh[] = [];
      const table = CreateBox(
        `fb-${id}-tbl`,
        { width: 1.12, height: 0.86, depth: 0.6 },
        this.scene,
      );
      table.position.set(0, 0.43, 0);
      table.material = kind === "mixing-station" ? steelMat : whiteDeskMat;
      fallbacks.push(this.trackMesh(table, root));

      if (kind === "mixing-station") {
        const blender = CreateCylinder(
          `fb-${id}-bld`,
          { diameter: 0.28, height: 0.36, tessellation: 8 },
          this.scene,
        );
        blender.position.set(-0.2, 1.04, 0);
        blender.material = ledGreenMat;
        fallbacks.push(this.trackMesh(blender, root));
      } else {
        const jar = CreateCylinder(
          `fb-${id}-jar`,
          { diameter: 0.16, height: 0.24, tessellation: 8 },
          this.scene,
        );
        jar.position.set(0.25, 0.98, 0);
        jar.material = jarRedMat;
        fallbacks.push(this.trackMesh(jar, root));
      }

      const ring = CreateTorus(
        `station-ring-${id}`,
        { diameter: 1.4, thickness: 0.055, tessellation: 18 },
        this.scene,
      );
      ring.position.set(0, 0.04, 0);
      ring.material = this.highlightRingMat;
      ring.setEnabled(false);
      this.trackMesh(ring, root);

      this.stationRigs.push({
        id,
        kind,
        root,
        highlightRing: ring,
        instance: null,
        fallbacks,
        usingCompiled: false,
      });
    };

    for (const st of MIXING_STATIONS) {
      addStation(st.id, "mixing-station", st.x, st.y, st.z, st.yaw);
    }
    for (const st of PACKAGING_STATIONS) {
      addStation(st.id, "packaging-station", st.x, st.y, st.z, st.yaw);
    }
  }

  private buildCustomers(): void {
    const sharedShoeMat = this.makeMat("cust-shoe-shared", "#1f242b", 2);
    for (let i = 0; i < CUSTOMER_ROSTER.length; i += 1) {
      const def = CUSTOMER_ROSTER[i];
      if (!def) {
        continue;
      }
      const rig = this.createCustomerRig(def.id, def.appearance, i * 1.37 + 0.5, sharedShoeMat);
      this.customerRigs.set(def.id, rig);
    }
  }

  private createCustomerRig(
    id: string,
    appearance: CustomerAppearance,
    seed: number,
    shoeMat: StandardMaterial,
  ): CustomerRig {
    const root = new TransformNode(`customer-${id}`, this.scene);
    root.parent = this.entitiesRoot;

    const bodyRoot = new TransformNode(`customer-body-${id}`, this.scene);
    bodyRoot.parent = root;

    const skinMat = this.makeMat(`cust-skin-${id}`, appearance.skinHex, 3, COLOR_SKIN_SPEC_NORMAL);
    const shirtMat = this.makeMat(`cust-shirt-${id}`, appearance.shirtHex, 3);
    const pantsMat = this.makeMat(`cust-pants-${id}`, appearance.pantsHex, 3);
    const hairMat = this.makeMat(`cust-hair-${id}`, appearance.hairHex, 3);

    // Legs (pivoted at hips y = 0.78)
    const leftLegPivot = new TransformNode(`cust-lleg-${id}`, this.scene);
    leftLegPivot.parent = bodyRoot;
    leftLegPivot.position.set(-0.11, 0.78, 0);
    const leftLeg = CreateBox(
      `cust-lleg-m-${id}`,
      { width: 0.14, height: 0.72, depth: 0.15 },
      this.scene,
    );
    leftLeg.position.set(0, -0.36, 0);
    leftLeg.material = pantsMat;
    this.trackMesh(leftLeg, leftLegPivot);
    const leftShoe = CreateBox(
      `cust-lshoe-${id}`,
      { width: 0.15, height: 0.1, depth: 0.24 },
      this.scene,
    );
    leftShoe.position.set(0, -0.73, 0.04);
    leftShoe.material = shoeMat;
    this.trackMesh(leftShoe, leftLegPivot);

    const rightLegPivot = new TransformNode(`cust-rleg-${id}`, this.scene);
    rightLegPivot.parent = bodyRoot;
    rightLegPivot.position.set(0.11, 0.78, 0);
    const rightLeg = CreateBox(
      `cust-rleg-m-${id}`,
      { width: 0.14, height: 0.72, depth: 0.15 },
      this.scene,
    );
    rightLeg.position.set(0, -0.36, 0);
    rightLeg.material = pantsMat;
    this.trackMesh(rightLeg, rightLegPivot);
    const rightShoe = CreateBox(
      `cust-rshoe-${id}`,
      { width: 0.15, height: 0.1, depth: 0.24 },
      this.scene,
    );
    rightShoe.position.set(0, -0.73, 0.04);
    rightShoe.material = shoeMat;
    this.trackMesh(rightShoe, rightLegPivot);

    // Slender Torso (scales 1.8x on X/Z when calorie-dense!)
    const torsoMesh = CreateCylinder(
      `cust-torso-${id}`,
      { diameterTop: 0.36, diameterBottom: 0.32, height: 0.62, tessellation: 8 },
      this.scene,
    );
    torsoMesh.position.set(0, 1.08, 0);
    torsoMesh.material = shirtMat;
    this.trackMesh(torsoMesh, bodyRoot);

    // Slender Arms (short sleeve + bare arm)
    const makeArm = (side: -1 | 1): TransformNode => {
      const pivot = new TransformNode(`cust-arm-${id}-${String(side)}`, this.scene);
      pivot.parent = bodyRoot;
      pivot.position.set(side * 0.23, 1.33, 0);
      const sleeve = CreateCylinder(
        `cust-slv-${id}-${String(side)}`,
        { diameter: 0.13, height: 0.18, tessellation: 7 },
        this.scene,
      );
      sleeve.position.set(0, -0.09, 0);
      sleeve.material = shirtMat;
      this.trackMesh(sleeve, pivot);
      const forearm = CreateCylinder(
        `cust-fa-${id}-${String(side)}`,
        { diameterTop: 0.095, diameterBottom: 0.08, height: 0.44, tessellation: 7 },
        this.scene,
      );
      forearm.position.set(0, -0.36, 0);
      forearm.material = skinMat;
      this.trackMesh(forearm, pivot);
      return pivot;
    };
    const leftArmPivot = makeArm(-1);
    const rightArmPivot = makeArm(1);

    // Neck + Oversized Goofy Egg Head (03-dealing-dialogue.jpg signature silhouette!)
    const neck = CreateCylinder(
      `cust-neck-${id}`,
      { diameter: 0.11, height: 0.14, tessellation: 7 },
      this.scene,
    );
    neck.position.set(0, 1.42, 0);
    neck.material = skinMat;
    this.trackMesh(neck, bodyRoot);

    const headRoot = new TransformNode(`cust-head-${id}`, this.scene);
    headRoot.parent = bodyRoot;
    headRoot.position.set(0, 1.65, 0);

    const headEgg = CreateSphere(`cust-egg-${id}`, { diameter: 0.38, segments: 10 }, this.scene);
    headEgg.scaling.set(0.92, 1.18, 0.94);
    headEgg.material = skinMat;
    this.trackMesh(headEgg, headRoot);

    // Shiny forehead gleam (shown when balding mutation pops off hair!)
    const baldGleamMesh = CreateSphere(
      `cust-gleam-${id}`,
      { diameter: 0.09, segments: 6 },
      this.scene,
    );
    baldGleamMesh.position.set(0.06, 0.17, 0.12);
    baldGleamMesh.scaling.set(1.2, 0.5, 0.4);
    baldGleamMesh.material = this.baldGleamMat;
    baldGleamMesh.setEnabled(false);
    this.trackMesh(baldGleamMesh, headRoot);

    // Normal Dual Expressive White Oval Eyes + Heavy Flat Eyelids + Pupils + Thick Brows
    const normalEyesRoot = new TransformNode(`cust-eyes-${id}`, this.scene);
    normalEyesRoot.parent = headRoot;
    for (const side of [-1, 1] as const) {
      const eye = CreateSphere(
        `cust-eye-${id}-${String(side)}`,
        { diameter: 0.105, segments: 8 },
        this.scene,
      );
      eye.position.set(side * 0.068, 0.025, 0.148);
      eye.scaling.set(0.95, 0.82, 0.52);
      eye.material = this.eyeWhiteMat;
      this.trackMesh(eye, normalEyesRoot);

      const pupil = CreateSphere(
        `cust-pupil-${id}-${String(side)}`,
        { diameter: 0.044, segments: 6 },
        this.scene,
      );
      pupil.position.set(side * 0.064, 0.02, 0.175);
      pupil.material = this.eyePupilMat;
      this.trackMesh(pupil, normalEyesRoot);

      // Flat half-lidded upper eyelid for iconic goofy Schedule I deadpan look
      const lid = CreateBox(
        `cust-lid-${id}-${String(side)}`,
        { width: 0.105, height: 0.04, depth: 0.055 },
        this.scene,
      );
      lid.position.set(side * 0.068, 0.056, 0.156);
      lid.material = skinMat;
      this.trackMesh(lid, normalEyesRoot);

      // Thick straight eyebrow
      const brow = CreateBox(
        `cust-brow-${id}-${String(side)}`,
        { width: 0.095, height: 0.024, depth: 0.035 },
        this.scene,
      );
      brow.position.set(side * 0.068, 0.094, 0.16);
      brow.material = this.darkFeatureMat;
      this.trackMesh(brow, normalEyesRoot);
    }

    // Flat deadpan mouth line
    const mouth = CreateBox(
      `cust-mouth-${id}`,
      { width: 0.09, height: 0.016, depth: 0.025 },
      this.scene,
    );
    mouth.position.set(0, -0.075, 0.158);
    mouth.material = this.darkFeatureMat;
    this.trackMesh(mouth, headRoot);

    // Cyclopean Giant Central Eye (hidden unless cyclopean mutation is active!)
    const cyclopsEyeRoot = new TransformNode(`cust-cyclops-${id}`, this.scene);
    cyclopsEyeRoot.parent = headRoot;
    const bigEye = CreateSphere(`cust-bigeye-${id}`, { diameter: 0.21, segments: 10 }, this.scene);
    bigEye.position.set(0, 0.035, 0.138);
    bigEye.scaling.set(1.08, 0.92, 0.56);
    bigEye.material = this.eyeWhiteMat;
    this.trackMesh(bigEye, cyclopsEyeRoot);
    const bigPupil = CreateSphere(
      `cust-bigpupil-${id}`,
      { diameter: 0.09, segments: 8 },
      this.scene,
    );
    bigPupil.position.set(0, 0.03, 0.19);
    bigPupil.material = this.eyePupilMat;
    this.trackMesh(bigPupil, cyclopsEyeRoot);
    const unibrow = CreateBox(
      `cust-unibrow-${id}`,
      { width: 0.22, height: 0.032, depth: 0.04 },
      this.scene,
    );
    unibrow.position.set(0, 0.135, 0.16);
    unibrow.material = this.darkFeatureMat;
    this.trackMesh(unibrow, cyclopsEyeRoot);
    cyclopsEyeRoot.setEnabled(false);

    // Hair / Hat Style
    const hairRoot = new TransformNode(`cust-hair-${id}`, this.scene);
    hairRoot.parent = headRoot;
    const hasHair = appearance.hairStyle !== "bald";
    if (appearance.hairStyle === "short") {
      const cap = CreateSphere(`cust-hair-s-${id}`, { diameter: 0.4, segments: 8 }, this.scene);
      cap.position.set(0, 0.06, -0.02);
      cap.scaling.set(0.95, 0.95, 0.96);
      cap.material = hairMat;
      this.trackMesh(cap, hairRoot);
    } else if (appearance.hairStyle === "spiky") {
      const base = CreateSphere(`cust-hair-spb-${id}`, { diameter: 0.38, segments: 7 }, this.scene);
      base.position.set(0, 0.08, -0.01);
      base.scaling.set(0.94, 0.85, 0.94);
      base.material = hairMat;
      this.trackMesh(base, hairRoot);
      for (let s = 0; s < 5; s += 1) {
        const spike = CreateCylinder(
          `cust-spike-${id}-${String(s)}`,
          { diameterTop: 0.01, diameterBottom: 0.1, height: 0.18, tessellation: 5 },
          this.scene,
        );
        spike.position.set((s - 2) * 0.065, 0.24, -0.02 + (s % 2) * 0.04);
        spike.rotation.z = (2 - s) * 0.22;
        spike.material = hairMat;
        this.trackMesh(spike, hairRoot);
      }
    } else if (appearance.hairStyle === "bob") {
      const bob = CreateCylinder(
        `cust-hair-bob-${id}`,
        { diameterTop: 0.37, diameterBottom: 0.43, height: 0.34, tessellation: 8 },
        this.scene,
      );
      bob.position.set(0, 0.05, -0.045);
      bob.material = hairMat;
      this.trackMesh(bob, hairRoot);
    } else if (appearance.hairStyle === "cap") {
      const crown = CreateSphere(`cust-cap-c-${id}`, { diameter: 0.41, segments: 8 }, this.scene);
      crown.position.set(0, 0.11, -0.01);
      crown.scaling.set(0.96, 0.72, 0.98);
      crown.material = hairMat;
      this.trackMesh(crown, hairRoot);
      const brim = CreateBox(
        `cust-cap-b-${id}`,
        { width: 0.32, height: 0.035, depth: 0.2 },
        this.scene,
      );
      brim.position.set(0, 0.12, 0.19);
      brim.rotation.x = 0.08;
      brim.material = hairMat;
      this.trackMesh(brim, hairRoot);
    } else if (appearance.hairStyle === "beanie") {
      const beanie = CreateCylinder(
        `cust-beanie-${id}`,
        { diameterTop: 0.26, diameterBottom: 0.39, height: 0.24, tessellation: 8 },
        this.scene,
      );
      beanie.position.set(0, 0.17, -0.01);
      beanie.material = hairMat;
      this.trackMesh(beanie, hairRoot);
    }
    hairRoot.setEnabled(hasHair);

    // --- Comedic 3D Mutation VFX Attachments ---
    // 1. Flaming Head (spicy / explosive)
    const flameRoot = new TransformNode(`cust-flame-${id}`, this.scene);
    flameRoot.parent = headRoot;
    flameRoot.position.set(0, 0.22, 0);
    const flameCones: Mesh[] = [];
    const flameSpecs: readonly [number, number, number, number, boolean][] = [
      [0, 0.18, 0, 0.42, true],
      [-0.08, 0.12, 0.04, 0.28, false],
      [0.08, 0.12, -0.03, 0.3, false],
    ];
    for (let f = 0; f < flameSpecs.length; f += 1) {
      const fs = flameSpecs[f];
      if (!fs) {
        continue;
      }
      const cone = CreateCylinder(
        `cust-flame-c-${id}-${String(f)}`,
        { diameterTop: 0.02, diameterBottom: 0.22, height: fs[3], tessellation: 6 },
        this.scene,
      );
      cone.position.set(fs[0], fs[1], fs[2]);
      cone.material = fs[4] ? this.flameOuterMat : this.flameInnerMat;
      this.trackMesh(cone, flameRoot);
      flameCones.push(cone);
    }
    flameRoot.setEnabled(false);

    // 2. Explosive Cartoon Soot-Puff Ring
    const sootCloudMesh = CreateTorus(
      `cust-soot-${id}`,
      { diameter: 0.46, thickness: 0.14, tessellation: 12 },
      this.scene,
    );
    sootCloudMesh.position.set(0, 0.26, 0);
    sootCloudMesh.material = this.sootMat;
    sootCloudMesh.setEnabled(false);
    this.trackMesh(sootCloudMesh, headRoot);

    // 3. Bright-Eyed Twin Cyan Flashlight Eye-Beams
    const eyeBeamsRoot = new TransformNode(`cust-eyebeams-${id}`, this.scene);
    eyeBeamsRoot.parent = headRoot;
    for (const side of [-1, 1] as const) {
      const beam = CreateCylinder(
        `cust-eyebeam-${id}-${String(side)}`,
        { diameterTop: 0.05, diameterBottom: 0.62, height: 3.4, tessellation: 8 },
        this.scene,
      );
      beam.position.set(side * 0.068, 0.02, 1.86);
      beam.rotation.x = -Math.PI / 2;
      beam.material = this.eyeBeamMat;
      this.trackMesh(beam, eyeBeamsRoot);
    }
    eyeBeamsRoot.setEnabled(false);

    // Overhead Floating Deal / Target Indicator Diamond
    const dealIndicatorMat = this.makeEmissiveMat(`cust-ind-mat-${id}`, "#22c55e");
    const dealIndicator = CreateBox(`cust-ind-${id}`, { size: 0.26 }, this.scene);
    dealIndicator.position.set(0, 2.38, 0);
    dealIndicator.rotation.set(Math.PI / 4, 0, Math.PI / 4);
    dealIndicator.material = dealIndicatorMat;
    dealIndicator.setEnabled(false);
    this.trackMesh(dealIndicator, root);

    root.scaling.setAll(appearance.heightScale);

    return {
      id,
      seed,
      root,
      bodyRoot,
      torsoMesh,
      leftArmPivot,
      rightArmPivot,
      leftLegPivot,
      rightLegPivot,
      headRoot,
      normalEyesRoot,
      cyclopsEyeRoot,
      hairRoot,
      baldGleamMesh,
      flameRoot,
      flameCones,
      sootCloudMesh,
      eyeBeamsRoot,
      dealIndicator,
      dealIndicatorMat,
      skinMat,
      shirtMat,
      hairMat,
      baseSkinColor: Color3.FromHexString(appearance.skinHex),
      baseHairColor: Color3.FromHexString(appearance.hairHex),
      heightScale: appearance.heightScale,
      hasHair,
      emberCooldown: 0.2 + (seed % 0.4),
      lastEffectMask: -1,
      lastHasDeal: null,
    };
  }

  private buildPoliceOfficers(): void {
    const sharedMats: SharedPoliceMaterials = {
      uniformMat: this.makeMat("cop-uni-shared", "#1e293b", 3),
      vestMat: this.makeMat("cop-vest-shared", "#0f172a", 3),
      badgeMat: this.makeEmissiveMat("cop-badge-shared", "#facc15", true),
      skinMat: this.makeMat("cop-skin-shared", "#efc198", 3),
      shoeMat: this.makeMat("cop-shoe-shared", "#0b0f14", 2),
    };
    const ids: readonly string[] = ["officer-west", "officer-east"];
    for (const id of ids) {
      this.officerRigs.set(id, this.createPoliceOfficerRig(id, sharedMats));
    }
  }

  private createPoliceOfficerRig(id: string, shared: SharedPoliceMaterials): PoliceOfficerRig {
    const root = new TransformNode(`police-${id}`, this.scene);
    root.parent = this.entitiesRoot;

    const { uniformMat, vestMat, badgeMat, skinMat, shoeMat } = shared;

    const makeLeg = (side: -1 | 1): TransformNode => {
      const pivot = new TransformNode(`cop-leg-${id}-${String(side)}`, this.scene);
      pivot.parent = root;
      pivot.position.set(side * 0.12, 0.8, 0);
      const leg = CreateBox(
        `cop-leg-m-${id}-${String(side)}`,
        { width: 0.15, height: 0.74, depth: 0.16 },
        this.scene,
      );
      leg.position.set(0, -0.37, 0);
      leg.material = uniformMat;
      this.trackMesh(leg, pivot);
      const boot = CreateBox(
        `cop-boot-${id}-${String(side)}`,
        { width: 0.16, height: 0.12, depth: 0.24 },
        this.scene,
      );
      boot.position.set(0, -0.74, 0.04);
      boot.material = shoeMat;
      this.trackMesh(boot, pivot);
      return pivot;
    };
    const leftLegPivot = makeLeg(-1);
    const rightLegPivot = makeLeg(1);

    // Uniform torso + tactical vest + shiny gold police badge
    const torso = CreateCylinder(
      `cop-torso-${id}`,
      { diameterTop: 0.4, diameterBottom: 0.35, height: 0.64, tessellation: 8 },
      this.scene,
    );
    torso.position.set(0, 1.1, 0);
    torso.material = uniformMat;
    this.trackMesh(torso, root);

    const vest = CreateBox(
      `cop-vest-m-${id}`,
      { width: 0.42, height: 0.46, depth: 0.34 },
      this.scene,
    );
    vest.position.set(0, 1.14, 0);
    vest.material = vestMat;
    this.trackMesh(vest, root);

    const badge = CreateBox(
      `cop-badge-m-${id}`,
      { width: 0.075, height: 0.085, depth: 0.025 },
      this.scene,
    );
    badge.position.set(0.11, 1.24, 0.175);
    badge.material = badgeMat;
    this.trackMesh(badge, root);

    // Arms (right arm holds volumetric flashlight!)
    const leftArmPivot = new TransformNode(`cop-larm-${id}`, this.scene);
    leftArmPivot.parent = root;
    leftArmPivot.position.set(-0.25, 1.35, 0);
    const lArm = CreateCylinder(
      `cop-larm-m-${id}`,
      { diameter: 0.12, height: 0.54, tessellation: 7 },
      this.scene,
    );
    lArm.position.set(0, -0.27, 0);
    lArm.material = uniformMat;
    this.trackMesh(lArm, leftArmPivot);

    const rightArmPivot = new TransformNode(`cop-rarm-${id}`, this.scene);
    rightArmPivot.parent = root;
    rightArmPivot.position.set(0.25, 1.35, 0);
    const rArm = CreateCylinder(
      `cop-rarm-m-${id}`,
      { diameter: 0.12, height: 0.54, tessellation: 7 },
      this.scene,
    );
    rArm.position.set(0, -0.27, 0);
    rArm.material = uniformMat;
    this.trackMesh(rArm, rightArmPivot);

    // Flashlight baton + sweeping volumetric yellow/white cone on ground during Curfew
    const flashlightBody = CreateCylinder(
      `cop-fl-body-${id}`,
      { diameter: 0.06, height: 0.24, tessellation: 8 },
      this.scene,
    );
    flashlightBody.position.set(0, -0.46, 0.12);
    flashlightBody.rotation.x = Math.PI / 2;
    flashlightBody.material = vestMat;
    this.trackMesh(flashlightBody, rightArmPivot);

    const flashlightMat = this.makeEmissiveMat(`cop-fl-cone-mat-${id}`, "#fef9c3");
    flashlightMat.alpha = 0.22;
    flashlightMat.backFaceCulling = false;
    const flashlightCone = CreateCylinder(
      `cop-fl-cone-${id}`,
      { diameterTop: 0.14, diameterBottom: 3.1, height: 7.4, tessellation: 12 },
      this.scene,
    );
    flashlightCone.position.set(0.22, 0.92, 3.85);
    flashlightCone.rotation.x = -Math.PI / 2 + 0.17;
    flashlightCone.material = flashlightMat;
    flashlightCone.setEnabled(false);
    this.trackMesh(flashlightCone, root);

    // Oversized Egg Head + Goofy Furrowed Brows + Peaked Police Cap
    const head = CreateSphere(`cop-head-${id}`, { diameter: 0.38, segments: 10 }, this.scene);
    head.position.set(0, 1.67, 0);
    head.scaling.set(0.94, 1.16, 0.94);
    head.material = skinMat;
    this.trackMesh(head, root);

    for (const side of [-1, 1] as const) {
      const eye = CreateSphere(
        `cop-eye-${id}-${String(side)}`,
        { diameter: 0.102, segments: 8 },
        this.scene,
      );
      eye.position.set(side * 0.068, 1.69, 0.148);
      eye.scaling.set(0.92, 0.8, 0.52);
      eye.material = this.eyeWhiteMat;
      this.trackMesh(eye, root);

      const pupil = CreateSphere(
        `cop-pupil-${id}-${String(side)}`,
        { diameter: 0.042, segments: 6 },
        this.scene,
      );
      pupil.position.set(side * 0.064, 1.685, 0.174);
      pupil.material = this.eyePupilMat;
      this.trackMesh(pupil, root);

      const brow = CreateBox(
        `cop-brow-${id}-${String(side)}`,
        { width: 0.095, height: 0.025, depth: 0.036 },
        this.scene,
      );
      brow.position.set(side * 0.068, 1.745, 0.16);
      brow.rotation.z = side * -0.22; // stern furrowed cop brows!
      brow.material = this.darkFeatureMat;
      this.trackMesh(brow, root);
    }

    // Peaked Police Hat with gold badge trim
    const hatCrown = CreateCylinder(
      `cop-hat-${id}`,
      { diameterTop: 0.44, diameterBottom: 0.38, height: 0.15, tessellation: 8 },
      this.scene,
    );
    hatCrown.position.set(0, 1.88, -0.01);
    hatCrown.material = uniformMat;
    this.trackMesh(hatCrown, root);
    const hatBand = CreateCylinder(
      `cop-hat-band-${id}`,
      { diameter: 0.39, height: 0.035, tessellation: 8 },
      this.scene,
    );
    hatBand.position.set(0, 1.815, -0.01);
    hatBand.material = badgeMat;
    this.trackMesh(hatBand, root);
    const hatVisor = CreateBox(
      `cop-hat-visor-${id}`,
      { width: 0.34, height: 0.03, depth: 0.19 },
      this.scene,
    );
    hatVisor.position.set(0, 1.81, 0.2);
    hatVisor.rotation.x = 0.12;
    hatVisor.material = vestMat;
    this.trackMesh(hatVisor, root);

    // Alert pip above officer head (amber for suspicious/searching, flashing red for pursuit)
    const alertPipMat = this.makeEmissiveMat(`cop-alert-mat-${id}`, "#f59e0b");
    const alertPip = CreateSphere(`cop-alert-${id}`, { diameter: 0.24, segments: 8 }, this.scene);
    alertPip.position.set(0, 2.34, 0);
    alertPip.material = alertPipMat;
    alertPip.setEnabled(false);
    this.trackMesh(alertPip, root);

    return {
      id,
      root,
      leftArmPivot,
      rightArmPivot,
      leftLegPivot,
      rightLegPivot,
      flashlightCone,
      flashlightMat,
      alertPip,
      alertPipMat,
      lastFlashlightAlerted: null,
      lastAlertPursuit: null,
    };
  }

  private buildPoliceCruiser(): CruiserRig {
    const root = new TransformNode("police-cruiser-root", this.scene);
    root.parent = this.entitiesRoot;

    const modelAnchor = new TransformNode("police-cruiser-anchor", this.scene);
    modelAnchor.parent = root;

    // Fallback stylized black & white police SUV before .glb loads
    const fallbacks: Mesh[] = [];
    const blackMat = this.makeFallbackMat("police-cruiser", "fb-cruiser-black", "#181c22", 4);
    const whiteMat = this.makeFallbackMat("police-cruiser", "fb-cruiser-white", "#f1f5f9", 4);
    const body = CreateBox("fb-cruiser-body", { width: 2.0, height: 0.9, depth: 4.4 }, this.scene);
    body.position.set(0, 0.72, 0);
    body.material = blackMat;
    const cabin = CreateBox(
      "fb-cruiser-cab",
      { width: 1.76, height: 0.72, depth: 2.3 },
      this.scene,
    );
    cabin.position.set(0, 1.48, -0.2);
    cabin.material = whiteMat;
    fallbacks.push(this.trackMesh(body, modelAnchor), this.trackMesh(cabin, modelAnchor));

    // Twin flashing Red & Blue Roof Lightbar Glow Pods (layered atop .glb lightbar!)
    const redPodMat = this.makeEmissiveMat("cruiser-pod-red", "#ef4444");
    const bluePodMat = this.makeEmissiveMat("cruiser-pod-blue", "#3b82f6");

    const redLightPod = CreateBox(
      "cruiser-lightbar-red",
      { width: 0.54, height: 0.16, depth: 0.24 },
      this.scene,
    );
    redLightPod.position.set(-0.34, 1.94, 0.08);
    redLightPod.material = redPodMat;
    this.trackMesh(redLightPod, root);

    const blueLightPod = CreateBox(
      "cruiser-lightbar-blue",
      { width: 0.54, height: 0.16, depth: 0.24 },
      this.scene,
    );
    blueLightPod.position.set(0.34, 1.94, 0.08);
    blueLightPod.material = bluePodMat;
    this.trackMesh(blueLightPod, root);

    // Night Headlight Cones pointing along +Z forward
    const headlightCones = new TransformNode("cruiser-headlights", this.scene);
    headlightCones.parent = root;
    const hlMat = this.makeEmissiveMat("cruiser-hl-mat", "#fef08a");
    hlMat.alpha = 0.16;
    hlMat.backFaceCulling = false;
    hlMat.freeze();
    for (const side of [-1, 1] as const) {
      const cone = CreateCylinder(
        `cruiser-hl-${String(side)}`,
        { diameterTop: 0.22, diameterBottom: 2.2, height: 7.5, tessellation: 10 },
        this.scene,
      );
      cone.position.set(side * 0.65, 0.72, 5.8);
      cone.rotation.x = -Math.PI / 2 + 0.06;
      cone.material = hlMat;
      this.trackMesh(cone, headlightCones);
    }
    headlightCones.setEnabled(false);

    return {
      root,
      modelAnchor,
      redLightPod,
      blueLightPod,
      redPodMat,
      bluePodMat,
      headlightCones,
      instance: null,
      fallbacks,
      usingCompiled: false,
      lastLightState: -1,
    };
  }

  private buildParticlePool(): void {
    const defaultMat = this.particleMats.spark;
    const baseMesh = CreateBox("particle-0", { size: 1 }, this.scene);
    baseMesh.material = defaultMat;
    baseMesh.setEnabled(false);
    this.trackMesh(baseMesh, this.entitiesRoot);

    for (let i = 0; i < MAX_PARTICLES; i += 1) {
      let mesh: Mesh;
      if (i === 0) {
        mesh = baseMesh;
      } else {
        mesh = baseMesh.clone(`particle-${String(i)}`, this.entitiesRoot);
        mesh.material = defaultMat;
        mesh.setEnabled(false);
        this.trackMesh(mesh, this.entitiesRoot);
      }
      this.particles.push({
        active: false,
        mesh,
        x: 0,
        y: 0,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        age: 0,
        lifetime: 0.6,
        gravity: 9.8,
        scale: 0.08,
      });
    }
  }

  private buildViewmodelRig(): void {
    const makeVmNode = (kind: ViewmodelKind): TransformNode => {
      const node = new TransformNode(`vm-node-${kind}`, this.scene);
      node.parent = this.handItemRoot;
      node.setEnabled(false);
      this.vmNodes.set(kind, node);
      return node;
    };

    // 1. Empty Hand (subtle minimal cuff/hand edge)
    const emptyNode = makeVmNode("empty");
    const handMat = this.makeMat("vm-hand-skin", "#efc198", 4);
    const cuffMat = this.makeMat("vm-hand-cuff", "#1f2937", 4);
    const hand = CreateBox("vm-empty-hand", { width: 0.09, height: 0.08, depth: 0.16 }, this.scene);
    hand.position.set(0.04, -0.05, 0.04);
    hand.material = handMat;
    this.trackMesh(hand, emptyNode);
    const cuff = CreateBox("vm-empty-cuff", { width: 0.11, height: 0.1, depth: 0.18 }, this.scene);
    cuff.position.set(0.05, -0.08, -0.1);
    cuff.material = cuffMat;
    this.trackMesh(cuff, emptyNode);

    // 2. Watering Can (compiled .glb + sky-blue procedural fallback)
    const waterNode = makeVmNode("watering-can");
    const canMat = this.makeFallbackMat("watering-can", "vm-fb-can", "#38bdf8", 4);
    const canBody = CreateCylinder(
      "vm-fb-can-body",
      { diameter: 0.18, height: 0.22, tessellation: 10 },
      this.scene,
    );
    canBody.position.set(0, -0.04, 0.12);
    canBody.material = canMat;
    const canSpout = CreateCylinder(
      "vm-fb-can-spout",
      { diameterTop: 0.03, diameterBottom: 0.05, height: 0.26, tessellation: 8 },
      this.scene,
    );
    canSpout.position.set(0, 0.02, 0.28);
    canSpout.rotation.x = Math.PI / 3;
    canSpout.material = canMat;
    this.vmWaterCanFallbacks = [
      this.trackMesh(canBody, waterNode),
      this.trackMesh(canSpout, waterNode),
    ];

    // 3. Trim Shears (compiled .glb + red/steel procedural fallback; redMat is also shared by jarLid)
    const shearsNode = makeVmNode("trim-shears");
    const redMat = this.makeMat("vm-fb-shears-red", "#dc2626", 4);
    const steelMat = this.makeFallbackMat("trim-shears", "vm-fb-shears-steel", "#cbd5e1", 4);
    const grip = CreateBox(
      "vm-fb-shears-grip",
      { width: 0.04, height: 0.12, depth: 0.16 },
      this.scene,
    );
    grip.material = redMat;
    const blades = CreateBox(
      "vm-fb-shears-blades",
      { width: 0.025, height: 0.09, depth: 0.2 },
      this.scene,
    );
    blades.position.set(0, 0.01, 0.16);
    blades.material = steelMat;
    this.vmShearsFallbacks = [this.trackMesh(grip, shearsNode), this.trackMesh(blades, shearsNode)];

    // 4. Lenny's Soil Bag
    const soilNode = makeVmNode("soil");
    const soilBagMat = this.makeMat("vm-soil-green", "#2f6f3e", 4);
    const soilLblMat = this.makeMat("vm-soil-label", "#fde68a", 4);
    const bag = CreateBox("vm-soil-bag", { width: 0.2, height: 0.26, depth: 0.11 }, this.scene);
    bag.material = soilBagMat;
    this.trackMesh(bag, soilNode);
    const lbl = CreateBox("vm-soil-lbl", { width: 0.14, height: 0.11, depth: 0.12 }, this.scene);
    lbl.material = soilLblMat;
    this.trackMesh(lbl, soilNode);

    // 5. Seed Packet
    const seedNode = makeVmNode("seed");
    const packet = CreateBox(
      "vm-seed-pkt",
      { width: 0.14, height: 0.18, depth: 0.028 },
      this.scene,
    );
    packet.material = this.vmTintMat;
    this.trackMesh(packet, seedNode);

    // 6. Mixing Ingredient Prop (vibrant grocery can/box tinted with ingredient color)
    const ingNode = makeVmNode("ingredient");
    const can = CreateCylinder(
      "vm-ing-can",
      { diameter: 0.11, height: 0.2, tessellation: 10 },
      this.scene,
    );
    can.material = this.vmTintMat;
    this.trackMesh(can, ingNode);

    // 7. Baggie / Bud Pouch
    const baggieNode = makeVmNode("baggie");
    const plasticMat = this.makeMat("vm-plastic", "#e2e8f0", 4);
    plasticMat.alpha = 0.52;
    const pouch = CreateBox(
      "vm-baggie-pouch",
      { width: 0.16, height: 0.18, depth: 0.055 },
      this.scene,
    );
    pouch.material = plasticMat;
    this.trackMesh(pouch, baggieNode);
    const bud = CreateSphere("vm-baggie-bud", { diameter: 0.11, segments: 6 }, this.scene);
    bud.position.set(0, -0.02, 0);
    bud.material = this.vmBudMat;
    this.trackMesh(bud, baggieNode);

    // 8. Glass Jar with Red Lid
    const jarNode = makeVmNode("jar");
    const jarGlass = CreateCylinder(
      "vm-jar-glass",
      { diameter: 0.14, height: 0.19, tessellation: 10 },
      this.scene,
    );
    jarGlass.material = plasticMat;
    this.trackMesh(jarGlass, jarNode);
    const jarLid = CreateCylinder(
      "vm-jar-lid",
      { diameter: 0.15, height: 0.04, tessellation: 10 },
      this.scene,
    );
    jarLid.position.set(0, 0.11, 0);
    jarLid.material = redMat;
    this.trackMesh(jarLid, jarNode);
    const jarBud = CreateSphere("vm-jar-bud", { diameter: 0.1, segments: 6 }, this.scene);
    jarBud.position.set(0, -0.01, 0);
    jarBud.material = this.vmBudMat;
    this.trackMesh(jarBud, jarNode);

    // 9. Skateboard Held in Hand
    const skateHeldNode = makeVmNode("skateboard-held");
    const deckMat = this.makeFallbackMat("skateboard", "vm-fb-deck", "#1f2328", 4);
    const wheelMat = this.makeFallbackMat("skateboard", "vm-fb-wheel", "#f97316", 4);
    const heldDeck = CreateBox(
      "vm-fb-skate-held",
      { width: 0.14, height: 0.024, depth: 0.44 },
      this.scene,
    );
    heldDeck.rotation.set(0.55, 0.2, 0.35);
    heldDeck.material = deckMat;
    this.vmSkateHeldFallbacks = [this.trackMesh(heldDeck, skateHeldNode)];

    // 10. Smartphone Bezel Edge (subtle dark espresso frame when phone is open)
    const phoneNode = makeVmNode("phone");
    const phoneMat = this.makeMat("vm-phone-bezel", "#241d19", 3);
    const phoneBody = CreateBox(
      "vm-phone-body",
      { width: 0.14, height: 0.24, depth: 0.02 },
      this.scene,
    );
    phoneBody.material = phoneMat;
    this.trackMesh(phoneBody, phoneNode);

    // Riding Skateboard Nose peeking at bottom-center of screen
    const rideDeck = CreateBox(
      "vm-fb-skate-ride",
      { width: 0.22, height: 0.025, depth: 0.78 },
      this.scene,
    );
    rideDeck.position.set(0, 0.09, 0);
    rideDeck.material = deckMat;
    const rideWheel = CreateBox(
      "vm-fb-skate-wheel",
      { width: 0.2, height: 0.05, depth: 0.06 },
      this.scene,
    );
    rideWheel.position.set(0, 0.03, 0.22);
    rideWheel.material = wheelMat;
    this.vmSkateRideFallbacks = [
      this.trackMesh(rideDeck, this.skateDeckRoot),
      this.trackMesh(rideWheel, this.skateDeckRoot),
    ];
    this.skateDeckRoot.setEnabled(false);

    emptyNode.setEnabled(true);
  }

  refreshCompiledModels(): void {
    if (this.disposed || !this.built) {
      return;
    }

    // 1. Grow Pot Racks & Mature Plants
    let allPotRacksCompiled = true;
    let allPotPlantsCompiled = true;
    for (const pot of this.potRigs) {
      if (!pot.usingCompiledRack && this.catalog.isLoaded("grow-pot-rack")) {
        const inst = this.catalog.instantiate("grow-pot-rack", {
          namePrefix: `pot-rack-${pot.id}`,
        });
        if (inst) {
          inst.root.parent = pot.rackAnchor;
          inst.freeze();
          pot.rackInstance = inst;
          pot.usingCompiledRack = true;
          for (const fb of pot.rackFallbacks) {
            fb.dispose();
          }
          pot.rackFallbacks = [];
        }
      }
      if (!pot.usingCompiledRack) {
        allPotRacksCompiled = false;
      }

      if (!pot.usingCompiledPlant && this.catalog.isLoaded("plant-mature")) {
        const inst = this.catalog.instantiate("plant-mature", {
          namePrefix: `pot-plant-${pot.id}`,
        });
        if (inst) {
          inst.root.parent = pot.plantAnchor;
          pot.plantInstance = inst;
          pot.usingCompiledPlant = true;
          for (const fb of pot.plantFallbacks) {
            fb.dispose();
          }
          pot.plantFallbacks = [];
        }
      }
      if (!pot.usingCompiledPlant) {
        allPotPlantsCompiled = false;
      }
    }
    if (allPotRacksCompiled) {
      this.disposeFallbackMaterials("grow-pot-rack");
    }
    if (allPotPlantsCompiled) {
      this.disposeFallbackMaterials("plant-mature");
    }

    // 2. Mixing & Packaging Stations
    let allMixingCompiled = true;
    let allPackagingCompiled = true;
    for (const st of this.stationRigs) {
      if (!st.usingCompiled && this.catalog.isLoaded(st.kind)) {
        const inst = this.catalog.instantiate(st.kind, {
          namePrefix: `st-${st.id}`,
        });
        if (inst) {
          inst.root.parent = st.root;
          inst.freeze();
          st.instance = inst;
          st.usingCompiled = true;
          for (const fb of st.fallbacks) {
            fb.dispose();
          }
          st.fallbacks = [];
        }
      }
      if (!st.usingCompiled) {
        if (st.kind === "mixing-station") {
          allMixingCompiled = false;
        } else {
          allPackagingCompiled = false;
        }
      }
    }
    if (allMixingCompiled) {
      this.disposeFallbackMaterials("mixing-station");
    }
    if (allPackagingCompiled) {
      this.disposeFallbackMaterials("packaging-station");
    }

    // 3. Police Cruiser
    if (
      this.cruiserRig &&
      !this.cruiserRig.usingCompiled &&
      this.catalog.isLoaded("police-cruiser")
    ) {
      const inst = this.catalog.instantiate("police-cruiser", {
        namePrefix: "cruiser-glb",
      });
      if (inst) {
        inst.root.parent = this.cruiserRig.modelAnchor;
        this.cruiserRig.instance = inst;
        this.cruiserRig.usingCompiled = true;
        for (const fb of this.cruiserRig.fallbacks) {
          fb.dispose();
        }
        this.cruiserRig.fallbacks = [];
        this.disposeFallbackMaterials("police-cruiser");
      }
    }

    // 4. First-Person Viewmodel Tools (.glb upgrades)
    this.upgradeViewmodelAsset(
      "watering-can",
      "watering-can",
      this.vmWaterCanInstance,
      this.vmWaterCanFallbacks,
      (inst) => {
        inst.root.scaling.setAll(0.76);
        inst.root.rotation.set(0.08, -0.18, 0);
        this.vmWaterCanInstance = inst;
        this.vmWaterCanFallbacks = [];
        this.disposeFallbackMaterials("watering-can");
      },
    );
    this.upgradeViewmodelAsset(
      "trim-shears",
      "trim-shears",
      this.vmShearsInstance,
      this.vmShearsFallbacks,
      (inst) => {
        inst.root.scaling.setAll(0.84);
        inst.root.rotation.set(0.06, -0.14, 0.12);
        this.vmShearsInstance = inst;
        this.vmShearsFallbacks = [];
        this.disposeFallbackMaterials("trim-shears");
      },
    );
    this.upgradeViewmodelAsset(
      "skateboard-held",
      "skateboard",
      this.vmSkateHeldInstance,
      this.vmSkateHeldFallbacks,
      (inst) => {
        inst.root.scaling.setAll(0.54);
        inst.root.rotation.set(0.62, 0.35, 0.42);
        this.vmSkateHeldInstance = inst;
        this.vmSkateHeldFallbacks = [];
      },
    );

    if (!this.vmSkateRideInstance && this.catalog.isLoaded("skateboard")) {
      const inst = this.catalog.instantiate("skateboard", { namePrefix: "vm-skate-ride" });
      if (inst) {
        inst.root.parent = this.skateDeckRoot;
        inst.root.scaling.setAll(0.95);
        this.vmSkateRideInstance = inst;
        for (const fb of this.vmSkateRideFallbacks) {
          fb.dispose();
        }
        this.vmSkateRideFallbacks = [];
      }
    }

    if (this.vmSkateHeldInstance && this.vmSkateRideInstance) {
      this.disposeFallbackMaterials("skateboard");
    }
  }

  private upgradeViewmodelAsset(
    nodeKind: ViewmodelKind,
    modelId: ScheduleOneModelId,
    existing: ModelInstance | null,
    fallbacks: Mesh[],
    onAssigned: (inst: ModelInstance) => void,
  ): void {
    if (existing || !this.catalog.isLoaded(modelId)) {
      return;
    }
    const parent = this.vmNodes.get(nodeKind);
    if (!parent) {
      return;
    }
    const inst = this.catalog.instantiate(modelId, { namePrefix: `vm-${nodeKind}` });
    if (!inst) {
      return;
    }
    inst.root.parent = parent;
    for (const fb of fallbacks) {
      fb.dispose();
    }
    onAssigned(inst);
  }

  private spawnParticleBurst(
    x: number,
    y: number,
    z: number,
    count: number,
    colorKey: ParticleColorKey,
    speed: number,
    upBias: number,
    gravity: number,
    scale: number,
    lifetime: number,
  ): void {
    const mat = this.particleMats[colorKey];
    for (let i = 0; i < count; i += 1) {
      const slot = this.particles[this.particleCursor];
      this.particleCursor = (this.particleCursor + 1) % this.particles.length;
      if (!slot) {
        continue;
      }
      const angle = (i / Math.max(1, count)) * Math.PI * 2 + this.animTime * 3.1;
      const radial = speed * (0.45 + ((i * 37) % 10) * 0.06);
      slot.active = true;
      slot.x = x + Math.cos(angle) * 0.08;
      slot.y = y;
      slot.z = z + Math.sin(angle) * 0.08;
      slot.vx = Math.cos(angle) * radial;
      slot.vy = upBias + ((i * 19) % 10) * 0.14;
      slot.vz = Math.sin(angle) * radial;
      slot.age = 0;
      slot.lifetime = lifetime;
      slot.gravity = gravity;
      slot.scale = scale;
      if (slot.mesh.material !== mat) {
        slot.mesh.material = mat;
      }
      slot.mesh.position.set(slot.x, slot.y, slot.z);
      slot.mesh.scaling.setAll(scale);
      slot.mesh.setEnabled(true);
    }
  }

  triggerEvents(events: readonly SimEvent[]): void {
    if (this.disposed || !this.built) {
      return;
    }
    for (const ev of events) {
      if (ev.type === "water-splash") {
        this.spawnParticleBurst(ev.x, ev.y + 0.62, ev.z, 8, "water", 1.2, 1.4, 7.8, 0.055, 0.55);
      } else if (ev.type === "soil-pour") {
        this.spawnParticleBurst(ev.x, ev.y + 0.55, ev.z, 7, "soil", 0.95, 1.1, 8.5, 0.065, 0.5);
      } else if (ev.type === "plant-harvest") {
        this.spawnParticleBurst(ev.x, ev.y + 0.95, ev.z, 6, "leaf", 1.5, 2.2, 6.2, 0.085, 0.72);
        this.spawnParticleBurst(ev.x, ev.y + 1.08, ev.z, 5, "bud", 1.3, 2.5, 5.8, 0.08, 0.78);
      } else if (ev.type === "deal-completed" || ev.type === "sample-accepted") {
        this.spawnParticleBurst(ev.x, ev.y + 1.55, ev.z, 8, "cash", 1.35, 2.0, 3.4, 0.095, 0.85);
        if (ev.effects.length > 0) {
          this.spawnParticleBurst(ev.x, ev.y + 1.75, ev.z, 6, "spark", 1.7, 2.4, 2.4, 0.085, 0.8);
        }
      }
    }
  }

  resetTransientEffects(): void {
    this.animTime = 0;
    for (const slot of this.particles) {
      slot.active = false;
      slot.mesh.setEnabled(false);
    }
  }

  sync(snapshot: ScheduleOneSnapshot, dtSeconds: number): void {
    if (this.disposed || !this.built) {
      return;
    }
    const dt = Math.max(0, Math.min(0.1, dtSeconds));
    this.animTime += dt;

    if (this.lastWorldRevision !== snapshot.worldRevision) {
      this.lastWorldRevision = snapshot.worldRevision;
      this.resetTransientEffects();
    }

    this.syncGrowPots(snapshot);
    this.syncStations(snapshot);
    this.syncCustomers(snapshot, dt);
    this.syncPolice(snapshot);
    this.syncViewmodel(snapshot);
    this.syncParticles(dt);
  }

  private syncGrowPots(snapshot: ScheduleOneSnapshot): void {
    const prompt = snapshot.prompt;
    const pots = snapshot.pots;
    for (let i = 0; i < this.potRigs.length; i += 1) {
      const rig = this.potRigs[i];
      if (!rig) {
        continue;
      }
      let pot: GrowPotState | null = null;
      for (let j = 0; j < pots.length; j += 1) {
        const candidate = pots[j];
        if (candidate && candidate.id === rig.id) {
          pot = candidate;
          break;
        }
      }
      if (!pot) {
        continue;
      }

      const stageChanged = rig.lastStage !== pot.stage;
      const hasSoil = pot.stage !== "empty";
      if (rig.soilMesh.isEnabled() !== hasSoil) {
        rig.soilMesh.setEnabled(hasSoil);
      }
      if (hasSoil) {
        const moist = Math.max(0, Math.min(1, pot.waterLevel));
        if (Math.abs(moist - rig.lastWaterLevel) > 1e-4) {
          rig.lastWaterLevel = moist;
          Color3.LerpToRef(COLOR_SOIL_DRY, COLOR_SOIL_WET, moist, rig.soilMat.diffuseColor);
        }
      }

      const plantScale = getPlantStageScale(pot);
      const showPlant = plantScale > 0.01;
      if (rig.plantAnchor.isEnabled() !== showPlant) {
        rig.plantAnchor.setEnabled(showPlant);
      }
      if (showPlant) {
        const sway =
          pot.stage === "mature" ? Math.sin(this.animTime * 1.9 + rig.root.position.x) * 0.035 : 0;
        if (Math.abs(plantScale - rig.lastPlantScale) > 1e-4) {
          rig.lastPlantScale = plantScale;
          rig.plantAnchor.scaling.setAll(plantScale);
        }
        rig.plantAnchor.rotation.z = sway;

        const showBuds = pot.stage === "vegetative" || pot.stage === "mature";
        if (rig.budPipsRoot.isEnabled() !== showBuds) {
          rig.budPipsRoot.setEnabled(showBuds);
        }
        if (showBuds && pot.baseStrainId) {
          if (rig.lastBaseStrainId !== pot.baseStrainId) {
            rig.lastBaseStrainId = pot.baseStrainId;
            const strainDef = getBaseStrainDef(pot.baseStrainId);
            setColorFromHex(strainDef.colorHex, SCRATCH_COLOR);
            rig.budPipMat.diffuseColor.copyFrom(SCRATCH_COLOR);
            rig.budPipMat.emissiveColor.set(
              SCRATCH_COLOR.r * 0.25,
              SCRATCH_COLOR.g * 0.25,
              SCRATCH_COLOR.b * 0.25,
            );
          }
          if (stageChanged) {
            const budScale = pot.stage === "mature" ? 1.08 : 0.62;
            rig.budPipsRoot.scaling.setAll(budScale);
          }
        }
      }
      rig.lastStage = pot.stage;

      const isTargeted = prompt?.kind === "grow-pot" && prompt.targetId === pot.id;
      if (rig.highlightRing.isEnabled() !== isTargeted) {
        rig.highlightRing.setEnabled(isTargeted);
      }
      if (isTargeted) {
        const pulse = 1.0 + Math.sin(this.animTime * 6.0) * 0.07;
        rig.highlightRing.scaling.set(pulse, 1, pulse);
      }
    }
  }

  private syncStations(snapshot: ScheduleOneSnapshot): void {
    const prompt = snapshot.prompt;
    for (const rig of this.stationRigs) {
      const isTargeted =
        prompt !== null &&
        ((rig.kind === "mixing-station" && prompt.kind === "mixing-station") ||
          (rig.kind === "packaging-station" && prompt.kind === "packaging-station")) &&
        prompt.targetId === rig.id;
      if (rig.highlightRing.isEnabled() !== isTargeted) {
        rig.highlightRing.setEnabled(isTargeted);
      }
      if (isTargeted) {
        const pulse = 1.0 + Math.sin(this.animTime * 5.5) * 0.06;
        rig.highlightRing.scaling.set(pulse, 1, pulse);
      }
    }
  }

  private syncCustomers(snapshot: ScheduleOneSnapshot, dt: number): void {
    let visibleCount = 0;
    let mutatedCount = 0;
    const prompt = snapshot.prompt;

    for (const customer of snapshot.customers) {
      const rig = this.customerRigs.get(customer.id);
      if (!rig) {
        continue;
      }

      if (rig.root.isEnabled() !== customer.unlocked) {
        rig.root.setEnabled(customer.unlocked);
      }
      if (!customer.unlocked) {
        continue;
      }
      visibleCount += 1;

      const fx = customer.activeEffects;
      if (fx.length > 0) {
        mutatedCount += 1;
      }

      const effectMask = computeEffectMask(fx);
      const isSpicy = (effectMask & FX_SPICY) !== 0;
      const isExplosive = (effectMask & FX_EXPLOSIVE) !== 0;
      const isGlowing = (effectMask & FX_GLOWING) !== 0;
      const isAntiGrav = (effectMask & FX_ANTI_GRAV) !== 0;
      const isBalding = (effectMask & FX_BALDING) !== 0;
      const isCyclopean = (effectMask & FX_CYCLOPEAN) !== 0;
      const isCalorieDense = (effectMask & FX_CALORIE_DENSE) !== 0;
      const isBrightEyed = (effectMask & FX_BRIGHT_EYED) !== 0;
      const isEnergizing = (effectMask & FX_ENERGIZING) !== 0;
      const isGinger = (effectMask & FX_GINGER) !== 0;
      const showFlames = isSpicy || isExplosive;

      // Position & vertical mutation bounce (anti-gravity hover / energizing zoomies)
      let hoverY = 0;
      let jitterX = 0;
      let jitterZ = 0;
      if (isAntiGrav) {
        hoverY = 0.55 + Math.abs(Math.sin(this.animTime * 2.2 + rig.seed)) * 1.55;
      } else if (isEnergizing) {
        hoverY = Math.abs(Math.sin(this.animTime * 11.5 + rig.seed)) * 0.28;
        jitterX = Math.sin(this.animTime * 17.0 + rig.seed) * 0.06;
        jitterZ = Math.cos(this.animTime * 15.0 + rig.seed) * 0.06;
      }

      rig.root.position.set(customer.x + jitterX, customer.y + hoverY, customer.z + jitterZ);
      rig.root.rotation.y = customer.yaw;

      // Idle sway + limb animation
      const swayPhase = this.animTime * (isEnergizing ? 9.5 : 2.1) + rig.seed;
      const limbAmp = isEnergizing ? 0.65 : isAntiGrav ? 0.42 : 0.08;
      rig.bodyRoot.rotation.z = Math.sin(swayPhase * 0.7) * (isEnergizing ? 0.08 : 0.025);
      rig.leftArmPivot.rotation.x = Math.sin(swayPhase) * limbAmp;
      rig.rightArmPivot.rotation.x = -Math.sin(swayPhase) * limbAmp;
      rig.leftLegPivot.rotation.x = -Math.sin(swayPhase) * limbAmp * 0.75;
      rig.rightLegPivot.rotation.x = Math.sin(swayPhase) * limbAmp * 0.75;
      rig.headRoot.rotation.y = Math.sin(this.animTime * 1.4 + rig.seed) * 0.14;

      // Only mutate structural scales, visibility flags & materials when effect mask changes
      if (effectMask !== rig.lastEffectMask) {
        rig.lastEffectMask = effectMask;

        // Calorie-Dense puffy chubby torso (pushes arms outward cleanly!)
        if (isCalorieDense) {
          rig.torsoMesh.scaling.set(1.78, 1.06, 1.74);
          rig.leftArmPivot.position.x = -0.34;
          rig.rightArmPivot.position.x = 0.34;
        } else {
          rig.torsoMesh.scaling.set(1, 1, 1);
          rig.leftArmPivot.position.x = -0.23;
          rig.rightArmPivot.position.x = 0.23;
        }

        // Cyclopean giant big-head + single giant eye
        const headScale = isCyclopean ? 1.65 : 1.0;
        rig.headRoot.scaling.setAll(headScale);
        rig.headRoot.position.y = isCyclopean ? 1.76 : 1.65;
        if (rig.normalEyesRoot.isEnabled() === isCyclopean) {
          rig.normalEyesRoot.setEnabled(!isCyclopean);
        }
        if (rig.cyclopsEyeRoot.isEnabled() !== isCyclopean) {
          rig.cyclopsEyeRoot.setEnabled(isCyclopean);
        }

        // Radioactive Neon Green Skin vs Normal Skin
        if (isGlowing) {
          rig.skinMat.diffuseColor.copyFrom(COLOR_NEON_GREEN);
        } else {
          rig.skinMat.diffuseColor.copyFrom(rig.baseSkinColor);
          rig.skinMat.emissiveColor.copyFrom(COLOR_BLACK);
        }

        // Balding chrome dome vs Gingeritis carrot-orange hair
        const showHair = rig.hasHair && !isBalding;
        if (rig.hairRoot.isEnabled() !== showHair) {
          rig.hairRoot.setEnabled(showHair);
        }
        if (rig.baldGleamMesh.isEnabled() !== isBalding) {
          rig.baldGleamMesh.setEnabled(isBalding);
        }
        rig.skinMat.specularColor.copyFrom(
          isBalding ? COLOR_SKIN_SPEC_BALD : COLOR_SKIN_SPEC_NORMAL,
        );
        rig.skinMat.specularPower = isBalding ? 96 : 16;
        if (showHair) {
          rig.hairMat.diffuseColor.copyFrom(isGinger ? COLOR_GINGER_HAIR : rig.baseHairColor);
        }

        // Mutation VFX attachments
        if (rig.flameRoot.isEnabled() !== showFlames) {
          rig.flameRoot.setEnabled(showFlames);
        }
        if (rig.sootCloudMesh.isEnabled() !== isExplosive) {
          rig.sootCloudMesh.setEnabled(isExplosive);
        }
        if (rig.eyeBeamsRoot.isEnabled() !== isBrightEyed) {
          rig.eyeBeamsRoot.setEnabled(isBrightEyed);
        }
      }

      // Per-frame animated mutation effects (only run when active)
      if (isGlowing) {
        const pulse = 0.65 + Math.sin(this.animTime * 5.2 + rig.seed) * 0.25;
        rig.skinMat.emissiveColor.set(
          COLOR_NEON_GREEN.r * pulse,
          COLOR_NEON_GREEN.g * pulse,
          COLOR_NEON_GREEN.b * pulse,
        );
      }

      if (showFlames) {
        for (let f = 0; f < rig.flameCones.length; f += 1) {
          const cone = rig.flameCones[f];
          if (!cone) {
            continue;
          }
          const flicker = 0.8 + Math.sin(this.animTime * (14 + f * 4) + rig.seed) * 0.34;
          cone.scaling.set(0.9 + (flicker - 0.8) * 0.4, flicker, 0.9 + (flicker - 0.8) * 0.4);
        }
        rig.emberCooldown -= dt;
        if (rig.emberCooldown <= 0) {
          rig.emberCooldown = isExplosive ? 0.24 : 0.42;
          this.spawnParticleBurst(
            customer.x,
            customer.y + hoverY + 1.98 * rig.heightScale,
            customer.z,
            isExplosive ? 3 : 2,
            isExplosive ? "spark" : "ember",
            0.65,
            1.6,
            -1.2,
            0.06,
            0.55,
          );
        }
      }

      if (isExplosive) {
        const puff = 1.0 + Math.sin(this.animTime * 8.5 + rig.seed) * 0.22;
        rig.sootCloudMesh.scaling.set(puff, puff, puff);
        rig.sootCloudMesh.rotation.y = this.animTime * 2.4;
      }

      // Overhead Deal / Target Indicator
      const hasDeal = customer.waitingForDeal || customer.activeDealId !== null;
      const isTargeted = prompt?.kind === "customer" && prompt.targetId === customer.id;
      const showInd = hasDeal || isTargeted;
      if (rig.dealIndicator.isEnabled() !== showInd) {
        rig.dealIndicator.setEnabled(showInd);
      }
      if (showInd) {
        rig.dealIndicator.position.y = 2.38 + Math.sin(this.animTime * 3.4 + rig.seed) * 0.14;
        rig.dealIndicator.rotation.y = this.animTime * 2.4;
        if (rig.lastHasDeal !== hasDeal) {
          rig.lastHasDeal = hasDeal;
          rig.dealIndicatorMat.emissiveColor.copyFrom(
            hasDeal ? COLOR_DEAL_GREEN : COLOR_TARGET_GOLD,
          );
        }
      }
    }

    this.lastVisibleCustomers = visibleCount;
    this.lastMutatedCustomers = mutatedCount;
  }

  private syncPolice(snapshot: ScheduleOneSnapshot): void {
    // 1. Foot Patrol Police Officers
    for (const officer of snapshot.policeOfficers) {
      const rig = this.officerRigs.get(officer.id);
      if (!rig) {
        continue;
      }
      this.syncSingleOfficer(officer, rig);
    }

    // 2. Patrolling Police Cruiser
    if (!this.cruiserRig) {
      return;
    }
    const cruiser = snapshot.policeCruiser;
    this.cruiserRig.root.position.set(cruiser.x, 0, cruiser.z);
    this.cruiserRig.root.rotation.y = cruiser.yaw;

    const lightsActive = cruiser.sirenActive || snapshot.isCurfew || snapshot.policeWantedLevel > 0;
    const nextLightState: 0 | 1 | 2 = !lightsActive
      ? 0
      : Math.sin(cruiser.lightPhase * 9.0) >= 0
        ? 1
        : 2;
    if (this.cruiserRig.lastLightState !== nextLightState) {
      this.cruiserRig.lastLightState = nextLightState;
      if (nextLightState === 1) {
        this.cruiserRig.redPodMat.emissiveColor.copyFrom(COLOR_ALERT_RED);
        this.cruiserRig.bluePodMat.emissiveColor.copyFrom(COLOR_SIREN_DIM);
        this.cruiserRig.redLightPod.scaling.setAll(1.15);
        this.cruiserRig.blueLightPod.scaling.setAll(0.92);
      } else if (nextLightState === 2) {
        this.cruiserRig.redPodMat.emissiveColor.copyFrom(COLOR_SIREN_DIM);
        this.cruiserRig.bluePodMat.emissiveColor.copyFrom(COLOR_SIREN_BLUE);
        this.cruiserRig.redLightPod.scaling.setAll(0.92);
        this.cruiserRig.blueLightPod.scaling.setAll(1.15);
      } else {
        this.cruiserRig.redPodMat.emissiveColor.copyFrom(COLOR_SIREN_DIM);
        this.cruiserRig.bluePodMat.emissiveColor.copyFrom(COLOR_SIREN_DIM);
        this.cruiserRig.redLightPod.scaling.setAll(1);
        this.cruiserRig.blueLightPod.scaling.setAll(1);
      }
    }

    const showHeadlights = snapshot.dayPhase === "dusk" || snapshot.dayPhase === "night";
    if (this.cruiserRig.headlightCones.isEnabled() !== showHeadlights) {
      this.cruiserRig.headlightCones.setEnabled(showHeadlights);
    }
  }

  private syncSingleOfficer(officer: PoliceOfficerState, rig: PoliceOfficerRig): void {
    rig.root.position.set(officer.x, officer.y, officer.z);
    rig.root.rotation.y = officer.yaw;

    const swing = Math.sin(officer.walkPhase) * 0.48;
    rig.leftLegPivot.rotation.x = swing;
    rig.rightLegPivot.rotation.x = -swing;
    rig.leftArmPivot.rotation.x = -swing * 0.7;
    // Right arm holds flashlight raised forward when flashlight is on
    rig.rightArmPivot.rotation.x = officer.flashlightOn ? -0.95 + swing * 0.14 : swing * 0.7;

    if (rig.flashlightCone.isEnabled() !== officer.flashlightOn) {
      rig.flashlightCone.setEnabled(officer.flashlightOn);
    }
    if (officer.flashlightOn) {
      const alerted = officer.alertState !== "patrol";
      if (rig.lastFlashlightAlerted !== alerted) {
        rig.lastFlashlightAlerted = alerted;
        rig.flashlightMat.emissiveColor.copyFrom(
          alerted ? COLOR_FLASHLIGHT_ALERT : COLOR_FLASHLIGHT_NORMAL,
        );
      }
      rig.flashlightCone.rotation.y = Math.sin(this.animTime * 1.6) * 0.14;
    }

    const showAlert = officer.alertState !== "patrol";
    if (rig.alertPip.isEnabled() !== showAlert) {
      rig.alertPip.setEnabled(showAlert);
    }
    if (showAlert) {
      const pulse = 0.85 + Math.sin(this.animTime * 10) * 0.25;
      rig.alertPip.scaling.setAll(pulse);
      const isPursuit = officer.alertState === "pursuit";
      if (rig.lastAlertPursuit !== isPursuit) {
        rig.lastAlertPursuit = isPursuit;
        rig.alertPipMat.emissiveColor.copyFrom(isPursuit ? COLOR_ALERT_RED : COLOR_ALERT_AMBER);
      }
    }
  }

  private resolveViewmodelKind(
    snapshot: ScheduleOneSnapshot,
    selectedItem: InventoryItem | null,
  ): ViewmodelKind {
    if (snapshot.activeOverlay === "phone") {
      return "phone";
    }
    if (!selectedItem) {
      return "empty";
    }
    if (selectedItem.id === "tool:watering-can") {
      return "watering-can";
    }
    if (selectedItem.id === "tool:trim-shears") {
      return "trim-shears";
    }
    if (selectedItem.category === "soil") {
      return "soil";
    }
    if (selectedItem.category === "seed") {
      return "seed";
    }
    if (selectedItem.category === "ingredient") {
      return "ingredient";
    }
    if (selectedItem.category === "skateboard") {
      return "skateboard-held";
    }
    if (selectedItem.packageType === "jar" || selectedItem.id === "pkg:jar") {
      return "jar";
    }
    return "baggie";
  }

  private syncViewmodel(snapshot: ScheduleOneSnapshot): void {
    const showViewmodel = snapshot.mode === "playing";
    if (this.viewmodelRoot.isEnabled() !== showViewmodel) {
      this.viewmodelRoot.setEnabled(showViewmodel);
    }
    if (!showViewmodel) {
      return;
    }

    const selectedItem = snapshot.hotbar[snapshot.selectedSlot] ?? null;
    const nextKind = this.resolveViewmodelKind(snapshot, selectedItem);

    if (nextKind !== this.activeViewmodelKind) {
      this.vmNodes.get(this.activeViewmodelKind)?.setEnabled(false);
      this.vmNodes.get(nextKind)?.setEnabled(true);
      this.activeViewmodelKind = nextKind;
    }

    if (selectedItem && selectedItem.colorHex !== this.lastVmColorHex) {
      this.lastVmColorHex = selectedItem.colorHex;
      setColorFromHex(selectedItem.colorHex, SCRATCH_COLOR);
      this.vmTintMat.diffuseColor.copyFrom(SCRATCH_COLOR);
      this.vmBudMat.diffuseColor.copyFrom(SCRATCH_COLOR);
    }

    // View-bob & action animations
    const speedFactor = Math.min(1, snapshot.playerSpeed / 7.2);
    const bobX = Math.cos(snapshot.viewBobPhase) * 0.014 * speedFactor;
    const bobY = Math.abs(Math.sin(snapshot.viewBobPhase)) * 0.016 * speedFactor;

    let actionPosX = 0;
    let actionPosY = 0;
    let actionPosZ = 0;
    let actionRotX = 0;
    let actionRotZ = 0;

    if (snapshot.viewActionTimer > 0) {
      const pulse = Math.sin(snapshot.viewActionTimer * 18.0);
      if (snapshot.viewActionKind === "water") {
        actionPosX = -0.06;
        actionPosY = -0.02;
        actionPosZ = 0.08;
        actionRotX = 0.62 + pulse * 0.08;
        actionRotZ = 0.24;
      } else if (snapshot.viewActionKind === "trim") {
        actionPosX = -0.04;
        actionPosZ = 0.07;
        actionRotX = 0.16 + Math.abs(pulse) * 0.22;
        actionRotZ = pulse * 0.18;
      } else if (snapshot.viewActionKind === "soil") {
        actionPosX = -0.05;
        actionPosZ = 0.06;
        actionRotX = 0.55;
      } else if (snapshot.viewActionKind === "handoff") {
        actionPosX = -0.08;
        actionPosY = 0.03;
        actionPosZ = 0.14;
        actionRotX = -0.18;
      }
    }

    if (nextKind === "phone") {
      // Subtle phone bezel low at center-bottom while phone UI overlay is open
      this.handItemRoot.position.set(0, -0.34, 0.42);
      this.handItemRoot.rotation.set(-0.22, 0, 0);
    } else {
      this.handItemRoot.position.set(
        0.28 + bobX + actionPosX,
        -0.23 - bobY + actionPosY,
        0.48 + actionPosZ,
      );
      this.handItemRoot.rotation.set(actionRotX, -0.14, actionRotZ);
    }

    // Skateboard nose peeking cleanly at bottom-center when riding!
    const showSkate = snapshot.ridingSkateboard && snapshot.activeOverlay === "none";
    if (this.skateDeckRoot.isEnabled() !== showSkate) {
      this.skateDeckRoot.setEnabled(showSkate);
    }
    if (showSkate) {
      const carve = Math.sin(snapshot.viewBobPhase * 0.65) * 0.075 * speedFactor;
      const bounce = Math.sin(snapshot.viewBobPhase * 2.0) * 0.012 * speedFactor;
      this.skateDeckRoot.position.set(0, -0.44 + bounce, 0.72);
      this.skateDeckRoot.rotation.set(0.24, 0, carve);
    }
  }

  private syncParticles(dt: number): void {
    for (const slot of this.particles) {
      if (!slot.active) {
        continue;
      }
      slot.age += dt;
      if (slot.age >= slot.lifetime) {
        slot.active = false;
        slot.mesh.setEnabled(false);
        continue;
      }
      slot.vy -= slot.gravity * dt;
      slot.x += slot.vx * dt;
      slot.y += slot.vy * dt;
      slot.z += slot.vz * dt;
      if (slot.y < 0.04) {
        slot.y = 0.04;
        slot.vy *= -0.25;
      }
      const lifeRatio = 1 - slot.age / slot.lifetime;
      slot.mesh.position.set(slot.x, slot.y, slot.z);
      slot.mesh.rotation.y += dt * 4.5;
      slot.mesh.scaling.setAll(slot.scale * (0.4 + lifeRatio * 0.6));
    }
  }

  getStats(): ScheduleOneEntitiesStats {
    let activeParticles = 0;
    for (const p of this.particles) {
      if (p.active) {
        activeParticles += 1;
      }
    }
    return {
      potCount: this.potRigs.length,
      visibleCustomerCount: this.lastVisibleCustomers,
      mutatedCustomerCount: this.lastMutatedCustomers,
      policeOfficerCount: this.officerRigs.size,
      activeParticles,
      activeViewmodelKind: this.activeViewmodelKind,
    };
  }

  dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;

    for (const pot of this.potRigs) {
      pot.rackInstance?.dispose();
      pot.plantInstance?.dispose();
      for (const fb of pot.rackFallbacks) {
        if (!fb.isDisposed()) fb.dispose();
      }
      for (const fb of pot.plantFallbacks) {
        if (!fb.isDisposed()) fb.dispose();
      }
      pot.root.dispose();
    }
    this.potRigs.length = 0;

    for (const st of this.stationRigs) {
      st.instance?.dispose();
      for (const fb of st.fallbacks) {
        if (!fb.isDisposed()) fb.dispose();
      }
      st.root.dispose();
    }
    this.stationRigs.length = 0;

    for (const rig of this.customerRigs.values()) {
      rig.root.dispose();
    }
    this.customerRigs.clear();

    for (const rig of this.officerRigs.values()) {
      rig.root.dispose();
    }
    this.officerRigs.clear();

    if (this.cruiserRig) {
      this.cruiserRig.instance?.dispose();
      for (const fb of this.cruiserRig.fallbacks) {
        if (!fb.isDisposed()) fb.dispose();
      }
      this.cruiserRig.fallbacks = [];
      this.cruiserRig.root.dispose();
      this.cruiserRig = null;
    }

    this.vmWaterCanInstance?.dispose();
    this.vmShearsInstance?.dispose();
    this.vmSkateHeldInstance?.dispose();
    this.vmSkateRideInstance?.dispose();
    this.vmWaterCanFallbacks = [];
    this.vmShearsFallbacks = [];
    this.vmSkateHeldFallbacks = [];
    this.vmSkateRideFallbacks = [];
    this.vmNodes.clear();
    this.viewmodelRoot.dispose();

    for (const mesh of this.meshes) {
      if (!mesh.isDisposed()) {
        mesh.dispose();
      }
    }
    this.meshes.length = 0;
    this.particles.length = 0;

    for (const mats of this.fallbackMaterials.values()) {
      for (const mat of mats) {
        mat.dispose();
      }
    }
    this.fallbackMaterials.clear();

    for (const mat of this.materials) {
      mat.dispose();
    }
    this.materials.length = 0;

    this.entitiesRoot.dispose();
  }
}
