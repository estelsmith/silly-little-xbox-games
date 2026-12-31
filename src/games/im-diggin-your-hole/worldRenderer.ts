import { VertexBuffer } from "@babylonjs/core/Buffers/buffer";
import { FreeCamera } from "@babylonjs/core/Cameras/freeCamera";
import type { AbstractEngine } from "@babylonjs/core/Engines/abstractEngine";
import { DirectionalLight } from "@babylonjs/core/Lights/directionalLight";
import { HemisphericLight } from "@babylonjs/core/Lights/hemisphericLight";
import { PointLight } from "@babylonjs/core/Lights/pointLight";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { DynamicTexture } from "@babylonjs/core/Materials/Textures/dynamicTexture";
import { Color3, Color4 } from "@babylonjs/core/Maths/math.color";
import { Matrix, Quaternion, Vector3 } from "@babylonjs/core/Maths/math.vector";
import { CreateBox } from "@babylonjs/core/Meshes/Builders/boxBuilder";
import { CreateCylinder } from "@babylonjs/core/Meshes/Builders/cylinderBuilder";
import { CreateGround } from "@babylonjs/core/Meshes/Builders/groundBuilder";
import { CreatePolyhedron } from "@babylonjs/core/Meshes/Builders/polyhedronBuilder";
import { CreateSphere } from "@babylonjs/core/Meshes/Builders/sphereBuilder";
import { CreateTorus } from "@babylonjs/core/Meshes/Builders/torusBuilder";
import "@babylonjs/core/Meshes/instancedMesh";
import type { InstancedMesh } from "@babylonjs/core/Meshes/instancedMesh";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import "@babylonjs/core/Meshes/thinInstanceMesh";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import type { Observer } from "@babylonjs/core/Misc/observable";
import { Scene } from "@babylonjs/core/scene";
import { runWideFovShaderWarmup, type WideFovWarmupPose } from "../../shared/babylonLoading.ts";
import type { ModelContainerLoader, ModelInstance } from "../../shared/modelAssets.ts";
import {
  CHARGER_PAD_POS,
  DIG_HALF_EXTENT,
  LAYER_SURFACE,
  LAYER_UNDERGROUND,
  LOOT_CATALOG,
  MAX_ACTIVE_LAMP_LIGHTS,
  MAX_PLACED_LAMPS,
  PLAYER_EYE_HEIGHT,
  PLAYER_SPAWN_PITCH,
  PLAYER_SPAWN_X,
  PLAYER_SPAWN_Y,
  PLAYER_SPAWN_YAW,
  PLAYER_SPAWN_Z,
  SHED_TERMINAL_POS,
  SIGN_811_POS,
  YARD_MAX_X,
  YARD_MAX_Z,
  YARD_MIN_X,
  YARD_MIN_Z,
  type LootShape,
  type RgbTuple,
} from "./config.ts";
import {
  DigModelCatalog,
  LOOT_ID_TO_MODEL_ID,
  PIPE_ID_TO_MODEL_ID,
  TOOL_MODEL_IDS,
  type DigModelId,
  type DigModelWave1LoadOptions,
} from "./modelCatalog.ts";
import type { DigSimulation, PlacedLamp, SimEvent } from "./simulation.ts";
import type { Vec3 } from "./voxelWorld.ts";

interface DebrisParticle {
  active: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  rotX: number;
  rotY: number;
  baseScale: number;
  r: number;
  g: number;
  b: number;
  life: number;
  maxLife: number;
}

interface LampSortEntry {
  lamp: PlacedLamp;
  distSq: number;
}

interface TreePlacement {
  readonly x: number;
  readonly z: number;
  readonly scale: number;
  readonly yaw: number;
  readonly kind: "backyard-oak" | "backyard-pine";
}

export interface WorldRendererOptions {
  readonly modelLoader?: ModelContainerLoader;
  readonly deferBuild?: boolean;
}

const DAY_SKY = new Color4(0.46, 0.77, 0.96, 1);
const CAVE_SKY = new Color4(0.03, 0.04, 0.07, 1);
const DAY_FOG = new Color3(0.62, 0.84, 0.96);
const CAVE_FOG = new Color3(0.04, 0.05, 0.09);
const DEBRIS_POOL_SIZE = 36;
const MAX_TERRAIN_LIGHTS = 3 + MAX_ACTIVE_LAMP_LIGHTS;
const MAX_TOOL_LIGHTS = 6;
const MIN_CHUNK_BUFFER_FLOATS = 1536;
const UP_VECTOR = new Vector3(0, 1, 0);
const X_AXIS = new Vector3(1, 0, 0);
const IDENTITY_QUAT = Quaternion.Identity();
const FLIP_X_QUAT = Quaternion.RotationAxis(X_AXIS, Math.PI);
const LOOT_SHAPES_BY_MODEL_IDS: Readonly<Record<LootShape, readonly DigModelId[]>> = (() => {
  const grouped: Record<LootShape, DigModelId[]> = {
    gem: [],
    nugget: [],
    artifact: [],
    junk: [],
    vault: ["loot-vault-811"],
  };
  for (const def of LOOT_CATALOG) {
    const modelId = LOOT_ID_TO_MODEL_ID[def.id];
    if (modelId) {
      grouped[def.shape].push(modelId);
    }
  }
  return grouped;
})();
const CLOUD_INITIAL_POSITIONS: readonly (readonly [number, number, number])[] = [
  [-14, 18, 16],
  [9, 21, 20],
  [22, 17, 2],
  [-20, 19, -8],
];
const BACKYARD_TREE_PLACEMENTS: readonly TreePlacement[] = [
  { x: -23.2, z: 14.5, scale: 1.22, yaw: 0.4, kind: "backyard-oak" },
  { x: 16.8, z: 13.8, scale: 1.28, yaw: 1.6, kind: "backyard-oak" },
  { x: 17.5, z: -3.5, scale: 1.08, yaw: 2.3, kind: "backyard-pine" },
  { x: -23.2, z: -9.8, scale: 1.14, yaw: 0.9, kind: "backyard-pine" },
  { x: 15.5, z: -16.5, scale: 1.05, yaw: 3.8, kind: "backyard-oak" },
  { x: -13.2, z: 22.8, scale: 1.18, yaw: 1.1, kind: "backyard-pine" },
  { x: 12.6, z: 22.4, scale: 1.25, yaw: 2.7, kind: "backyard-pine" },
];
const FENCE_BAY_LENGTH = 2.0;
const BACKYARD_WARMUP_POSES: readonly WideFovWarmupPose[] = [
  // Pass 1: Wide-FOV diagonal sweep from SW corner across backyard lawn, house & trees
  {
    x: -16,
    y: 6.5,
    z: -14,
    yaw: Math.atan2(20, 24),
    pitch: Math.atan2(5, Math.hypot(20, 24)),
  },
  // Pass 2: Opposite NE corner sweep across shed shop, solar charger, 811 sign & fence
  {
    x: 13,
    y: 6.5,
    z: 12,
    yaw: Math.atan2(-27, -18),
    pitch: Math.atan2(5, Math.hypot(27, 18)),
  },
];

