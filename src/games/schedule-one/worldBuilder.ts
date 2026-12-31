import { DirectionalLight } from "@babylonjs/core/Lights/directionalLight";
import { HemisphericLight } from "@babylonjs/core/Lights/hemisphericLight";
import { PointLight } from "@babylonjs/core/Lights/pointLight";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { Color3, Color4 } from "@babylonjs/core/Maths/math.color";
import { Matrix, Quaternion, Vector3 } from "@babylonjs/core/Maths/math.vector";
import { CreateBox } from "@babylonjs/core/Meshes/Builders/boxBuilder";
import { CreateCylinder } from "@babylonjs/core/Meshes/Builders/cylinderBuilder";
import { CreateGround } from "@babylonjs/core/Meshes/Builders/groundBuilder";
import { CreateTorus } from "@babylonjs/core/Meshes/Builders/torusBuilder";
import type { Mesh } from "@babylonjs/core/Meshes/mesh";
import "@babylonjs/core/Meshes/thinInstanceMesh";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import { Scene } from "@babylonjs/core/scene";
import type { ModelInstance } from "../../shared/modelAssets.ts";
import {
  AFTERNOON_START_MINUTE,
  CURFEW_START_MINUTE,
  DAY_START_MINUTE,
  DUSK_START_MINUTE,
} from "./constants.ts";
import type { ScheduleOneModelCatalog, ScheduleOneModelId } from "./modelCatalog.ts";
import {
  ATM_KIOSK_SPOT,
  DEAD_DROP_SPOTS,
  MOTEL_BED_SPOT,
  SHOP_COUNTER_SPOT,
  SWEATSHOP_DOOR_SPOT,
} from "./townLayout.ts";
import type { ScheduleOneSnapshot } from "./types.ts";

interface PropSlot {
  readonly id: string;
  readonly modelId: ScheduleOneModelId;
  readonly root: TransformNode;
  readonly scale: number;
  instance: ModelInstance | null;
  fallbackMeshes: Mesh[];
  usingCompiled: boolean;
}

interface DeadDropVisual {
  readonly id: string;
  readonly x: number;
  readonly z: number;
  readonly statusMat: StandardMaterial;
  readonly beamMesh: Mesh;
  readonly ringMesh: Mesh;
  lastState: "idle" | "pending" | "ready" | null;
}

interface LightingKeyframe {
  readonly minute: number;
  readonly sky: Color3;
  readonly fog: Color3;
  readonly fogStart: number;
  readonly fogEnd: number;
  readonly hemiDiffuse: Color3;
  readonly hemiGround: Color3;
  readonly hemiIntensity: number;
  readonly sunDir: Vector3;
  readonly sunColor: Color3;
  readonly sunIntensity: number;
  readonly nightFactor: number;
}

const LIGHTING_KEYFRAMES: readonly LightingKeyframe[] = [
  {
    // 07:00 Morning — crisp Pacific NW daylight
    minute: DAY_START_MINUTE,
    sky: Color3.FromHexString("#86bce8"),
    fog: Color3.FromHexString("#a9cde8"),
    fogStart: 42,
    fogEnd: 132,
    hemiDiffuse: Color3.FromHexString("#e8f2ff"),
    hemiGround: Color3.FromHexString("#535a58"),
    hemiIntensity: 0.78,
    sunDir: new Vector3(-0.52, -0.76, -0.38).normalize(),
    sunColor: Color3.FromHexString("#fff5df"),
    sunIntensity: 0.92,
    nightFactor: 0,
  },
  {
    // 12:00 Afternoon — warm peach-lavender Pacific NW haze
    minute: AFTERNOON_START_MINUTE,
    sky: Color3.FromHexString("#b8b9d0"),
    fog: Color3.FromHexString("#d9c5b8"),
    fogStart: 38,
    fogEnd: 122,
    hemiDiffuse: Color3.FromHexString("#f5e8de"),
    hemiGround: Color3.FromHexString("#5c524b"),
    hemiIntensity: 0.74,
    sunDir: new Vector3(-0.28, -0.84, -0.46).normalize(),
    sunColor: Color3.FromHexString("#ffe6c4"),
    sunIntensity: 0.96,
    nightFactor: 0.08,
  },
  {
    // 18:00 Dusk — amber-peach Gas-Mart sunset
    minute: DUSK_START_MINUTE,
    sky: Color3.FromHexString("#d98b5f"),
    fog: Color3.FromHexString("#b37868"),
    fogStart: 30,
    fogEnd: 108,
    hemiDiffuse: Color3.FromHexString("#f4b183"),
    hemiGround: Color3.FromHexString("#3a3447"),
    hemiIntensity: 0.54,
    sunDir: new Vector3(0.68, -0.34, -0.65).normalize(),
    sunColor: Color3.FromHexString("#ff9852"),
    sunIntensity: 0.78,
    nightFactor: 0.65,
  },
  {
    // 21:00 Curfew Night — deep moody navy with glowing neon & sodium streetlamps
    minute: CURFEW_START_MINUTE,
    sky: Color3.FromHexString("#0c1220"),
    fog: Color3.FromHexString("#11192b"),
    fogStart: 22,
    fogEnd: 88,
    hemiDiffuse: Color3.FromHexString("#32456e"),
    hemiGround: Color3.FromHexString("#161b29"),
    hemiIntensity: 0.36,
    sunDir: new Vector3(0.42, -0.78, 0.46).normalize(),
    sunColor: Color3.FromHexString("#88a8e6"),
    sunIntensity: 0.34,
    nightFactor: 1.0,
  },
  {
    // 04:00 Late Night Freeze — holds night look cleanly
    minute: 1680,
    sky: Color3.FromHexString("#0a0f1c"),
    fog: Color3.FromHexString("#101728"),
    fogStart: 22,
    fogEnd: 88,
    hemiDiffuse: Color3.FromHexString("#2f4168"),
    hemiGround: Color3.FromHexString("#141926"),
    hemiIntensity: 0.34,
    sunDir: new Vector3(0.42, -0.78, 0.46).normalize(),
    sunColor: Color3.FromHexString("#82a2e0"),
    sunIntensity: 0.32,
    nightFactor: 1.0,
  },
];

// Scratch objects to ensure zero per-frame allocations in sync()
const SCRATCH_SKY = new Color3();
const SCRATCH_FOG = new Color3();
const SCRATCH_HEMI_DIFF = new Color3();
const SCRATCH_HEMI_GND = new Color3();
const SCRATCH_SUN_COL = new Color3();
const SCRATCH_SUN_DIR = new Vector3();

const COLOR_BLACK = new Color3(0, 0, 0);
const COLOR_DROP_IDLE = Color3.FromHexString("#334155");
const COLOR_DROP_PENDING = Color3.FromHexString("#f59e0b");
const COLOR_DROP_READY = Color3.FromHexString("#22c55e");
const COLOR_DOOR_LOCKED = Color3.FromHexString("#ef4444");
const COLOR_DOOR_OPEN = Color3.FromHexString("#22c55e");
const COLOR_BEACON_DEAL = Color3.FromHexString("#22c55e");
const COLOR_BEACON_DROP = Color3.FromHexString("#38bdf8");
const COLOR_LAMP_DAY = Color3.FromHexString("#52525b");
const COLOR_LAMP_NIGHT = Color3.FromHexString("#fbbf24");
const COLOR_WINDOW_DAY = Color3.FromHexString("#334155");
const COLOR_WINDOW_NIGHT = Color3.FromHexString("#fef08a");
const COLOR_SIREN_RED = Color3.FromHexString("#ff2e2e");
const COLOR_SIREN_BLUE = Color3.FromHexString("#2563eb");
const COLOR_AMBER_ACCENT = Color3.FromHexString("#f59e0b");
const COLOR_PURPLE_LED = Color3.FromHexString("#d946ef");

const ZERO_SPEC = new Color3(0.08, 0.08, 0.08);
const IDENTITY_QUAT = Quaternion.Identity();

export interface ZoneLightState {
  readonly isNight: boolean;
  readonly purpleLightOn: boolean;
  readonly accentLightOn: boolean;
}

interface StreetLampCoord {
  readonly x: number;
  readonly z: number;
  readonly yaw: number;
}

const STREET_LAMPS: readonly StreetLampCoord[] = [
  { x: -22.2, z: -8.0, yaw: Math.PI / 2 },
  { x: -22.2, z: 6.0, yaw: Math.PI / 2 },
  { x: -22.2, z: 18.0, yaw: Math.PI / 2 },
  { x: -13.5, z: -15.6, yaw: 0 },
  { x: 4.0, z: -15.6, yaw: 0 },
  { x: 12.6, z: -6.0, yaw: Math.PI / 2 },
  { x: 12.6, z: 8.0, yaw: Math.PI / 2 },
  { x: 20.2, z: 4.0, yaw: -Math.PI / 2 },
  { x: -6.0, z: 20.8, yaw: Math.PI },
  { x: 10.0, z: 20.8, yaw: Math.PI },
];

interface PineTreeCoord {
  readonly x: number;
  readonly z: number;
  readonly scale: number;
  readonly yaw: number;
}

const PINE_TREE_PLACEMENTS: readonly PineTreeCoord[] = [
  // North bank beyond overpass
  { x: -50, z: 54, scale: 1.15, yaw: 0.4 },
  { x: -42, z: 56, scale: 1.3, yaw: 1.2 },
  { x: -26, z: 55, scale: 1.1, yaw: 2.1 },
  { x: -18, z: 57, scale: 1.25, yaw: 0.9 },
  { x: -4, z: 56, scale: 1.2, yaw: 2.7 },
  { x: 6, z: 55, scale: 1.35, yaw: 1.8 },
  { x: 22, z: 56, scale: 1.15, yaw: 0.3 },
  { x: 30, z: 55, scale: 1.28, yaw: 2.5 },
  { x: 46, z: 55, scale: 1.2, yaw: 1.4 },
  { x: 54, z: 50, scale: 1.12, yaw: 0.7 },
  // West hillside behind Motel
  { x: -51, z: 32, scale: 1.18, yaw: 1.5 },
  { x: -50, z: 16, scale: 1.24, yaw: 2.9 },
  { x: -51, z: -2, scale: 1.1, yaw: 0.6 },
  { x: -50, z: -20, scale: 1.28, yaw: 2.0 },
  { x: -49, z: -36, scale: 1.16, yaw: 1.1 },
  // South border
  { x: -34, z: -44, scale: 1.2, yaw: 0.2 },
  { x: -12, z: -45, scale: 1.12, yaw: 2.3 },
  { x: 8, z: -44, scale: 1.26, yaw: 1.7 },
  { x: 32, z: -45, scale: 1.18, yaw: 0.8 },
  { x: 50, z: -42, scale: 1.22, yaw: 2.6 },
  // East hillside behind Gas-Mart & Sweatshop
  { x: 52, z: -24, scale: 1.2, yaw: 1.9 },
  { x: 52, z: -6, scale: 1.15, yaw: 0.5 },
  { x: 52, z: 14, scale: 1.3, yaw: 2.8 },
  { x: 52, z: 32, scale: 1.18, yaw: 1.0 },
  // Interior decorative pines near Taco Ticklers & canal (matching 01-town-overview)
  { x: -24, z: 32, scale: 0.92, yaw: 0.9 },
  { x: 20, z: 34, scale: 0.96, yaw: 2.2 },
];

export interface ScheduleOneWorldBuilderOptions {
  readonly deferBuild?: boolean;
}