function compareLampSortEntries(a: LampSortEntry, b: LampSortEntry): number {
  return a.distSq - b.distSq;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function createSolidMat(
  name: string,
  scene: Scene,
  diffuse: Color3,
  emissive?: Color3,
  specular = new Color3(0.08, 0.08, 0.08),
): StandardMaterial {
  const mat = new StandardMaterial(name, scene);
  mat.diffuseColor = diffuse;
  mat.specularColor = specular;
  if (emissive) {
    mat.emissiveColor = emissive;
  }
  return mat;
}

function createSignMaterial(
  name: string,
  scene: Scene,
  bgHex: string,
  borderHex: string,
  lines: readonly {
    readonly text: string;
    readonly color: string;
    readonly size: number;
    readonly y: number;
  }[],
): StandardMaterial {
  const mat = new StandardMaterial(name, scene);
  mat.specularColor = new Color3(0.06, 0.06, 0.06);
  mat.emissiveColor = new Color3(0.14, 0.14, 0.14);

  const canDrawCanvas = typeof document !== "undefined" && scene.getEngine().name !== "NullEngine";
  if (!canDrawCanvas) {
    mat.diffuseColor = new Color3(0.95, 0.82, 0.15);
    return mat;
  }

  try {
    const tex = new DynamicTexture(`${name}Tex`, { width: 512, height: 256 }, scene, true);
    const ctx = tex.getContext() as unknown as CanvasRenderingContext2D;
    ctx.fillStyle = bgHex;
    ctx.fillRect(0, 0, 512, 256);
    ctx.strokeStyle = borderHex;
    ctx.lineWidth = 14;
    ctx.strokeRect(12, 12, 488, 232);
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    for (const line of lines) {
      ctx.fillStyle = line.color;
      ctx.font = `900 ${String(line.size)}px Segoe UI, system-ui, sans-serif`;
      ctx.fillText(line.text, 256, line.y);
    }
    tex.update();
    mat.diffuseTexture = tex;
  } catch {
    mat.diffuseColor = new Color3(0.95, 0.82, 0.15);
  }
  return mat;
}

function freezeStaticMesh(mesh: Mesh): void {
  mesh.isPickable = false;
  mesh.computeWorldMatrix(true);
  mesh.freezeWorldMatrix();
}

function mergeStaticGroup(meshes: Mesh[], name: string, mat: StandardMaterial): Mesh | null {
  for (const m of meshes) {
    m.computeWorldMatrix(true);
  }
  const merged = Mesh.MergeMeshes(meshes, true, true, undefined, false, false);
  if (!merged) {
    return null;
  }
  merged.name = name;
  merged.material = mat;
  freezeStaticMesh(merged);
  return merged;
}

function alignUpToNormal(
  nx: number,
  ny: number,
  nz: number,
  scratchNormal: Vector3,
  scratchAxis: Vector3,
  outQuat: Quaternion,
): void {
  scratchNormal.set(nx, ny, nz);
  if (scratchNormal.lengthSquared() < 1e-6) {
    outQuat.copyFrom(IDENTITY_QUAT);
    return;
  }
  scratchNormal.normalize();
  const dot = Vector3.Dot(UP_VECTOR, scratchNormal);
  if (dot > 0.999) {
    outQuat.copyFrom(IDENTITY_QUAT);
  } else if (dot < -0.999) {
    outQuat.copyFrom(FLIP_X_QUAT);
  } else {
    Vector3.CrossToRef(UP_VECTOR, scratchNormal, scratchAxis);
    scratchAxis.normalize();
    const angle = Math.acos(clamp(dot, -1, 1));
    Quaternion.RotationAxisToRef(scratchAxis, angle, outQuat);
  }
}

export class WorldRenderer {
  readonly camera: FreeCamera;
  private readonly sunLight: DirectionalLight;
  private readonly hemiLight: HemisphericLight;
  private readonly headlamp: PointLight;
  private readonly lampLights: PointLight[] = [];

  private readonly terrainMaterial: StandardMaterial;
  private lampBulbMaterial: StandardMaterial | null;
  private dynamiteMaterial: StandardMaterial | null;
  private lootMaterial: StandardMaterial | null;
  private vaultLootMaterial: StandardMaterial | null;
  private readonly chunkMeshes: Mesh[] = [];
  private readonly chunkBufferCapacities: number[] = [];
  private chunkPadPositions = new Float32Array(MIN_CHUNK_BUFFER_FLOATS);
  private chunkPadNormals = new Float32Array(MIN_CHUNK_BUFFER_FLOATS);
  private chunkPadColors = new Float32Array(MIN_CHUNK_BUFFER_FLOATS);
  private readonly chunkBoundMin = new Vector3();
  private readonly chunkBoundMax = new Vector3();
  private contextRestoredObserver: Observer<AbstractEngine> | null = null;

  // Compiled 3D glTF model catalog + tracked ModelInstances
  private readonly models: DigModelCatalog;
  private readonly staticModelInstances: ModelInstance[] = [];
  private readonly fenceThinMeshes: Mesh[] = [];
  private readonly toolModelInstances: (ModelInstance | null)[] = [];
  private readonly cloudModelInstances: ModelInstance[] = [];
  private readonly staticEnvironmentMeshes: Mesh[] = [];
  private readonly staticEnvironmentNodes: TransformNode[] = [];
  private readonly staticEnvironmentMaterials: StandardMaterial[] = [];
  private readonly fallbackBackyardMeshes: Mesh[] = [];
  private readonly fallbackBackyardMaterials: StandardMaterial[] = [];
  private readonly fallbackToolNodes: (TransformNode | null)[] = [];
  private readonly fallbackToolMatTiers = new Map<StandardMaterial, readonly number[]>();
  private readonly fallbackCloudMeshes: Mesh[] = [];
  private readonly fallbackCloudMaterials: StandardMaterial[] = [];
  private staticUpgraded = false;
  private cloudsUpgraded = false;
  private readonly toolSlotUpgraded: boolean[] = [false, false, false, false];
  private readonly toolSlotUsingGlb: boolean[] = [false, false, false, false];

  private readonly toolRoot: TransformNode;
  private readonly toolModels: (TransformNode | null)[] = [];
  private readonly drillSpinNodes: (TransformNode | null)[] = [null, null, null, null];
  private readonly glbSpinNodes: TransformNode[] = [];
  private activeToolTier = -1;

  private targetRing: Mesh | null = null;
  private targetRingMat: StandardMaterial | null = null;
  private readonly targetRingQuat = new Quaternion();

  // Hidden prototypes + hardware-instanced dynamic meshes (fallbacks when .glb models aren't loaded)
  private readonly lootPrototypes = new Map<LootShape, Mesh>();
  private readonly lootMeshes = new Map<string, InstancedMesh>();
  private readonly lootModelInstances = new Map<string, ModelInstance>();
  private readonly pipeMeshes = new Map<string, Mesh>();
  private readonly pipeModelInstances = new Map<string, ModelInstance>();
  private dynamitePrototype: Mesh | null = null;
  private readonly dynamiteMeshes = new Map<string, InstancedMesh>();
  private readonly dynamiteModelInstances = new Map<string, ModelInstance>();

  // Placed Glow Lamps: glTF caged work-lantern instances (or fallback ThinInstance spheres)
  private lampMesh: Mesh | null = null;
  private readonly lampMatrices = new Float32Array(MAX_PLACED_LAMPS * 16);
  private readonly syncedLampRefs: (PlacedLamp | undefined)[] = [];
  private readonly lampModelInstances = new Map<string, ModelInstance>();

  // Single ThinInstance mesh + shared material for all pooled 3D debris particles
  private debrisMesh: Mesh | null = null;
  private debrisMaterial: StandardMaterial | null = null;
  private readonly debrisPool: DebrisParticle[] = [];
  private readonly debrisMatrices = new Float32Array(DEBRIS_POOL_SIZE * 16);
  private readonly debrisColors = new Float32Array(DEBRIS_POOL_SIZE * 4);
  private debrisHadActive = false;

  // Reusable per-frame collections & math scratch values (zero per-frame heap allocations)
  private readonly activeLootIds = new Set<string>();
  private readonly activePipeIds = new Set<string>();
  private readonly activeDynIds = new Set<string>();
  private readonly activeLampIds = new Set<string>();
  private readonly lampSortEntries: LampSortEntry[] = [];
  private readonly scratchNormal = new Vector3();
  private readonly scratchAxis = new Vector3();
  private readonly scratchPos = new Vector3();
  private readonly scratchScale = new Vector3(1, 1, 1);
  private readonly scratchQuat = new Quaternion();
  private readonly scratchMat = new Matrix();
  private readonly fenceBayPos = new Vector3();
  private readonly fenceBayScale = new Vector3();
  private readonly fenceBayQuat = new Quaternion();
  private readonly fenceBayMat = new Matrix();
  private readonly fenceCombinedMat = new Matrix();

  private chargerHalo: Mesh | null = null;
  private shedBeacon: Mesh | null = null;
  private shedSign: Mesh | null = null;
  private readonly cloudNodes: TransformNode[] = [];
  private backyardBuilt = false;
  private toolsAndVfxBuilt = false;
  private suppressAutoUpgrade = false;
  private elapsedTime = 0;
  private lastWorldRevision = -1;
  private lastLightSortX = Number.NaN;
  private lastLightSortY = Number.NaN;
  private lastLightSortZ = Number.NaN;
  private lastLightLampCount = -1;
  private lastLightWorldRev = -1;
  private disposed = false;

  constructor(
    private readonly scene: Scene,
    private readonly sim: DigSimulation,
    options: WorldRendererOptions = {},
  ) {
    // First-person camera (Babylon default inputs intentionally NOT attached; driven by SharedInput)
    this.camera = new FreeCamera("digCamera", new Vector3(0, 1.42, -7.2), scene);
    this.camera.minZ = 0.08;
    this.camera.maxZ = 120;
    this.camera.fov = 1.05;
    this.camera.layerMask = 0x0fffffff;

    // Scene lighting & atmospheric fog
    this.scene.clearColor = DAY_SKY.clone();
    this.scene.fogMode = Scene.FOGMODE_EXP2;
    this.scene.fogColor = DAY_FOG.clone();
    this.scene.fogDensity = 0.008;

    this.hemiLight = new HemisphericLight("hemiLight", new Vector3(0.2, 1, -0.15), scene);
    this.hemiLight.intensity = 0.78;
    this.hemiLight.diffuse = new Color3(0.96, 0.98, 1.0);
    this.hemiLight.groundColor = new Color3(0.22, 0.28, 0.18);

    this.sunLight = new DirectionalLight("sunLight", new Vector3(-0.48, -0.85, 0.35), scene);
    this.sunLight.intensity = 0.95;
    this.sunLight.diffuse = new Color3(1.0, 0.96, 0.86);

    this.headlamp = new PointLight("headlamp", new Vector3(0, 1.5, 0), scene);
    this.headlamp.diffuse = new Color3(1.0, 0.95, 0.82);
    this.headlamp.specular = new Color3(0.4, 0.4, 0.35);
    this.headlamp.range = 16;
    this.headlamp.intensity = 0;
    this.headlamp.setEnabled(false);

    // Pooled point lights for placed Glow Lamps (scoped strictly to underground & tool meshes)
    for (let i = 0; i < MAX_ACTIVE_LAMP_LIGHTS; i += 1) {
      const light = new PointLight(`glowLampLight_${String(i)}`, new Vector3(0, -100, 0), scene);
      light.diffuse = new Color3(1.0, 0.82, 0.45);
      light.specular = new Color3(0.35, 0.28, 0.16);
      light.range = 12.5;
      light.intensity = 0;
      light.includeOnlyWithLayerMask = LAYER_UNDERGROUND;
      light.setEnabled(false);
      this.lampLights.push(light);
    }

    // Shared vertex-colored terrain material & shared dynamic entity materials
    this.terrainMaterial = new StandardMaterial("terrainMat", scene);
    this.terrainMaterial.diffuseColor = Color3.White();
    this.terrainMaterial.specularColor = Color3.Black();
    this.terrainMaterial.maxSimultaneousLights = MAX_TERRAIN_LIGHTS;

    this.lampBulbMaterial = createSolidMat(
      "lampBulbMatShared",
      scene,
      new Color3(1.0, 0.88, 0.55),
      new Color3(1.0, 0.88, 0.52),
    );
    this.lampBulbMaterial.disableLighting = true;

    this.dynamiteMaterial = createSolidMat(
      "dynamiteMatShared",
      scene,
      new Color3(0.92, 0.16, 0.14),
      new Color3(0.45, 0.12, 0.04),
    );
    this.dynamiteMaterial.maxSimultaneousLights = MAX_TERRAIN_LIGHTS;

    this.lootMaterial = createSolidMat(
      "lootMatShared",
      scene,
      Color3.White(),
      new Color3(0.45, 0.45, 0.45),
      new Color3(0.6, 0.6, 0.6),
    );
    this.lootMaterial.maxSimultaneousLights = MAX_TERRAIN_LIGHTS;

    this.vaultLootMaterial = createSolidMat(
      "lootMatVault",
      scene,
      new Color3(1.0, 0.85, 0.18),
      new Color3(0.75, 0.58, 0.12),
      new Color3(0.6, 0.6, 0.6),
    );
    this.vaultLootMaterial.maxSimultaneousLights = MAX_TERRAIN_LIGHTS;

    for (let c = 0; c < this.sim.world.chunkCount; c += 1) {
      const mesh = new Mesh(`terrainChunk_${String(c)}`, scene);
      mesh.material = this.terrainMaterial;
      mesh.useVertexColors = true;
      mesh.isUnIndexed = true;
      mesh.isPickable = false;
      this.chunkMeshes.push(mesh);
      this.chunkBufferCapacities.push(0);
    }

    // First-person held tool viewmodel anchor (populated in buildToolsAndVfxStage)
    this.toolRoot = new TransformNode("toolRoot", scene);
    this.toolRoot.parent = this.camera;
    this.toolRoot.position.set(0.38, -0.34, 0.72);

    const deferBuild = options.deferBuild === true;
    this.suppressAutoUpgrade = deferBuild;

    // Load Wave 1 surface + starter tool .glb models immediately (or defer when progressive); lazy-load Wave 2 underground models on demand
    this.models = new DigModelCatalog(scene, {
      ...(options.modelLoader ? { loader: options.modelLoader } : {}),
      autoLoad: !deferBuild,
      onSurfaceReady: () => {
        if (!this.disposed && !this.suppressAutoUpgrade) {
          this.upgradeSurfaceModels();
        }
      },
      onModelLoaded: (id) => {
        if (!this.disposed && !this.suppressAutoUpgrade) {
          this.handleModelLoaded(id);
        }
      },
    });

    // Rebuild all voxel terrain chunks cleanly after WebGL context loss/restore (e.g. Xbox Quick Resume)
    this.contextRestoredObserver = this.scene.getEngine().onContextRestoredObservable.add(() => {
      if (this.disposed) {
        return;
      }
      this.handleContextRestored();
    });

    this.lastWorldRevision = this.sim.worldRevision;
    if (!deferBuild) {
      this.buildBackyardStage();
      this.buildToolsAndVfxStage();
      this.syncDynamicWorld(0);
      this.rebuildDirtyChunks();
    }
  }

  buildBackyardStage(): void {
    if (this.disposed || this.backyardBuilt) {
      return;
    }
    this.backyardBuilt = true;
    const stations = this.buildBackyardEnvironment();
    this.chargerHalo = stations.chargerHalo;
    this.shedBeacon = stations.shedBeacon;
    this.shedSign = stations.shedSign;
  }

  buildToolsAndVfxStage(): void {
    if (this.disposed || this.toolsAndVfxBuilt) {
      return;
    }
    this.toolsAndVfxBuilt = true;

    // Hidden prototype meshes for fallback hardware-instanced revealed loot
    this.buildLootPrototypes();

    // Hidden cylinder prototype for fallback thrown dynamite instances
    this.dynamitePrototype = CreateCylinder(
      "dynamiteProto",
      { height: 0.34, diameter: 0.12, tessellation: 8 },
      this.scene,
    );
    this.dynamitePrototype.material = this.dynamiteMaterial;
    this.dynamitePrototype.isVisible = false;
    this.dynamitePrototype.isPickable = false;

    // Fallback ThinInstance sphere mesh for placed Glow Lamps when .glb isn't loaded
    this.lampMesh = CreateSphere(
      "placedLampsInstanced",
      { diameter: 0.24, segments: 8 },
      this.scene,
    );
    this.lampMesh.material = this.lampBulbMaterial;
    this.lampMesh.isPickable = false;
    this.lampMesh.alwaysSelectAsActiveMesh = true;
    this.lampMesh.thinInstanceSetBuffer("matrix", this.lampMatrices, 16, false);
    this.lampMesh.thinInstanceCount = 0;
    this.lampMesh.setEnabled(false);

    // Fallback first-person held tool viewmodels
    this.buildFallbackToolViewmodels();

    // Build 3D dig target indicator ring
    this.targetRingMat = createSolidMat(
      "targetRingMat",
      this.scene,
      new Color3(0.2, 0.92, 0.4),
      new Color3(0.18, 0.82, 0.32),
    );
    this.targetRingMat.disableLighting = true;
    this.targetRingMat.alpha = 0.72;
    this.targetRing = CreateTorus(
      "targetRing",
      { diameter: 1.4, thickness: 0.07, tessellation: 24 },
      this.scene,
    );
    this.targetRing.material = this.targetRingMat;
    this.targetRing.rotationQuaternion = this.targetRingQuat;
    this.targetRing.isPickable = false;
    this.targetRing.setEnabled(false);

    // Pre-allocate pooled 3D debris particles rendered via 1 ThinInstance mesh + 1 shared material
    this.debrisMaterial = createSolidMat("debrisMatShared", this.scene, Color3.White());
    this.debrisMaterial.maxSimultaneousLights = MAX_TERRAIN_LIGHTS;
    this.debrisMesh = CreateBox("debrisInstanced", { size: 0.16 }, this.scene);
    this.debrisMesh.material = this.debrisMaterial;
    this.debrisMesh.isPickable = false;
    this.debrisMesh.alwaysSelectAsActiveMesh = true;
    this.debrisMesh.thinInstanceSetBuffer("matrix", this.debrisMatrices, 16, false);
    this.debrisMesh.thinInstanceSetBuffer("color", this.debrisColors, 4, false);
    this.debrisMesh.thinInstanceCount = 0;
    this.debrisMesh.setEnabled(false);

    for (let i = 0; i < DEBRIS_POOL_SIZE; i += 1) {
      this.debrisPool.push({
        active: false,
        x: 0,
        y: -50,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        rotX: 0,
        rotY: 0,
        baseScale: 1,
        r: 0.45,
        g: 0.3,
        b: 0.18,
        life: 0,
        maxLife: 0.6,
      });
    }
  }

  startWave1ModelLoad(options?: DigModelWave1LoadOptions): Promise<boolean> {
    return this.models.loadWave1(options);
  }

  cancelWave1ModelLoad(): void {
    this.models.cancelWave1Load();
  }

  applyLoadedSurfaceModels(): void {
    if (this.disposed) {
      return;
    }
    this.suppressAutoUpgrade = false;
    this.upgradeSurfaceModels();
  }

  runShaderWarmup(): void {
    if (this.disposed || this.scene.isDisposed) {
      return;
    }
    try {
      runWideFovShaderWarmup(this.scene, this.camera, {
        warmupFov: 1.55,
        poses: BACKYARD_WARMUP_POSES,
        renderRestoredFrame: false,
      });
    } finally {
      this.elapsedTime = 0;
    }
  }

  areModelsReady(): boolean {
    return this.models.isReady();
  }

  areAllModelsLoaded(): boolean {
    return this.models.isAllLoaded();
  }

  getLoadedModelCount(): number {
    return this.models.loadedModelCount;
  }

  preloadAllModels(): Promise<void> {
    return this.models.preloadAll();
  }

  private handleContextRestored(): void {
    for (let i = 0; i < this.chunkMeshes.length; i += 1) {
      const mesh = this.chunkMeshes[i];
      mesh?.geometry?.dispose();
      this.chunkBufferCapacities[i] = 0;
    }
    this.sim.world.markAllChunksDirty();
    this.rebuildDirtyChunks();
  }

  private buildLootPrototypes(): void {
    const shapes: readonly LootShape[] = ["vault", "gem", "nugget", "artifact", "junk"];
    for (const shape of shapes) {
      let proto: Mesh;
      if (shape === "vault") {
        proto = CreateBox("lootProto_vault", { width: 1.1, height: 0.8, depth: 0.85 }, this.scene);
        proto.material = this.vaultLootMaterial;
      } else if (shape === "gem") {
        proto = CreatePolyhedron("lootProto_gem", { type: 1, size: 0.24 }, this.scene);
        proto.material = this.lootMaterial;
      } else if (shape === "nugget") {
        proto = CreatePolyhedron("lootProto_nugget", { type: 2, size: 0.22 }, this.scene);
        proto.material = this.lootMaterial;
      } else if (shape === "artifact") {
        proto = CreateCylinder(
          "lootProto_artifact",
          { height: 0.44, diameterTop: 0.14, diameterBottom: 0.3, tessellation: 8 },
          this.scene,
        );
        proto.material = this.lootMaterial;
      } else {
        proto = CreateBox("lootProto_junk", { size: 0.32 }, this.scene);
        proto.material = this.lootMaterial;
      }
      if (shape !== "vault") {
        proto.registerInstancedBuffer("color", 4);
        proto.instancedBuffers["color"] = new Color4(1, 1, 1, 1);
      }
      proto.isVisible = false;
      proto.isPickable = false;
      this.lootPrototypes.set(shape, proto);
    }
  }

  private buildBackyardEnvironment(): {
    readonly chargerHalo: Mesh;
    readonly shedBeacon: Mesh;
    readonly shedSign: Mesh;
  } {
    const grassMat = createSolidMat("yardGrassMat", this.scene, new Color3(0.24, 0.56, 0.19));
    grassMat.maxSimultaneousLights = 2;
    this.staticEnvironmentMaterials.push(grassMat);

    // 4 grass skirt panels framing the voxel dig mesh with clean 0.25m overlap (zero seam!)
    const holeHalf = 11.65;
    const outerHalf = 38;
    const sideWidth = outerHalf - holeHalf;
    const stripConfigs: readonly { name: string; w: number; h: number; x: number; z: number }[] = [
      {
        name: "grassNorth",
        w: outerHalf * 2,
        h: sideWidth,
        x: 0,
        z: holeHalf + sideWidth / 2,
      },
      {
        name: "grassSouth",
        w: outerHalf * 2,
        h: sideWidth,
        x: 0,
        z: -(holeHalf + sideWidth / 2),
      },
      {
        name: "grassEast",
        w: sideWidth,
        h: holeHalf * 2 + 0.4,
        x: holeHalf + sideWidth / 2,
        z: 0,
      },
      {
        name: "grassWest",
        w: sideWidth,
        h: holeHalf * 2 + 0.4,
        x: -(holeHalf + sideWidth / 2),
        z: 0,
      },
    ];
    const grassParts: Mesh[] = [];
    for (const cfg of stripConfigs) {
      const g = CreateGround(
        cfg.name,
        { width: cfg.w, height: cfg.h, subdivisions: 1 },
        this.scene,
      );
      g.position.set(cfg.x, -0.015, cfg.z);
      g.material = grassMat;
      grassParts.push(g);
    }
    const mergedGrass = mergeStaticGroup(grassParts, "yardGrassMerged", grassMat);
    if (mergedGrass) {
      mergedGrass.layerMask = LAYER_SURFACE;
      this.staticEnvironmentMeshes.push(mergedGrass);
    }

    // Permanent crisp DynamicTexture signs + animated station beacons (kept alongside 3D models)
    const shedSignMat = createSignMaterial("shedSignMat", this.scene, "#102018", "#2ec24f", [
      { text: "SHED SHOP", color: "#5ae077", size: 68, y: 92 },
      { text: "SELL & UPGRADE", color: "#f3f6fb", size: 42, y: 174 },
    ]);
    shedSignMat.maxSimultaneousLights = 2;
    this.staticEnvironmentMaterials.push(shedSignMat);
    const shedSign = CreateBox("shedSign", { width: 2.2, height: 1.05, depth: 0.12 }, this.scene);
    shedSign.position.set(SHED_TERMINAL_POS.x - 0.46, 2.55, SHED_TERMINAL_POS.z);
    shedSign.rotation.y = -Math.PI / 2;
    shedSign.material = shedSignMat;
    shedSign.layerMask = LAYER_SURFACE;
    freezeStaticMesh(shedSign);

    const screenMat = createSolidMat(
      "kioskScreenMat",
      this.scene,
      new Color3(0.14, 0.85, 0.38),
      new Color3(0.14, 0.75, 0.34),
    );
    screenMat.disableLighting = true;
    this.staticEnvironmentMaterials.push(screenMat);
    const shedBeacon = CreateTorus(
      "shedBeacon",
      { diameter: 1.75, thickness: 0.08, tessellation: 24 },
      this.scene,
    );
    shedBeacon.position.set(SHED_TERMINAL_POS.x + 0.5, 0.08, SHED_TERMINAL_POS.z);
    shedBeacon.material = screenMat;
    shedBeacon.isPickable = false;
    shedBeacon.layerMask = LAYER_SURFACE;

    const chargerGlowMat = createSolidMat(
      "chargerGlowMat",
      this.scene,
      new Color3(0.24, 0.96, 0.52),
      new Color3(0.18, 0.86, 0.42),
    );
    chargerGlowMat.disableLighting = true;
    this.staticEnvironmentMaterials.push(chargerGlowMat);
    const chargerHalo = CreateTorus(
      "chargerHalo",
      { diameter: 2.15, thickness: 0.1, tessellation: 24 },
      this.scene,
    );
    chargerHalo.position.set(CHARGER_PAD_POS.x, 0.15, CHARGER_PAD_POS.z);
    chargerHalo.material = chargerGlowMat;
    chargerHalo.isPickable = false;
    chargerHalo.layerMask = LAYER_SURFACE;

    // Yellow "811 — CALL BEFORE YOU DIG" Yard Sign (DynamicTexture text board)
    const woodMat = createSolidMat("signWoodMat", this.scene, new Color3(0.48, 0.34, 0.2));
    woodMat.maxSimultaneousLights = 2;
    this.staticEnvironmentMaterials.push(woodMat);
    const signRoot = new TransformNode("sign811Root", this.scene);
    signRoot.position.set(SIGN_811_POS.x, 0, SIGN_811_POS.z);
    signRoot.rotation.y = -0.35;
    signRoot.computeWorldMatrix(true);
    signRoot.freezeWorldMatrix();
    this.staticEnvironmentNodes.push(signRoot);

    for (const px of [-0.72, 0.72]) {
      const post = CreateBox(
        `signPost_${String(px)}`,
        { width: 0.12, height: 1.8, depth: 0.12 },
        this.scene,
      );
      post.position.set(px, 0.9, 0);
      post.material = woodMat;
      post.parent = signRoot;
      post.layerMask = LAYER_SURFACE;
      freezeStaticMesh(post);
      this.staticEnvironmentMeshes.push(post);
    }

    const sign811Mat = createSignMaterial("sign811Mat", this.scene, "#facc15", "#111827", [
      { text: "811", color: "#111827", size: 92, y: 78 },
      { text: "CALL BEFORE", color: "#111827", size: 46, y: 152 },
      { text: "YOU DIG!", color: "#b91c1c", size: 48, y: 204 },
    ]);
    sign811Mat.maxSimultaneousLights = 2;
    this.staticEnvironmentMaterials.push(sign811Mat);
    const signBoard = CreateBox(
      "sign811Board",
      { width: 2.1, height: 1.15, depth: 0.1 },
      this.scene,
    );
    signBoard.position.set(0, 1.62, 0);
    signBoard.material = sign811Mat;
    signBoard.parent = signRoot;
    signBoard.layerMask = LAYER_SURFACE;
    freezeStaticMesh(signBoard);
    this.staticEnvironmentMeshes.push(signBoard);

    // Lightweight synchronous fallback backyard props (replaced automatically when .glb models load)
    this.buildFallbackBackyardProps(screenMat);

    return { chargerHalo, shedBeacon, shedSign };
  }

  private trackFallbackBackyardMesh(mesh: Mesh | null): void {
    if (mesh) {
      mesh.layerMask = LAYER_SURFACE;
      this.fallbackBackyardMeshes.push(mesh);
    }
  }

  private buildFallbackBackyardProps(screenMat: StandardMaterial): void {
    const flagPoleMat = createSolidMat("flagPoleMat", this.scene, new Color3(0.75, 0.78, 0.82));
    const flagMat = createSolidMat(
      "flagMat",
      this.scene,
      new Color3(0.98, 0.48, 0.12),
      new Color3(0.28, 0.1, 0.02),
    );
    this.fallbackBackyardMaterials.push(flagPoleMat, flagMat);
    const flagOffset = DIG_HALF_EXTENT + 0.45;
    const corners: readonly (readonly [number, number])[] = [
      [-flagOffset, -flagOffset],
      [flagOffset, -flagOffset],
      [-flagOffset, flagOffset],
      [flagOffset, flagOffset],
    ];
    const flagPoleParts: Mesh[] = [];
    const flagPennantParts: Mesh[] = [];
    for (let i = 0; i < corners.length; i += 1) {
      const c = corners[i];
      if (!c) continue;
      const pole = CreateCylinder(
        `digFlagPole_${String(i)}`,
        { height: 0.7, diameter: 0.03, tessellation: 6 },
        this.scene,
      );
      pole.position.set(c[0], 0.35, c[1]);
      pole.material = flagPoleMat;
      flagPoleParts.push(pole);

      const pennant = CreateBox(
        `digFlagPennant_${String(i)}`,
        { width: 0.28, height: 0.18, depth: 0.02 },
        this.scene,
      );
      pennant.position.set(c[0] + 0.14, 0.62, c[1]);
      pennant.material = flagMat;
      flagPennantParts.push(pennant);
    }
    this.trackFallbackBackyardMesh(
      mergeStaticGroup(flagPennantParts, "digFlagPennantsMerged", flagMat),
    );

    const fenceMat = createSolidMat("fenceMat", this.scene, new Color3(0.93, 0.94, 0.92));
    fenceMat.maxSimultaneousLights = 2;
    this.fallbackBackyardMaterials.push(fenceMat);
    const fenceMinX = YARD_MIN_X - 0.4;
    const fenceMaxX = YARD_MAX_X + 0.4;
    const fenceMinZ = YARD_MIN_Z - 0.4;
    const fenceMaxZ = YARD_MAX_Z + 0.4;
    const fenceSpanX = fenceMaxX - fenceMinX;
    const fenceSpanZ = fenceMaxZ - fenceMinZ;
    const fenceCenterX = (fenceMinX + fenceMaxX) / 2;
    const fenceCenterZ = (fenceMinZ + fenceMaxZ) / 2;
    const fenceParts: Mesh[] = [];
    const buildFenceRun = (
      name: string,
      x: number,
      z: number,
      span: number,
      alongZ: boolean,
    ): void => {
      for (const railY of [0.42, 1.15]) {
        const rail = CreateBox(
          `${name}_rail_${String(railY)}`,
          alongZ
            ? { width: 0.07, height: 0.1, depth: span }
            : { width: span, height: 0.1, depth: 0.07 },
          this.scene,
        );
        rail.position.set(x, railY, z);
        rail.material = fenceMat;
        fenceParts.push(rail);
      }
      const postCount = Math.max(8, Math.round(span / 1.55));
      const halfSpan = span / 2;
      for (let i = 0; i <= postCount; i += 1) {
        const offset = -halfSpan + (i / postCount) * span;
        const post = CreateBox(
          `${name}_post_${String(i)}`,
          alongZ
            ? { width: 0.12, height: 1.55, depth: 0.14 }
            : { width: 0.14, height: 1.55, depth: 0.12 },
          this.scene,
        );
        post.position.set(alongZ ? x : x + offset, 0.77, alongZ ? z + offset : z);
        post.material = fenceMat;
        fenceParts.push(post);
      }
    };
    buildFenceRun("fenceNorth", fenceCenterX, fenceMaxZ, fenceSpanX, false);
    buildFenceRun("fenceSouth", fenceCenterX, fenceMinZ, fenceSpanX, false);
    buildFenceRun("fenceEast", fenceMaxX, fenceCenterZ, fenceSpanZ, true);
    buildFenceRun("fenceWest", fenceMinX, fenceCenterZ, fenceSpanZ, true);
    this.trackFallbackBackyardMesh(mergeStaticGroup(fenceParts, "yardFenceMerged", fenceMat));

    // Fallback house
    const houseWallMat = createSolidMat("houseWallMat", this.scene, new Color3(0.92, 0.89, 0.82));
    houseWallMat.maxSimultaneousLights = 2;
    const roofMat = createSolidMat("roofMat", this.scene, new Color3(0.24, 0.27, 0.34));
    roofMat.maxSimultaneousLights = 2;
    const windowMat = createSolidMat(
      "windowMat",
      this.scene,
      new Color3(0.46, 0.74, 0.92),
      new Color3(0.08, 0.16, 0.24),
    );
    const doorMat = createSolidMat("doorMat", this.scene, new Color3(0.2, 0.42, 0.66));
    this.fallbackBackyardMaterials.push(houseWallMat, roofMat, windowMat, doorMat);

    const houseZ = fenceMaxZ + 4.4;
    const houseBody = CreateBox("houseBody", { width: 16.5, height: 5.4, depth: 6.5 }, this.scene);
    houseBody.position.set(0, 2.7, houseZ);
    houseBody.material = houseWallMat;
    freezeStaticMesh(houseBody);
    this.trackFallbackBackyardMesh(houseBody);

    const roofParts: Mesh[] = [];
    const houseRoofBase = CreateBox(
      "houseRoofBase",
      { width: 17.8, height: 1.0, depth: 7.6 },
      this.scene,
    );
    houseRoofBase.position.set(0, 5.9, houseZ);
    houseRoofBase.material = roofMat;
    roofParts.push(houseRoofBase);

    const houseDoor = CreateBox(
      "houseDoor",
      { width: 1.45, height: 2.55, depth: 0.18 },
      this.scene,
    );
    houseDoor.position.set(0, 1.28, houseZ - 3.3);
    houseDoor.material = doorMat;
    freezeStaticMesh(houseDoor);
    this.trackFallbackBackyardMesh(houseDoor);

    const windowParts: Mesh[] = [];
    for (const wx of [-4.8, 4.8]) {
      const win = CreateBox(
        `houseWindow_${String(wx)}`,
        { width: 2.2, height: 1.55, depth: 0.16 },
        this.scene,
      );
      win.position.set(wx, 3.1, houseZ - 3.3);
      win.material = windowMat;
      windowParts.push(win);
    }
    this.trackFallbackBackyardMesh(mergeStaticGroup(windowParts, "houseWindowsMerged", windowMat));

    // Fallback shed + kiosk
    const shedMat = createSolidMat("shedMat", this.scene, new Color3(0.74, 0.18, 0.16));
    const trimMat = createSolidMat("shedTrimMat", this.scene, new Color3(0.95, 0.95, 0.94));
    this.fallbackBackyardMaterials.push(shedMat, trimMat);
    const shedCenterX = SHED_TERMINAL_POS.x - 2.2;
    const shedBody = CreateBox("shedBody", { width: 3.4, height: 3.1, depth: 4.2 }, this.scene);
    shedBody.position.set(shedCenterX, 1.55, SHED_TERMINAL_POS.z);
    shedBody.material = shedMat;
    freezeStaticMesh(shedBody);
    this.trackFallbackBackyardMesh(shedBody);

    const shedRoof = CreateBox("shedRoof", { width: 3.9, height: 0.45, depth: 4.6 }, this.scene);
    shedRoof.position.set(shedCenterX, 3.3, SHED_TERMINAL_POS.z);
    shedRoof.material = roofMat;
    roofParts.push(shedRoof);
    this.trackFallbackBackyardMesh(mergeStaticGroup(roofParts, "yardRoofsMerged", roofMat));

    const kioskBaseMat = createSolidMat("kioskBaseMat", this.scene, new Color3(0.16, 0.21, 0.28));
    this.fallbackBackyardMaterials.push(kioskBaseMat);
    const kioskBase = CreateBox(
      "kioskBase",
      { width: 0.72, height: 1.45, depth: 0.92 },
      this.scene,
    );
    kioskBase.position.set(SHED_TERMINAL_POS.x - 0.18, 0.72, SHED_TERMINAL_POS.z);
    kioskBase.material = kioskBaseMat;
    freezeStaticMesh(kioskBase);
    this.trackFallbackBackyardMesh(kioskBase);

    const kioskScreen = CreateBox(
      "kioskScreen",
      { width: 0.12, height: 0.56, depth: 0.72 },
      this.scene,
    );
    kioskScreen.position.set(SHED_TERMINAL_POS.x + 0.18, 1.15, SHED_TERMINAL_POS.z);
    kioskScreen.material = screenMat;
    freezeStaticMesh(kioskScreen);
    this.trackFallbackBackyardMesh(kioskScreen);

    // Fallback solar charger pad
    const padMat = createSolidMat(
      "chargerPadMat",
      this.scene,
      new Color3(0.14, 0.2, 0.27),
      new Color3(0.03, 0.08, 0.05),
    );
    this.fallbackBackyardMaterials.push(padMat);
    const chargerBase = CreateCylinder(
      "chargerPadBase",
      { height: 0.12, diameter: 2.4, tessellation: 24 },
      this.scene,
    );
    chargerBase.position.set(CHARGER_PAD_POS.x, 0.06, CHARGER_PAD_POS.z);
    chargerBase.material = padMat;
    freezeStaticMesh(chargerBase);
    this.trackFallbackBackyardMesh(chargerBase);

    const solarPanelMat = createSolidMat("solarPanelMat", this.scene, new Color3(0.1, 0.24, 0.58));
    this.fallbackBackyardMaterials.push(solarPanelMat);
    const solarPanel = CreateBox(
      "solarPanel",
      { width: 1.3, height: 0.08, depth: 1.7 },
      this.scene,
    );
    solarPanel.position.set(CHARGER_PAD_POS.x - 1.55, 1.1, CHARGER_PAD_POS.z);
    solarPanel.rotation.z = -0.52;
    solarPanel.material = solarPanelMat;
    freezeStaticMesh(solarPanel);
    this.trackFallbackBackyardMesh(solarPanel);

    const solarPole = CreateCylinder(
      "solarPole",
      { height: 1.1, diameter: 0.14, tessellation: 8 },
      this.scene,
    );
    solarPole.position.set(CHARGER_PAD_POS.x - 1.55, 0.55, CHARGER_PAD_POS.z);
    solarPole.material = trimMat;
    freezeStaticMesh(solarPole);
    this.trackFallbackBackyardMesh(solarPole);

    // Fallback flamingo + trees
    const pinkMat = createSolidMat("flamingoMat", this.scene, new Color3(0.98, 0.36, 0.62));
    this.fallbackBackyardMaterials.push(pinkMat);
    const flamX = YARD_MAX_X - 0.65;
    const flamZ = 2.6;
    const flamLeg = CreateCylinder(
      "flamLeg",
      { height: 0.72, diameter: 0.04, tessellation: 6 },
      this.scene,
    );
    flamLeg.position.set(flamX, 0.36, flamZ);
    flamLeg.material = flagPoleMat;
    flagPoleParts.push(flamLeg);
    this.trackFallbackBackyardMesh(mergeStaticGroup(flagPoleParts, "flagPolesMerged", flagPoleMat));

    const flamBody = CreateSphere("flamBody", { diameter: 0.44, segments: 8 }, this.scene);
    flamBody.position.set(flamX, 0.82, flamZ);
    flamBody.material = pinkMat;
    freezeStaticMesh(flamBody);
    this.trackFallbackBackyardMesh(flamBody);

    const trunkMat = createSolidMat("treeTrunkMat", this.scene, new Color3(0.42, 0.28, 0.16));
    trunkMat.maxSimultaneousLights = 2;
    const leafMat = createSolidMat("treeLeafMat", this.scene, new Color3(0.18, 0.46, 0.18));
    leafMat.maxSimultaneousLights = 2;
    this.fallbackBackyardMaterials.push(trunkMat, leafMat);
    const treeTrunks: Mesh[] = [];
    const treeCrowns: Mesh[] = [];
    for (let i = 0; i < BACKYARD_TREE_PLACEMENTS.length; i += 1) {
      const tc = BACKYARD_TREE_PLACEMENTS[i];
      if (!tc) continue;
      const trunk = CreateCylinder(
        `treeTrunk_${String(i)}`,
        { height: 2.8 * tc.scale, diameter: 0.55 * tc.scale, tessellation: 7 },
        this.scene,
      );
      trunk.position.set(tc.x, 1.4 * tc.scale, tc.z);
      trunk.material = trunkMat;
      treeTrunks.push(trunk);

      const crown = CreatePolyhedron(
        `treeCrown_${String(i)}`,
        { type: 1, size: 1.85 * tc.scale },
        this.scene,
      );
      crown.position.set(tc.x, 3.7 * tc.scale, tc.z);
      crown.material = leafMat;
      treeCrowns.push(crown);
    }
    this.trackFallbackBackyardMesh(mergeStaticGroup(treeTrunks, "treeTrunksMerged", trunkMat));
    this.trackFallbackBackyardMesh(mergeStaticGroup(treeCrowns, "treeCrownsMerged", leafMat));

    // Fallback drifting clouds
    const cloudMat = createSolidMat(
      "cloudMat",
      this.scene,
      Color3.White(),
      new Color3(0.95, 0.97, 1.0),
    );
    cloudMat.disableLighting = true;
    this.fallbackCloudMaterials.push(cloudMat);
    for (let i = 0; i < CLOUD_INITIAL_POSITIONS.length; i += 1) {
      const cp = CLOUD_INITIAL_POSITIONS[i];
      if (!cp) continue;
      const cloud = CreateBox(
        `cloud_${String(i)}`,
        { width: 6.2, height: 1.3, depth: 3.1 },
        this.scene,
      );
      cloud.position.set(cp[0], cp[1], cp[2]);
      cloud.material = cloudMat;
      cloud.layerMask = LAYER_SURFACE;
      this.fallbackCloudMeshes.push(cloud);
      this.cloudNodes.push(cloud);
    }
  }

  private buildFallbackToolViewmodels(): void {
    const woodMat = createSolidMat("toolWoodMat", this.scene, new Color3(0.54, 0.34, 0.18));
    const rustyMat = createSolidMat("toolRustyMat", this.scene, new Color3(0.55, 0.38, 0.3));
    const steelMat = createSolidMat(
      "toolSteelMat",
      this.scene,
      new Color3(0.76, 0.82, 0.88),
      undefined,
      new Color3(0.45, 0.5, 0.55),
    );
    const drillYellowMat = createSolidMat(
      "toolDrillYellowMat",
      this.scene,
      new Color3(0.95, 0.72, 0.12),
    );
    const darkMetalMat = createSolidMat(
      "toolDarkMetalMat",
      this.scene,
      new Color3(0.18, 0.22, 0.28),
    );
    const plasmaGlowMat = createSolidMat(
      "toolPlasmaGlowMat",
      this.scene,
      new Color3(0.18, 0.96, 0.62),
      new Color3(0.2, 0.92, 0.58),
    );
    for (const mat of [woodMat, rustyMat, steelMat, drillYellowMat, darkMetalMat, plasmaGlowMat]) {
      mat.maxSimultaneousLights = MAX_TOOL_LIGHTS;
    }
    this.fallbackToolMatTiers.set(woodMat, [0]);
    this.fallbackToolMatTiers.set(rustyMat, [0]);
    this.fallbackToolMatTiers.set(steelMat, [1, 2]);
    this.fallbackToolMatTiers.set(darkMetalMat, [1, 3]);
    this.fallbackToolMatTiers.set(drillYellowMat, [2]);
    this.fallbackToolMatTiers.set(plasmaGlowMat, [3]);

    // Tier 0: Rusty Shovel
    const t0 = new TransformNode("toolTier0", this.scene);
    t0.parent = this.toolRoot;
    const h0 = CreateCylinder("shovelHandle0", { height: 0.64, diameter: 0.042 }, this.scene);
    h0.rotation.x = Math.PI / 2 - 0.18;
    h0.position.set(0, -0.02, 0.02);
    h0.material = woodMat;
    h0.parent = t0;
    const b0 = CreateBox("shovelBlade0", { width: 0.18, height: 0.024, depth: 0.24 }, this.scene);
    b0.position.set(0, -0.08, 0.36);
    b0.rotation.x = 0.22;
    b0.material = rustyMat;
    b0.parent = t0;
    this.toolModels.push(t0);
    this.toolModelInstances.push(null);
    this.fallbackToolNodes.push(t0);

    // Tier 1: Steel Spade
    const t1 = new TransformNode("toolTier1", this.scene);
    t1.parent = this.toolRoot;
    const h1 = CreateCylinder("shovelHandle1", { height: 0.66, diameter: 0.044 }, this.scene);
    h1.rotation.x = Math.PI / 2 - 0.18;
    h1.position.set(0, -0.02, 0.02);
    h1.material = darkMetalMat;
    h1.parent = t1;
    const b1 = CreateBox("shovelBlade1", { width: 0.23, height: 0.026, depth: 0.26 }, this.scene);
    b1.position.set(0, -0.08, 0.38);
    b1.rotation.x = 0.2;
    b1.material = steelMat;
    b1.parent = t1;
    this.toolModels.push(t1);
    this.toolModelInstances.push(null);
    this.fallbackToolNodes.push(t1);

    // Tier 2: Pneumatic Drill
    const t2 = new TransformNode("toolTier2", this.scene);
    t2.parent = this.toolRoot;
    const body2 = CreateBox("drillBody2", { width: 0.13, height: 0.13, depth: 0.28 }, this.scene);
    body2.position.set(0, 0.01, 0.08);
    body2.material = drillYellowMat;
    body2.parent = t2;
    const bit2 = CreateCylinder(
      "drillBit2",
      { height: 0.3, diameterTop: 0.02, diameterBottom: 0.1, tessellation: 6 },
      this.scene,
    );
    bit2.rotation.x = Math.PI / 2;
    bit2.position.set(0, 0.01, 0.35);
    bit2.material = steelMat;
    bit2.parent = t2;
    this.drillSpinNodes[2] = bit2;
    this.toolModels.push(t2);
    this.toolModelInstances.push(null);
    this.fallbackToolNodes.push(t2);

    // Tier 3: Plasma Bore
    const t3 = new TransformNode("toolTier3", this.scene);
    t3.parent = this.toolRoot;
    const body3 = CreateBox("boreBody3", { width: 0.14, height: 0.13, depth: 0.32 }, this.scene);
    body3.position.set(0, 0.01, 0.08);
    body3.material = darkMetalMat;
    body3.parent = t3;
    const core3 = CreateCylinder("boreCore3", { height: 0.26, diameter: 0.075 }, this.scene);
    core3.rotation.x = Math.PI / 2;
    core3.position.set(0, 0.02, 0.32);
    core3.material = plasmaGlowMat;
    core3.parent = t3;
    const ring3 = CreateTorus("boreRing3", { diameter: 0.14, thickness: 0.024 }, this.scene);
    ring3.rotation.x = Math.PI / 2;
    ring3.position.set(0, 0.02, 0.42);
    ring3.material = plasmaGlowMat;
    ring3.parent = t3;
    this.drillSpinNodes[3] = core3;
    this.toolModels.push(t3);
    this.toolModelInstances.push(null);
    this.fallbackToolNodes.push(t3);
  }

  private upgradeToolSlot(tierIdx: number): void {
    const id = TOOL_MODEL_IDS[tierIdx];
    if (!id || this.toolSlotUpgraded[tierIdx] || !this.models.isLoaded(id)) {
      return;
    }
    const inst = this.models.instantiate(id, {
      namePrefix: `toolGlb_${String(tierIdx)}`,
    });
    if (!inst) {
      return;
    }
    this.toolSlotUpgraded[tierIdx] = true;
    this.toolSlotUsingGlb[tierIdx] = true;

    const fallbackNode = this.fallbackToolNodes[tierIdx];
    if (fallbackNode) {
      fallbackNode.dispose(false, false);
      this.fallbackToolNodes[tierIdx] = null;
    }
    this.drillSpinNodes[tierIdx] = null;

    // Dispose any fallback tool material whose dependent tiers have all upgraded
    for (const [mat, tiers] of this.fallbackToolMatTiers) {
      if (tiers.every((t) => this.toolSlotUpgraded[t])) {
        mat.dispose();
        this.fallbackToolMatTiers.delete(mat);
      }
    }

    inst.root.parent = this.toolRoot;
    this.toolModelInstances[tierIdx] = inst;
    this.toolModels[tierIdx] = inst.root;
    for (const desc of inst.root.getDescendants(false)) {
      if (
        desc instanceof TransformNode &&
        (desc.name.endsWith("_SpinBit") || desc.name.endsWith("_SpinCore"))
      ) {
        desc.rotationQuaternion = null;
        this.glbSpinNodes.push(desc);
      }
    }
    this.activeToolTier = -1;
    this.setActiveToolTier(this.sim.shovelTierIdx);
  }

  private disposeReplacedFallbackDynamicAssets(id: DigModelId): void {
    if (id === "glow-lamp") {
      if (this.lampMesh) {
        this.lampMesh.dispose();
        this.lampMesh = null;
      }
      if (this.lampBulbMaterial) {
        this.lampBulbMaterial.dispose();
        this.lampBulbMaterial = null;
      }
      return;
    }

    if (id === "dynamite-bundle") {
      if (this.dynamitePrototype) {
        this.dynamitePrototype.dispose();
        this.dynamitePrototype = null;
      }
      if (this.dynamiteMaterial) {
        this.dynamiteMaterial.dispose();
        this.dynamiteMaterial = null;
      }
      return;
    }

    if (id.startsWith("loot-")) {
      const shapes: readonly LootShape[] = ["vault", "gem", "nugget", "artifact", "junk"];
      for (const shape of shapes) {
        const proto = this.lootPrototypes.get(shape);
        if (!proto) continue;
        const required = LOOT_SHAPES_BY_MODEL_IDS[shape];
        if (required.every((modelId) => this.models.isLoaded(modelId))) {
          proto.dispose();
          this.lootPrototypes.delete(shape);
          if (shape === "vault" && this.vaultLootMaterial) {
            this.vaultLootMaterial.dispose();
            this.vaultLootMaterial = null;
          }
        }
      }
      if (
        this.lootMaterial &&
        !this.lootPrototypes.has("gem") &&
        !this.lootPrototypes.has("nugget") &&
        !this.lootPrototypes.has("artifact") &&
        !this.lootPrototypes.has("junk")
      ) {
        this.lootMaterial.dispose();
        this.lootMaterial = null;
      }
    }
  }

  private handleModelLoaded(id: DigModelId): void {
    const toolIdx = TOOL_MODEL_IDS.indexOf(id);
    if (toolIdx >= 0) {
      this.upgradeToolSlot(toolIdx);
      return;
    }

    if (id === "fluffy-cloud") {
      this.upgradeSurfaceModels();
      return;
    }

    if (
      id === "glow-lamp" ||
      id === "dynamite-bundle" ||
      id.startsWith("loot-") ||
      id.startsWith("pipe-")
    ) {
      // Upgrade only fallback dynamic entities without touching in-flight debrisPool particles
      this.syncDynamicWorld(0);
      this.disposeReplacedFallbackDynamicAssets(id);
    }
  }

  private upgradeSurfaceModels(): void {
    if (this.models.loadedModelCount === 0) {
      return;
    }

    // 1. Upgrade Backyard static environment if environment models loaded
    const hasBackyardModels =
      this.models.isLoaded("backyard-house") &&
      this.models.isLoaded("backyard-shed") &&
      this.models.isLoaded("solar-charger") &&
      this.models.isLoaded("lawn-flamingo") &&
      this.models.isLoaded("backyard-oak") &&
      this.models.isLoaded("backyard-pine") &&
      this.models.isLoaded("picket-fence-section") &&
      this.models.isLoaded("marking-flag");

    if (!this.staticUpgraded && hasBackyardModels) {
      this.staticUpgraded = true;
      for (const mesh of this.fallbackBackyardMeshes) {
        mesh.dispose();
      }
      this.fallbackBackyardMeshes.length = 0;
      for (const mat of this.fallbackBackyardMaterials) {
        mat.dispose();
      }
      this.fallbackBackyardMaterials.length = 0;
      this.mountGlbBackyardEnvironment();
    }

    // 2. Upgrade Drifting Clouds
    if (!this.cloudsUpgraded && this.models.isLoaded("fluffy-cloud")) {
      this.cloudsUpgraded = true;
      const currentPositions = this.cloudNodes.map((n) => n.position.clone());
      for (const mesh of this.fallbackCloudMeshes) {
        mesh.dispose();
      }
      this.fallbackCloudMeshes.length = 0;
      for (const mat of this.fallbackCloudMaterials) {
        mat.dispose();
      }
      this.fallbackCloudMaterials.length = 0;
      this.cloudNodes.length = 0;

      for (let i = 0; i < CLOUD_INITIAL_POSITIONS.length; i += 1) {
        const inst = this.models.instantiate("fluffy-cloud", {
          namePrefix: `cloudGlb_${String(i)}`,
        });
        if (!inst) continue;
        const pos = currentPositions[i];
        const fallbackPos = CLOUD_INITIAL_POSITIONS[i];
        if (pos) {
          inst.root.position.copyFrom(pos);
        } else if (fallbackPos) {
          inst.root.position.set(fallbackPos[0], fallbackPos[1], fallbackPos[2]);
        }
        const scale = 0.92 + (i % 3) * 0.14;
        inst.root.scaling.set(scale, scale * 0.95, scale);
        inst.root.rotation.y = i * 1.15;
        for (const childMesh of inst.root.getChildMeshes(false)) {
          childMesh.layerMask = LAYER_SURFACE;
        }
        this.cloudModelInstances.push(inst);
        this.cloudNodes.push(inst.root);
      }
    }

    // 3. Upgrade any loaded tool tiers
    for (let i = 0; i < TOOL_MODEL_IDS.length; i += 1) {
      this.upgradeToolSlot(i);
    }
  }

  private placeStaticModel(
    id: DigModelId,
    namePrefix: string,
    x: number,
    y: number,
    z: number,
    rotY = 0,
    scaleX = 1,
    scaleY = scaleX,
    scaleZ = scaleX,
  ): void {
    const inst = this.models.instantiate(id, { namePrefix });
    if (!inst) return;
    inst.root.position.set(x, y, z);
    inst.root.rotation.y = rotY;
    inst.root.scaling.set(scaleX, scaleY, scaleZ);
    for (const mesh of inst.root.getChildMeshes(false)) {
      mesh.layerMask = LAYER_SURFACE;
    }
    inst.freeze();
    this.staticModelInstances.push(inst);
  }

  private mountGlbBackyardEnvironment(): void {
    const fenceMinX = YARD_MIN_X - 0.4;
    const fenceMaxX = YARD_MAX_X + 0.4;
    const fenceMinZ = YARD_MIN_Z - 0.4;
    const fenceMaxZ = YARD_MAX_Z + 0.4;
    const fenceSpanX = fenceMaxX - fenceMinX;
    const fenceSpanZ = fenceMaxZ - fenceMinZ;

    // 1. Suburban House facing South (-Z) toward the yard
    this.placeStaticModel("backyard-house", "houseGlb", 0, 0, fenceMaxZ + 4.4, Math.PI);

    // 2. Red Backyard Shed + Contractor Shop Kiosk facing East (+X) toward the yard
    const shedCenterX = SHED_TERMINAL_POS.x - 2.2;
    this.placeStaticModel(
      "backyard-shed",
      "shedGlb",
      shedCenterX,
      0,
      SHED_TERMINAL_POS.z,
      Math.PI / 2,
    );
    // Align crisp DynamicTexture SHED SHOP sign onto the upper red gable facade
    if (this.shedSign) {
      this.shedSign.unfreezeWorldMatrix();
      this.shedSign.position.set(SHED_TERMINAL_POS.x - 0.42, 2.74, SHED_TERMINAL_POS.z);
      freezeStaticMesh(this.shedSign);
    }

    // 3. Solar Battery Charger Pad + Framed Solar Panel Array (facing East +X)
    this.placeStaticModel(
      "solar-charger",
      "solarChargerGlb",
      CHARGER_PAD_POS.x,
      0,
      CHARGER_PAD_POS.z,
      Math.PI / 2,
    );

    // 4. Sculpted Pink Suburban Lawn Flamingo on the East perimeter
    this.placeStaticModel("lawn-flamingo", "flamingoGlb", YARD_MAX_X - 0.65, 0, 2.6, 0.35);

    // 5. Stylized Backyard Oaks & Pines outside the fence
    for (let i = 0; i < BACKYARD_TREE_PLACEMENTS.length; i += 1) {
      const tc = BACKYARD_TREE_PLACEMENTS[i];
      if (!tc) continue;
      this.placeStaticModel(tc.kind, `treeGlb_${String(i)}`, tc.x, 0, tc.z, tc.yaw, tc.scale);
    }

    // 6. Four 811 Orange Marking Flags at dig square corners
    const flagOffset = DIG_HALF_EXTENT + 0.45;
    const flagCorners: readonly (readonly [number, number, number])[] = [
      [-flagOffset, -flagOffset, 0.3],
      [flagOffset, -flagOffset, 2.8],
      [-flagOffset, flagOffset, -0.4],
      [flagOffset, flagOffset, 2.5],
    ];
    for (let i = 0; i < flagCorners.length; i += 1) {
      const fc = flagCorners[i];
      if (!fc) continue;
      this.placeStaticModel("marking-flag", `flagGlb_${String(i)}`, fc[0], 0, fc[1], fc[2]);
    }

    // 7. Tileable Pointed White Picket Fence around all 4 yard sides batched via static ThinInstances
    const fenceTemplate = this.models.instantiate("picket-fence-section", {
      namePrefix: "fenceGlbTemplate",
      doNotInstantiate: true,
    });
    if (fenceTemplate) {
      fenceTemplate.root.computeWorldMatrix(true);
      const baySpecs: {
        readonly x: number;
        readonly z: number;
        readonly rotY: number;
        readonly scaleX: number;
      }[] = [];
      const collectFenceRun = (
        startX: number,
        startZ: number,
        dirX: number,
        dirZ: number,
        span: number,
        rotY: number,
      ): void => {
        const bays = Math.max(1, Math.round(span / FENCE_BAY_LENGTH));
        const bayWidth = span / bays;
        const scaleX = bayWidth / FENCE_BAY_LENGTH;
        for (let i = 0; i < bays; i += 1) {
          const dist = (i + 0.5) * bayWidth;
          baySpecs.push({
            x: startX + dirX * dist,
            z: startZ + dirZ * dist,
            rotY,
            scaleX,
          });
        }
      };

      // North run (+X), South run (+X), East run (+Z), West run (+Z)
      collectFenceRun(fenceMinX, fenceMaxZ, 1, 0, fenceSpanX, 0);
      collectFenceRun(fenceMaxX, fenceMinZ, -1, 0, fenceSpanX, Math.PI);
      collectFenceRun(fenceMaxX, fenceMaxZ, 0, -1, fenceSpanZ, Math.PI / 2);
      collectFenceRun(fenceMinX, fenceMinZ, 0, 1, fenceSpanZ, -Math.PI / 2);

      for (const abstractChild of fenceTemplate.root.getChildMeshes(false)) {
        if (!(abstractChild instanceof Mesh) || abstractChild.getTotalVertices() === 0) {
          continue;
        }
        abstractChild.computeWorldMatrix(true);
        const childLocalMat = abstractChild.getWorldMatrix().clone();
        const matrices = new Float32Array(baySpecs.length * 16);
        for (let i = 0; i < baySpecs.length; i += 1) {
          const spec = baySpecs[i];
          if (!spec) continue;
          this.fenceBayPos.set(spec.x, 0, spec.z);
          this.fenceBayScale.set(spec.scaleX, 1, 1);
          Quaternion.FromEulerAnglesToRef(0, spec.rotY, 0, this.fenceBayQuat);
          Matrix.ComposeToRef(
            this.fenceBayScale,
            this.fenceBayQuat,
            this.fenceBayPos,
            this.fenceBayMat,
          );
          childLocalMat.multiplyToRef(this.fenceBayMat, this.fenceCombinedMat);
          this.fenceCombinedMat.copyToArray(matrices, i * 16);
        }
        abstractChild.parent = null;
        abstractChild.position.set(0, 0, 0);
        abstractChild.rotationQuaternion = null;
        abstractChild.rotation.set(0, 0, 0);
        abstractChild.scaling.set(1, 1, 1);
        abstractChild.layerMask = LAYER_SURFACE;
        abstractChild.thinInstanceSetBuffer("matrix", matrices, 16, true);
        abstractChild.thinInstanceRefreshBoundingInfo(false);
        freezeStaticMesh(abstractChild);
        this.fenceThinMeshes.push(abstractChild);
      }
      this.staticModelInstances.push(fenceTemplate);
    }
  }

  private setActiveToolTier(tierIdx: number): void {
    if (this.activeToolTier === tierIdx) {
      return;
    }
    this.activeToolTier = tierIdx;
    for (let i = 0; i < this.toolModels.length; i += 1) {
      this.toolModels[i]?.setEnabled(i === tierIdx);
    }
  }

  private ensureChunkPadCapacity(requiredFloats: number): void {
    if (requiredFloats <= this.chunkPadPositions.length) {
      return;
    }
    let nextLen = this.chunkPadPositions.length;
    while (nextLen < requiredFloats) {
      nextLen *= 2;
    }
    this.chunkPadPositions = new Float32Array(nextLen);
    this.chunkPadNormals = new Float32Array(nextLen);
    this.chunkPadColors = new Float32Array(nextLen);
  }

  rebuildDirtyChunks(maxCount?: number): number {
    const dirty = this.sim.world.consumeDirtyChunks(maxCount);
    if (dirty.length === 0) {
      return 0;
    }

    for (const chunkIdx of dirty) {
      const mesh = this.chunkMeshes[chunkIdx];
      if (!mesh) continue;
      const geom = this.sim.world.buildChunkGeometryView(chunkIdx);

      if (geom.triangleCount === 0) {
        mesh.geometry?.dispose();
        mesh.setEnabled(false);
        this.chunkBufferCapacities[chunkIdx] = 0;
        continue;
      }

      const activeFloatCount = geom.positions.length;
      const activeVertexCount = geom.triangleCount * 3;
      const currentCapacity = this.chunkBufferCapacities[chunkIdx] ?? 0;

      if (mesh.geometry && currentCapacity >= activeFloatCount) {
        // Fast in-place dynamic VBO update (zero WebGL buffer/VAO churn)
        mesh.geometry.updateVerticesDataDirectly(VertexBuffer.PositionKind, geom.positions, 0);
        mesh.geometry.updateVerticesDataDirectly(VertexBuffer.NormalKind, geom.normals, 0);
        mesh.geometry.updateVerticesDataDirectly(VertexBuffer.ColorKind, geom.colors, 0);
        mesh.geometry.clearCachedData();
        const subMesh = mesh.subMeshes[0];
        if (subMesh) {
          subMesh.verticesStart = 0;
          subMesh.verticesCount = activeVertexCount;
        }
        mesh.setEnabled(true);
      } else {
        // Allocate pre-sized updatable buffers with headroom so subsequent digs update in-place
        const nextCapacity = Math.max(
          MIN_CHUNK_BUFFER_FLOATS,
          Math.ceil((activeFloatCount * 1.5) / 9) * 9,
        );
        this.ensureChunkPadCapacity(nextCapacity);
        this.chunkPadPositions.set(geom.positions, 0);
        this.chunkPadNormals.set(geom.normals, 0);
        this.chunkPadColors.set(geom.colors, 0);

        mesh.setVerticesData(
          VertexBuffer.PositionKind,
          this.chunkPadPositions.subarray(0, nextCapacity),
          true,
        );
        mesh.setVerticesData(
          VertexBuffer.NormalKind,
          this.chunkPadNormals.subarray(0, nextCapacity),
          true,
        );
        mesh.setVerticesData(
          VertexBuffer.ColorKind,
          this.chunkPadColors.subarray(0, nextCapacity),
          true,
          3,
        );
        mesh.geometry?.clearCachedData();
        mesh.isUnIndexed = true;
        const subMesh = mesh.subMeshes[0];
        if (subMesh) {
          subMesh.verticesStart = 0;
          subMesh.verticesCount = activeVertexCount;
        }
        const bounds = this.sim.world.getChunkWorldBounds(chunkIdx);
        this.chunkBoundMin.set(bounds.minX, bounds.minY, bounds.minZ);
        this.chunkBoundMax.set(bounds.maxX, bounds.maxY, bounds.maxZ);
        mesh.buildBoundingInfo(this.chunkBoundMin, this.chunkBoundMax);
        this.chunkBufferCapacities[chunkIdx] = nextCapacity;
        mesh.setEnabled(true);
        freezeStaticMesh(mesh);
      }
    }
    return dirty.length;
  }

  private flushDynamicWorld(): void {
    for (const [, mesh] of this.lootMeshes) {
      mesh.dispose();
    }
    this.lootMeshes.clear();
    for (const [, inst] of this.lootModelInstances) {
      inst.dispose();
    }
    this.lootModelInstances.clear();

    for (const [, mesh] of this.pipeMeshes) {
      mesh.material?.dispose();
      mesh.dispose();
    }
    this.pipeMeshes.clear();
    for (const [, inst] of this.pipeModelInstances) {
      inst.dispose();
    }
    this.pipeModelInstances.clear();

    for (const [, mesh] of this.dynamiteMeshes) {
      mesh.dispose();
    }
    this.dynamiteMeshes.clear();
    for (const [, inst] of this.dynamiteModelInstances) {
      inst.dispose();
    }
    this.dynamiteModelInstances.clear();

    for (const [, inst] of this.lampModelInstances) {
      inst.dispose();
    }
    this.lampModelInstances.clear();

    this.syncedLampRefs.length = 0;
    if (this.lampMesh) {
      this.lampMesh.thinInstanceCount = 0;
      this.lampMesh.setEnabled(false);
    }
    this.lastLightSortX = Number.NaN;
    this.lastLightSortY = Number.NaN;
    this.lastLightSortZ = Number.NaN;
    this.lastLightLampCount = -1;
    this.lastLightWorldRev = -1;

    for (const p of this.debrisPool) {
      p.active = false;
    }
    if (this.debrisMesh) {
      this.debrisMesh.thinInstanceCount = 0;
      this.debrisMesh.setEnabled(false);
    }
    this.debrisHadActive = false;
  }

  spawnDebrisBurst(origin: Vec3, color: RgbTuple, count: number, speedScale = 1): void {
    let spawned = 0;
    for (const p of this.debrisPool) {
      if (p.active) continue;
      p.active = true;
      p.x = origin.x;
      p.y = origin.y + 0.08;
      p.z = origin.z;
      const angle = (spawned / Math.max(1, count)) * Math.PI * 2 + (spawned % 3) * 0.4;
      const horiz = (1.1 + ((spawned * 37) % 10) * 0.18) * speedScale;
      p.vx = Math.cos(angle) * horiz;
      p.vy = (2.6 + ((spawned * 19) % 10) * 0.25) * speedScale;
      p.vz = Math.sin(angle) * horiz;
      p.rotX = 0;
      p.rotY = 0;
      p.baseScale = 0.8 + ((spawned * 7) % 5) * 0.14;
      p.r = color.r;
      p.g = color.g;
      p.b = color.b;
      p.life = 0;
      p.maxLife = 0.45 + ((spawned * 13) % 5) * 0.08;
      spawned += 1;
      if (spawned >= count) {
        break;
      }
    }
  }

  handleEvents(events: readonly SimEvent[]): void {
    for (const ev of events) {
      switch (ev.type) {
        case "dig":
          this.spawnDebrisBurst(ev.pos, ev.color, 7, 1.0);
          break;
        case "hardBlock":
          this.spawnDebrisBurst(ev.pos, { r: 0.95, g: 0.85, b: 0.4 }, 4, 0.7);
          break;
        case "explosion":
          this.spawnDebrisBurst(ev.pos, ev.color, 18, 2.1);
          break;
        case "pipeHit":
          this.spawnDebrisBurst(ev.pos, ev.color, 14, 1.6);
          break;
        case "loot":
          this.spawnDebrisBurst(ev.pos, { r: 1.0, g: 0.92, b: 0.35 }, 8, 1.15);
          break;
        default:
          break;
      }
    }
  }

  update(dt: number): void {
    const animDt = this.sim.frozen || this.sim.mode === "paused" ? 0 : dt;
    const worldChanged = this.sim.worldRevision !== this.lastWorldRevision;
    if (worldChanged) {
      this.lastWorldRevision = this.sim.worldRevision;
      this.flushDynamicWorld();
      this.elapsedTime = 0;
      for (let i = 0; i < this.cloudNodes.length; i += 1) {
        const cloud = this.cloudNodes[i];
        const initPos = CLOUD_INITIAL_POSITIONS[i];
        if (cloud && initPos) {
          cloud.position.set(initPos[0], initPos[1], initPos[2]);
        }
      }
      for (const spinner of this.drillSpinNodes) {
        if (spinner) {
          spinner.rotation.y = 0;
        }
      }
      for (const spinner of this.glbSpinNodes) {
        spinner.rotation.z = 0;
      }
    } else {
      this.elapsedTime += animDt;
    }

    // 1. Rebuild any terrain chunks carved this frame
    this.rebuildDirtyChunks();

    // 2. Sync camera position & first-person orientation (scenic backyard vista on Title Screen)
    const isTitleMenu = this.sim.mode === "menu";
    const eyeX = isTitleMenu ? PLAYER_SPAWN_X : this.sim.playerX;
    const eyeY = (isTitleMenu ? PLAYER_SPAWN_Y : this.sim.playerY) + PLAYER_EYE_HEIGHT;
    const eyeZ = isTitleMenu ? PLAYER_SPAWN_Z : this.sim.playerZ;
    this.camera.position.set(eyeX, eyeY, eyeZ);
    // Babylon FreeCamera: rotation.y is yaw around Y, rotation.x is pitch (negative = look up)
    const camPitch = isTitleMenu ? PLAYER_SPAWN_PITCH : this.sim.pitch;
    const camYaw = isTitleMenu ? PLAYER_SPAWN_YAW : this.sim.yaw;
    this.camera.rotation.set(-camPitch, camYaw, 0);

    // 3. Dynamic depth-based sky, fog, sun & fixed underground light pool
    const depth = isTitleMenu ? 0 : this.sim.getPlayerDepth();
    const darkFactor = clamp((depth - 1.2) / 10.5, 0, 1);

    this.scene.clearColor.r = lerp(DAY_SKY.r, CAVE_SKY.r, darkFactor);
    this.scene.clearColor.g = lerp(DAY_SKY.g, CAVE_SKY.g, darkFactor);
    this.scene.clearColor.b = lerp(DAY_SKY.b, CAVE_SKY.b, darkFactor);
    this.scene.fogColor.r = lerp(DAY_FOG.r, CAVE_FOG.r, darkFactor);
    this.scene.fogColor.g = lerp(DAY_FOG.g, CAVE_FOG.g, darkFactor);
    this.scene.fogColor.b = lerp(DAY_FOG.b, CAVE_FOG.b, darkFactor);
    this.scene.fogDensity = lerp(0.008, 0.042, darkFactor);

    this.sunLight.intensity = lerp(0.95, 0.08, darkFactor);
    this.hemiLight.intensity = lerp(0.78, 0.16, darkFactor);

    const undergroundPoolActive = !isTitleMenu && (depth > 0.5 || this.sim.placedLamps.length > 0);
    this.headlamp.position.set(eyeX, eyeY + 0.05, eyeZ);
    const headlampIntensity =
      !isTitleMenu && this.sim.headlampOwned && this.sim.headlampEnabled
        ? lerp(0.15, 1.45, darkFactor)
        : 0;
    this.headlamp.intensity = headlampIntensity;
    const headlampActive = undergroundPoolActive || headlampIntensity > 0.001;
    let lightsToggled = false;
    if (this.headlamp.isEnabled() !== headlampActive) {
      this.headlamp.setEnabled(headlampActive);
      lightsToggled = true;
    }
    for (const light of this.lampLights) {
      if (light.isEnabled() !== undergroundPoolActive) {
        light.setEnabled(undergroundPoolActive);
        if (!undergroundPoolActive) {
          light.intensity = 0;
        }
        lightsToggled = true;
      }
    }
    if (lightsToggled) {
      this.models.resyncLightSources();
    }

    // Lazily request equipped tool tier & depth-band underground .glb models once gameplay starts
    if (!isTitleMenu) {
      const activeToolModel = TOOL_MODEL_IDS[this.sim.shovelTierIdx];
      if (activeToolModel) {
        this.models.requestModel(activeToolModel);
      }
      this.models.preloadDepthBand(depth);
    }

    // 4. First-person tool viewmodel tier, walk bob & swing animation (hidden on Main Menu)
    this.toolRoot.setEnabled(this.sim.mode !== "menu");
    this.setActiveToolTier(this.sim.shovelTierIdx);
    const bobX = Math.sin(this.sim.walkPhase) * 0.018;
    const bobY = Math.abs(Math.cos(this.sim.walkPhase)) * 0.016;
    const swing = Math.sin(this.sim.swingAnim * Math.PI);
    const activeUsesGlb = Boolean(this.toolSlotUsingGlb[this.sim.shovelTierIdx]);
    if (activeUsesGlb) {
      this.toolRoot.position.set(0.36 + bobX, -0.3 - bobY - swing * 0.06, 0.56 + swing * 0.14);
      this.toolRoot.rotation.set(0.06 + swing * 0.48, -0.14 - swing * 0.18, 0);
    } else {
      this.toolRoot.position.set(0.38 + bobX, -0.34 - bobY - swing * 0.06, 0.7 + swing * 0.14);
      this.toolRoot.rotation.set(swing * 0.52, -swing * 0.18, 0);
    }
    if (!worldChanged) {
      const spinSpeed = this.sim.swingAnim > 0.05 ? 18 : 2.5;
      for (const spinner of this.drillSpinNodes) {
        if (spinner) {
          spinner.rotation.y += animDt * spinSpeed;
        }
      }
      for (const spinner of this.glbSpinNodes) {
        spinner.rotation.z += animDt * spinSpeed;
      }
    }

    // 5. Target dig ring projection
    const target = this.sim.currentTarget;
    if (this.targetRing && this.targetRingMat) {
      if (target && this.sim.mode === "playing") {
        const shovel = this.sim.getShovelTier();
        const canDig =
          target.insideDigZone &&
          !target.isBedrock &&
          target.stratum.hardness <= shovel.maxHardness &&
          this.sim.battery > 0.01;
        this.targetRing.setEnabled(true);
        this.targetRing.position.set(
          target.point.x + target.normal.x * 0.05,
          target.point.y + target.normal.y * 0.05,
          target.point.z + target.normal.z * 0.05,
        );
        alignUpToNormal(
          target.normal.x,
          target.normal.y,
          target.normal.z,
          this.scratchNormal,
          this.scratchAxis,
          this.targetRingQuat,
        );
        const scale = shovel.digRadius * 0.78;
        this.targetRing.scaling.set(scale, scale, scale);
        if (canDig) {
          this.targetRingMat.diffuseColor.set(0.2, 0.92, 0.42);
          this.targetRingMat.emissiveColor.set(0.18, 0.85, 0.36);
        } else {
          this.targetRingMat.diffuseColor.set(0.95, 0.32, 0.22);
          this.targetRingMat.emissiveColor.set(0.88, 0.25, 0.16);
        }
      } else {
        this.targetRing.setEnabled(false);
      }
    }

    // 6. Animate ambient station beacons & clouds
    if (this.chargerHalo) {
      this.chargerHalo.rotation.y = this.elapsedTime * 1.1;
      const pulse = 1 + Math.sin(this.elapsedTime * 3.2) * 0.05;
      this.chargerHalo.scaling.set(pulse, 1, pulse);
    }
    if (this.shedBeacon) {
      this.shedBeacon.rotation.y = -this.elapsedTime * 0.9;
    }
    if (!worldChanged) {
      for (let i = 0; i < this.cloudNodes.length; i += 1) {
        const cloud = this.cloudNodes[i];
        if (!cloud) continue;
        cloud.position.x += animDt * (0.28 + i * 0.06);
        if (cloud.position.x > 30) {
          cloud.position.x = -30;
        }
      }
    }

    // 7. Sync revealed loot, utility pipes, lamps, dynamite & debris
    this.syncDynamicWorld(animDt);
  }

  syncDynamicWorld(dt: number): void {
    // Loot instances (bespoke .glb per treasure ID, with fallback primitives when unloaded)
    this.activeLootIds.clear();
    for (const item of this.sim.lootItems) {
      if (!item.revealed || item.collected) {
        continue;
      }
      this.activeLootIds.add(item.uid);
      const bob = Math.sin(this.elapsedTime * 3.0 + item.pos.x * 2) * 0.08;
      const modelId = LOOT_ID_TO_MODEL_ID[item.def.id];
      if (modelId && this.models.isLoaded(modelId)) {
        const fallback = this.lootMeshes.get(item.uid);
        if (fallback) {
          fallback.dispose();
          this.lootMeshes.delete(item.uid);
        }
        let inst = this.lootModelInstances.get(item.uid);
        if (!inst) {
          const created = this.models.instantiate(modelId, { namePrefix: `lootGlb_${item.uid}` });
          if (created) {
            inst = created;
            this.lootModelInstances.set(item.uid, inst);
          }
        }
        if (inst) {
          inst.root.position.set(item.pos.x, item.pos.y + bob, item.pos.z);
          inst.root.rotation.y = this.elapsedTime * 1.6;
        }
      } else {
        if (modelId) {
          this.models.requestModel(modelId);
        }
        let mesh = this.lootMeshes.get(item.uid);
        if (!mesh) {
          mesh = this.createLootMesh(item.uid, item.def.shape, item.def.color);
          this.lootMeshes.set(item.uid, mesh);
        }
        mesh.position.set(item.pos.x, item.pos.y + bob, item.pos.z);
        mesh.rotation.y = this.elapsedTime * 1.6;
      }
    }
    for (const [id, mesh] of this.lootMeshes) {
      if (!this.activeLootIds.has(id)) {
        mesh.dispose();
        this.lootMeshes.delete(id);
      }
    }
    for (const [id, inst] of this.lootModelInstances) {
      if (!this.activeLootIds.has(id)) {
        inst.dispose();
        this.lootModelInstances.delete(id);
      }
    }

    // Utility pipes (bespoke .glb per pipe ID, with cylinder fallback)
    this.activePipeIds.clear();
    for (const pipe of this.sim.utilityPipes) {
      if (!pipe.revealed) continue;
      this.activePipeIds.add(pipe.spec.id);
      const modelId = PIPE_ID_TO_MODEL_ID[pipe.spec.id];
      if (modelId && this.models.isLoaded(modelId)) {
        const fallback = this.pipeMeshes.get(pipe.spec.id);
        if (fallback) {
          fallback.material?.dispose();
          fallback.dispose();
          this.pipeMeshes.delete(pipe.spec.id);
        }
        if (!this.pipeModelInstances.has(pipe.spec.id)) {
          const inst = this.models.instantiate(modelId, {
            namePrefix: `pipeGlb_${pipe.spec.id}`,
          });
          if (inst) {
            inst.root.position.set(pipe.pos.x, pipe.pos.y, pipe.pos.z);
            inst.root.rotation.y = pipe.spec.axis === "x" ? 0 : Math.PI / 2;
            inst.freeze();
            this.pipeModelInstances.set(pipe.spec.id, inst);
          }
        }
      } else {
        if (modelId) {
          this.models.requestModel(modelId);
        }
        if (!this.pipeMeshes.has(pipe.spec.id)) {
          const mat = createSolidMat(
            `pipeMat_${pipe.spec.id}`,
            this.scene,
            new Color3(pipe.spec.color.r, pipe.spec.color.g, pipe.spec.color.b),
            new Color3(
              pipe.spec.color.r * 0.25,
              pipe.spec.color.g * 0.25,
              pipe.spec.color.b * 0.25,
            ),
          );
          mat.maxSimultaneousLights = MAX_TERRAIN_LIGHTS;
          const mesh = CreateCylinder(
            `pipe_${pipe.spec.id}`,
            { height: 8.5, diameter: 0.34, tessellation: 10 },
            this.scene,
          );
          mesh.position.set(pipe.pos.x, pipe.pos.y, pipe.pos.z);
          if (pipe.spec.axis === "x") {
            mesh.rotation.z = Math.PI / 2;
          } else {
            mesh.rotation.x = Math.PI / 2;
          }
          mesh.material = mat;
          freezeStaticMesh(mesh);
          this.pipeMeshes.set(pipe.spec.id, mesh);
        }
      }
    }
    for (const [id, mesh] of this.pipeMeshes) {
      if (!this.activePipeIds.has(id)) {
        mesh.material?.dispose();
        mesh.dispose();
        this.pipeMeshes.delete(id);
      }
    }
    for (const [id, inst] of this.pipeModelInstances) {
      if (!this.activePipeIds.has(id)) {
        inst.dispose();
        this.pipeModelInstances.delete(id);
      }
    }

    // Placed Glow Lamps: normal-oriented caged work-lanterns (or fallback ThinInstance spheres)
    const placedLamps = this.sim.placedLamps;
    const lampCount = placedLamps.length;
    const clampedLampCount = Math.min(lampCount, MAX_PLACED_LAMPS);

    let lampsDirty = clampedLampCount !== this.syncedLampRefs.length;
    if (!lampsDirty) {
      for (let i = 0; i < clampedLampCount; i += 1) {
        if (this.syncedLampRefs[i] !== placedLamps[i]) {
          lampsDirty = true;
          break;
        }
      }
    }

    if (this.models.isLoaded("glow-lamp")) {
      if (this.lampMesh && this.lampMesh.isEnabled()) {
        this.lampMesh.thinInstanceCount = 0;
        this.lampMesh.setEnabled(false);
        this.syncedLampRefs.length = 0;
        lampsDirty = true;
      }
      if (lampsDirty) {
        this.activeLampIds.clear();
        for (let i = 0; i < clampedLampCount; i += 1) {
          const lamp = placedLamps[i];
          if (!lamp) continue;
          this.activeLampIds.add(lamp.id);
          if (!this.lampModelInstances.has(lamp.id)) {
            const inst = this.models.instantiate("glow-lamp", {
              namePrefix: `lampGlb_${lamp.id}`,
            });
            if (inst) {
              // Seat lantern base flush against wall/floor/ceiling using lamp.normal
              alignUpToNormal(
                lamp.normal.x,
                lamp.normal.y,
                lamp.normal.z,
                this.scratchNormal,
                this.scratchAxis,
                this.scratchQuat,
              );
              inst.root.position.set(
                lamp.pos.x - this.scratchNormal.x * 0.15,
                lamp.pos.y - this.scratchNormal.y * 0.15,
                lamp.pos.z - this.scratchNormal.z * 0.15,
              );
              inst.root.rotationQuaternion = this.scratchQuat.clone();
              inst.freeze();
              this.lampModelInstances.set(lamp.id, inst);
            }
          }
          this.syncedLampRefs[i] = lamp;
        }
        this.syncedLampRefs.length = clampedLampCount;
        for (const [id, inst] of this.lampModelInstances) {
          if (!this.activeLampIds.has(id)) {
            inst.dispose();
            this.lampModelInstances.delete(id);
          }
        }
      }
    } else {
      if (clampedLampCount > 0) {
        this.models.requestModel("glow-lamp");
      }
      if (lampsDirty && this.lampMesh) {
        if (clampedLampCount === 0) {
          this.syncedLampRefs.length = 0;
          this.lampMesh.thinInstanceCount = 0;
          this.lampMesh.setEnabled(false);
        } else {
          for (let i = 0; i < clampedLampCount; i += 1) {
            const lamp = placedLamps[i];
            if (!lamp) continue;
            Matrix.TranslationToRef(lamp.pos.x, lamp.pos.y, lamp.pos.z, this.scratchMat);
            this.scratchMat.copyToArray(this.lampMatrices, i * 16);
            this.syncedLampRefs[i] = lamp;
          }
          this.syncedLampRefs.length = clampedLampCount;
          this.lampMesh.thinInstanceCount = clampedLampCount;
          this.lampMesh.thinInstanceBufferUpdated("matrix");
          if (!this.lampMesh.isEnabled()) {
            this.lampMesh.setEnabled(true);
          }
        }
      }
    }

    // Assign pooled PointLights to the nearest placed lamps (enable state stays fixed underground to prevent shader recompiles)
    if (lampCount === 0) {
      if (this.lastLightLampCount !== 0) {
        for (const light of this.lampLights) {
          if (light.intensity !== 0) {
            light.intensity = 0;
          }
        }
        this.lastLightLampCount = 0;
        this.lastLightWorldRev = this.sim.worldRevision;
      }
    } else if (lampCount === 1) {
      if (
        lampsDirty ||
        this.lastLightLampCount !== 1 ||
        this.lastLightWorldRev !== this.sim.worldRevision
      ) {
        const lamp = placedLamps[0];
        for (let i = 0; i < this.lampLights.length; i += 1) {
          const light = this.lampLights[i];
          if (!light) continue;
          if (i === 0 && lamp) {
            light.position.set(lamp.pos.x, lamp.pos.y, lamp.pos.z);
            light.intensity = 1.25;
          } else if (light.intensity !== 0) {
            light.intensity = 0;
          }
        }
        this.lastLightLampCount = 1;
        this.lastLightWorldRev = this.sim.worldRevision;
      }
    } else {
      const px = this.sim.playerX;
      const py = this.sim.playerY;
      const pz = this.sim.playerZ;
      const mdx = px - this.lastLightSortX;
      const mdy = py - this.lastLightSortY;
      const mdz = pz - this.lastLightSortZ;
      const playerMoved =
        !Number.isFinite(this.lastLightSortX) || mdx * mdx + mdy * mdy + mdz * mdz > 0.01;
      if (
        lampsDirty ||
        lampCount !== this.lastLightLampCount ||
        this.sim.worldRevision !== this.lastLightWorldRev ||
        playerMoved
      ) {
        this.lastLightSortX = px;
        this.lastLightSortY = py;
        this.lastLightSortZ = pz;
        this.lastLightLampCount = lampCount;
        this.lastLightWorldRev = this.sim.worldRevision;

        let writeCount = 0;
        for (let i = 0; i < clampedLampCount; i += 1) {
          const lamp = placedLamps[i];
          if (!lamp) continue;
          const dx = lamp.pos.x - px;
          const dy = lamp.pos.y - py;
          const dz = lamp.pos.z - pz;
          const distSq = dx * dx + dy * dy + dz * dz;
          const existing = this.lampSortEntries[writeCount];
          if (existing) {
            existing.lamp = lamp;
            existing.distSq = distSq;
          } else {
            this.lampSortEntries.push({ lamp, distSq });
          }
          writeCount += 1;
        }
        this.lampSortEntries.length = writeCount;
        this.lampSortEntries.sort(compareLampSortEntries);
        for (let i = 0; i < this.lampLights.length; i += 1) {
          const light = this.lampLights[i];
          if (!light) continue;
          const entry = this.lampSortEntries[i];
          if (entry) {
            light.position.set(entry.lamp.pos.x, entry.lamp.pos.y, entry.lamp.pos.z);
            light.intensity = 1.25;
          } else if (light.intensity !== 0) {
            light.intensity = 0;
          }
        }
      }
    }

    // Active thrown dynamite sticks (3-stick .glb bundle or fallback cylinder)
    this.activeDynIds.clear();
    const useGlbDynamite = this.models.isLoaded("dynamite-bundle");
    if (!useGlbDynamite && this.sim.activeDynamite.length > 0) {
      this.models.requestModel("dynamite-bundle");
    }
    for (const stick of this.sim.activeDynamite) {
      this.activeDynIds.add(stick.id);
      if (useGlbDynamite) {
        const fallback = this.dynamiteMeshes.get(stick.id);
        if (fallback) {
          fallback.dispose();
          this.dynamiteMeshes.delete(stick.id);
        }
        let inst = this.dynamiteModelInstances.get(stick.id);
        if (!inst) {
          const created = this.models.instantiate("dynamite-bundle", {
            namePrefix: `dynGlb_${stick.id}`,
          });
          if (created) {
            inst = created;
            this.dynamiteModelInstances.set(stick.id, inst);
          }
        }
        if (inst) {
          inst.root.position.set(stick.x, stick.y, stick.z);
          inst.root.rotation.x += dt * 7;
          inst.root.rotation.z += dt * 5;
        }
      } else if (this.dynamitePrototype) {
        let mesh = this.dynamiteMeshes.get(stick.id);
        if (!mesh) {
          mesh = this.dynamitePrototype.createInstance(stick.id);
          mesh.isPickable = false;
          this.dynamiteMeshes.set(stick.id, mesh);
        }
        mesh.position.set(stick.x, stick.y, stick.z);
        mesh.rotation.x += dt * 7;
        mesh.rotation.z += dt * 5;
      }
    }
    for (const [id, mesh] of this.dynamiteMeshes) {
      if (!this.activeDynIds.has(id)) {
        mesh.dispose();
        this.dynamiteMeshes.delete(id);
      }
    }
    for (const [id, inst] of this.dynamiteModelInstances) {
      if (!this.activeDynIds.has(id)) {
        inst.dispose();
        this.dynamiteModelInstances.delete(id);
      }
    }

    // Update ThinInstance debris particles (1 draw call, 0 GPU uploads when idle)
    let activeCount = 0;
    for (const p of this.debrisPool) {
      if (!p.active) continue;
      p.life += dt;
      if (p.life >= p.maxLife) {
        p.active = false;
        continue;
      }
      p.vy -= 14 * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      p.rotX += dt * 6;
      p.rotY += dt * 5;

      const shrink = Math.max(0.05, 1 - p.life / p.maxLife) * p.baseScale;
      this.scratchScale.set(shrink, shrink, shrink);
      Quaternion.RotationYawPitchRollToRef(p.rotY, p.rotX, 0, this.scratchQuat);
      this.scratchPos.set(p.x, p.y, p.z);
      Matrix.ComposeToRef(this.scratchScale, this.scratchQuat, this.scratchPos, this.scratchMat);
      this.scratchMat.copyToArray(this.debrisMatrices, activeCount * 16);

      const cOff = activeCount * 4;
      this.debrisColors[cOff] = p.r;
      this.debrisColors[cOff + 1] = p.g;
      this.debrisColors[cOff + 2] = p.b;
      this.debrisColors[cOff + 3] = 1;
      activeCount += 1;
    }

    if (this.debrisMesh) {
      if (activeCount > 0) {
        this.debrisMesh.thinInstanceCount = activeCount;
        this.debrisMesh.thinInstanceBufferUpdated("matrix");
        this.debrisMesh.thinInstanceBufferUpdated("color");
        if (!this.debrisHadActive) {
          this.debrisMesh.setEnabled(true);
          this.debrisHadActive = true;
        }
      } else if (this.debrisHadActive) {
        this.debrisMesh.thinInstanceCount = 0;
        this.debrisMesh.setEnabled(false);
        this.debrisHadActive = false;
      }
    }
  }

  private createLootMesh(uid: string, shape: LootShape, color: RgbTuple): InstancedMesh {
    const proto = this.lootPrototypes.get(shape) ?? this.lootPrototypes.get("junk");
    if (!proto) {
      throw new Error(`Missing loot prototype for shape: ${shape}`);
    }
    const inst = proto.createInstance(`lootMesh_${uid}`);
    if (shape !== "vault") {
      inst.instancedBuffers["color"] = new Color4(color.r, color.g, color.b, 1);
    }
    inst.isPickable = false;
    inst.computeWorldMatrix(true);
    return inst;
  }

  dispose(): void {
    this.disposed = true;
    if (this.contextRestoredObserver) {
      this.scene.getEngine().onContextRestoredObservable.remove(this.contextRestoredObserver);
      this.contextRestoredObserver = null;
    }
    this.flushDynamicWorld();
    this.lampSortEntries.length = 0;

    for (const mesh of this.fenceThinMeshes) {
      mesh.dispose();
    }
    this.fenceThinMeshes.length = 0;
    for (const inst of this.staticModelInstances) {
      inst.dispose();
    }
    this.staticModelInstances.length = 0;
    for (const inst of this.cloudModelInstances) {
      inst.dispose();
    }
    this.cloudModelInstances.length = 0;
    for (const inst of this.toolModelInstances) {
      inst?.dispose();
    }
    this.toolModelInstances.length = 0;
    this.cloudNodes.length = 0;
    this.models.dispose();

    for (const mesh of this.fallbackBackyardMeshes) {
      mesh.dispose();
    }
    this.fallbackBackyardMeshes.length = 0;
    for (const mat of this.fallbackBackyardMaterials) {
      mat.dispose();
    }
    this.fallbackBackyardMaterials.length = 0;
    for (const mesh of this.fallbackCloudMeshes) {
      mesh.dispose();
    }
    this.fallbackCloudMeshes.length = 0;
    for (const mat of this.fallbackCloudMaterials) {
      mat.dispose();
    }
    this.fallbackCloudMaterials.length = 0;
    for (const node of this.fallbackToolNodes) {
      node?.dispose(false, false);
    }
    this.fallbackToolNodes.length = 0;
    for (const mat of this.fallbackToolMatTiers.keys()) {
      mat.dispose();
    }
    this.fallbackToolMatTiers.clear();

    this.shedSign?.dispose();
    this.shedSign = null;
    this.shedBeacon?.dispose();
    this.shedBeacon = null;
    this.chargerHalo?.dispose();
    this.chargerHalo = null;
    for (const mesh of this.staticEnvironmentMeshes) {
      mesh.dispose();
    }
    this.staticEnvironmentMeshes.length = 0;
    for (const node of this.staticEnvironmentNodes) {
      node.dispose(false, false);
    }
    this.staticEnvironmentNodes.length = 0;
    for (const mat of this.staticEnvironmentMaterials) {
      mat.diffuseTexture?.dispose();
      mat.dispose();
    }
    this.staticEnvironmentMaterials.length = 0;

    for (const [, proto] of this.lootPrototypes) {
      proto.dispose();
    }
    this.lootPrototypes.clear();
    this.lootMaterial?.dispose();
    this.lootMaterial = null;
    this.vaultLootMaterial?.dispose();
    this.vaultLootMaterial = null;
    this.dynamitePrototype?.dispose();
    this.dynamitePrototype = null;
    this.dynamiteMaterial?.dispose();
    this.dynamiteMaterial = null;
    this.lampMesh?.dispose();
    this.lampMesh = null;
    this.lampBulbMaterial?.dispose();
    this.lampBulbMaterial = null;
    this.debrisMesh?.dispose();
    this.debrisMesh = null;
    this.debrisMaterial?.dispose();
    this.debrisMaterial = null;
    for (const mesh of this.chunkMeshes) {
      mesh.dispose();
    }
    this.chunkMeshes.length = 0;
    this.chunkBufferCapacities.length = 0;
    this.terrainMaterial.dispose();
    this.targetRing?.dispose();
    this.targetRing = null;
    this.targetRingMat?.dispose();
    this.targetRingMat = null;

    for (const light of this.lampLights) {
      light.dispose();
    }
    this.lampLights.length = 0;
    this.headlamp.dispose();
    this.sunLight.dispose();
    this.hemiLight.dispose();
    this.toolRoot.dispose(false, false);
    this.camera.dispose();
  }
}