export class ScheduleOneWorldBuilder {
  private readonly scene: Scene;
  private readonly catalog: ScheduleOneModelCatalog;
  private readonly worldRoot: TransformNode;
  private readonly materials: StandardMaterial[] = [];
  private readonly propFallbackMaterials = new Map<ScheduleOneModelId, StandardMaterial[]>();
  private readonly meshes: Mesh[] = [];
  private readonly propSlots: PropSlot[] = [];
  private readonly deadDropVisuals: DeadDropVisual[] = [];

  // 4-Light Babylon budget (never exceeds 4 enabled lights simultaneously)
  private readonly hemiLight: HemisphericLight;
  private readonly sunLight: DirectionalLight;
  private readonly purpleGrowLight: PointLight;
  private readonly nightAccentLight: PointLight;

  // Dynamic materials / animated meshes
  private readonly streetLampBulbMat: StandardMaterial;
  private readonly streetLampConeMat: StandardMaterial;
  private readonly streetLampConesRoot: TransformNode;
  private readonly warmWindowMat: StandardMaterial;
  private sweatshopDoorMesh: Mesh | null = null;
  private readonly sweatshopDoorStatusMat: StandardMaterial;
  private waypointRoot: TransformNode | null = null;
  private readonly waypointBeamMat: StandardMaterial;
  private waypointDiamond: Mesh | null = null;

  private animTime = 0;
  private doorOpenAlpha = 0;
  private lastDoorY = 1.35;
  private lastDoorUnlocked: boolean | null = null;
  private lastLightingMinute = -1;
  private lastWaypointKind: "none" | "drop" | "deal" = "none";
  private isNightCached = false;
  private built = false;
  private disposed = false;

  constructor(
    scene: Scene,
    catalog: ScheduleOneModelCatalog,
    options: ScheduleOneWorldBuilderOptions = {},
  ) {
    this.scene = scene;
    this.catalog = catalog;
    this.worldRoot = new TransformNode("hyland-point-world", scene);

    // Configure linear fog for Pacific NW haze
    scene.fogMode = Scene.FOGMODE_LINEAR;
    scene.fogStart = 42;
    scene.fogEnd = 132;
    scene.fogColor = Color3.FromHexString("#a9cde8");
    scene.clearColor = new Color4(0.525, 0.737, 0.91, 1);

    // 1. Hemispheric Ambient Light
    this.hemiLight = new HemisphericLight("hyland-hemi", new Vector3(0.15, 1, 0.1), scene);
    this.hemiLight.intensity = 0.78;

    // 2. Directional Sun / Moon Light
    this.sunLight = new DirectionalLight(
      "hyland-sun",
      new Vector3(-0.52, -0.76, -0.38).normalize(),
      scene,
    );
    this.sunLight.intensity = 0.92;

    // 3. Dynamic Interior Purple LED Grow Light (moves between Motel Room #1 & Sweatshop; disabled far outdoors)
    this.purpleGrowLight = new PointLight(
      "hyland-purple-grow-led",
      new Vector3(-37.4, 2.15, -8.0),
      scene,
    );
    this.purpleGrowLight.diffuse = COLOR_PURPLE_LED.clone();
    this.purpleGrowLight.specular = COLOR_PURPLE_LED.clone();
    this.purpleGrowLight.range = 11.5;
    this.purpleGrowLight.intensity = 1.65;

    // 4. Dynamic Night / Police Accent Light (disabled during daytime!)
    this.nightAccentLight = new PointLight("hyland-night-accent", new Vector3(-24, 3.8, -8), scene);
    this.nightAccentLight.diffuse = COLOR_AMBER_ACCENT.clone();
    this.nightAccentLight.specular = COLOR_BLACK.clone();
    this.nightAccentLight.range = 18;
    this.nightAccentLight.intensity = 0;
    this.nightAccentLight.setEnabled(false);

    // Shared dynamic materials
    this.streetLampBulbMat = this.makeEmissiveMat("streetlamp-bulb", "#52525b");
    this.streetLampConeMat = this.makeEmissiveMat("streetlamp-cone", "#fbbf24");
    this.streetLampConeMat.alpha = 0.14;
    this.streetLampConeMat.backFaceCulling = false;
    this.streetLampConesRoot = new TransformNode("streetlamp-cones-root", scene);
    this.streetLampConesRoot.parent = this.worldRoot;
    this.streetLampConesRoot.computeWorldMatrix(true);
    this.streetLampConesRoot.freezeWorldMatrix();
    this.streetLampConesRoot.setEnabled(false);

    this.warmWindowMat = this.makeEmissiveMat("warm-window", "#334155");

    this.sweatshopDoorStatusMat = this.makeEmissiveMat("sweatshop-door-status", "#ef4444");
    this.waypointBeamMat = this.makeEmissiveMat("waypoint-beam", "#22c55e");
    this.waypointBeamMat.alpha = 0.38;
    this.waypointBeamMat.backFaceCulling = false;

    if (!options.deferBuild) {
      this.build();
    }
  }

  public build(): void {
    if (this.disposed || this.built) {
      return;
    }
    this.built = true;

    // Build all Hyland Point static & dynamic landmarks
    this.buildGroundRoadsAndSidewalks();
    this.buildCanalAndOverpass();
    this.buildMountainBackdrop();
    this.buildMotelAndRoomOne();
    this.buildTacoTicklersAndSkatePark();
    this.buildGasMartAndHardware();
    this.sweatshopDoorMesh = this.buildSweatshop();
    this.buildDeadDrops();
    this.buildStreetLampsAndUtilityPoles();
    this.buildCompiledPropSlots();

    // Floating 3D Waypoint Beacon (for active deal meetup or ready dead drop)
    const { root, diamond } = this.buildWaypointBeacon();
    this.waypointRoot = root;
    this.waypointDiamond = diamond;
    this.waypointRoot.setEnabled(false);

    // Upgrade any already-loaded compiled .glb props immediately
    this.refreshCompiledModels();
  }

  private makeMat(
    name: string,
    hex: string,
    maxLights = 2,
    specular = ZERO_SPEC,
  ): StandardMaterial {
    const mat = new StandardMaterial(`wmat-${name}`, this.scene);
    mat.diffuseColor = Color3.FromHexString(hex);
    mat.specularColor = specular.clone();
    mat.maxSimultaneousLights = maxLights;
    this.materials.push(mat);
    return mat;
  }

  private makeEmissiveMat(name: string, hex: string, freeze = false): StandardMaterial {
    const mat = new StandardMaterial(`wemat-${name}`, this.scene);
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

  private createRawMat(
    name: string,
    hex: string,
    maxLights = 2,
    specular = ZERO_SPEC,
  ): StandardMaterial {
    const mat = new StandardMaterial(`wmat-${name}`, this.scene);
    mat.diffuseColor = Color3.FromHexString(hex);
    mat.specularColor = specular.clone();
    mat.maxSimultaneousLights = maxLights;
    return mat;
  }

  private createRawEmissiveMat(name: string, hex: string, freeze = true): StandardMaterial {
    const mat = new StandardMaterial(`wemat-${name}`, this.scene);
    mat.diffuseColor = COLOR_BLACK.clone();
    mat.specularColor = COLOR_BLACK.clone();
    mat.emissiveColor = Color3.FromHexString(hex);
    mat.disableLighting = true;
    if (freeze) {
      mat.freeze();
    }
    return mat;
  }

  private registerStaticMesh(mesh: Mesh, freeze = true): Mesh {
    mesh.parent = this.worldRoot;
    mesh.isPickable = false;
    if (freeze) {
      mesh.computeWorldMatrix(true);
      mesh.freezeWorldMatrix();
    }
    this.meshes.push(mesh);
    return mesh;
  }

  private createStaticBox(
    name: string,
    w: number,
    h: number,
    d: number,
    x: number,
    y: number,
    z: number,
    mat: StandardMaterial,
    rotY = 0,
    rotX = 0,
    rotZ = 0,
  ): Mesh {
    const mesh = CreateBox(name, { width: w, height: h, depth: d }, this.scene);
    mesh.position.set(x, y, z);
    mesh.rotation.set(rotX, rotY, rotZ);
    mesh.material = mat;
    return this.registerStaticMesh(mesh, true);
  }

  private createThinInstancedBoxes(
    name: string,
    w: number,
    h: number,
    d: number,
    mat: StandardMaterial,
    transforms: readonly {
      readonly x: number;
      readonly y: number;
      readonly z: number;
      readonly rotY?: number;
      readonly sx?: number;
      readonly sy?: number;
      readonly sz?: number;
    }[],
    cullable = false,
  ): Mesh {
    const base = CreateBox(name, { width: w, height: h, depth: d }, this.scene);
    base.material = mat;
    base.isPickable = false;
    base.parent = this.worldRoot;
    base.alwaysSelectAsActiveMesh = !cullable;

    const buffer = new Float32Array(transforms.length * 16);
    const scale = new Vector3();
    const pos = new Vector3();
    const quat = new Quaternion();
    const mat4 = new Matrix();

    for (let i = 0; i < transforms.length; i += 1) {
      const t = transforms[i];
      if (!t) {
        continue;
      }
      scale.set(t.sx ?? 1, t.sy ?? 1, t.sz ?? 1);
      pos.set(t.x, t.y, t.z);
      if (t.rotY) {
        Quaternion.FromEulerAnglesToRef(0, t.rotY, 0, quat);
      } else {
        quat.copyFrom(IDENTITY_QUAT);
      }
      Matrix.ComposeToRef(scale, quat, pos, mat4);
      mat4.copyToArray(buffer, i * 16);
    }

    base.thinInstanceSetBuffer("matrix", buffer, 16, true);
    base.computeWorldMatrix(true);
    if (cullable) {
      base.thinInstanceRefreshBoundingInfo(true);
    }
    base.freezeWorldMatrix();
    this.meshes.push(base);
    return base;
  }

  private buildGroundRoadsAndSidewalks(): void {
    const grassMat = this.makeMat("ground-grass", "#354b35", 2);
    const asphaltMat = this.makeMat("asphalt", "#252930", 3);
    const sidewalkMat = this.makeMat("sidewalk", "#8b929a", 3);
    const roadDashMat = this.makeEmissiveMat("road-dash", "#eab308", true);
    const crosswalkMat = this.makeMat("crosswalk", "#e2e8f0", 2);

    // Base outer terrain
    const ground = CreateGround("hyland-ground", { width: 170, height: 170 }, this.scene);
    ground.position.set(0, -0.02, 0);
    ground.material = grassMat;
    this.registerStaticMesh(ground, true);

    // Town concrete pad under central block
    this.createStaticBox("town-pad", 104, 0.04, 88, 0, -0.01, -2, sidewalkMat);

    // Main asphalt road loop (aligned with Police Cruiser loop x=-18..16, z=-12..18)
    // West avenue (x = -18.2, z in [-44, 38])
    this.createStaticBox("road-west", 6.8, 0.03, 82, -18.2, 0.005, -3, asphaltMat);
    // East avenue (x = 16.0, z in [-44, 38])
    this.createStaticBox("road-east", 6.8, 0.03, 82, 16.0, 0.005, -3, asphaltMat);
    // South boulevard (z = -12.0, x in [-46, 48])
    this.createStaticBox("road-south", 94, 0.032, 6.8, 1, 0.006, -12.0, asphaltMat);
    // North avenue (z = 17.5, x in [-46, 48])
    this.createStaticBox("road-north", 94, 0.032, 6.8, 1, 0.006, 17.5, asphaltMat);
    // Motel courtyard parking apron
    this.createStaticBox("motel-apron", 8.5, 0.028, 22, -23.5, 0.004, -10.0, asphaltMat);

    // Raised concrete sidewalks flanking key blocks
    this.createStaticBox("sw-motel-courtyard", 4.6, 0.08, 28, -25.6, 0.03, -10.5, sidewalkMat);
    this.createStaticBox("sw-taco-front", 28, 0.08, 2.2, 2.0, 0.03, 21.3, sidewalkMat);
    this.createStaticBox("sw-gasmart-apron", 11.5, 0.08, 22, 20.5, 0.03, -24.0, sidewalkMat);
    this.createStaticBox("sw-sweatshop-front", 3.5, 0.08, 18, 22.6, 0.03, 21.0, sidewalkMat);

    // Thin-instanced yellow dashed centerlines along all 4 streets
    const dashes: { x: number; y: number; z: number; rotY?: number }[] = [];
    for (let z = -38; z <= 34; z += 4.2) {
      if (Math.abs(z - -12) < 4 || Math.abs(z - 17.5) < 4) {
        continue;
      }
      dashes.push({ x: -18.2, y: 0.025, z });
      dashes.push({ x: 16.0, y: 0.025, z });
    }
    for (let x = -42; x <= 44; x += 4.2) {
      if (Math.abs(x - -18.2) < 4 || Math.abs(x - 16.0) < 4) {
        continue;
      }
      dashes.push({ x, y: 0.026, z: -12.0, rotY: Math.PI / 2 });
      dashes.push({ x, y: 0.026, z: 17.5, rotY: Math.PI / 2 });
    }
    this.createThinInstancedBoxes("road-dashes", 0.2, 0.012, 2.1, roadDashMat, dashes);

    // Thin-instanced white crosswalk bars at intersections
    const bars: { x: number; y: number; z: number; rotY?: number }[] = [];
    const intersections: readonly [number, number][] = [
      [-18.2, -12.0],
      [-18.2, 17.5],
      [16.0, -12.0],
      [16.0, 17.5],
    ];
    for (const [ix, iz] of intersections) {
      for (let offset = -2.2; offset <= 2.2; offset += 0.9) {
        bars.push({ x: ix + offset, y: 0.026, z: iz + 4.4 });
        bars.push({ x: ix + offset, y: 0.026, z: iz - 4.4 });
        bars.push({ x: ix + 4.4, y: 0.026, z: iz + offset, rotY: Math.PI / 2 });
        bars.push({ x: ix - 4.4, y: 0.026, z: iz + offset, rotY: Math.PI / 2 });
      }
    }
    this.createThinInstancedBoxes("crosswalk-bars", 0.42, 0.012, 1.8, crosswalkMat, bars);
  }

  private buildCanalAndOverpass(): void {
    const waterMat = this.makeMat("canal-water", "#244759", 2, new Color3(0.32, 0.36, 0.4));
    const quayMat = this.makeMat("canal-quay", "#706b65", 2);
    const woodPilingMat = this.makeMat("canal-piling", "#5a4232", 2);
    const railMat = this.makeMat("iron-rail", "#3a4046", 2);
    const deckMat = this.makeMat("overpass-deck", "#6b6661", 2);
    const greenSteelMat = this.makeMat("overpass-steel", "#556b52", 2);
    const pipeRedMat = this.makeMat("canal-pipe", "#9e3b2b", 2);

    // Canal channel running East-West at z = 39.5..45.5 (just south of Highway Overpass)
    this.createStaticBox("canal-water", 130, 0.04, 5.8, 0, -0.015, 42.5, waterMat);
    // Concrete canal embankments
    this.createStaticBox("canal-quay-south", 130, 0.24, 0.7, 0, 0.08, 39.3, quayMat);
    this.createStaticBox("canal-quay-north", 130, 0.24, 0.7, 0, 0.08, 45.7, quayMat);

    // Classic red drainage culvert pipe along canal north wall (homage to 03-dealing-dialogue.jpg)
    const pipe = CreateCylinder(
      "canal-drain-pipe",
      { diameter: 1.15, height: 1.2, tessellation: 10 },
      this.scene,
    );
    pipe.position.set(-8, 0.55, 45.2);
    pipe.rotation.x = Math.PI / 2;
    pipe.material = pipeRedMat;
    this.registerStaticMesh(pipe, true);

    // Wooden quay pilings & iron canal railings (thin-instanced!)
    const pilings: { x: number; y: number; z: number }[] = [];
    for (let x = -54; x <= 54; x += 4.5) {
      if (Math.abs(x) < 4 || Math.abs(x + 18.2) < 4 || Math.abs(x - 16.0) < 4) {
        continue;
      }
      pilings.push({ x, y: 0.32, z: 39.6 });
      pilings.push({ x, y: 0.32, z: 45.4 });
    }
    this.createThinInstancedBoxes("canal-pilings", 0.28, 0.72, 0.28, woodPilingMat, pilings, true);

    // Footbridges spanning the canal (Center pedestrian footbridge + West/East road bridges)
    const bridges: readonly { readonly x: number; readonly w: number }[] = [
      { x: -18.2, w: 7.4 },
      { x: 0.0, w: 4.8 },
      { x: 16.0, w: 7.4 },
    ];
    for (let i = 0; i < bridges.length; i += 1) {
      const b = bridges[i];
      if (!b) {
        continue;
      }
      this.createStaticBox(`canal-bridge-${String(i)}`, b.w, 0.24, 7.6, b.x, 0.08, 42.5, quayMat);
      // Side bridge handrails
      this.createStaticBox(
        `canal-bridge-rail-l-${String(i)}`,
        0.14,
        0.95,
        7.4,
        b.x - b.w * 0.48,
        0.65,
        42.5,
        railMat,
      );
      this.createStaticBox(
        `canal-bridge-rail-r-${String(i)}`,
        0.14,
        0.95,
        7.4,
        b.x + b.w * 0.48,
        0.65,
        42.5,
        railMat,
      );
    }

    // Elevated Northern Highway Overpass (z = 48..54, deck height y = 6.3m)
    this.createStaticBox("overpass-deck", 150, 0.72, 6.8, 0, 6.35, 51.0, deckMat);
    // Underside I-beam girders
    this.createStaticBox("overpass-girder-s", 150, 0.55, 0.45, 0, 5.75, 48.2, greenSteelMat);
    this.createStaticBox("overpass-girder-n", 150, 0.55, 0.45, 0, 5.75, 53.8, greenSteelMat);
    // Top safety parapet rails
    this.createStaticBox("overpass-rail-s", 150, 0.7, 0.22, 0, 7.05, 47.7, railMat);
    this.createStaticBox("overpass-rail-n", 150, 0.7, 0.22, 0, 7.05, 54.3, railMat);

    // 4 Green-steel support pillars matching townLayout.ts colliders (overpass-pillar-1..4)
    const pillarXs: readonly number[] = [-36, -12, 12, 36];
    for (let i = 0; i < pillarXs.length; i += 1) {
      const px = pillarXs[i];
      if (px === undefined) {
        continue;
      }
      // Concrete plinth matching collider [px-1, px+1] x [50, 52]
      this.createStaticBox(`overpass-plinth-${String(i)}`, 2.0, 0.8, 2.0, px, 0.4, 51.0, quayMat);
      // Twin green steel columns + cross-cap
      this.createStaticBox(
        `overpass-col-a-${String(i)}`,
        0.55,
        5.6,
        0.55,
        px,
        3.2,
        49.2,
        greenSteelMat,
      );
      this.createStaticBox(
        `overpass-col-b-${String(i)}`,
        0.55,
        5.6,
        0.55,
        px,
        3.2,
        52.8,
        greenSteelMat,
      );
      this.createStaticBox(
        `overpass-cap-${String(i)}`,
        1.1,
        0.65,
        6.4,
        px,
        5.55,
        51.0,
        greenSteelMat,
      );
    }
  }

  private buildMountainBackdrop(): void {
    const farPeakMat = this.makeMat("mountain-far", "#5f6f8a", 1);
    const midRidgeMat = this.makeMat("mountain-mid", "#47596e", 1);

    const peaks: readonly {
      readonly x: number;
      readonly z: number;
      readonly r: number;
      readonly h: number;
      readonly far: boolean;
    }[] = [
      { x: -62, z: 86, r: 28, h: 26, far: true },
      { x: -24, z: 94, r: 34, h: 36, far: true },
      { x: 12, z: 98, r: 38, h: 44, far: true },
      { x: 54, z: 88, r: 30, h: 30, far: true },
      { x: -86, z: 32, r: 26, h: 24, far: false },
      { x: -88, z: -26, r: 30, h: 28, far: false },
      { x: 88, z: 24, r: 28, h: 25, far: false },
      { x: 86, z: -32, r: 32, h: 28, far: false },
      { x: -28, z: -88, r: 34, h: 26, far: true },
      { x: 26, z: -90, r: 34, h: 28, far: true },
    ];

    for (let i = 0; i < peaks.length; i += 1) {
      const p = peaks[i];
      if (!p) {
        continue;
      }
      const cone = CreateCylinder(
        `mountain-peak-${String(i)}`,
        {
          diameterTop: 2.2,
          diameterBottom: p.r * 2,
          height: p.h,
          tessellation: 6,
        },
        this.scene,
      );
      cone.position.set(p.x, p.h * 0.5 - 1.5, p.z);
      cone.rotation.y = i * 0.65;
      cone.material = p.far ? farPeakMat : midRidgeMat;
      this.registerStaticMesh(cone, true);
    }
  }

  private buildMotelAndRoomOne(): void {
    const brickMat = this.makeMat("motel-brick", "#7c3a2d", 3);
    const woodWallMat = this.makeMat("motel-wood-wall", "#3a271f", 4);
    const woodFloorMat = this.makeMat("motel-wood-floor", "#452d21", 4);
    const ceilingMat = this.makeMat("motel-ceiling", "#261a15", 3);
    const roofMat = this.makeMat("motel-roof", "#23252a", 2);
    const whiteTrimMat = this.makeMat("motel-white-trim", "#e8edf2", 3);
    const darkDoorMat = this.makeMat("motel-door", "#1e1b18", 2);
    const neonRedMat = this.makeEmissiveMat("motel-neon-red", "#ff3b1f", true);
    const neonFrameMat = this.makeMat("motel-sign-frame", "#1f242b", 2);
    const mattressMat = this.makeMat("motel-mattress", "#f1f5f9", 4);
    const blanketMat = this.makeMat("motel-blanket", "#1d4ed8", 4);
    const soilBagMat = this.makeMat("soil-bag-green", "#2f6f3e", 4);
    const soilLabelMat = this.makeMat("soil-bag-label", "#fde68a", 4);
    const shelfMetalMat = this.makeMat("shelf-metal", "#64748b", 4);

    const wallH = 3.4;
    const halfH = wallH * 0.5;

    // --- Motel Room #1 Floor & Ceiling (x in [-41, -28], z in [-10, 2]) ---
    this.createStaticBox("motel-r1-floor", 13.0, 0.14, 12.0, -34.5, 0.05, -4.0, woodFloorMat);
    this.createStaticBox("motel-r1-ceiling", 13.4, 0.18, 12.4, -34.5, wallH, -4.0, ceilingMat);

    // Room #1 Perimeter Walls matching exact townLayout.ts colliders:
    // West wall: x in [-41.5, -41.0], z in [-10.5, 2.5]
    this.createStaticBox("motel-r1-wall-w-ext", 0.35, wallH, 13.0, -41.32, halfH, -4.0, brickMat);
    this.createStaticBox(
      "motel-r1-wall-w-int",
      0.16,
      wallH,
      12.4,
      -41.06,
      halfH,
      -4.0,
      woodWallMat,
    );
    // North wall: x in [-41.5, -27.5], z in [2.0, 2.5]
    this.createStaticBox("motel-r1-wall-n-ext", 14.0, wallH, 0.35, -34.5, halfH, 2.32, brickMat);
    this.createStaticBox("motel-r1-wall-n-int", 13.4, wallH, 0.16, -34.5, halfH, 2.06, woodWallMat);
    // South wall: x in [-41.5, -27.5], z in [-10.5, -10.0]
    this.createStaticBox("motel-r1-wall-s-ext", 14.0, wallH, 0.35, -34.5, halfH, -10.32, brickMat);
    this.createStaticBox(
      "motel-r1-wall-s-int",
      13.4,
      wallH,
      0.16,
      -34.5,
      halfH,
      -10.06,
      woodWallMat,
    );
    // East wall south segment: x in [-28.0, -27.5], z in [-10.5, -5.2]
    this.createStaticBox("motel-r1-wall-es-ext", 0.32, wallH, 5.3, -27.66, halfH, -7.85, brickMat);
    this.createStaticBox(
      "motel-r1-wall-es-int",
      0.18,
      wallH,
      5.1,
      -27.92,
      halfH,
      -7.85,
      woodWallMat,
    );
    // East wall north segment: x in [-28.0, -27.5], z in [-2.8, 2.5]
    this.createStaticBox("motel-r1-wall-en-ext", 0.32, wallH, 5.3, -27.66, halfH, -0.15, brickMat);
    this.createStaticBox(
      "motel-r1-wall-en-int",
      0.18,
      wallH,
      5.1,
      -27.92,
      halfH,
      -0.15,
      woodWallMat,
    );
    // East doorway header transom (z in [-5.2, -2.8], y in [2.5, 3.4])
    this.createStaticBox("motel-r1-door-header", 0.5, 0.9, 2.4, -27.75, 2.95, -4.0, brickMat);
    // Door frame trim around Room #1 open entrance
    this.createStaticBox("motel-r1-frame-s", 0.56, 2.5, 0.14, -27.75, 1.25, -5.16, whiteTrimMat);
    this.createStaticBox("motel-r1-frame-n", 0.56, 2.5, 0.14, -27.75, 1.25, -2.84, whiteTrimMat);
    this.createStaticBox("motel-r1-frame-t", 0.56, 0.14, 2.46, -27.75, 2.52, -4.0, whiteTrimMat);

    // Interior Room #1 Window (west wall subtle moonlight pane)
    this.createStaticBox("motel-r1-win-frame", 0.14, 1.1, 1.4, -40.96, 2.25, -7.8, whiteTrimMat);
    this.createStaticBox("motel-r1-win-glass", 0.08, 0.92, 1.22, -40.92, 2.25, -7.8, ceilingMat);

    // Motel Bed at MOTEL_BED_SPOT (-31.8, 0.12, 0.4)
    const bx = MOTEL_BED_SPOT.x;
    const bz = MOTEL_BED_SPOT.z;
    this.createStaticBox("motel-bed-frame", 2.1, 0.34, 1.5, bx, 0.29, bz, woodWallMat);
    this.createStaticBox("motel-bed-headboard", 0.18, 0.98, 1.56, bx + 1.0, 0.62, bz, woodWallMat);
    this.createStaticBox("motel-bed-mattress", 1.96, 0.26, 1.38, bx - 0.02, 0.58, bz, mattressMat);
    this.createStaticBox("motel-bed-blanket", 1.35, 0.28, 1.4, bx - 0.34, 0.6, bz, blanketMat);
    this.createStaticBox("motel-bed-pillow", 0.38, 0.16, 0.85, bx + 0.66, 0.78, bz, mattressMat);

    // Lenny's Soil Shelf inside Room #1 (west wall, x = -40.3, z = -4.6)
    this.createStaticBox("soil-shelf-frame-l", 0.5, 1.85, 0.08, -40.3, 1.02, -5.3, shelfMetalMat);
    this.createStaticBox("soil-shelf-frame-r", 0.5, 1.85, 0.08, -40.3, 1.02, -3.9, shelfMetalMat);
    for (const sy of [0.32, 0.95, 1.58]) {
      this.createStaticBox(
        `soil-shelf-plank-${String(sy)}`,
        0.54,
        0.05,
        1.48,
        -40.3,
        sy,
        -4.6,
        shelfMetalMat,
      );
    }
    for (const sy of [0.58, 1.21]) {
      this.createStaticBox(
        `soil-bag-${String(sy)}`,
        0.38,
        0.44,
        0.52,
        -40.28,
        sy,
        -4.88,
        soilBagMat,
      );
      this.createStaticBox(
        `soil-bag-lbl-${String(sy)}`,
        0.4,
        0.2,
        0.34,
        -40.26,
        sy,
        -4.88,
        soilLabelMat,
      );
      this.createStaticBox(
        `soil-bag2-${String(sy)}`,
        0.38,
        0.44,
        0.52,
        -40.28,
        sy,
        -4.28,
        soilBagMat,
      );
      this.createStaticBox(
        `soil-bag2-lbl-${String(sy)}`,
        0.4,
        0.2,
        0.34,
        -40.26,
        sy,
        -4.28,
        soilLabelMat,
      );
    }

    // --- Motel Office & South Rooms Wing (x in [-41.5, -27.5], z in [-24.0, -10.5]) ---
    this.createStaticBox("motel-office-body", 14.0, wallH, 13.5, -34.5, halfH, -17.25, brickMat);

    // Continuous Sloped Dark Shingled Roof over full Motel (z in [-24.5, 3.0])
    this.createStaticBox("motel-roof-main", 15.6, 0.65, 27.8, -34.2, wallH + 0.35, -10.75, roofMat);
    this.createStaticBox("motel-roof-ridge", 9.0, 0.72, 27.4, -34.5, wallH + 0.92, -10.75, roofMat);

    // Motel Front Porch Overhang, White Columns & Balusters (along East face x = -25.8)
    this.createStaticBox("motel-porch-canopy", 2.4, 0.16, 27.4, -26.5, 3.05, -10.75, whiteTrimMat);
    const columnZs: readonly number[] = [-23.4, -19.2, -15.0, -10.8, -6.2, -2.0, 2.0];
    const porchPosts: { x: number; y: number; z: number }[] = [];
    for (const cz of columnZs) {
      porchPosts.push({ x: -25.6, y: 1.55, z: cz });
    }
    this.createThinInstancedBoxes(
      "motel-porch-posts",
      0.18,
      2.98,
      0.18,
      whiteTrimMat,
      porchPosts,
      true,
    );

    // White porch railings between bays (leaving Room #1 doorway z in [-5.8, -2.2] clear!)
    const railSpans: readonly [number, number][] = [
      [-23.4, -19.2],
      [-19.2, -15.0],
      [-15.0, -10.8],
      [-10.8, -6.2],
      [-2.0, 2.0],
    ];
    for (let i = 0; i < railSpans.length; i += 1) {
      const span = railSpans[i];
      if (!span) {
        continue;
      }
      const len = span[1] - span[0];
      const midZ = (span[0] + span[1]) * 0.5;
      this.createStaticBox(
        `motel-rail-top-${String(i)}`,
        0.1,
        0.08,
        len,
        -25.6,
        0.92,
        midZ,
        whiteTrimMat,
      );
      this.createStaticBox(
        `motel-rail-bot-${String(i)}`,
        0.1,
        0.08,
        len,
        -25.6,
        0.24,
        midZ,
        whiteTrimMat,
      );
    }

    // South Wing Doors & Warm Lit Motel Windows (glow warm yellow at night!)
    const roomZs: readonly number[] = [-21.4, -17.2, -13.0];
    for (let i = 0; i < roomZs.length; i += 1) {
      const rz = roomZs[i];
      if (rz === undefined) {
        continue;
      }
      this.createStaticBox(
        `motel-door-${String(i)}`,
        0.1,
        2.2,
        1.05,
        -27.46,
        1.18,
        rz - 0.9,
        darkDoorMat,
      );
      this.createStaticBox(
        `motel-win-f-${String(i)}`,
        0.12,
        1.15,
        1.55,
        -27.45,
        1.65,
        rz + 0.75,
        whiteTrimMat,
      );
      this.createStaticBox(
        `motel-win-g-${String(i)}`,
        0.08,
        0.98,
        1.38,
        -27.41,
        1.65,
        rz + 0.75,
        this.warmWindowMat,
      );
    }

    // --- Iconic Glowing Red-Orange Neon Rooftop Sign: M O T E L ---
    // Mounted high on roof facing East (+X) so it shines across the town at night (05-motel-night.jpg)
    const signX = -27.4;
    const signY = 4.95;
    this.createStaticBox("motel-sign-rail", 0.14, 0.14, 12.6, signX, 4.15, -10.5, neonFrameMat);
    for (const sz of [-16.0, -10.5, -5.0]) {
      this.createStaticBox(
        `motel-sign-post-${String(sz)}`,
        0.14,
        0.9,
        0.14,
        signX,
        3.8,
        sz,
        neonFrameMat,
      );
    }
    this.buildNeonMotelLetters(signX + 0.08, signY, -10.5, neonRedMat);

    // Glowing Red "OFFICE" projecting sign on south wing corner
    this.createStaticBox("motel-office-sign-box", 0.22, 0.62, 1.9, -25.4, 2.75, -11.8, neonRedMat);
    this.createStaticBox(
      "motel-office-sign-trim",
      0.26,
      0.7,
      1.98,
      -25.44,
      2.75,
      -11.8,
      neonFrameMat,
    );
  }

  private buildNeonMotelLetters(
    x: number,
    centerY: number,
    centerZ: number,
    mat: StandardMaterial,
  ): void {
    // 3D neon tube strokes spelling M - O - T - E - L along Z axis (facing +X)
    // Letters spaced 2.3m apart along Z from z = centerZ - 4.6 to centerZ + 4.6
    const t = 0.14; // tube thickness
    const h = 1.12; // letter height
    const w = 0.76; // letter width along Z
    const bars: {
      x: number;
      y: number;
      z: number;
      sx: number;
      sy: number;
      sz: number;
      rotY?: number;
    }[] = [];

    const addBar = (lz: number, ly: number, barH: number, barW: number, baseZ: number): void => {
      bars.push({
        x,
        y: centerY + ly,
        z: baseZ + lz,
        sx: t,
        sy: barH,
        sz: barW,
      });
    };

    // M (at -4.6)
    const zM = centerZ - 4.6;
    addBar(-w * 0.5, 0, h, t, zM);
    addBar(w * 0.5, 0, h, t, zM);
    addBar(-w * 0.22, h * 0.24, h * 0.44, t, zM);
    addBar(w * 0.22, h * 0.24, h * 0.44, t, zM);
    addBar(0, h * 0.04, t, w * 0.36, zM);

    // O (at -2.3)
    const zO = centerZ - 2.3;
    addBar(-w * 0.44, 0, h, t, zO);
    addBar(w * 0.44, 0, h, t, zO);
    addBar(0, h * 0.46, t, w * 0.9, zO);
    addBar(0, -h * 0.46, t, w * 0.9, zO);

    // T (at 0)
    const zT = centerZ;
    addBar(0, h * 0.46, t, w * 1.05, zT);
    addBar(0, -0.02, h, t, zT);

    // E (at +2.3)
    const zE = centerZ + 2.3;
    addBar(-w * 0.42, 0, h, t, zE);
    addBar(0, h * 0.46, t, w * 0.88, zE);
    addBar(-0.04, 0, t, w * 0.72, zE);
    addBar(0, -h * 0.46, t, w * 0.88, zE);

    // L (at +4.6)
    const zL = centerZ + 4.6;
    addBar(-w * 0.42, 0, h, t, zL);
    addBar(0, -h * 0.46, t, w * 0.88, zL);

    this.createThinInstancedBoxes("motel-neon-letters", 1, 1, 1, mat, bars, true);
  }

  private buildTacoTicklersAndSkatePark(): void {
    const tacoYellowMat = this.makeMat("taco-yellow", "#e6c843", 3);
    const tacoGreenRoofMat = this.makeMat("taco-green-roof", "#2d6a4f", 3);
    const brickPillarMat = this.makeMat("taco-brick-pillar", "#9e4736", 3);
    const concreteMat = this.makeMat("skate-concrete", "#7e858d", 3);
    const concreteDarkMat = this.makeMat("skate-coping", "#5b626a", 3);
    const railSteelMat = this.makeMat("skate-rail", "#cbd5e1", 3);
    const tacoShellMat = this.makeEmissiveMat("taco-emblem-shell", "#facc15", true);
    const tacoLettuceMat = this.makeEmissiveMat("taco-emblem-lettuce", "#22c55e", true);
    const tacoSalsaMat = this.makeEmissiveMat("taco-emblem-salsa", "#ef4444", true);
    const planterWoodMat = this.makeMat("planter-wood", "#6b4423", 2);
    const shrubMat = this.makeMat("planter-shrub", "#2d6a3e", 2);

    // --- Taco Ticklers Building (x in [-10, 12], z in [22, 36]) ---
    this.createStaticBox("taco-body", 22.0, 4.4, 14.0, 1.0, 2.2, 29.0, tacoYellowMat);
    // Green standing-seam parapet / fascia roof (matching 01-town-overview.jpg)
    this.createStaticBox("taco-roof-fascia", 22.6, 1.25, 14.6, 1.0, 4.75, 29.0, tacoGreenRoofMat);
    this.createStaticBox("taco-roof-deck", 21.8, 0.3, 13.8, 1.0, 5.2, 29.0, concreteDarkMat);

    // 4 Chunky Red-Brick Corner & Front Pillars with stone caps
    const pillarCoords: readonly [number, number][] = [
      [-9.8, 22.2],
      [2.2, 22.2],
      [11.8, 22.2],
      [-9.8, 35.8],
      [11.8, 35.8],
    ];
    for (let i = 0; i < pillarCoords.length; i += 1) {
      const c = pillarCoords[i];
      if (!c) {
        continue;
      }
      this.createStaticBox(
        `taco-pillar-${String(i)}`,
        1.45,
        5.55,
        1.45,
        c[0],
        2.775,
        c[1],
        brickPillarMat,
      );
      this.createStaticBox(
        `taco-pillar-cap-${String(i)}`,
        1.68,
        0.24,
        1.68,
        c[0],
        5.62,
        c[1],
        concreteMat,
      );
    }

    // Storefront glass windows facing South (z = 21.95)
    this.createStaticBox("taco-win-l", 8.8, 2.1, 0.14, -3.8, 1.85, 21.95, this.warmWindowMat);
    this.createStaticBox("taco-win-r", 6.6, 2.1, 0.14, 7.0, 1.85, 21.95, this.warmWindowMat);

    // Iconic Glowing Rooftop Taco Emblem
    const tacoShell = CreateCylinder(
      "taco-rooftop-shell",
      { diameter: 3.1, height: 0.45, tessellation: 14 },
      this.scene,
    );
    tacoShell.position.set(7.5, 6.2, 23.0);
    tacoShell.rotation.x = Math.PI / 2;
    tacoShell.scaling.set(1.0, 1.0, 0.62);
    tacoShell.material = tacoShellMat;
    this.registerStaticMesh(tacoShell, true);
    this.createStaticBox("taco-emblem-lettuce", 2.5, 0.28, 0.56, 7.5, 6.95, 23.0, tacoLettuceMat);
    this.createStaticBox("taco-emblem-salsa", 2.0, 0.22, 0.52, 7.5, 7.15, 23.0, tacoSalsaMat);

    // --- Sunken Skate Park Plaza (x in [-14, 6], z in [-4, 14]) ---
    this.createStaticBox("skate-slab", 20.0, 0.08, 18.0, -4.0, 0.04, 5.0, concreteMat);
    // Low decorative coping curbs on corners (wide open entrances so skateboard rides freely)
    this.createStaticBox("skate-curb-nw", 5.5, 0.34, 0.55, -11.2, 0.19, 13.7, concreteDarkMat);
    this.createStaticBox("skate-curb-ne", 5.5, 0.34, 0.55, 3.2, 0.19, 13.7, concreteDarkMat);
    this.createStaticBox("skate-curb-sw", 5.5, 0.34, 0.55, -11.2, 0.19, -3.7, concreteDarkMat);
    this.createStaticBox("skate-curb-se", 5.5, 0.34, 0.55, 3.2, 0.19, -3.7, concreteDarkMat);

    // Rideable visual skate ramps (gentle angled banks on west & east sides + central grind box)
    this.createStaticBox(
      "skate-ramp-w",
      2.8,
      0.26,
      7.5,
      -12.2,
      0.28,
      5.0,
      concreteMat,
      0,
      0,
      -0.22,
    );
    this.createStaticBox("skate-ramp-e", 2.8, 0.26, 7.5, 4.2, 0.28, 5.0, concreteMat, 0, 0, 0.22);
    this.createStaticBox("skate-funbox", 3.6, 0.42, 2.2, -4.0, 0.24, 5.0, concreteDarkMat);
    this.createStaticBox("skate-grind-rail", 3.9, 0.07, 0.07, -4.0, 0.66, 5.0, railSteelMat);
    this.createStaticBox("skate-rail-leg-l", 0.08, 0.24, 0.08, -5.6, 0.52, 5.0, railSteelMat);
    this.createStaticBox("skate-rail-leg-r", 0.08, 0.24, 0.08, -2.4, 0.52, 5.0, railSteelMat);

    // Decorative wooden plaza planters
    const planters: readonly [number, number][] = [
      [-13.0, 14.5],
      [5.0, 14.5],
      [-13.0, -4.5],
      [5.0, -4.5],
    ];
    for (let i = 0; i < planters.length; i += 1) {
      const p = planters[i];
      if (!p) {
        continue;
      }
      this.createStaticBox(
        `planter-${String(i)}`,
        1.4,
        0.65,
        1.4,
        p[0],
        0.34,
        p[1],
        planterWoodMat,
      );
      this.createStaticBox(`shrub-${String(i)}`, 1.15, 0.6, 1.15, p[0], 0.86, p[1], shrubMat);
    }
  }

  private buildGasMartAndHardware(): void {
    const stuccoMat = this.makeMat("gasmart-stucco", "#d6cec2", 3);
    const stripeRedMat = this.makeMat("gasmart-red", "#d62828", 3);
    const stripeOrangeMat = this.makeMat("gasmart-orange", "#f77f00", 3);
    const stripeYellowMat = this.makeMat("gasmart-yellow", "#fcbf49", 3);
    const canopyDarkMat = this.makeMat("gasmart-canopy-dark", "#272b33", 3);
    const pumpWhiteMat = this.makeMat("pump-white", "#f1f5f9", 3);
    const counterWoodMat = this.makeMat("hardware-counter", "#6c4a32", 3);
    const signGlowMat = this.makeEmissiveMat("gasmart-sign-glow", "#facc15", true);
    const canopyLightMat = this.makeEmissiveMat("gasmart-canopy-light", "#fff7ed", true);

    // --- Main Gas-Mart & Hardware Building (x in [22, 44], z in [-34, -14]) ---
    this.createStaticBox("gasmart-body", 22.0, 4.2, 20.0, 33.0, 2.1, -24.0, stuccoMat);
    // Signature Red / Orange / Yellow horizontal fascia stripes (06-gas-mart-sunset.jpg)
    this.createStaticBox("gasmart-stripe-r", 22.5, 0.45, 20.5, 33.0, 4.45, -24.0, stripeRedMat);
    this.createStaticBox("gasmart-stripe-o", 22.4, 0.42, 20.4, 33.0, 4.02, -24.0, stripeOrangeMat);
    this.createStaticBox("gasmart-stripe-y", 22.3, 0.32, 20.3, 33.0, 3.65, -24.0, stripeYellowMat);

    // Glowing yellow GAS-MART & HARDWARE fascia sign facing West (-X)
    this.createStaticBox("gasmart-sign-back", 0.16, 0.72, 6.2, 21.82, 3.85, -22.0, stripeRedMat);
    this.createStaticBox("gasmart-sign-glow", 0.12, 0.46, 5.6, 21.74, 3.85, -22.0, signGlowMat);

    // Storefront glass window facing West
    this.createStaticBox("gasmart-win", 0.14, 2.0, 5.2, 21.95, 1.8, -28.0, this.warmWindowMat);

    // Dan's Hardware & Gas-Mart Walk-up Counter right at SHOP_COUNTER_SPOT (21.0, 0.08, -22.0)
    const sx = SHOP_COUNTER_SPOT.x;
    const sz = SHOP_COUNTER_SPOT.z;
    this.createStaticBox("hardware-counter", 0.9, 1.05, 3.8, sx + 0.55, 0.56, sz, counterWoodMat);
    this.createStaticBox("hardware-counter-top", 1.05, 0.1, 4.0, sx + 0.55, 1.12, sz, stuccoMat);
    // Small awning above hardware counter
    this.createStaticBox("hardware-awning", 1.8, 0.16, 4.4, sx + 0.1, 2.75, sz, stripeOrangeMat);

    // --- Fuel Canopy & Pump Island over gas-mart-pumps (x in [18.0, 19.2], z in [-29.0, -25.0]) ---
    this.createStaticBox("fuel-canopy-top", 5.8, 0.48, 8.8, 18.6, 4.45, -27.0, stripeRedMat);
    this.createStaticBox("fuel-canopy-mid", 5.75, 0.36, 8.75, 18.6, 4.08, -27.0, stripeOrangeMat);
    this.createStaticBox("fuel-canopy-bot", 5.65, 0.18, 8.65, 18.6, 3.82, -27.0, canopyDarkMat);
    // Canopy underside fluorescent strip lights
    this.createStaticBox("fuel-canopy-led1", 0.25, 0.08, 6.2, 17.3, 3.72, -27.0, canopyLightMat);
    this.createStaticBox("fuel-canopy-led2", 0.25, 0.08, 6.2, 19.9, 3.72, -27.0, canopyLightMat);
    // Support steel column
    this.createStaticBox("fuel-canopy-col", 0.42, 3.8, 0.42, 18.6, 1.9, -27.0, canopyDarkMat);
    // Pump concrete island curb
    this.createStaticBox("fuel-island-curb", 1.2, 0.22, 4.0, 18.6, 0.12, -27.0, canopyDarkMat);
    // 2 Fuel pumps
    for (const pz of [-28.2, -25.8]) {
      this.createStaticBox(
        `fuel-pump-${String(pz)}`,
        0.72,
        1.55,
        0.58,
        18.6,
        0.98,
        pz,
        pumpWhiteMat,
      );
      this.createStaticBox(
        `fuel-pump-cap-${String(pz)}`,
        0.78,
        0.24,
        0.64,
        18.6,
        1.82,
        pz,
        stripeRedMat,
      );
    }
    // Yellow safety bollards
    for (const bz of [-28.9, -25.1]) {
      this.createStaticBox(
        `fuel-bollard-${String(bz)}`,
        0.16,
        0.85,
        0.16,
        18.6,
        0.52,
        bz,
        stripeYellowMat,
      );
    }

    // Tall Roadside Gas Price Pylon Sign
    this.createStaticBox("gas-pylon-post", 0.32, 5.4, 0.32, 19.8, 2.7, -15.5, canopyDarkMat);
    this.createStaticBox("gas-pylon-board", 0.38, 2.4, 1.5, 19.8, 4.6, -15.5, stuccoMat);
    this.createStaticBox("gas-pylon-glow", 0.42, 1.7, 1.15, 19.8, 4.5, -15.5, signGlowMat);
  }

  private buildSweatshop(): Mesh {
    const extBrickMat = this.makeMat("sweatshop-brick", "#3b2d2a", 3);
    const intWallMat = this.makeMat("sweatshop-int-wall", "#2c2a2e", 4);
    const floorMat = this.makeMat("sweatshop-floor", "#4b525a", 4);
    const roofMat = this.makeMat("sweatshop-roof", "#1f242b", 2);
    const doorMat = this.makeMat("sweatshop-door", "#334155", 3);
    const signGreenMat = this.makeEmissiveMat("sweatshop-neon-green", "#22c55e", true);
    const signFrameMat = this.makeMat("sweatshop-sign-frame", "#111827", 2);

    const wallH = 3.8;
    const halfH = wallH * 0.5;

    // Floor & Ceiling (x in [24.2, 43.8], z in [12.2, 29.8])
    this.createStaticBox("sweatshop-floor", 19.6, 0.14, 17.6, 34.0, 0.05, 21.0, floorMat);
    this.createStaticBox("sweatshop-roof", 20.6, 0.35, 18.6, 34.0, wallH + 0.15, 21.0, roofMat);

    // Exact Perimeter Walls matching townLayout.ts colliders:
    // East wall: x in [43.5, 44.0], z in [12.0, 30.0]
    this.createStaticBox("sw-wall-e-ext", 0.32, wallH, 18.0, 43.84, halfH, 21.0, extBrickMat);
    this.createStaticBox("sw-wall-e-int", 0.18, wallH, 17.6, 43.58, halfH, 21.0, intWallMat);
    // North wall: x in [24.0, 44.0], z in [29.5, 30.0]
    this.createStaticBox("sw-wall-n-ext", 20.0, wallH, 0.32, 34.0, halfH, 29.84, extBrickMat);
    this.createStaticBox("sw-wall-n-int", 19.5, wallH, 0.18, 34.0, halfH, 29.58, intWallMat);
    // South wall: x in [24.0, 44.0], z in [12.0, 12.5]
    this.createStaticBox("sw-wall-s-ext", 20.0, wallH, 0.32, 34.0, halfH, 12.16, extBrickMat);
    this.createStaticBox("sw-wall-s-int", 19.5, wallH, 0.18, 34.0, halfH, 12.42, intWallMat);
    // West wall south segment: x in [24.0, 24.5], z in [12.0, 18.6]
    this.createStaticBox("sw-wall-ws-ext", 0.32, wallH, 6.6, 24.16, halfH, 15.3, extBrickMat);
    this.createStaticBox("sw-wall-ws-int", 0.18, wallH, 6.4, 24.42, halfH, 15.3, intWallMat);
    // West wall north segment: x in [24.0, 24.5], z in [21.4, 30.0]
    this.createStaticBox("sw-wall-wn-ext", 0.32, wallH, 8.6, 24.16, halfH, 25.7, extBrickMat);
    this.createStaticBox("sw-wall-wn-int", 0.18, wallH, 8.4, 24.42, halfH, 25.7, intWallMat);
    // West doorway header transom above z in [18.6, 21.4]
    this.createStaticBox("sw-door-header", 0.52, 1.15, 2.8, 24.25, 3.22, 20.0, extBrickMat);

    // Glowing green SWEATSHOP entrance sign above West door
    const dx = SWEATSHOP_DOOR_SPOT.x;
    const dz = SWEATSHOP_DOOR_SPOT.z;
    this.createStaticBox("sw-sign-frame", 0.22, 0.78, 4.4, dx - 0.12, 3.45, dz, signFrameMat);
    this.createStaticBox("sw-sign-glow", 0.16, 0.52, 4.0, dx - 0.2, 3.45, dz, signGreenMat);
    // Status indicator bar right above doorway (Red when locked -> Green when unlocked)
    this.createStaticBox(
      "sw-door-status-bar",
      0.24,
      0.16,
      2.6,
      dx - 0.08,
      2.72,
      dz,
      this.sweatshopDoorStatusMat,
    );

    // Animated Industrial Roll-Up Door (slides up from y=1.35 to y=3.65 when sweatshopUnlocked!)
    const doorMesh = CreateBox(
      "sweatshop-rollup-door",
      { width: 0.24, height: 2.65, depth: 2.76 },
      this.scene,
    );
    doorMesh.position.set(dx + 0.22, 1.35, dz);
    doorMesh.material = doorMat;
    return this.registerStaticMesh(doorMesh, false);
  }

  private buildDeadDrops(): void {
    const lockerMat = this.makeMat("deaddrop-locker", "#1e293b", 2);
    const deadDropBeamMat = this.makeEmissiveMat("deaddrop-beam", "#22c55e");
    deadDropBeamMat.alpha = 0.28;
    deadDropBeamMat.backFaceCulling = false;
    deadDropBeamMat.freeze();

    for (const spot of DEAD_DROP_SPOTS) {
      const statusMat = this.makeEmissiveMat(`deaddrop-status-${spot.id}`, "#334155");
      // Wall stash box resting at the alley spot
      this.createStaticBox(
        `deaddrop-box-${spot.id}`,
        0.58,
        0.92,
        0.58,
        spot.x,
        0.48,
        spot.z,
        lockerMat,
      );
      this.createStaticBox(
        `deaddrop-led-${spot.id}`,
        0.64,
        0.16,
        0.64,
        spot.x,
        0.96,
        spot.z,
        statusMat,
      );

      // Pulsing vertical glow beam & ground ring (visible when loot is ready)
      const beam = CreateCylinder(
        `deaddrop-beam-mesh-${spot.id}`,
        { diameterTop: 0.22, diameterBottom: 0.65, height: 6.5, tessellation: 10 },
        this.scene,
      );
      beam.position.set(spot.x, 3.25, spot.z);
      beam.material = deadDropBeamMat;
      beam.setEnabled(false);
      this.registerStaticMesh(beam, false);

      const ring = CreateTorus(
        `deaddrop-ring-${spot.id}`,
        { diameter: 1.35, thickness: 0.08, tessellation: 16 },
        this.scene,
      );
      ring.position.set(spot.x, 0.08, spot.z);
      ring.material = statusMat;
      ring.setEnabled(false);
      this.registerStaticMesh(ring, false);

      this.deadDropVisuals.push({
        id: spot.id,
        x: spot.x,
        z: spot.z,
        statusMat,
        beamMesh: beam,
        ringMesh: ring,
        lastState: null,
      });
    }
  }

  private buildStreetLampsAndUtilityPoles(): void {
    const poleMat = this.makeMat("streetlamp-pole", "#1f242c", 2);
    const woodPoleMat = this.makeMat("utility-wood-pole", "#4f3a2c", 2);

    const postTransforms: { x: number; y: number; z: number }[] = [];
    const armTransforms: { x: number; y: number; z: number; rotY: number }[] = [];
    const bulbTransforms: { x: number; y: number; z: number }[] = [];

    for (let i = 0; i < STREET_LAMPS.length; i += 1) {
      const lamp = STREET_LAMPS[i];
      if (!lamp) {
        continue;
      }
      const sinY = Math.sin(lamp.yaw);
      const cosY = Math.cos(lamp.yaw);
      postTransforms.push({ x: lamp.x, y: 2.8, z: lamp.z });
      armTransforms.push({
        x: lamp.x + sinY * 0.72,
        y: 5.42,
        z: lamp.z + cosY * 0.72,
        rotY: lamp.yaw,
      });
      const bulbX = lamp.x + sinY * 1.32;
      const bulbZ = lamp.z + cosY * 1.32;
      bulbTransforms.push({ x: bulbX, y: 5.32, z: bulbZ });

      // Downward translucent sodium light-cone mesh (shown at dusk/night via streetLampConesRoot)
      const cone = CreateCylinder(
        `streetlamp-cone-${String(i)}`,
        { diameterTop: 0.3, diameterBottom: 4.8, height: 5.1, tessellation: 10 },
        this.scene,
      );
      cone.position.set(bulbX, 2.72, bulbZ);
      cone.material = this.streetLampConeMat;
      cone.parent = this.streetLampConesRoot;
      cone.isPickable = false;
      cone.computeWorldMatrix(true);
      cone.freezeWorldMatrix();
      this.meshes.push(cone);
    }

    this.createThinInstancedBoxes("streetlamp-posts", 0.16, 5.6, 0.16, poleMat, postTransforms);
    this.createThinInstancedBoxes("streetlamp-arms", 0.12, 0.12, 1.5, poleMat, armTransforms);
    this.createThinInstancedBoxes(
      "streetlamp-bulbs",
      0.34,
      0.12,
      0.34,
      this.streetLampBulbMat,
      bulbTransforms,
    );

    // Outer Wooden Utility Poles with crossarms
    const utilityCoords: readonly [number, number][] = [
      [-23.5, -24],
      [-23.5, 32],
      [21.5, 34],
      [21.5, -6],
      [-4.0, -24],
    ];
    const uPosts: { x: number; y: number; z: number }[] = [];
    const uArms: { x: number; y: number; z: number }[] = [];
    for (const [ux, uz] of utilityCoords) {
      uPosts.push({ x: ux, y: 3.8, z: uz });
      uArms.push({ x: ux, y: 7.1, z: uz });
    }
    this.createThinInstancedBoxes("utility-posts", 0.24, 7.6, 0.24, woodPoleMat, uPosts);
    this.createThinInstancedBoxes("utility-arms", 2.1, 0.16, 0.16, woodPoleMat, uArms);
  }

  private buildCompiledPropSlots(): void {
    // 1. Motel Office Cuke Vending Machine (facing East +X into courtyard)
    this.addPropSlot("cuke-motel", "cuke-machine", -26.8, 0.06, -11.4, Math.PI / 2, 1.0);
    // 2. Gas-Mart Cuke Vending Machine (facing West -X toward forecourt)
    this.addPropSlot("cuke-gasmart", "cuke-machine", 21.5, 0.06, -17.2, -Math.PI / 2, 1.0);
    // 3. Taco Ticklers ATM Kiosk at ATM_KIOSK_SPOT (facing South toward plaza)
    this.addPropSlot(
      "atm-taco",
      "atm-kiosk",
      ATM_KIOSK_SPOT.x,
      ATM_KIOSK_SPOT.y,
      ATM_KIOSK_SPOT.z,
      Math.PI,
      1.0,
    );
    // 4. 3 Stealth-Cover Dumpsters aligned strictly with townLayout.ts colliders
    this.addPropSlot("dumpster-motel", "dumpster", -26.5, 0.02, -16.0, Math.PI / 2, 1.0);
    this.addPropSlot("dumpster-plaza", "dumpster", -15.5, 0.02, 24.0, Math.PI / 2, 1.0);
    this.addPropSlot("dumpster-gasmart", "dumpster", 45.2, 0.02, -22.0, -Math.PI / 2, 1.0);

    // 5. Pacific NW Perimeter Pine Conifers
    for (let i = 0; i < PINE_TREE_PLACEMENTS.length; i += 1) {
      const p = PINE_TREE_PLACEMENTS[i];
      if (!p) {
        continue;
      }
      this.addPropSlot(`pine-${String(i)}`, "pine-tree", p.x, 0, p.z, p.yaw, p.scale);
    }
  }

  private addPropSlot(
    id: string,
    modelId: ScheduleOneModelId,
    x: number,
    y: number,
    z: number,
    yaw: number,
    scale: number,
  ): void {
    const root = new TransformNode(`prop-slot-${id}`, this.scene);
    root.parent = this.worldRoot;
    root.position.set(x, y, z);
    root.rotation.y = yaw;
    root.scaling.setAll(scale);

    const fallbackMeshes = this.createPropFallback(id, modelId, root);
    this.propSlots.push({
      id,
      modelId,
      root,
      scale,
      instance: null,
      fallbackMeshes,
      usingCompiled: false,
    });
  }

  private getOrCreatePropFallbackMaterials(modelId: ScheduleOneModelId): StandardMaterial[] {
    const cached = this.propFallbackMaterials.get(modelId);
    if (cached) {
      return cached;
    }
    let mats: StandardMaterial[] = [];
    if (modelId === "cuke-machine") {
      mats = [
        this.createRawMat("fb-cuke-c", "#1c2026", 2),
        this.createRawEmissiveMat("fb-cuke-o", "#f97316", true),
      ];
    } else if (modelId === "atm-kiosk") {
      mats = [
        this.createRawMat("fb-atm-m", "#334155", 2),
        this.createRawEmissiveMat("fb-atm-e", "#38bdf8", true),
        this.createRawEmissiveMat("fb-atm-aw", "#1e64c8", true),
      ];
    } else if (modelId === "dumpster") {
      mats = [this.createRawMat("fb-dumpster-m", "#1e4d2b", 2)];
    } else if (modelId === "pine-tree") {
      mats = [
        this.createRawMat("fb-pine-tm", "#4a3222", 2),
        this.createRawMat("fb-pine-fm", "#1f4d2c", 2),
      ];
    }
    if (mats.length > 0) {
      this.propFallbackMaterials.set(modelId, mats);
    }
    return mats;
  }

  private createPropFallback(
    id: string,
    modelId: ScheduleOneModelId,
    parent: TransformNode,
  ): Mesh[] {
    const created: Mesh[] = [];
    const mats = this.getOrCreatePropFallbackMaterials(modelId);
    if (modelId === "cuke-machine") {
      const cab = CreateBox(`fb-${id}-cab`, { width: 1.0, height: 1.9, depth: 0.78 }, this.scene);
      cab.position.set(0, 0.95, 0);
      cab.material = mats[0] ?? null;
      const panel = CreateBox(
        `fb-${id}-pnl`,
        { width: 0.76, height: 1.5, depth: 0.06 },
        this.scene,
      );
      panel.position.set(0, 1.02, 0.4);
      panel.material = mats[1] ?? null;
      created.push(cab, panel);
    } else if (modelId === "atm-kiosk") {
      const body = CreateBox(`fb-${id}-b`, { width: 0.84, height: 1.66, depth: 0.8 }, this.scene);
      body.position.set(0, 0.83, 0);
      body.material = mats[0] ?? null;
      const scr = CreateBox(`fb-${id}-s`, { width: 0.56, height: 0.42, depth: 0.06 }, this.scene);
      scr.position.set(0, 1.18, 0.41);
      scr.material = mats[1] ?? null;
      const awning = CreateBox(`fb-${id}-a`, { width: 0.88, height: 0.24, depth: 0.9 }, this.scene);
      awning.position.set(0, 1.62, 0.06);
      awning.material = mats[2] ?? null;
      created.push(body, scr, awning);
    } else if (modelId === "dumpster") {
      const body = CreateBox(`fb-${id}-b`, { width: 2.1, height: 1.18, depth: 1.3 }, this.scene);
      body.position.set(0, 0.59, 0);
      body.material = mats[0] ?? null;
      created.push(body);
    } else if (modelId === "pine-tree") {
      const trunk = CreateCylinder(
        `fb-${id}-t`,
        { diameterTop: 0.34, diameterBottom: 0.54, height: 2.0, tessellation: 6 },
        this.scene,
      );
      trunk.position.set(0, 1.0, 0);
      trunk.material = mats[0] ?? null;
      const foliage = CreateCylinder(
        `fb-${id}-f`,
        { diameterTop: 0.2, diameterBottom: 3.6, height: 4.8, tessellation: 7 },
        this.scene,
      );
      foliage.position.set(0, 4.0, 0);
      foliage.material = mats[1] ?? null;
      created.push(trunk, foliage);
    }

    for (const m of created) {
      m.parent = parent;
      m.isPickable = false;
      m.computeWorldMatrix(true);
      m.freezeWorldMatrix();
    }
    return created;
  }

  private buildWaypointBeacon(): { readonly root: TransformNode; readonly diamond: Mesh } {
    const root = new TransformNode("objective-waypoint-root", this.scene);
    root.parent = this.worldRoot;

    const beam = CreateCylinder(
      "objective-waypoint-beam",
      { diameterTop: 0.14, diameterBottom: 0.44, height: 15.0, tessellation: 10 },
      this.scene,
    );
    beam.position.set(0, 7.5, 0);
    beam.material = this.waypointBeamMat;
    beam.parent = root;
    beam.isPickable = false;
    this.meshes.push(beam);

    const diamond = CreateBox("objective-waypoint-diamond", { size: 0.72 }, this.scene);
    diamond.position.set(0, 4.2, 0);
    diamond.rotation.set(Math.PI / 4, 0, Math.PI / 4);
    diamond.material = this.waypointBeamMat;
    diamond.parent = root;
    diamond.isPickable = false;
    this.meshes.push(diamond);

    return { root, diamond };
  }

  refreshCompiledModels(): void {
    if (this.disposed || !this.built) {
      return;
    }
    let upgradedAny = false;
    for (const slot of this.propSlots) {
      if (slot.usingCompiled || !this.catalog.isLoaded(slot.modelId)) {
        continue;
      }
      const inst = this.catalog.instantiate(slot.modelId, {
        namePrefix: `world-${slot.id}`,
      });
      if (!inst) {
        continue;
      }
      inst.root.parent = slot.root;
      slot.root.computeWorldMatrix(true);
      slot.root.freezeWorldMatrix();
      inst.freeze();
      slot.instance = inst;
      slot.usingCompiled = true;
      upgradedAny = true;

      for (const fb of slot.fallbackMeshes) {
        fb.dispose();
      }
      slot.fallbackMeshes = [];
    }

    if (upgradedAny && this.propFallbackMaterials.size > 0) {
      for (const [modelId, mats] of this.propFallbackMaterials) {
        let allUpgraded = true;
        for (let i = 0; i < this.propSlots.length; i += 1) {
          const slot = this.propSlots[i];
          if (slot && slot.modelId === modelId && !slot.usingCompiled) {
            allUpgraded = false;
            break;
          }
        }
        if (allUpgraded) {
          for (const mat of mats) {
            mat.dispose();
          }
          this.propFallbackMaterials.delete(modelId);
        }
      }
    }
  }

  sync(snapshot: ScheduleOneSnapshot, dtSeconds: number): void {
    if (this.disposed || !this.built) {
      return;
    }
    this.animTime += Math.max(0, dtSeconds);

    // 1. Dynamic 4-Phase Day/Night Lighting & Atmosphere
    this.syncDayNightLighting(snapshot);

    // 2. Dynamic Interior Purple LED Grow Light & Night/Police Accent Light
    this.syncDynamicPointLights(snapshot);

    // 3. Unlockable Sweatshop Door animation
    const targetOpen = snapshot.sweatshopUnlocked ? 1 : 0;
    if (this.doorOpenAlpha !== targetOpen) {
      const step = Math.min(1, Math.max(0.08, dtSeconds * 2.8));
      this.doorOpenAlpha += (targetOpen - this.doorOpenAlpha) * step;
      if (Math.abs(targetOpen - this.doorOpenAlpha) < 0.004) {
        this.doorOpenAlpha = targetOpen;
      }
    }
    const nextDoorY = 1.35 + this.doorOpenAlpha * 2.3;
    if (this.sweatshopDoorMesh && Math.abs(nextDoorY - this.lastDoorY) > 1e-5) {
      this.lastDoorY = nextDoorY;
      this.sweatshopDoorMesh.position.y = nextDoorY;
    }
    if (this.lastDoorUnlocked !== snapshot.sweatshopUnlocked) {
      this.lastDoorUnlocked = snapshot.sweatshopUnlocked;
      this.sweatshopDoorStatusMat.emissiveColor.copyFrom(
        snapshot.sweatshopUnlocked ? COLOR_DOOR_OPEN : COLOR_DOOR_LOCKED,
      );
    }

    // 4. Alley Dead Drops pulsing loot status
    const deadDrops = snapshot.deadDrops;
    for (let i = 0; i < this.deadDropVisuals.length; i += 1) {
      const dropVisual = this.deadDropVisuals[i];
      if (!dropVisual) {
        continue;
      }
      let drop = null;
      for (let j = 0; j < deadDrops.length; j += 1) {
        const candidate = deadDrops[j];
        if (candidate && candidate.id === dropVisual.id) {
          drop = candidate;
          break;
        }
      }
      if (!drop) {
        continue;
      }
      if (drop.hasLoot) {
        const pulse = 0.72 + Math.sin(this.animTime * 4.2) * 0.28;
        dropVisual.statusMat.emissiveColor.set(
          COLOR_DROP_READY.r * pulse,
          COLOR_DROP_READY.g * pulse,
          COLOR_DROP_READY.b * pulse,
        );
        if (dropVisual.lastState !== "ready") {
          dropVisual.beamMesh.setEnabled(true);
          dropVisual.ringMesh.setEnabled(true);
          dropVisual.lastState = "ready";
        }
        const ringScale = 0.92 + Math.sin(this.animTime * 3.4) * 0.14;
        dropVisual.ringMesh.scaling.set(ringScale, 1, ringScale);
      } else if (drop.readyInSec > 0) {
        if (dropVisual.lastState !== "pending") {
          dropVisual.statusMat.emissiveColor.copyFrom(COLOR_DROP_PENDING);
          dropVisual.beamMesh.setEnabled(false);
          dropVisual.ringMesh.setEnabled(false);
          dropVisual.lastState = "pending";
        }
      } else if (dropVisual.lastState !== "idle") {
        dropVisual.statusMat.emissiveColor.copyFrom(COLOR_DROP_IDLE);
        dropVisual.beamMesh.setEnabled(false);
        dropVisual.ringMesh.setEnabled(false);
        dropVisual.lastState = "idle";
      }
    }

    // 5. Floating 3D Waypoint Beacon for active deal meetup or ready dead drop
    this.syncWaypointBeacon(snapshot);
  }

  private syncDayNightLighting(snapshot: ScheduleOneSnapshot): void {
    const minutes = Math.max(DAY_START_MINUTE, Math.min(1680, snapshot.timeMinutes));
    if (Math.abs(minutes - this.lastLightingMinute) < 1e-4) {
      return;
    }
    this.lastLightingMinute = minutes;

    let k0 = LIGHTING_KEYFRAMES[0];
    let k1 = LIGHTING_KEYFRAMES[LIGHTING_KEYFRAMES.length - 1];
    if (!k0 || !k1) {
      return;
    }

    for (let i = 0; i < LIGHTING_KEYFRAMES.length - 1; i += 1) {
      const a = LIGHTING_KEYFRAMES[i];
      const b = LIGHTING_KEYFRAMES[i + 1];
      if (a && b && minutes >= a.minute && minutes <= b.minute) {
        k0 = a;
        k1 = b;
        break;
      }
    }

    const span = Math.max(1, k1.minute - k0.minute);
    const t = Math.max(0, Math.min(1, (minutes - k0.minute) / span));

    Color3.LerpToRef(k0.sky, k1.sky, t, SCRATCH_SKY);
    Color3.LerpToRef(k0.fog, k1.fog, t, SCRATCH_FOG);
    Color3.LerpToRef(k0.hemiDiffuse, k1.hemiDiffuse, t, SCRATCH_HEMI_DIFF);
    Color3.LerpToRef(k0.hemiGround, k1.hemiGround, t, SCRATCH_HEMI_GND);
    Color3.LerpToRef(k0.sunColor, k1.sunColor, t, SCRATCH_SUN_COL);
    Vector3.LerpToRef(k0.sunDir, k1.sunDir, t, SCRATCH_SUN_DIR);
    SCRATCH_SUN_DIR.normalize();

    this.scene.clearColor.set(SCRATCH_SKY.r, SCRATCH_SKY.g, SCRATCH_SKY.b, 1);
    this.scene.fogColor.copyFrom(SCRATCH_FOG);
    this.scene.fogStart = k0.fogStart + (k1.fogStart - k0.fogStart) * t;
    this.scene.fogEnd = k0.fogEnd + (k1.fogEnd - k0.fogEnd) * t;

    this.hemiLight.diffuse.copyFrom(SCRATCH_HEMI_DIFF);
    this.hemiLight.groundColor.copyFrom(SCRATCH_HEMI_GND);
    this.hemiLight.intensity = k0.hemiIntensity + (k1.hemiIntensity - k0.hemiIntensity) * t;

    this.sunLight.direction.copyFrom(SCRATCH_SUN_DIR);
    this.sunLight.diffuse.copyFrom(SCRATCH_SUN_COL);
    this.sunLight.specular.copyFrom(SCRATCH_SUN_COL);
    this.sunLight.intensity = k0.sunIntensity + (k1.sunIntensity - k0.sunIntensity) * t;

    const nightFactor = k0.nightFactor + (k1.nightFactor - k0.nightFactor) * t;
    this.isNightCached = nightFactor >= 0.45;

    // Smoothly brighten streetlights & warm motel windows during Dusk & Night
    Color3.LerpToRef(
      COLOR_LAMP_DAY,
      COLOR_LAMP_NIGHT,
      nightFactor,
      this.streetLampBulbMat.emissiveColor,
    );
    Color3.LerpToRef(
      COLOR_WINDOW_DAY,
      COLOR_WINDOW_NIGHT,
      nightFactor,
      this.warmWindowMat.emissiveColor,
    );
    const showCones = nightFactor >= 0.42;
    this.streetLampConeMat.alpha = showCones ? 0.08 + (nightFactor - 0.42) * 0.16 : 0;
    if (this.streetLampConesRoot.isEnabled() !== showCones) {
      this.streetLampConesRoot.setEnabled(showCones);
    }
  }

  private syncDynamicPointLights(snapshot: ScheduleOneSnapshot): void {
    // Light 3: Purple LED Grow Light follows whichever grow room is closest to player
    const distMotelSq =
      (snapshot.playerX + 36.5) * (snapshot.playerX + 36.5) +
      (snapshot.playerZ + 6.0) * (snapshot.playerZ + 6.0);
    const distSweatSq =
      (snapshot.playerX - 33.5) * (snapshot.playerX - 33.5) +
      (snapshot.playerZ - 24.0) * (snapshot.playerZ - 24.0);

    if (distMotelSq < 280) {
      this.purpleGrowLight.position.set(-37.4, 2.25, -8.0);
      this.purpleGrowLight.intensity = 1.75 + Math.sin(this.animTime * 2.4) * 0.08;
      if (!this.purpleGrowLight.isEnabled()) {
        this.purpleGrowLight.setEnabled(true);
      }
    } else if (snapshot.sweatshopUnlocked && distSweatSq < 340) {
      this.purpleGrowLight.position.set(33.2, 2.45, 26.8);
      this.purpleGrowLight.intensity = 1.9 + Math.sin(this.animTime * 2.4) * 0.08;
      if (!this.purpleGrowLight.isEnabled()) {
        this.purpleGrowLight.setEnabled(true);
      }
    } else if (this.purpleGrowLight.isEnabled()) {
      // Disabled outdoors so idle lights never waste fragment-shader slots
      this.purpleGrowLight.setEnabled(false);
    }

    // Light 4: Night / Police Accent Light — disabled completely in calm daytime!
    const cruiser = snapshot.policeCruiser;
    const distCruiserSq =
      (snapshot.playerX - cruiser.x) * (snapshot.playerX - cruiser.x) +
      (snapshot.playerZ - cruiser.z) * (snapshot.playerZ - cruiser.z);

    if (
      (cruiser.sirenActive || snapshot.policeWantedLevel > 0 || snapshot.isCurfew) &&
      distCruiserSq < 520
    ) {
      const flashRed = Math.sin(cruiser.lightPhase * 9.0) >= 0;
      this.nightAccentLight.position.set(cruiser.x, 2.4, cruiser.z);
      this.nightAccentLight.diffuse.copyFrom(flashRed ? COLOR_SIREN_RED : COLOR_SIREN_BLUE);
      this.nightAccentLight.intensity = cruiser.sirenActive ? 1.85 : 1.15;
      this.nightAccentLight.range = 19;
      if (!this.nightAccentLight.isEnabled()) {
        this.nightAccentLight.setEnabled(true);
      }
    } else if (this.isNightCached) {
      // Find nearest sodium streetlamp to player for cozy night pool of amber light
      let bestDistSq = Number.POSITIVE_INFINITY;
      let bestX = -22.2;
      let bestZ = -8.0;
      for (const lamp of STREET_LAMPS) {
        const dx = snapshot.playerX - lamp.x;
        const dz = snapshot.playerZ - lamp.z;
        const dSq = dx * dx + dz * dz;
        if (dSq < bestDistSq) {
          bestDistSq = dSq;
          bestX = lamp.x;
          bestZ = lamp.z;
        }
      }
      if (bestDistSq < 520) {
        this.nightAccentLight.position.set(bestX, 4.7, bestZ);
        this.nightAccentLight.diffuse.copyFrom(COLOR_AMBER_ACCENT);
        this.nightAccentLight.intensity = 1.05;
        this.nightAccentLight.range = 16;
        if (!this.nightAccentLight.isEnabled()) {
          this.nightAccentLight.setEnabled(true);
        }
      } else if (this.nightAccentLight.isEnabled()) {
        this.nightAccentLight.setEnabled(false);
      }
    } else if (this.nightAccentLight.isEnabled()) {
      this.nightAccentLight.setEnabled(false);
    }
  }

  private syncWaypointBeacon(snapshot: ScheduleOneSnapshot): void {
    if (!this.waypointRoot || !this.waypointDiamond) {
      return;
    }
    // Priority matches HUD Objective & Compass: Ready Dead Drop first, then Accepted Deal
    let readyDrop = null;
    for (let i = 0; i < snapshot.deadDrops.length; i += 1) {
      const d = snapshot.deadDrops[i];
      if (d && d.hasLoot) {
        readyDrop = d;
        break;
      }
    }
    if (readyDrop) {
      this.waypointRoot.position.set(readyDrop.x, 0, readyDrop.z);
      if (this.lastWaypointKind !== "drop") {
        this.waypointBeamMat.emissiveColor.copyFrom(COLOR_BEACON_DROP);
        this.lastWaypointKind = "drop";
      }
      this.waypointDiamond.position.y = 3.6 + Math.sin(this.animTime * 3.5) * 0.35;
      this.waypointDiamond.rotation.y = this.animTime * 2.2;
      if (!this.waypointRoot.isEnabled()) {
        this.waypointRoot.setEnabled(true);
      }
      return;
    }

    let activeDeal = null;
    for (let i = 0; i < snapshot.deals.length; i += 1) {
      const d = snapshot.deals[i];
      if (d && d.status === "accepted") {
        activeDeal = d;
        break;
      }
    }
    if (activeDeal) {
      this.waypointRoot.position.set(activeDeal.meetupX, 0, activeDeal.meetupZ);
      if (this.lastWaypointKind !== "deal") {
        this.waypointBeamMat.emissiveColor.copyFrom(COLOR_BEACON_DEAL);
        this.lastWaypointKind = "deal";
      }
      this.waypointDiamond.position.y = 4.0 + Math.sin(this.animTime * 3.0) * 0.38;
      this.waypointDiamond.rotation.y = this.animTime * 1.9;
      if (!this.waypointRoot.isEnabled()) {
        this.waypointRoot.setEnabled(true);
      }
      return;
    }

    this.lastWaypointKind = "none";
    if (this.waypointRoot.isEnabled()) {
      this.waypointRoot.setEnabled(false);
    }
  }

  getActiveLightCount(): number {
    let count = 0;
    if (this.hemiLight.isEnabled()) count += 1;
    if (this.sunLight.isEnabled()) count += 1;
    if (this.purpleGrowLight.isEnabled()) count += 1;
    if (this.nightAccentLight.isEnabled()) count += 1;
    return count;
  }

  getZoneLightState(): ZoneLightState {
    return {
      isNight: this.isNightCached,
      purpleLightOn: this.purpleGrowLight.isEnabled(),
      accentLightOn: this.nightAccentLight.isEnabled(),
    };
  }

  resetAnimTime(): void {
    this.animTime = 0;
  }

  resetForWorldRevision(): void {
    this.animTime = 0;
    this.doorOpenAlpha = 0;
    this.lastDoorY = 1.35;
    this.lastDoorUnlocked = null;
    if (this.sweatshopDoorMesh) {
      this.sweatshopDoorMesh.position.y = 1.35;
    }
    this.lastLightingMinute = -1;
    this.lastWaypointKind = "none";
    for (const dropVisual of this.deadDropVisuals) {
      dropVisual.lastState = null;
    }
  }

  dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;

    for (const slot of this.propSlots) {
      slot.instance?.dispose();
      for (const fb of slot.fallbackMeshes) {
        fb.dispose();
      }
      slot.root.dispose();
    }
    this.propSlots.length = 0;
    this.deadDropVisuals.length = 0;

    for (const mats of this.propFallbackMaterials.values()) {
      for (const mat of mats) {
        mat.dispose();
      }
    }
    this.propFallbackMaterials.clear();

    for (const mesh of this.meshes) {
      if (!mesh.isDisposed()) {
        mesh.dispose();
      }
    }
    this.meshes.length = 0;

    for (const mat of this.materials) {
      mat.dispose();
    }
    this.materials.length = 0;

    this.hemiLight.dispose();
    this.sunLight.dispose();
    this.purpleGrowLight.dispose();
    this.nightAccentLight.dispose();
    this.streetLampConesRoot.dispose();
    this.sweatshopDoorMesh = null;
    this.waypointRoot = null;
    this.waypointDiamond = null;
    this.worldRoot.dispose();
  }
}
