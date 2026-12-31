import { FreeCamera } from "@babylonjs/core/Cameras/freeCamera";
import { DirectionalLight } from "@babylonjs/core/Lights/directionalLight";
import { HemisphericLight } from "@babylonjs/core/Lights/hemisphericLight";
import { PointLight } from "@babylonjs/core/Lights/pointLight";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { Color3 } from "@babylonjs/core/Maths/math.color";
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
import { VertexData } from "@babylonjs/core/Meshes/mesh.vertexData";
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
  CAMERA_THIRD_PERSON_DISTANCE,
  CAMERA_THIRD_PERSON_HEIGHT,
  CAMERA_THIRD_PERSON_SHOULDER_X,
  CAMERA_THIRD_PERSON_STALK_DISTANCE,
  PLAYABLE_CHARACTERS,
  PLAYER_EYE_HEIGHT,
  SIDEWALK_OUTER_HALF_WIDTH,
  STREET_HALF_WIDTH,
  TOWN_FUSE_BOXES,
  TOWN_HALF_SIZE,
  TOWN_HOUSES,
  TOWN_PROPS,
  TOWN_STREETLAMPS,
  type PlayableCharacterId,
} from "./config.ts";
import {
  computeKillCamPose,
  type KillCamCharacterPose,
  type KillCamFramePose,
} from "./killCams.ts";
import { ShapeModelCatalog, type ShapeModelId } from "./modelCatalog.ts";
import type { SimEvent, StalkerSimulation, TownspersonEntity } from "./simulation.ts";
import { clampCameraDistance, clampCameraSegment, isPointInsideEnterableHouse } from "./townMap.ts";

interface CharacterRigRefs {
  readonly root: TransformNode;
  modelInstance: ModelInstance | null;
  fallbackMesh: Mesh | null;
  torso: TransformNode | null;
  head: TransformNode | null;
  armLeft: TransformNode | null;
  armRight: TransformNode | null;
  legLeft: TransformNode | null;
  legRight: TransformNode | null;
}

interface TownspersonVisual {
  readonly id: string;
  readonly rig: CharacterRigRefs;
  readonly markerRoot: TransformNode;
  readonly markerStem: Mesh;
  readonly markerDot: Mesh;
  readonly auraRing: Mesh;
  readonly flashlightCone: InstancedMesh;
}

interface FuseBoxVisual {
  readonly id: string;
  readonly houseId: string;
  readonly ledMat: StandardMaterial;
  lastSabotaged: boolean | null;
}

interface ParticleSlot {
  readonly mesh: InstancedMesh;
  active: boolean;
  vx: number;
  vy: number;
  vz: number;
  baseScale: number;
  age: number;
  lifetime: number;
}

interface MutableFpSlashPose {
  x: number;
  y: number;
  z: number;
  rotX: number;
  rotY: number;
  rotZ: number;
  tipX: number;
  tipY: number;
  tipZ: number;
}

interface LightSourceSlot {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly houseId: string | null;
  distSq: number;
}

const CHARACTER_SELECT_SLOTS: readonly {
  readonly id: PlayableCharacterId;
  readonly baseX: number;
  readonly yaw: number;
}[] = [
  { id: "the-shape", baseX: -1.78, yaw: Math.PI + 0.2 },
  { id: "jason", baseX: 0, yaw: Math.PI },
  { id: "ghost", baseX: 1.78, yaw: Math.PI - 0.2 },
];

const FP_ROT_MATRIX_SCRATCH = new Matrix();
const FP_BLADE_WORLD_SCRATCH = new Vector3();

export interface FpSlashPose {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly rotX: number;
  readonly rotY: number;
  readonly rotZ: number;
  readonly tipX: number;
  readonly tipY: number;
  readonly tipZ: number;
}

function smoothstep01(t: number): number {
  const c = Math.max(0, Math.min(1, t));
  return c * c * (3 - 2 * c);
}

function easeOutCubic(t: number): number {
  const c = Math.max(0, Math.min(1, t));
  const inv = 1 - c;
  return 1 - inv * inv * inv;
}

function lerpNum(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function createTaperedSlashMesh(name: string, scene: Scene): Mesh {
  // Sleek razor-tapered crimson smear: x = 0 sits directly ON the knife blade edge,
  // and x = -1..0 trails strictly BEHIND the blade to a sharp vanishing tail point.
  const mesh = new Mesh(name, scene);
  const positions = [
    // Leading blade edge (x = 0)
    0.0, 0.042, 0.0, 0.0, -0.042, 0.0,
    // Mid-trail taper (x = -0.45)
    -0.45, 0.026, 0.0, -0.45, -0.026, 0.0,
    // Sharp vanishing tail (x = -1.0)
    -1.0, 0.0, 0.0,
  ];
  // Double-sided triangles so trail is crisp from any viewing angle
  const indices = [0, 1, 2, 1, 3, 2, 2, 3, 4, 0, 2, 1, 1, 2, 3, 2, 4, 3];
  const normals = [0, 0, -1, 0, 0, -1, 0, 0, -1, 0, 0, -1, 0, 0, -1];
  const vData = new VertexData();
  vData.positions = positions;
  vData.indices = indices;
  vData.normals = normals;
  vData.applyToMesh(mesh);
  return mesh;
}

function createThirdPersonSlashMesh(name: string, scene: Scene): Mesh {
  // Sleek tapered curved crescent trail in ArmRightPivot's Y-Z plane trailing behind the kitchen knife blade
  const mesh = new Mesh(name, scene);
  const positions = [
    // Leading blade-edge sliver (z = +0.18, y = 0)
    0.0, 0.0, 0.18,
    // Upper-mid curve (wide part of crescent)
    0.0, 0.14, 0.12, 0.0, 0.06, -0.02,
    // Mid-tail taper
    0.0, 0.28, -0.04, 0.0, 0.21, -0.14,
    // Sharp vanishing tail tip
    0.0, 0.38, -0.26,
  ];
  const indices = [
    0, 1, 2, 1, 3, 2, 2, 3, 4, 3, 5, 4,
    // Backface so crescent is crisp from either side of the camera
    0, 2, 1, 1, 2, 3, 2, 4, 3, 3, 4, 5,
  ];
  const normals = [1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0];
  const vData = new VertexData();
  vData.positions = positions;
  vData.indices = indices;
  vData.normals = normals;
  vData.applyToMesh(mesh);
  return mesh;
}

const KNIFE_CHILD_OFFSET = new Vector3(0, -0.05, 0.04);
const KNIFE_CHILD_ROT_MAT = Matrix.RotationYawPitchRoll(0.28, -1.12, -0.18);
// Mid-blade point along the scaled kitchen knife (+Z = 0.24 * 1.35 = 0.324)
const KNIFE_BLADE_MID_LOCAL = Vector3.TransformCoordinates(
  new Vector3(0, 0, 0.32),
  KNIFE_CHILD_ROT_MAT,
).add(KNIFE_CHILD_OFFSET);

/**
 * Pure 3-phase first-person kitchen knife slash pose in camera-local space:
 *   0.00..0.18 : crisp wind-up (upper-right)
 *   0.18..0.58 : fast diagonal cleave across center screen (upper-right -> lower-left)
 *   0.58..1.00 : deliberate recovery back to poised upright stance
 * Computes the exact mid-blade position via the knife's real Babylon Euler matrix so
 * the tapered crimson trail stays 100% locked onto the steel blade edge.
 */
export function computeFpSlashPose(progress: number, out?: MutableFpSlashPose): FpSlashPose {
  const p = Math.max(0, Math.min(1, progress));

  // Neutral upright Myers stance
  const restX = 0.34;
  const restY = -0.2;
  const restZ = 0.58;
  // Wind-up apex (raised upper-right, blade tilted into slash plane)
  const windX = 0.42;
  const windY = -0.02;
  const windZ = 0.52;
  // End of diagonal cleave (swept smoothly across to lower-left)
  const endX = -0.28;
  const endY = -0.34;
  const endZ = 0.56;

  let x = restX;
  let y = restY;
  let z = restZ;
  let rotX = 0;
  let rotY = 0;
  let rotZ = 0;

  if (p <= 0) {
    // Neutral
  } else if (p < 0.18) {
    const u = smoothstep01(p / 0.18);
    x = lerpNum(restX, windX, u);
    y = lerpNum(restY, windY, u);
    z = lerpNum(restZ, windZ, u);
    rotX = lerpNum(0, -0.22, u);
    rotY = lerpNum(0, 0.25, u);
    // Cock blade slightly back-right (+Z is clockwise in left-handed space)
    rotZ = lerpNum(0, 0.36, u);
  } else if (p < 0.58) {
    const s = easeOutCubic((p - 0.18) / 0.4);
    const arcFwd = Math.sin(s * Math.PI) * 0.18;
    x = lerpNum(windX, endX, s);
    y = lerpNum(windY, endY, s);
    z = lerpNum(windZ, endZ, s) + arcFwd;
    // Slice blade cleanly across upper-right -> lower-left (negative Z tilts blade tip left!)
    rotX = lerpNum(-0.22, 0.48, s);
    rotY = lerpNum(0.25, -0.58, s);
    rotZ = lerpNum(0.36, -1.05, s);
  } else {
    const r = smoothstep01((p - 0.58) / 0.42);
    x = lerpNum(endX, restX, r);
    y = lerpNum(endY, restY, r);
    z = lerpNum(endZ, restZ, r);
    rotX = lerpNum(0.48, 0, r);
    rotY = lerpNum(-0.58, 0, r);
    rotZ = lerpNum(-1.05, 0, r);
  }

  let tipX: number;
  let tipY: number;
  let tipZ: number;
  if (p <= 0 || p >= 1) {
    tipX = x + KNIFE_BLADE_MID_LOCAL.x;
    tipY = y + KNIFE_BLADE_MID_LOCAL.y;
    tipZ = z + KNIFE_BLADE_MID_LOCAL.z;
  } else {
    // Exact Babylon RotationYawPitchRoll(y, x, z) transform using reusable scratch math objects
    Matrix.RotationYawPitchRollToRef(rotY, rotX, rotZ, FP_ROT_MATRIX_SCRATCH);
    Vector3.TransformCoordinatesToRef(
      KNIFE_BLADE_MID_LOCAL,
      FP_ROT_MATRIX_SCRATCH,
      FP_BLADE_WORLD_SCRATCH,
    );
    tipX = x + FP_BLADE_WORLD_SCRATCH.x;
    tipY = y + FP_BLADE_WORLD_SCRATCH.y;
    tipZ = z + FP_BLADE_WORLD_SCRATCH.z;
  }

  if (out) {
    out.x = x;
    out.y = y;
    out.z = z;
    out.rotX = rotX;
    out.rotY = rotY;
    out.rotZ = rotZ;
    out.tipX = tipX;
    out.tipY = tipY;
    out.tipZ = tipZ;
    return out;
  }
  return { x, y, z, rotX, rotY, rotZ, tipX, tipY, tipZ };
}

const MAX_STREET_LIGHTS = 4;
const PARTICLE_POOL_SIZE = 42;
const WARMUP_CAMERA_FOV = 1.55;

function createWarmupPose(
  x: number,
  y: number,
  z: number,
  targetX: number,
  targetY: number,
  targetZ: number,
): WideFovWarmupPose {
  const dx = targetX - x;
  const dy = targetY - y;
  const dz = targetZ - z;
  return {
    x,
    y,
    z,
    yaw: Math.atan2(dx, dz),
    pitch: Math.atan2(-dy, Math.hypot(dx, dz)),
  };
}

const HOLLOWBROOK_WARMUP_POSES: readonly WideFovWarmupPose[] = [
  // Pass 1: SW elevated corner looking NE across Hollowbrook
  createWarmupPose(-26, 14, -28, 4, 1.5, 8),
  // Pass 2: NE elevated corner looking SW across Hollowbrook
  createWarmupPose(26, 14, 28, -4, 1.5, -14),
];

function findNamedChildNode(root: TransformNode, suffix: string): TransformNode | null {
  const nodes = root.getChildTransformNodes(false);
  for (const node of nodes) {
    if (
      node.name === suffix ||
      node.name.endsWith(`_${suffix}`) ||
      node.name.endsWith(`.${suffix}`)
    ) {
      // Clear quaternion from glTF import so Euler rotation.x/y/z works directly
      node.rotationQuaternion = null;
      return node;
    }
  }
  const descendants: BabylonNode[] = root.getDescendants(false);
  for (const node of descendants) {
    if (
      node instanceof TransformNode &&
      (node.name === suffix || node.name.endsWith(`_${suffix}`))
    ) {
      node.rotationQuaternion = null;
      return node;
    }
  }
  return null;
}

export interface TownWorldRendererOptions {
  readonly modelLoader?: ModelContainerLoader;
  readonly deferBuild?: boolean;
}

export class TownWorldRenderer {
  private readonly scene: Scene;
  private readonly sim: StalkerSimulation;
  private readonly catalog: ShapeModelCatalog;
  private readonly camera: FreeCamera;

  private readonly staticInstances: ModelInstance[] = [];
  private readonly staticMeshes: Mesh[] = [];
  private readonly dynamicMaterials: StandardMaterial[] = [];
  private readonly fallbackMaterials: StandardMaterial[] = [];
  private readonly lampPoolLights: PointLight[] = [];
  private readonly fuseBoxVisuals: FuseBoxVisual[] = [];
  private readonly fuseBoxRoots: TransformNode[] = [];
  private readonly houseLampMeshes = new Map<string, AbstractMesh[]>();

  private readonly hemiLight: HemisphericLight;
  private readonly moonDirLight: DirectionalLight;
  private moonMat: StandardMaterial | null = null;
  private readonly moonHaloMats: StandardMaterial[] = [];
  private lastBloodMoon: boolean | null = null;

  private readonly lightSourcePool: LightSourceSlot[] = [];
  private readonly nearestLightPicks: (LightSourceSlot | null)[] =
    new Array<LightSourceSlot | null>(MAX_STREET_LIGHTS).fill(null);
  private lastLightPx = Number.NaN;
  private lastLightPz = Number.NaN;
  private lastLightPowerMask = -1;
  private readonly camTargetScratch = new Vector3();
  private readonly shoulderScratch = { x: 0, z: 0 };
  private readonly fpPoseScratch: MutableFpSlashPose = {
    x: 0,
    y: 0,
    z: 0,
    rotX: 0,
    rotY: 0,
    rotZ: 0,
    tipX: 0,
    tipY: 0,
    tipZ: 0,
  };
  private readonly fpPrevPoseScratch: MutableFpSlashPose = {
    x: 0,
    y: 0,
    z: 0,
    rotX: 0,
    rotY: 0,
    rotZ: 0,
    tipX: 0,
    tipY: 0,
    tipZ: 0,
  };

  private playerRigs: Record<PlayableCharacterId, CharacterRigRefs> | null = null;
  private environmentBuilt = false;
  private charactersBuilt = false;
  private modelsPopulated = false;
  private lastSlashArcOwner: PlayableCharacterId | null = null;
  private selectGlowRoot: TransformNode;
  private selectGlowOuter: Mesh;
  private selectGlowInner: Mesh;
  private selectGlowOuterMat: StandardMaterial;
  private selectGlowInnerMat: StandardMaterial;
  private redStainMesh: Mesh;
  private redStainMat: StandardMaterial;
  private slashArcMesh: Mesh;
  private slashArcMat: StandardMaterial;
  private fpSlashTrailMesh: Mesh;
  private fpSlashTrailMat: StandardMaterial;
  private fpKnifeRoot: TransformNode;
  private fpKnifeInstance: ModelInstance | null = null;
  private fpMacheteInstance: ModelInstance | null = null;
  private fpHuntingKnifeInstance: ModelInstance | null = null;
  private fpKnifeFallback: Mesh | null;

  private readonly townVisuals = new Map<string, TownspersonVisual>();
  private readonly townFallbackMat: StandardMaterial;
  private readonly flashlightConeMat: StandardMaterial;
  private readonly flashlightConeProto: Mesh;
  private readonly markerYellowMat: StandardMaterial;
  private readonly markerRedMat: StandardMaterial;
  private readonly auraStalkedMat: StandardMaterial;
  private readonly auraDangerMat: StandardMaterial;
  private readonly auraInjuredMat: StandardMaterial;
  private readonly auraDefaultMat: StandardMaterial;
  private readonly bloodParticleProto: Mesh;
  private readonly particles: ParticleSlot[] = [];
  private particleCursor = 0;
  private readonly hitParticleMat: StandardMaterial;

  private animClock = 0;
  private currentCameraDist = CAMERA_THIRD_PERSON_DISTANCE;
  private disposed = false;

  constructor(scene: Scene, sim: StalkerSimulation, options: TownWorldRendererOptions = {}) {
    this.scene = scene;
    this.sim = sim;
    const deferBuild = options.deferBuild === true;

    // Atmospheric foggy Halloween moonlight
    scene.skipPointerMovePicking = true;
    scene.fogMode = Scene.FOGMODE_EXP2;
    scene.fogColor = new Color3(0.055, 0.075, 0.125);
    scene.fogDensity = 0.0175;
    scene.ambientColor = new Color3(0.08, 0.11, 0.16);

    // Camera (all input routed through SharedInput; disable Babylon's default camera inputs)
    this.camera = new FreeCamera("shape-cam", new Vector3(0, 2.2, -33), scene);
    this.camera.inputs.clear();
    this.camera.minZ = 0.15;
    this.camera.maxZ = 180;
    this.camera.fov = 0.96;
    scene.activeCamera = this.camera;

    // Cool moonlight hemi + directional rim light (2 global lights)
    const hemi = new HemisphericLight("moon-hemi", new Vector3(0.15, 1, -0.2), scene);
    hemi.diffuse = new Color3(0.36, 0.44, 0.62);
    hemi.groundColor = new Color3(0.08, 0.09, 0.13);
    hemi.specular = new Color3(0.18, 0.24, 0.36);
    this.hemiLight = hemi;
    hemi.intensity = 0.85;

    const moonDir = new DirectionalLight("moon-dir", new Vector3(-0.42, -0.78, 0.46), scene);
    moonDir.diffuse = new Color3(0.62, 0.74, 0.96);
    moonDir.specular = new Color3(0.42, 0.5, 0.68);
    moonDir.intensity = 0.72;
    this.moonDirLight = moonDir;

    this.flashlightConeMat = this.createMaterial("watch-flashlight-cone-mat", new Color3(0, 0, 0), {
      emissive: new Color3(1.0, 0.92, 0.66),
      alpha: 0.13,
      disableLighting: true,
    });
    this.flashlightConeMat.backFaceCulling = false;
    this.flashlightConeMat.freeze();

    // Shared prototype cylinder for Watch patroller flashlight cones (12 cheap instances vs 12 VBOs)
    const coneProto = CreateCylinder(
      "flashlight-cone-proto",
      { height: 6.4, diameterTop: 0.14, diameterBottom: 2.3, tessellation: 14 },
      scene,
    );
    coneProto.material = this.flashlightConeMat;
    coneProto.isPickable = false;
    coneProto.setEnabled(false);
    this.flashlightConeProto = coneProto;

    // Shared awareness marker & stalk-sense aura materials (6 shared frozen materials vs 24 per-NPC duplicates)
    this.markerYellowMat = this.createMaterial("marker-yellow-mat", new Color3(0, 0, 0), {
      emissive: new Color3(1.0, 0.82, 0.2),
      disableLighting: true,
      freeze: true,
    });
    this.markerRedMat = this.createMaterial("marker-red-mat", new Color3(0, 0, 0), {
      emissive: new Color3(1.0, 0.16, 0.14),
      disableLighting: true,
      freeze: true,
    });
    this.auraStalkedMat = this.createMaterial("aura-stalked-mat", new Color3(0, 0, 0), {
      emissive: new Color3(1.0, 0.94, 0.78),
      alpha: 0.42,
      disableLighting: true,
      freeze: true,
    });
    this.auraDangerMat = this.createMaterial("aura-danger-mat", new Color3(0, 0, 0), {
      emissive: new Color3(1.0, 0.18, 0.14),
      alpha: 0.42,
      disableLighting: true,
      freeze: true,
    });
    this.auraInjuredMat = this.createMaterial("aura-injured-mat", new Color3(0, 0, 0), {
      emissive: new Color3(1.0, 0.48, 0.16),
      alpha: 0.42,
      disableLighting: true,
      freeze: true,
    });
    this.auraDefaultMat = this.createMaterial("aura-default-mat", new Color3(0, 0, 0), {
      emissive: new Color3(0.95, 0.78, 0.35),
      alpha: 0.42,
      disableLighting: true,
      freeze: true,
    });

    // Pre-allocate static streetlamp + enterable-house light candidates for zero-alloc top-4 selection
    for (const lamp of TOWN_STREETLAMPS) {
      this.lightSourcePool.push({ x: lamp.x, y: 4.35, z: lamp.z, houseId: null, distSq: 0 });
    }
    for (const house of TOWN_HOUSES) {
      if (house.enterable) {
        this.lightSourcePool.push({
          x: house.x,
          y: 2.65,
          z: house.z,
          houseId: house.id,
          distSq: 0,
        });
      }
    }

    // 4 pooled warm sodium-amber streetlamp PointLights dynamically snapped to nearest lamps
    for (let i = 0; i < MAX_STREET_LIGHTS; i += 1) {
      const lampLight = new PointLight(
        `streetlamp-pool-${String(i)}`,
        new Vector3(0, 4.3, 0),
        scene,
      );
      lampLight.diffuse = new Color3(1.0, 0.68, 0.28);
      lampLight.specular = new Color3(0.95, 0.66, 0.3);
      lampLight.intensity = 1.45;
      lampLight.range = 17.5;
      this.lampPoolLights.push(lampLight);
    }

    // Build ground, streets, sidewalks, moon, perimeter backdrop & exterior house fuse boxes
    if (!deferBuild) {
      this.buildEnvironment();
    }

    // Red stain (Dead by Daylight-style subtle killer ground glow ahead of The Shape)
    this.redStainMat = this.createMaterial("red-stain-mat", new Color3(0, 0, 0), {
      emissive: new Color3(0.85, 0.08, 0.1),
      alpha: 0.24,
      disableLighting: true,
    });
    this.redStainMesh = CreateDisc("red-stain", { radius: 1.45, tessellation: 20 }, scene);
    this.redStainMesh.rotation.x = Math.PI / 2;
    this.redStainMesh.position.y = 0.03;
    this.redStainMesh.material = this.redStainMat;
    this.redStainMesh.isPickable = false;

    // Third-person sleek tapered crescent slash trail attached to The Shape's knife arm
    this.slashArcMat = this.createMaterial("slash-arc-mat", new Color3(0, 0, 0), {
      emissive: new Color3(0.86, 0.12, 0.11),
      alpha: 0,
      disableLighting: true,
    });
    this.slashArcMesh = createThirdPersonSlashMesh("slash-arc", scene);
    this.slashArcMesh.material = this.slashArcMat;
    this.slashArcMesh.isPickable = false;
    this.slashArcMesh.setEnabled(false);

    // First-person knife viewmodel root (parented to camera)
    this.fpKnifeRoot = new TransformNode("fp-knife-root", scene);
    this.fpKnifeRoot.parent = this.camera;
    this.fpKnifeRoot.position.set(0.34, -0.2, 0.58);
    this.fpKnifeFallback = CreateBox(
      "fp-knife-fallback",
      { width: 0.03, height: 0.06, depth: 0.45 },
      scene,
    );
    this.fpKnifeFallback.parent = this.fpKnifeRoot;
    this.fpKnifeFallback.isPickable = false;
    this.fpKnifeFallback.material = this.createFallbackMaterial(
      "fp-knife-fallback-mat",
      new Color3(0.82, 0.86, 0.9),
    );
    this.fpKnifeRoot.setEnabled(false);

    // First-person crimson slash trail in camera space: razor-tapered smear starting right on the blade
    this.fpSlashTrailMat = this.createMaterial("fp-slash-trail-mat", new Color3(0, 0, 0), {
      emissive: new Color3(0.92, 0.12, 0.1),
      alpha: 0,
      disableLighting: true,
    });
    this.fpSlashTrailMesh = createTaperedSlashMesh("fp-slash-trail", scene);
    this.fpSlashTrailMesh.parent = this.camera;
    this.fpSlashTrailMesh.material = this.fpSlashTrailMat;
    this.fpSlashTrailMesh.isPickable = false;
    this.fpSlashTrailMesh.setEnabled(false);

    // Hit / dark-crimson blood droplet spray pool (1 shared prototype sphere + 42 cheap instances)
    this.hitParticleMat = this.createMaterial("hit-particle-mat", new Color3(0.46, 0.02, 0.03), {
      emissive: new Color3(0.28, 0.015, 0.02),
      specular: new Color3(0.55, 0.16, 0.16),
      maxSimultaneousLights: 4,
      freeze: true,
    });
    const bloodProto = CreateSphere("vfx-blood-proto", { diameter: 0.068, segments: 5 }, scene);
    bloodProto.material = this.hitParticleMat;
    bloodProto.isPickable = false;
    bloodProto.setEnabled(false);
    this.bloodParticleProto = bloodProto;
    for (let i = 0; i < PARTICLE_POOL_SIZE; i += 1) {
      const mesh = bloodProto.createInstance(`vfx-blood-${String(i)}`);
      mesh.isPickable = false;
      mesh.setEnabled(false);
      this.particles.push({
        mesh,
        active: false,
        vx: 0,
        vy: 0,
        vz: 0,
        baseScale: 1,
        age: 0,
        lifetime: 0.45,
      });
    }

    // Create glowing selection indicator ring + aura placed beneath the highlighted character's feet
    this.selectGlowRoot = new TransformNode("char-select-glow-root", scene);
    this.selectGlowOuterMat = this.createMaterial("char-select-glow-outer", new Color3(0, 0, 0), {
      emissive: new Color3(0.95, 0.14, 0.12),
      alpha: 0.34,
      disableLighting: true,
    });
    this.selectGlowOuter = CreateDisc(
      "char-select-glow-outer-disc",
      { radius: 0.82, tessellation: 32 },
      scene,
    );
    this.selectGlowOuter.parent = this.selectGlowRoot;
    this.selectGlowOuter.rotation.x = Math.PI / 2;
    this.selectGlowOuter.position.y = 0.032;
    this.selectGlowOuter.material = this.selectGlowOuterMat;
    this.selectGlowOuter.isPickable = false;

    this.selectGlowInnerMat = this.createMaterial("char-select-glow-inner", new Color3(0, 0, 0), {
      emissive: new Color3(1.0, 0.38, 0.16),
      alpha: 0.94,
      disableLighting: true,
      freeze: true,
    });
    this.selectGlowInner = CreateTorus(
      "char-select-glow-ring",
      { diameter: 1.32, thickness: 0.06, tessellation: 36 },
      scene,
    );
    this.selectGlowInner.parent = this.selectGlowRoot;
    this.selectGlowInner.position.y = 0.045;
    this.selectGlowInner.scaling.set(1, 0.3, 1);
    this.selectGlowInner.material = this.selectGlowInnerMat;
    this.selectGlowInner.isPickable = false;
    this.selectGlowRoot.setEnabled(false);

    // Shared townsperson fallback material (disposed once compiled models attach)
    this.townFallbackMat = this.createFallbackMaterial(
      "town-fallback-mat",
      new Color3(0.55, 0.25, 0.25),
    );
    if (!deferBuild) {
      this.buildCharacters();
    }

    // Load all 19 compiled Blender .glb models asynchronously (deferred when progressive loading is active)
    this.catalog = new ShapeModelCatalog(scene, {
      ...(options.modelLoader ? { loader: options.modelLoader } : {}),
      autoLoad: !deferBuild,
      ...(!deferBuild
        ? {
            onAllLoaded: () => {
              if (!this.disposed) {
                this.populateCompiledModels();
              }
            },
          }
        : {}),
    });

    if (!deferBuild) {
      if (this.catalog.isReady() && this.catalog.getLoadedCount() > 0) {
        this.populateCompiledModels();
      }
      this.update(0);
    }
  }

  getCamera(): FreeCamera {
    return this.camera;
  }

  getTotalModelCount(): number {
    return this.catalog.getTotalCount();
  }

  loadModels(options?: ModelCatalogLoadOptions<ShapeModelId>): ConcurrentQueueHandle<ShapeModelId> {
    return this.catalog.load(options);
  }

  buildEnvironment(): void {
    if (this.disposed || this.environmentBuilt) {
      return;
    }
    this.environmentBuilt = true;
    this.buildGroundAndSky();
    this.buildFuseBoxes();
  }

  buildCharacters(): void {
    if (this.disposed || this.charactersBuilt) {
      return;
    }
    this.charactersBuilt = true;
    this.playerRigs = {
      "the-shape": this.createFallbackCharacter(
        "player-shape",
        this.createFallbackMaterial("player-shape-fallback-mat", new Color3(0.1, 0.14, 0.22)),
        1.9,
      ),
      jason: this.createFallbackCharacter(
        "player-jason",
        this.createFallbackMaterial("player-jason-fallback-mat", new Color3(0.14, 0.16, 0.12)),
        1.94,
      ),
      ghost: this.createFallbackCharacter(
        "player-ghost",
        this.createFallbackMaterial("player-ghost-fallback-mat", new Color3(0.06, 0.06, 0.08)),
        1.9,
      ),
    };
    this.playerRigs.jason.root.setEnabled(false);
    this.playerRigs.ghost.root.setEnabled(false);
    for (const person of this.sim.townspeople) {
      this.townVisuals.set(person.id, this.createTownspersonVisual(person));
    }
  }

  runShaderWarmup(isCancelled?: () => boolean): void {
    if (this.disposed || this.scene.isDisposed) {
      return;
    }
    this.update(0);
    runWideFovShaderWarmup(this.scene, this.camera, {
      warmupFov: WARMUP_CAMERA_FOV,
      poses: HOLLOWBROOK_WARMUP_POSES,
      ...(isCancelled ? { isCancelled } : {}),
      onAfterRestore: () => {
        this.animClock = 0;
        this.update(0);
      },
      renderRestoredFrame: true,
    });
  }

  areModelsReady(): boolean {
    return this.catalog.isReady();
  }

  getLoadedModelCount(): number {
    return this.catalog.getLoadedCount();
  }

  private createMaterial(
    name: string,
    diffuse: Color3,
    opts: {
      readonly emissive?: Color3;
      readonly specular?: Color3;
      readonly alpha?: number;
      readonly disableLighting?: boolean;
      readonly maxSimultaneousLights?: number;
      readonly freeze?: boolean;
    } = {},
  ): StandardMaterial {
    const mat = new StandardMaterial(name, this.scene);
    mat.diffuseColor = diffuse;
    mat.specularColor = opts.specular ?? new Color3(0.08, 0.09, 0.12);
    if (opts.emissive) {
      mat.emissiveColor = opts.emissive;
    }
    if (opts.alpha !== undefined) {
      mat.alpha = opts.alpha;
    }
    if (opts.disableLighting) {
      mat.disableLighting = true;
    }
    mat.maxSimultaneousLights = opts.maxSimultaneousLights ?? 6;
    if (opts.freeze) {
      mat.freeze();
    }
    this.dynamicMaterials.push(mat);
    return mat;
  }

  private createFallbackMaterial(name: string, diffuse: Color3): StandardMaterial {
    const mat = new StandardMaterial(name, this.scene);
    mat.diffuseColor = diffuse;
    mat.specularColor = new Color3(0.08, 0.09, 0.12);
    mat.maxSimultaneousLights = 4;
    this.fallbackMaterials.push(mat);
    return mat;
  }

  private createThinInstancedBoxes(
    name: string,
    material: StandardMaterial,
    matrices: readonly Matrix[],
  ): Mesh | null {
    if (matrices.length === 0) {
      return null;
    }
    const mesh = CreateBox(name, { size: 1 }, this.scene);
    mesh.material = material;
    mesh.isPickable = false;
    const buf = new Float32Array(matrices.length * 16);
    for (let i = 0; i < matrices.length; i += 1) {
      matrices[i]?.copyToArray(buf, i * 16);
    }
    mesh.thinInstanceSetBuffer("matrix", buf, 16, true);
    mesh.thinInstanceRefreshBoundingInfo(false);
    mesh.freezeWorldMatrix();
    this.staticMeshes.push(mesh);
    return mesh;
  }

  private buildGroundAndSky(): void {
    const scene = this.scene;

    // Autumn grass / dark fallen-leaf lawn ground plane
    const lawnMat = this.createMaterial("town-lawn-mat", new Color3(0.11, 0.16, 0.11), {
      specular: new Color3(0.02, 0.02, 0.02),
      maxSimultaneousLights: 6,
      freeze: true,
    });
    const lawn = CreateGround(
      "town-lawn",
      { width: TOWN_HALF_SIZE * 2.6, height: TOWN_HALF_SIZE * 2.6, subdivisions: 2 },
      scene,
    );
    lawn.material = lawnMat;
    lawn.isPickable = false;
    lawn.freezeWorldMatrix();
    this.staticMeshes.push(lawn);

    // Dark asphalt streets (Main St & Elm Lane batched into 1 ThinInstance draw call)
    const roadMat = this.createMaterial("road-asphalt-mat", new Color3(0.1, 0.11, 0.13), {
      specular: new Color3(0.12, 0.14, 0.18),
      maxSimultaneousLights: 6,
      freeze: true,
    });
    this.createThinInstancedBoxes("roads-asphalt", roadMat, [
      Matrix.Compose(
        new Vector3(STREET_HALF_WIDTH * 2, 0.04, TOWN_HALF_SIZE * 2),
        Quaternion.Identity(),
        new Vector3(0, 0.01, 0),
      ),
      Matrix.Compose(
        new Vector3(TOWN_HALF_SIZE * 2, 0.04, STREET_HALF_WIDTH * 2),
        Quaternion.Identity(),
        new Vector3(0, 0.011, 0),
      ),
    ]);

    // Faded yellow center lane dashes (batched into 1 ThinInstance draw call)
    const stripeMat = this.createMaterial("road-stripe-mat", new Color3(0.68, 0.56, 0.22), {
      emissive: new Color3(0.08, 0.06, 0.02),
      maxSimultaneousLights: 4,
      freeze: true,
    });
    const dashMats: Matrix[] = [];
    for (let pos = -36; pos <= 36; pos += 5.5) {
      if (Math.abs(pos) < STREET_HALF_WIDTH + 1.5) continue;
      dashMats.push(
        Matrix.Compose(
          new Vector3(0.18, 0.02, 2.4),
          Quaternion.Identity(),
          new Vector3(0, 0.032, pos),
        ),
      );
      dashMats.push(
        Matrix.Compose(
          new Vector3(2.4, 0.02, 0.18),
          Quaternion.Identity(),
          new Vector3(pos, 0.032, 0),
        ),
      );
    }
    this.createThinInstancedBoxes("road-center-dashes", stripeMat, dashMats);

    // Concrete sidewalks, curbs & expansion joints lining both streets (batched via ThinInstance per material)
    const sidewalkMat = this.createMaterial("sidewalk-mat", new Color3(0.28, 0.29, 0.31), {
      maxSimultaneousLights: 6,
      freeze: true,
    });
    const curbMat = this.createMaterial("curb-mat", new Color3(0.35, 0.36, 0.38), {
      maxSimultaneousLights: 6,
      freeze: true,
    });
    const jointMat = this.createMaterial("sidewalk-joint-mat", new Color3(0.14, 0.15, 0.17), {
      maxSimultaneousLights: 4,
      freeze: true,
    });
    const swWidth = SIDEWALK_OUTER_HALF_WIDTH - STREET_HALF_WIDTH;
    const swCenter = STREET_HALF_WIDTH + swWidth * 0.5;
    const swLen = TOWN_HALF_SIZE - SIDEWALK_OUTER_HALF_WIDTH;
    const swMid = SIDEWALK_OUTER_HALF_WIDTH + swLen * 0.5;

    const sidewalkMats: Matrix[] = [];
    const curbMats: Matrix[] = [];
    const jointMatricesList: Matrix[] = [];
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        sidewalkMats.push(
          Matrix.Compose(
            new Vector3(swWidth, 0.08, swLen + swWidth),
            Quaternion.Identity(),
            new Vector3(sx * swCenter, 0.035, sz * (swMid - swWidth * 0.5)),
          ),
          Matrix.Compose(
            new Vector3(swLen, 0.08, swWidth),
            Quaternion.Identity(),
            new Vector3(sx * swMid, 0.035, sz * swCenter),
          ),
        );

        curbMats.push(
          Matrix.Compose(
            new Vector3(0.22, 0.11, swLen + swWidth),
            Quaternion.Identity(),
            new Vector3(sx * (STREET_HALF_WIDTH + 0.11), 0.055, sz * (swMid - swWidth * 0.5)),
          ),
          Matrix.Compose(
            new Vector3(swLen, 0.11, 0.22),
            Quaternion.Identity(),
            new Vector3(sx * swMid, 0.055, sz * (STREET_HALF_WIDTH + 0.11)),
          ),
        );

        // Concrete expansion joint grooves along both sidewalk runs
        for (let d = SIDEWALK_OUTER_HALF_WIDTH + 2.4; d < TOWN_HALF_SIZE - 1; d += 2.8) {
          jointMatricesList.push(
            Matrix.Compose(
              new Vector3(swWidth - 0.12, 0.015, 0.055),
              Quaternion.Identity(),
              new Vector3(sx * swCenter, 0.077, sz * d),
            ),
            Matrix.Compose(
              new Vector3(0.055, 0.015, swWidth - 0.12),
              Quaternion.Identity(),
              new Vector3(sx * d, 0.077, sz * swCenter),
            ),
          );
        }
      }
    }

    // Mini-park decorative coping border shares curbMat -> batch into same ThinInstance draw call
    curbMats.push(
      Matrix.Compose(
        new Vector3(12.1, 0.045, 12.1),
        Quaternion.Identity(),
        new Vector3(-17.8, 0.018, -18.0),
      ),
    );

    this.createThinInstancedBoxes("sidewalks", sidewalkMat, sidewalkMats);
    this.createThinInstancedBoxes("curbs-and-border", curbMat, curbMats);
    this.createThinInstancedBoxes("sidewalk-joints", jointMat, jointMatricesList);

    // Faded white zebra crosswalk bars framing the 4-way Main St / Elm Lane intersection
    const crosswalkMat = this.createMaterial("crosswalk-mat", new Color3(0.62, 0.63, 0.64), {
      emissive: new Color3(0.04, 0.04, 0.05),
      maxSimultaneousLights: 6,
      freeze: true,
    });
    const cwMats: Matrix[] = [];
    const cwOffset = STREET_HALF_WIDTH + 1.15;
    for (let lane = -3.4; lane <= 3.45; lane += 1.14) {
      for (const s of [-1, 1]) {
        cwMats.push(
          Matrix.Compose(
            new Vector3(0.52, 0.018, 1.78),
            Quaternion.Identity(),
            new Vector3(lane, 0.033, s * cwOffset),
          ),
          Matrix.Compose(
            new Vector3(1.78, 0.018, 0.52),
            Quaternion.Identity(),
            new Vector3(s * cwOffset, 0.033, lane),
          ),
        );
      }
    }
    this.createThinInstancedBoxes("road-crosswalks", crosswalkMat, cwMats);

    // Mini-park stone plaza in SW quadrant
    const plazaMat = this.createMaterial("park-plaza-mat", new Color3(0.24, 0.23, 0.25), {
      maxSimultaneousLights: 4,
      freeze: true,
    });
    const plaza = CreateBox("park-plaza", { width: 11.5, height: 0.06, depth: 11.5 }, scene);
    plaza.position.set(-17.8, 0.025, -18.0);
    plaza.material = plazaMat;
    plaza.isPickable = false;
    plaza.freezeWorldMatrix();
    this.staticMeshes.push(plaza);

    // Deterministic fallen October autumn leaves scattered along curbs, trees & lawns (1 ThinInstance draw call!)
    const leafMat = this.createMaterial("fallen-leaves-mat", new Color3(1, 1, 1), {
      specular: new Color3(0.04, 0.03, 0.02),
      maxSimultaneousLights: 4,
      freeze: true,
    });
    const leafPalette: readonly (readonly [number, number, number])[] = [
      [0.64, 0.28, 0.08],
      [0.48, 0.15, 0.09],
      [0.66, 0.44, 0.12],
      [0.38, 0.21, 0.1],
    ];
    let seed = 19781031;
    const nextRand = (): number => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    const leafPositions: {
      x: number;
      z: number;
      y: number;
      sx: number;
      sz: number;
      yaw: number;
    }[] = [];
    // Dense leaf clusters nestled around every autumn tree
    for (const prop of TOWN_PROPS) {
      if (prop.modelId !== "autumn-tree") continue;
      for (let k = 0; k < 12; k += 1) {
        const ang = nextRand() * Math.PI * 2;
        const dist = 0.8 + nextRand() * 3.1;
        const lx = prop.x + Math.cos(ang) * dist;
        const lz = prop.z + Math.sin(ang) * dist;
        if (isPointInsideEnterableHouse(lx, lz)) continue;
        const onSidewalk =
          (Math.abs(lx) >= STREET_HALF_WIDTH && Math.abs(lx) <= SIDEWALK_OUTER_HALF_WIDTH) ||
          (Math.abs(lz) >= STREET_HALF_WIDTH && Math.abs(lz) <= SIDEWALK_OUTER_HALF_WIDTH);
        leafPositions.push({
          x: lx,
          z: lz,
          y: onSidewalk ? 0.082 : 0.035,
          sx: 0.24 + nextRand() * 0.26,
          sz: 0.18 + nextRand() * 0.24,
          yaw: nextRand() * Math.PI * 2,
        });
      }
    }
    // Windblown autumn leaf patches drifting along curbs, lawns & park plaza
    for (let i = 0; i < 150; i += 1) {
      const lx = (nextRand() * 2 - 1) * (TOWN_HALF_SIZE - 2.5);
      const lz = (nextRand() * 2 - 1) * (TOWN_HALF_SIZE - 2.5);
      if (isPointInsideEnterableHouse(lx, lz)) continue;
      const inRoadCenter =
        Math.abs(lx) < STREET_HALF_WIDTH - 1.1 || Math.abs(lz) < STREET_HALF_WIDTH - 1.1;
      if (inRoadCenter && nextRand() > 0.18) continue;
      const onSidewalk =
        (Math.abs(lx) >= STREET_HALF_WIDTH && Math.abs(lx) <= SIDEWALK_OUTER_HALF_WIDTH) ||
        (Math.abs(lz) >= STREET_HALF_WIDTH && Math.abs(lz) <= SIDEWALK_OUTER_HALF_WIDTH);
      const onPlaza = Math.abs(lx + 17.8) < 5.7 && Math.abs(lz + 18.0) < 5.7;
      leafPositions.push({
        x: lx,
        z: lz,
        y: onSidewalk ? 0.082 : onPlaza ? 0.062 : 0.036,
        sx: 0.2 + nextRand() * 0.28,
        sz: 0.16 + nextRand() * 0.22,
        yaw: nextRand() * Math.PI * 2,
      });
    }
    if (leafPositions.length > 0) {
      const leafMesh = CreateBox(
        "fallen-autumn-leaves",
        { width: 1, height: 0.014, depth: 1 },
        scene,
      );
      leafMesh.material = leafMat;
      leafMesh.isPickable = false;
      const leafMatBuf = new Float32Array(leafPositions.length * 16);
      const leafColBuf = new Float32Array(leafPositions.length * 4);
      for (let i = 0; i < leafPositions.length; i += 1) {
        const lf = leafPositions[i];
        if (!lf) continue;
        Matrix.Compose(
          new Vector3(lf.sx, 1, lf.sz),
          Quaternion.FromEulerAngles(0, lf.yaw, 0),
          new Vector3(lf.x, lf.y, lf.z),
        ).copyToArray(leafMatBuf, i * 16);
        const col = leafPalette[i % leafPalette.length] ?? [0.64, 0.28, 0.08];
        leafColBuf[i * 4] = col[0];
        leafColBuf[i * 4 + 1] = col[1];
        leafColBuf[i * 4 + 2] = col[2];
        leafColBuf[i * 4 + 3] = 1;
      }
      leafMesh.thinInstanceSetBuffer("matrix", leafMatBuf, 16, true);
      leafMesh.thinInstanceSetBuffer("color", leafColBuf, 4, true);
      leafMesh.thinInstanceRefreshBoundingInfo(false);
      leafMesh.freezeWorldMatrix();
      this.staticMeshes.push(leafMesh);
    }

    // Glowing Harvest Full Moon + soft moonlit atmospheric halo in the northern night sky
    const moonPos = new Vector3(24, 42, 76);
    const moonMat = this.createMaterial("harvest-moon-mat", new Color3(0, 0, 0), {
      emissive: new Color3(0.96, 0.9, 0.74),
      disableLighting: true,
    });
    this.moonMat = moonMat;
    const moon = CreateSphere("harvest-moon", { diameter: 11.2, segments: 18 }, scene);
    moon.position.copyFrom(moonPos);
    moon.material = moonMat;
    moon.isPickable = false;
    moon.applyFog = false;
    moon.freezeWorldMatrix();
    this.staticMeshes.push(moon);

    for (const [idx, radius, alpha] of [
      [0, 9.6, 0.14],
      [1, 15.2, 0.06],
    ] as const) {
      const haloMat = this.createMaterial(`moon-halo-mat-${String(idx)}`, new Color3(0, 0, 0), {
        emissive: new Color3(0.86, 0.82, 0.68),
        alpha,
        disableLighting: true,
      });
      this.moonHaloMats.push(haloMat);
      const halo = CreateDisc(`moon-halo-${String(idx)}`, { radius, tessellation: 28 }, scene);
      halo.position.set(moonPos.x * 1.03, moonPos.y * 1.01, moonPos.z + 2.5 + idx * 1.5);
      halo.lookAt(Vector3.Zero());
      halo.material = haloMat;
      halo.isPickable = false;
      halo.applyFog = false;
      halo.freezeWorldMatrix();
      this.staticMeshes.push(halo);
    }

    // Crisp distant autumn night stars across the upper sky dome (1 ThinInstance draw call!)
    const starMat = this.createMaterial("night-stars-mat", new Color3(0, 0, 0), {
      emissive: new Color3(0.82, 0.88, 0.98),
      disableLighting: true,
      freeze: true,
    });
    const starCount = 84;
    const starBuf = new Float32Array(starCount * 16);
    for (let i = 0; i < starCount; i += 1) {
      const az = nextRand() * Math.PI * 2;
      const elev = 0.24 + nextRand() * 0.98;
      const dist = 108;
      const sx = Math.cos(az) * Math.cos(elev) * dist;
      const sy = Math.sin(elev) * dist;
      const sz = Math.sin(az) * Math.cos(elev) * dist;
      const sc = 0.22 + nextRand() * 0.34;
      Matrix.Compose(
        new Vector3(sc, sc, sc),
        Quaternion.Identity(),
        new Vector3(sx, sy, sz),
      ).copyToArray(starBuf, i * 16);
    }
    const starsMesh = CreateBox("night-sky-stars", { size: 1 }, scene);
    starsMesh.material = starMat;
    starsMesh.isPickable = false;
    starsMesh.applyFog = false;
    starsMesh.thinInstanceSetBuffer("matrix", starBuf, 16, true);
    starsMesh.thinInstanceRefreshBoundingInfo(false);
    starsMesh.freezeWorldMatrix();
    this.staticMeshes.push(starsMesh);

    // Dark perimeter hedgerow border + distant October forest treeline silhouette (ThinInstance draw calls!)
    const borderMat = this.createMaterial("border-fence-mat", new Color3(0.08, 0.09, 0.11), {
      maxSimultaneousLights: 2,
      freeze: true,
    });
    const edge = TOWN_HALF_SIZE + 0.5;
    this.createThinInstancedBoxes("perimeter-walls", borderMat, [
      Matrix.Compose(
        new Vector3(TOWN_HALF_SIZE * 2 + 2, 1.5, 0.8),
        Quaternion.Identity(),
        new Vector3(0, 0.75, edge),
      ),
      Matrix.Compose(
        new Vector3(TOWN_HALF_SIZE * 2 + 2, 1.5, 0.8),
        Quaternion.Identity(),
        new Vector3(0, 0.75, -edge),
      ),
      Matrix.Compose(
        new Vector3(0.8, 1.5, TOWN_HALF_SIZE * 2 + 2),
        Quaternion.Identity(),
        new Vector3(edge, 0.75, 0),
      ),
      Matrix.Compose(
        new Vector3(0.8, 1.5, TOWN_HALF_SIZE * 2 + 2),
        Quaternion.Identity(),
        new Vector3(-edge, 0.75, 0),
      ),
    ]);

    const pineMat = this.createMaterial("distant-treeline-mat", new Color3(0.06, 0.09, 0.09), {
      specular: new Color3(0.02, 0.03, 0.04),
      maxSimultaneousLights: 2,
      freeze: true,
    });
    const pineMats: Matrix[] = [];
    const treeRing = TOWN_HALF_SIZE + 3.4;
    for (let pos = -TOWN_HALF_SIZE - 4; pos <= TOWN_HALF_SIZE + 4; pos += 4.2) {
      for (const [tx, tz] of [
        [pos, treeRing],
        [pos, -treeRing],
        [treeRing, pos],
        [-treeRing, pos],
      ] as const) {
        // Leave road exits open visually so streets trail off into the autumn fog
        if (Math.abs(tx) < STREET_HALF_WIDTH + 2.4 && Math.abs(tz) > TOWN_HALF_SIZE) continue;
        if (Math.abs(tz) < STREET_HALF_WIDTH + 2.4 && Math.abs(tx) > TOWN_HALF_SIZE) continue;
        const h = 5.4 + nextRand() * 4.8;
        const w = 1.9 + nextRand() * 1.1;
        const jitterX = (nextRand() - 0.5) * 1.6;
        const jitterZ = (nextRand() - 0.5) * 1.6;
        pineMats.push(
          Matrix.Compose(
            new Vector3(w, h, w),
            Quaternion.FromEulerAngles(0, nextRand() * Math.PI, 0),
            new Vector3(tx + jitterX, h * 0.5, tz + jitterZ),
          ),
        );
      }
    }
    if (pineMats.length > 0) {
      const pineMesh = CreateCylinder(
        "distant-treeline",
        { height: 1, diameterTop: 0.08, diameterBottom: 1.0, tessellation: 6 },
        scene,
      );
      pineMesh.material = pineMat;
      pineMesh.isPickable = false;
      const pineBuf = new Float32Array(pineMats.length * 16);
      for (let i = 0; i < pineMats.length; i += 1) {
        pineMats[i]?.copyToArray(pineBuf, i * 16);
      }
      pineMesh.thinInstanceSetBuffer("matrix", pineBuf, 16, true);
      pineMesh.thinInstanceRefreshBoundingInfo(false);
      pineMesh.freezeWorldMatrix();
      this.staticMeshes.push(pineMesh);
    }
  }

  private buildFuseBoxes(): void {
    const scene = this.scene;
    const steelMat = this.createMaterial("fuse-box-steel-mat", new Color3(0.24, 0.27, 0.3), {
      specular: new Color3(0.32, 0.35, 0.38),
      maxSimultaneousLights: 4,
      freeze: true,
    });
    const conduitMat = this.createMaterial("fuse-box-conduit-mat", new Color3(0.14, 0.16, 0.18), {
      maxSimultaneousLights: 4,
      freeze: true,
    });

    for (const box of TOWN_FUSE_BOXES) {
      const root = new TransformNode(`fuse-root-${box.id}`, scene);
      root.position.set(box.x, 1.32, box.z);
      root.rotation.y = box.yaw;
      this.fuseBoxRoots.push(root);

      const body = CreateBox(
        `fuse-body-${box.id}`,
        { width: 0.42, height: 0.54, depth: 0.18 },
        scene,
      );
      body.parent = root;
      body.material = steelMat;
      body.isPickable = false;
      body.freezeWorldMatrix();
      this.staticMeshes.push(body);

      const conduit = CreateCylinder(
        `fuse-conduit-${box.id}`,
        { height: 1.35, diameter: 0.055, tessellation: 8 },
        scene,
      );
      conduit.parent = root;
      conduit.position.set(0, -0.72, -0.02);
      conduit.material = conduitMat;
      conduit.isPickable = false;
      conduit.freezeWorldMatrix();
      this.staticMeshes.push(conduit);

      const ledMat = this.createMaterial(`fuse-led-mat-${box.id}`, new Color3(0, 0, 0), {
        emissive: new Color3(0.22, 0.96, 0.44),
        disableLighting: true,
      });
      const led = CreateBox(
        `fuse-led-${box.id}`,
        { width: 0.14, height: 0.08, depth: 0.04 },
        scene,
      );
      led.parent = root;
      led.position.set(0, 0.12, 0.095);
      led.material = ledMat;
      led.isPickable = false;
      led.freezeWorldMatrix();
      this.staticMeshes.push(led);

      this.fuseBoxVisuals.push({
        id: box.id,
        houseId: box.houseId,
        ledMat,
        lastSabotaged: null,
      });
    }
  }

  private createFallbackCharacter(
    name: string,
    material: StandardMaterial,
    height: number,
  ): CharacterRigRefs {
    const root = new TransformNode(`${name}-root`, this.scene);
    const body = CreateCylinder(
      `${name}-fallback`,
      { height, diameterTop: 0.44, diameterBottom: 0.52, tessellation: 10 },
      this.scene,
    );
    body.position.y = height * 0.5;
    body.parent = root;
    body.isPickable = false;
    body.material = material;
    return {
      root,
      modelInstance: null,
      fallbackMesh: body,
      torso: null,
      head: null,
      armLeft: null,
      armRight: null,
      legLeft: null,
      legRight: null,
    };
  }

  private createTownspersonVisual(person: TownspersonEntity): TownspersonVisual {
    const rig = this.createFallbackCharacter(`town-${person.id}`, this.townFallbackMat, 1.7);
    rig.root.position.set(person.x, 0, person.z);
    rig.root.rotation.y = person.yaw;

    // Floating awareness marker (? / !) above head
    const markerRoot = new TransformNode(`marker-${person.id}`, this.scene);
    markerRoot.parent = rig.root;
    markerRoot.position.set(0, 2.25, 0);
    const markerStem = CreateBox(
      `marker-stem-${person.id}`,
      { width: 0.11, height: 0.34, depth: 0.11 },
      this.scene,
    );
    markerStem.parent = markerRoot;
    markerStem.position.y = 0.22;
    markerStem.material = this.markerYellowMat;
    markerStem.isPickable = false;

    const markerDot = CreateBox(
      `marker-dot-${person.id}`,
      { width: 0.11, height: 0.11, depth: 0.11 },
      this.scene,
    );
    markerDot.parent = markerRoot;
    markerDot.position.y = -0.02;
    markerDot.material = this.markerYellowMat;
    markerDot.isPickable = false;
    markerRoot.setEnabled(false);

    // Subtle ground stalk-sense aura ring visible when holding Stalk (LT / E)
    const auraRing = CreateDisc(
      `aura-ring-${person.id}`,
      { radius: 0.68, tessellation: 18 },
      this.scene,
    );
    auraRing.parent = rig.root;
    auraRing.rotation.x = Math.PI / 2;
    auraRing.position.y = 0.04;
    auraRing.material = this.auraDefaultMat;
    auraRing.isPickable = false;
    auraRing.setEnabled(false);

    // Sweeping warm flashlight cone for Neighborhood Watch patrollers (instanced from 1 prototype cylinder)
    const flashlightCone = this.flashlightConeProto.createInstance(`flashlight-cone-${person.id}`);
    flashlightCone.parent = rig.root;
    flashlightCone.rotation.x = -Math.PI / 2 + 0.1;
    flashlightCone.position.set(0.24, 1.02, 3.45);
    flashlightCone.isPickable = false;
    flashlightCone.setEnabled(person.archetype === "watch");

    return {
      id: person.id,
      rig,
      markerRoot,
      markerStem,
      markerDot,
      auraRing,
      flashlightCone,
    };
  }

  private attachCompiledRig(rig: CharacterRigRefs, modelId: ShapeModelId, prefix: string): void {
    const inst = this.catalog.instantiate(modelId, { namePrefix: prefix });
    if (!inst) {
      return;
    }
    if (rig.fallbackMesh) {
      rig.fallbackMesh.dispose();
      rig.fallbackMesh = null;
    }
    inst.root.parent = rig.root;
    inst.root.position.set(0, 0, 0);
    inst.root.rotation.set(0, 0, 0);
    rig.modelInstance = inst;
    rig.torso = findNamedChildNode(inst.root, "TorsoPivot");
    rig.head = findNamedChildNode(inst.root, "HeadPivot");
    rig.armLeft = findNamedChildNode(inst.root, "ArmLeftPivot");
    rig.armRight = findNamedChildNode(inst.root, "ArmRightPivot");
    rig.legLeft = findNamedChildNode(inst.root, "LegLeftPivot");
    rig.legRight = findNamedChildNode(inst.root, "LegRightPivot");
  }

  private ensurePlayerRigAttached(characterId: PlayableCharacterId): void {
    const rig = this.playerRigs?.[characterId];
    if (!rig || rig.modelInstance) {
      return;
    }
    const modelId: ShapeModelId =
      characterId === "jason"
        ? "jason-slasher"
        : characterId === "ghost"
          ? "ghost-slasher"
          : "the-shape";
    this.attachCompiledRig(rig, modelId, `player-${characterId}`);
  }

  private disposeFpKnifeFallback(): void {
    if (this.fpKnifeFallback) {
      this.fpKnifeFallback.dispose();
      this.fpKnifeFallback = null;
    }
  }

  private ensureFpWeaponAttached(characterId: PlayableCharacterId): void {
    if (characterId === "the-shape") {
      if (this.fpKnifeInstance) return;
      const knifeInst = this.catalog.instantiate("kitchen-knife", { namePrefix: "fp-knife" });
      if (knifeInst) {
        this.disposeFpKnifeFallback();
        knifeInst.root.parent = this.fpKnifeRoot;
        knifeInst.root.position.set(0, -0.05, 0.04);
        knifeInst.root.rotation.set(-1.12, 0.28, -0.18);
        knifeInst.root.scaling.setAll(1.35);
        this.fpKnifeInstance = knifeInst;
      }
    } else if (characterId === "jason") {
      if (this.fpMacheteInstance) return;
      const macheteInst = this.catalog.instantiate("camp-machete", { namePrefix: "fp-machete" });
      if (macheteInst) {
        this.disposeFpKnifeFallback();
        macheteInst.root.parent = this.fpKnifeRoot;
        macheteInst.root.position.set(0, -0.05, 0.04);
        macheteInst.root.rotation.set(-1.12, 0.28, -0.18);
        macheteInst.root.scaling.setAll(1.3);
        macheteInst.root.setEnabled(false);
        this.fpMacheteInstance = macheteInst;
      }
    } else {
      if (this.fpHuntingKnifeInstance) return;
      const huntingInst = this.catalog.instantiate("hunting-knife", { namePrefix: "fp-hunting" });
      if (huntingInst) {
        this.disposeFpKnifeFallback();
        huntingInst.root.parent = this.fpKnifeRoot;
        huntingInst.root.position.set(0, -0.05, 0.04);
        huntingInst.root.rotation.set(-1.12, 0.28, -0.18);
        huntingInst.root.scaling.setAll(1.34);
        huntingInst.root.setEnabled(false);
        this.fpHuntingKnifeInstance = huntingInst;
      }
    }
  }

  private disposeUnusedFallbackResources(): void {
    // Dispose inactive killer fallbacks once their compiled .glb containers are loaded (instantiated on demand)
    if (this.playerRigs) {
      for (const spec of PLAYABLE_CHARACTERS) {
        const rig = this.playerRigs[spec.id];
        if (rig.fallbackMesh && this.catalog.isLoaded(spec.modelId)) {
          rig.fallbackMesh.dispose();
          rig.fallbackMesh = null;
        }
      }
    }

    let anyFallbackAlive = this.fpKnifeFallback !== null;
    if (!anyFallbackAlive && this.playerRigs) {
      for (const spec of PLAYABLE_CHARACTERS) {
        if (this.playerRigs[spec.id].fallbackMesh !== null) {
          anyFallbackAlive = true;
          break;
        }
      }
    }
    if (!anyFallbackAlive) {
      for (const [, vis] of this.townVisuals) {
        if (vis.rig.fallbackMesh !== null) {
          anyFallbackAlive = true;
          break;
        }
      }
    }
    if (!anyFallbackAlive) {
      for (const mat of this.fallbackMaterials) {
        mat.dispose();
      }
      this.fallbackMaterials.length = 0;
    }
  }

  populateCompiledModels(): void {
    if (this.disposed || this.modelsPopulated || this.catalog.getLoadedCount() <= 0) {
      return;
    }
    this.modelsPopulated = true;
    // 1. Instantiate active playable killer rig (and all 3 if already in Character Select); inactive killers instantiate lazily on demand
    if (this.sim.mode === "character-select") {
      for (const spec of PLAYABLE_CHARACTERS) {
        this.ensurePlayerRigAttached(spec.id);
      }
    } else {
      this.ensurePlayerRigAttached(this.sim.selectedCharacterId);
    }
    this.syncSlashArcAttachment(this.sim.selectedCharacterId);

    // 2. Instantiate active First-Person weapon viewmodel (others instantiate lazily when switching killer)
    this.ensureFpWeaponAttached(this.sim.selectedCharacterId);

    // 3. Replace all 12 townspeople with compiled articulated models
    for (const person of this.sim.townspeople) {
      const vis = this.townVisuals.get(person.id);
      if (vis) {
        this.attachCompiledRig(vis.rig, person.variant, `town-${person.id}`);
      }
    }

    // Dispose all replaced fallback meshes & fallback materials so zero fallback RAM/VRAM remains
    this.disposeUnusedFallbackResources();

    // 4. Populate suburban houses (record interior lamp meshes on enterable houses for fuse-box blackouts!)
    for (const house of TOWN_HOUSES) {
      const inst = this.catalog.instantiate(house.variant, {
        namePrefix: house.id,
        freezeWorldMatrix: false,
      });
      if (inst) {
        inst.root.position.set(house.x, 0, house.z);
        inst.root.rotation.y = house.yaw;
        inst.freeze();
        this.staticInstances.push(inst);
        if (house.enterable) {
          const lampMeshes: AbstractMesh[] = [];
          for (const m of inst.root.getChildMeshes(false)) {
            if (m.name.includes("OpenHouseLamp")) {
              lampMeshes.push(m);
            }
          }
          this.houseLampMeshes.set(house.id, lampMeshes);
        }
      }
    }

    // 5. Populate streetlamps, parked wagons, autumn trees, hedges, benches, fences & pumpkins
    for (const prop of TOWN_PROPS) {
      const inst = this.catalog.instantiate(prop.modelId, {
        namePrefix: prop.id,
        freezeWorldMatrix: false,
      });
      if (inst) {
        inst.root.position.set(prop.x, 0, prop.z);
        inst.root.rotation.y = prop.yaw;
        if (prop.scale !== undefined) {
          inst.root.scaling.setAll(prop.scale);
        }
        inst.freeze();
        this.staticInstances.push(inst);
      }
    }

    // Re-sync house interior lamps if a fuse box was sabotaged before async .glb models finished loading
    for (const vis of this.fuseBoxVisuals) {
      vis.lastSabotaged = null;
    }
    this.updateFuseBoxVisuals();
  }

  handleEvents(events: readonly SimEvent[]): void {
    for (const ev of events) {
      if (ev.type === "hit" || ev.type === "kill") {
        this.spawnHitBurst(ev.x, 1.15, ev.z, ev.type === "kill" ? 14 : 7);
      } else if (ev.type === "killCamImpact") {
        this.spawnHitBurst(ev.x, 1.38, ev.z, ev.heavy ? 16 : 10);
      } else if (ev.type === "fuseSabotaged") {
        this.spawnHitBurst(ev.x, 1.35, ev.z, 12);
      }
    }
  }

  private spawnHitBurst(x: number, y: number, z: number, count: number): void {
    for (let i = 0; i < count; i += 1) {
      const slot = this.particles[this.particleCursor % this.particles.length];
      this.particleCursor += 1;
      if (!slot) continue;
      const seed = (this.particleCursor * 37 + i * 17) % 29;
      const angle = (i / count) * Math.PI * 2 + (seed % 7) * 0.22;
      const speed = 1.05 + ((i * 19 + seed) % 12) * 0.21;
      const jitterR = 0.05 + (seed % 5) * 0.025;
      slot.active = true;
      slot.age = 0;
      slot.lifetime = 0.34 + ((i * 13 + seed) % 6) * 0.055;
      slot.baseScale = 0.48 + ((i * 7 + seed) % 9) * 0.1;
      slot.vx = Math.cos(angle) * speed;
      slot.vy = 0.95 + ((i * 11 + seed) % 7) * 0.32;
      slot.vz = Math.sin(angle) * speed;
      slot.mesh.position.set(
        x + Math.cos(angle) * jitterR,
        y + ((seed % 5) - 2) * 0.06,
        z + Math.sin(angle) * jitterR,
      );
      slot.mesh.rotation.set(0.35, -angle, 0.25);
      slot.mesh.scaling.set(slot.baseScale * 0.72, slot.baseScale * 1.4, slot.baseScale * 0.72);
      slot.mesh.setEnabled(true);
    }
  }

  update(dtSec: number): void {
    if (this.disposed || !this.charactersBuilt || !this.playerRigs) {
      return;
    }
    if (!this.sim.isSimulationFrozen()) {
      this.animClock += dtSec;
    }

    const killCamPose = this.sim.activeKillCam ? computeKillCamPose(this.sim.activeKillCam) : null;

    this.updateNightAtmosphere();
    this.updateFuseBoxVisuals();
    this.updatePlayerVisuals(killCamPose);
    this.updateTownspeopleVisuals(killCamPose);
    this.updateCamera(dtSec, killCamPose);
    this.updateNearestStreetLights();
    this.updateParticles(dtSec);
  }

  private updateNightAtmosphere(): void {
    const bloodMoon = this.sim.getNightPreset().bloodMoon;
    if (this.lastBloodMoon === bloodMoon) {
      return;
    }
    this.lastBloodMoon = bloodMoon;
    if (bloodMoon) {
      this.scene.fogColor.set(0.11, 0.045, 0.065);
      this.scene.fogDensity = 0.0195;
      this.moonDirLight.diffuse.set(0.86, 0.42, 0.42);
      this.moonMat?.emissiveColor.set(0.96, 0.34, 0.24);
      for (const halo of this.moonHaloMats) {
        halo.emissiveColor.set(0.92, 0.24, 0.18);
      }
    } else {
      this.scene.fogColor.set(0.055, 0.075, 0.125);
      this.scene.fogDensity = 0.0175;
      this.moonDirLight.diffuse.set(0.62, 0.74, 0.96);
      this.moonMat?.emissiveColor.set(0.96, 0.9, 0.74);
      for (const halo of this.moonHaloMats) {
        halo.emissiveColor.set(0.86, 0.82, 0.68);
      }
    }
  }

  private updateFuseBoxVisuals(): void {
    for (const vis of this.fuseBoxVisuals) {
      const powered = this.sim.isHousePowered(vis.houseId);
      const sabotaged = !powered;
      if (vis.lastSabotaged === sabotaged) {
        continue;
      }
      vis.lastSabotaged = sabotaged;
      if (sabotaged) {
        vis.ledMat.emissiveColor.set(0.65, 0.08, 0.08);
      } else {
        vis.ledMat.emissiveColor.set(0.22, 0.96, 0.44);
      }
      const lamps = this.houseLampMeshes.get(vis.houseId);
      if (lamps) {
        for (const lamp of lamps) {
          lamp.isVisible = powered;
        }
      }
    }
  }

  private applyCharacterPose(rig: CharacterRigRefs, pose: KillCamCharacterPose): void {
    rig.root.position.set(pose.x, pose.y, pose.z);
    rig.root.rotation.set(pose.bodyPitchX, pose.yaw, 0);
    if (rig.torso) {
      rig.torso.rotation.set(pose.torsoX, pose.torsoY, 0);
    }
    if (rig.head) {
      rig.head.rotation.set(pose.headX, pose.headY, pose.headZ);
    }
    if (rig.armLeft) {
      rig.armLeft.rotation.set(pose.armLeftX, 0, pose.armLeftZ);
    }
    if (rig.armRight) {
      rig.armRight.rotation.set(pose.armRightX, pose.armRightY, pose.armRightZ);
    }
    if (rig.legLeft) {
      rig.legLeft.rotation.set(pose.legLeftX, 0, 0);
    }
    if (rig.legRight) {
      rig.legRight.rotation.set(pose.legRightX, 0, 0);
    }
  }

  private syncSlashArcAttachment(characterId: PlayableCharacterId): void {
    const rig = this.playerRigs?.[characterId];
    if (rig?.armRight && this.lastSlashArcOwner !== characterId) {
      this.lastSlashArcOwner = characterId;
      this.slashArcMesh.parent = rig.armRight;
      this.slashArcMesh.position.set(-0.025, -0.46, 0.4);
      this.slashArcMesh.rotation.set(0.16, 0, 0);
    }
  }

  private resetIdleLimbs(rig: CharacterRigRefs): void {
    rig.root.rotation.x = 0;
    if (rig.torso) rig.torso.rotation.set(0, 0, 0);
    if (rig.head) rig.head.rotation.set(0, 0, 0);
    if (rig.armLeft) rig.armLeft.rotation.set(0, 0, 0);
    if (rig.armRight) rig.armRight.rotation.set(0, 0, 0);
    if (rig.legLeft) rig.legLeft.rotation.set(0, 0, 0);
    if (rig.legRight) rig.legRight.rotation.set(0, 0, 0);
  }

  private updatePlayerVisuals(killCamPose: KillCamFramePose | null): void {
    const playerRigs = this.playerRigs;
    if (!playerRigs) {
      return;
    }
    const sim = this.sim;
    const selectedId = sim.selectedCharacterId;
    this.ensurePlayerRigAttached(selectedId);
    this.ensureFpWeaponAttached(selectedId);
    const activeRig = playerRigs[selectedId];
    this.syncSlashArcAttachment(selectedId);

    // Character Select 3D Showcase: The Shape (LEFT), Jason (CENTER), Ghost (RIGHT), facing camera
    if (sim.mode === "character-select") {
      for (const slot of CHARACTER_SELECT_SLOTS) {
        this.ensurePlayerRigAttached(slot.id);
      }
      this.fpKnifeRoot.setEnabled(false);
      this.fpSlashTrailMesh.setEnabled(false);
      this.slashArcMesh.setEnabled(false);
      this.redStainMesh.setEnabled(false);

      const previewId = sim.getPreviewCharacterId();
      const baseZ = -20.5;
      const stepForwardDist = 1.05;

      let glowX = -1.78;
      let glowZ = baseZ;

      for (const slot of CHARACTER_SELECT_SLOTS) {
        const rig = playerRigs[slot.id];
        rig.root.setEnabled(true);
        this.resetIdleLimbs(rig);

        const stepP = smoothstep01(sim.characterStepProgress[slot.id]);
        const isStepping = Math.abs(sim.characterStepVelocity[slot.id]) > 0.05;
        const posZ = baseZ - stepP * stepForwardDist;
        rig.root.position.set(slot.baseX, 0, posZ);
        rig.root.rotation.y = slot.yaw;

        if (slot.id === previewId) {
          glowX = slot.baseX;
          glowZ = posZ;
        }

        // Subtle stepping leg/arm swing while stepping forward or stepping back
        const stepSwing = isStepping
          ? Math.sin(sim.characterStepProgress[slot.id] * Math.PI * 2)
          : 0;
        if (rig.legLeft && rig.legRight) {
          rig.legLeft.rotation.x = stepSwing * 0.34;
          rig.legRight.rotation.x = -stepSwing * 0.34;
        }
        if (rig.armLeft) {
          rig.armLeft.rotation.x = -stepSwing * 0.22;
        }
        if (rig.head) {
          rig.head.rotation.z =
            slot.id === "the-shape"
              ? 0.12 * stepP + 0.04
              : slot.id === "ghost"
                ? 0.08 * stepP
                : -0.05 * stepP;
        }
        if (rig.armRight) {
          rig.armRight.rotation.x = lerpNum(-0.24, -0.44, stepP);
          rig.armRight.rotation.z = slot.id === "the-shape" ? -0.24 : lerpNum(-0.18, -0.34, stepP);
        }
      }

      // Glowing indicator ring & aura beneath the highlighted character's feet
      this.selectGlowRoot.setEnabled(true);
      this.selectGlowRoot.position.set(glowX, 0, glowZ);
      const pulse = 1 + Math.sin(this.animClock * 4.5) * 0.06;
      this.selectGlowOuter.scaling.set(pulse, 1, pulse);
      this.selectGlowInner.scaling.set(pulse, 0.3, pulse);
      this.selectGlowOuterMat.alpha = 0.32 + Math.sin(this.animClock * 4.5) * 0.08;
      return;
    }

    this.selectGlowRoot.setEnabled(false);
    for (const spec of PLAYABLE_CHARACTERS) {
      if (spec.id !== selectedId) {
        playerRigs[spec.id].root.setEnabled(false);
      }
    }

    if (killCamPose && (sim.mode === "playing" || sim.mode === "paused")) {
      // Force 3rd-person articulated selected character during silent kill cam (preserved while paused)
      activeRig.root.setEnabled(true);
      this.fpKnifeRoot.setEnabled(false);
      this.fpSlashTrailMesh.setEnabled(false);
      this.redStainMesh.setEnabled(false);
      this.applyCharacterPose(activeRig, killCamPose.killer);
      if (killCamPose.killer.slashTrailAlpha > 0.01) {
        this.slashArcMesh.setEnabled(true);
        this.slashArcMat.alpha = killCamPose.killer.slashTrailAlpha;
      } else {
        this.slashArcMesh.setEnabled(false);
      }
      return;
    }

    const isThirdPerson = sim.cameraMode === "third-person" || sim.mode === "menu";
    activeRig.root.setEnabled(isThirdPerson);
    this.fpKnifeRoot.setEnabled(!isThirdPerson && sim.mode === "playing");
    if (this.fpKnifeInstance) {
      this.fpKnifeInstance.root.setEnabled(selectedId === "the-shape");
    }
    if (this.fpMacheteInstance) {
      this.fpMacheteInstance.root.setEnabled(selectedId === "jason");
    }
    if (this.fpHuntingKnifeInstance) {
      this.fpHuntingKnifeInstance.root.setEnabled(selectedId === "ghost");
    }
    activeRig.root.rotation.x = 0;

    if (sim.mode === "menu") {
      // Hero title-screen pose: currently selected character standing on right side of Main St
      this.resetIdleLimbs(activeRig);
      activeRig.root.position.set(1.2, 0, -20.8);
      activeRig.root.rotation.y = Math.PI - 0.58;
      if (activeRig.head) {
        activeRig.head.rotation.z = selectedId === "the-shape" ? 0.14 : -0.05;
        activeRig.head.rotation.x = 0;
      }
      if (activeRig.armRight) {
        activeRig.armRight.rotation.x = -0.34;
        activeRig.armRight.rotation.z = -0.22;
      }
      this.redStainMesh.setEnabled(false);
      this.slashArcMesh.setEnabled(false);
      this.fpSlashTrailMesh.setEnabled(false);
      return;
    }

    activeRig.root.position.set(sim.playerX, 0, sim.playerZ);
    activeRig.root.rotation.y = sim.playerYaw;

    const stride = Math.sin(sim.playerWalkPhase);
    const moveFactor = Math.min(1, sim.playerSpeed / 3.8);
    const slashProgress = sim.getSlashProgress();

    // Animate active slasher's limbs (deliberate, heavy, stalking posture)
    if (activeRig.legLeft && activeRig.legRight) {
      const legAmp = (sim.isStalking ? 0.32 : 0.46) * moveFactor;
      activeRig.legLeft.rotation.x = stride * legAmp;
      activeRig.legRight.rotation.x = -stride * legAmp;
    }
    if (activeRig.torso) {
      const stalkLean = sim.isStalking ? 0.14 : 0.03;
      const slashTwist = slashProgress > 0 ? Math.sin(slashProgress * Math.PI) * 0.42 : 0;
      activeRig.torso.rotation.x = stalkLean;
      activeRig.torso.rotation.y = slashTwist;
    }
    if (activeRig.head) {
      activeRig.head.rotation.z = sim.headTiltRad;
      activeRig.head.rotation.x = sim.isStalking ? -0.08 : 0;
    }
    if (activeRig.armLeft) {
      activeRig.armLeft.rotation.x = -stride * 0.25 * moveFactor;
      activeRig.armLeft.rotation.z = 0;
    }
    if (activeRig.armRight) {
      if (slashProgress > 0) {
        if (slashProgress < 0.18) {
          const u = smoothstep01(slashProgress / 0.18);
          activeRig.armRight.rotation.x = lerpNum(-0.26, -1.75, u);
          activeRig.armRight.rotation.z = lerpNum(-0.2, -0.42, u);
          activeRig.armRight.rotation.y = lerpNum(0, -0.25, u);
        } else if (slashProgress < 0.58) {
          const s = easeOutCubic((slashProgress - 0.18) / 0.4);
          activeRig.armRight.rotation.x = lerpNum(-1.75, 0.72, s);
          activeRig.armRight.rotation.z = lerpNum(-0.42, 0.36, s);
          activeRig.armRight.rotation.y = lerpNum(-0.25, 0.45, s);
        } else {
          const r = smoothstep01((slashProgress - 0.58) / 0.42);
          activeRig.armRight.rotation.x = lerpNum(0.72, -0.26, r);
          activeRig.armRight.rotation.z = lerpNum(0.36, -0.2, r);
          activeRig.armRight.rotation.y = lerpNum(0.45, 0, r);
        }
      } else {
        activeRig.armRight.rotation.x =
          (sim.isStalking ? -0.42 : -0.26) + stride * 0.16 * moveFactor;
        activeRig.armRight.rotation.z = sim.isStalking ? -0.26 : -0.2;
        activeRig.armRight.rotation.y = 0;
      }
    }

    // First-person knife viewmodel & synchronized crimson blade trail
    if (!isThirdPerson) {
      const bobX = Math.cos(sim.playerWalkPhase) * 0.014 * moveFactor;
      const bobY = Math.abs(Math.sin(sim.playerWalkPhase)) * 0.018 * moveFactor;
      const pose = computeFpSlashPose(slashProgress, this.fpPoseScratch);
      const bobScale = slashProgress > 0 ? 0.2 : 1;
      this.fpKnifeRoot.position.set(pose.x + bobX * bobScale, pose.y - bobY * bobScale, pose.z);
      this.fpKnifeRoot.rotation.set(pose.rotX, pose.rotY, pose.rotZ);

      // Show sleek tapered crimson slash trail starting strictly ON the blade edge and trailing back to prev
      if (sim.mode === "playing" && slashProgress > 0.2 && slashProgress < 0.64) {
        const lagP = Math.max(0.18, slashProgress - 0.15);
        const prev = computeFpSlashPose(lagP, this.fpPrevPoseScratch);
        const dx = pose.tipX - prev.tipX;
        const dy = pose.tipY - prev.tipY;
        const segLen = Math.hypot(dx, dy);
        if (segLen > 0.02) {
          const fadeT = (slashProgress - 0.2) / 0.44;
          const alpha = Math.sin(fadeT * Math.PI) * 0.68;
          this.fpSlashTrailMesh.setEnabled(true);
          // Leading edge (x = 0) sits right on the knife's current blade midpoint;
          // -X points straight back toward prev.tip so the trail NEVER overshoots ahead of the knife
          this.fpSlashTrailMesh.position.set(pose.tipX, pose.tipY, pose.tipZ + 0.015);
          this.fpSlashTrailMesh.rotation.set(0, 0, Math.atan2(dy, dx));
          this.fpSlashTrailMesh.scaling.set(segLen, 0.85 + Math.sin(fadeT * Math.PI) * 0.4, 1);
          this.fpSlashTrailMat.alpha = alpha;
        } else {
          this.fpSlashTrailMesh.setEnabled(false);
        }
      } else {
        this.fpSlashTrailMesh.setEnabled(false);
      }
      this.slashArcMesh.setEnabled(false);
    } else {
      this.fpSlashTrailMesh.setEnabled(false);
      // Third-person crimson trail attached to ArmRightPivot during the active cleave phase
      if (slashProgress > 0.18 && slashProgress < 0.62) {
        const fadeT = (slashProgress - 0.18) / 0.44;
        this.slashArcMesh.setEnabled(true);
        this.slashArcMat.alpha = Math.sin(fadeT * Math.PI) * 0.65;
      } else {
        this.slashArcMesh.setEnabled(false);
      }
    }

    // DbD-style subtle crimson stain in front of The Shape (third-person only; fades while Stalking)
    const fwdX = Math.sin(sim.playerYaw);
    const fwdZ = Math.cos(sim.playerYaw);
    this.redStainMesh.position.set(sim.playerX + fwdX * 1.45, 0.035, sim.playerZ + fwdZ * 1.45);
    this.redStainMesh.rotation.y = sim.playerYaw;
    this.redStainMesh.scaling.set(0.88, 1.28, 1);
    this.redStainMesh.setEnabled(isThirdPerson && !sim.isStalking);
    this.redStainMat.alpha = sim.activeChaseCount > 0 ? 0.22 : 0.11;
  }

  private updateTownspeopleVisuals(killCamPose: KillCamFramePose | null): void {
    const sim = this.sim;
    const activeTargetId =
      killCamPose && (sim.mode === "playing" || sim.mode === "paused")
        ? sim.activeKillCam?.targetId
        : null;
    for (const person of sim.townspeople) {
      const vis = this.townVisuals.get(person.id);
      if (!vis) continue;

      if (killCamPose && person.id === activeTargetId) {
        this.applyCharacterPose(vis.rig, killCamPose.victim);
        vis.markerRoot.setEnabled(false);
        vis.auraRing.setEnabled(false);
        vis.flashlightCone.setEnabled(false);
        continue;
      }

      vis.rig.root.position.set(person.x, 0, person.z);
      vis.rig.root.rotation.y = person.yaw;
      if (vis.rig.armLeft) vis.rig.armLeft.rotation.z = 0;
      if (vis.rig.armRight) vis.rig.armRight.rotation.z = 0;
      if (vis.rig.head) {
        vis.rig.head.rotation.x = 0;
        vis.rig.head.rotation.z = 0;
      }

      if (person.state === "eliminated") {
        // Preserve exact kill-cam resting orientation & elevation (supine/prone, ground or sedan hood)
        const p = person.eliminatedProgress;
        vis.rig.root.rotation.x = p * person.corpsePitchX;
        vis.rig.root.position.y = p * person.corpseY;
        vis.markerRoot.setEnabled(false);
        vis.auraRing.setEnabled(false);
        vis.flashlightCone.setEnabled(false);
        continue;
      }

      vis.rig.root.rotation.x = 0;
      vis.rig.root.position.y = 0;
      vis.flashlightCone.setEnabled(person.archetype === "watch");
      if (person.archetype === "watch") {
        vis.flashlightCone.rotation.y = Math.sin(this.animClock * 1.3 + person.x) * 0.16;
      }

      const stride = Math.sin(person.walkPhase);
      const speedRatio = Math.min(1.3, person.speed / 2.2);
      const isFleeing = person.state === "fleeing";

      if (vis.rig.legLeft && vis.rig.legRight) {
        const amp = (isFleeing ? 0.72 : 0.44) * Math.min(1, speedRatio);
        vis.rig.legLeft.rotation.x = stride * amp;
        vis.rig.legRight.rotation.x = -stride * amp;
      }
      if (vis.rig.armLeft && vis.rig.armRight) {
        const amp = (isFleeing ? 0.85 : 0.34) * Math.min(1, speedRatio);
        vis.rig.armLeft.rotation.x = -stride * amp - (isFleeing ? 0.45 : 0);
        vis.rig.armRight.rotation.x =
          person.archetype === "watch" && !isFleeing
            ? -0.78
            : stride * amp - (isFleeing ? 0.45 : 0);
      }
      if (vis.rig.torso) {
        vis.rig.torso.rotation.x = isFleeing ? 0.22 : 0.02;
      }
      if (vis.rig.head) {
        vis.rig.head.rotation.y =
          person.glanceTimer > 0
            ? Math.sin(person.glanceTimer * 4.2) * 1.15
            : person.state === "routine_idle" || person.state === "investigate_fuse"
              ? Math.sin(this.animClock * 1.4 + person.x) * 0.35
              : 0;
      }

      // Awareness indicator (? yellow when suspicious, ! bright red when fleeing)
      if (person.state === "suspicious" || person.state === "fleeing") {
        vis.markerRoot.setEnabled(true);
        vis.markerRoot.rotation.y = this.animClock * 2.4;
        vis.markerRoot.position.y = 2.24 + Math.sin(this.animClock * 6.0) * 0.07;
        const targetMarkerMat =
          person.state === "fleeing" ? this.markerRedMat : this.markerYellowMat;
        if (vis.markerStem.material !== targetMarkerMat) {
          vis.markerStem.material = targetMarkerMat;
          vis.markerDot.material = targetMarkerMat;
        }
      } else {
        vis.markerRoot.setEnabled(false);
      }

      // Stalk-sense aura ring visible when holding Stalk (LT / E) and within 24m
      const dist = Math.hypot(person.x - sim.playerX, person.z - sim.playerZ);
      const isActivelyStalked = sim.mode === "playing" && sim.stalkingTargetId === person.id;
      const showAura =
        sim.mode === "playing" && ((sim.isStalking && dist < 24.0) || isActivelyStalked);
      vis.auraRing.setEnabled(showAura);
      if (showAura) {
        const pulse = isActivelyStalked
          ? 1.05 + Math.sin(this.animClock * 9.0) * 0.16
          : 0.92 + Math.sin(this.animClock * 5.0) * 0.12;
        vis.auraRing.scaling.set(pulse, 1, pulse);
        const targetAuraMat = isActivelyStalked
          ? this.auraStalkedMat
          : person.state === "fleeing" || sim.evilTier === 3
            ? this.auraDangerMat
            : person.hp < person.maxHp
              ? this.auraInjuredMat
              : this.auraDefaultMat;
        if (vis.auraRing.material !== targetAuraMat) {
          vis.auraRing.material = targetAuraMat;
        }
      }
    }
  }

  private updateCamera(dtSec: number, killCamPose: KillCamFramePose | null): void {
    const sim = this.sim;

    if (sim.mode === "character-select") {
      // Centered establishing shot framing The Shape (left), Jason (center) & Ghost (right) clear above UI cards
      this.camera.position.set(0, 1.62, -26.85);
      this.camTargetScratch.set(0, 0.66, -20.5);
      this.camera.setTarget(this.camTargetScratch);
      return;
    }

    if (sim.mode === "menu") {
      // Cinematic establishing shot looking North down moonlit Main St past The Shape on the right third
      const sway = Math.sin(this.animClock * 0.25) * 0.24;
      this.camera.position.set(-2.6 + sway, 1.82, -25.4);
      this.camTargetScratch.set(0.15, 1.62, -12.0);
      this.camera.setTarget(this.camTargetScratch);
      return;
    }

    if (killCamPose && (sim.mode === "playing" || sim.mode === "paused")) {
      const camGoal = killCamPose.camera;
      const dx = camGoal.desiredX - camGoal.originX;
      const dz = camGoal.desiredZ - camGoal.originZ;
      const desiredDist = Math.hypot(dx, dz);
      let camX = camGoal.desiredX;
      let camZ = camGoal.desiredZ;
      if (desiredDist > 0.05) {
        const safeDist = clampCameraDistance(
          camGoal.originX,
          camGoal.originZ,
          dx / desiredDist,
          dz / desiredDist,
          desiredDist,
          sim.colliders,
          1.35,
        );
        camX = camGoal.originX + (dx / desiredDist) * safeDist;
        camZ = camGoal.originZ + (dz / desiredDist) * safeDist;
      }
      this.camera.position.set(camX, camGoal.desiredY, camZ);
      this.camTargetScratch.set(camGoal.lookX, camGoal.lookY, camGoal.lookZ);
      this.camera.setTarget(this.camTargetScratch);
      return;
    }

    const fwdX = Math.sin(sim.playerYaw);
    const fwdZ = Math.cos(sim.playerYaw);
    const rightX = Math.cos(sim.playerYaw);
    const rightZ = -Math.sin(sim.playerYaw);

    if (sim.cameraMode === "first-person") {
      const bob =
        Math.abs(Math.sin(sim.playerWalkPhase)) * 0.04 * Math.min(1, sim.playerSpeed / 3.5);
      const eyeY = PLAYER_EYE_HEIGHT - (sim.isStalking ? 0.16 : 0) + bob;
      this.camera.position.set(sim.playerX, eyeY, sim.playerZ);
      const cosP = Math.cos(sim.playerPitch);
      const sinP = Math.sin(sim.playerPitch);
      this.camTargetScratch.set(
        sim.playerX + fwdX * cosP * 8,
        eyeY + sinP * 8,
        sim.playerZ + fwdZ * cosP * 8,
      );
      this.camera.setTarget(this.camTargetScratch);
      return;
    }

    // Third-Person Over-the-Shoulder Stalker Camera (clamp lateral shoulder & pull-back ray against walls)
    const desiredDist = sim.isStalking
      ? CAMERA_THIRD_PERSON_STALK_DISTANCE
      : CAMERA_THIRD_PERSON_DISTANCE;
    const lerpRate = dtSec > 0 ? Math.min(1, dtSec * 8.0) : 1;
    this.currentCameraDist += (desiredDist - this.currentCameraDist) * lerpRate;

    const shoulder = clampCameraSegment(
      sim.playerX,
      sim.playerZ,
      sim.playerX + rightX * CAMERA_THIRD_PERSON_SHOULDER_X,
      sim.playerZ + rightZ * CAMERA_THIRD_PERSON_SHOULDER_X,
      sim.colliders,
      0.38,
      this.shoulderScratch,
    );
    const safeDist = clampCameraDistance(
      shoulder.x,
      shoulder.z,
      -fwdX,
      -fwdZ,
      this.currentCameraDist,
      sim.colliders,
    );

    const camHeight =
      CAMERA_THIRD_PERSON_HEIGHT -
      (sim.isStalking ? 0.18 : 0) -
      Math.sin(sim.playerPitch) * safeDist * 0.65;
    const clampedCamY = Math.max(1.05, Math.min(4.6, camHeight));

    this.camera.position.set(
      shoulder.x - fwdX * safeDist,
      clampedCamY,
      shoulder.z - fwdZ * safeDist,
    );
    const lookY = 1.48 + Math.sin(sim.playerPitch) * 3.8;
    this.camTargetScratch.set(shoulder.x + fwdX * 6.5, lookY, shoulder.z + fwdZ * 6.5);
    this.camera.setTarget(this.camTargetScratch);
  }

  private updateNearestStreetLights(): void {
    const isShowcase = this.sim.mode === "menu" || this.sim.mode === "character-select";
    const px = isShowcase ? 0 : this.sim.playerX;
    const pz = isShowcase ? -20.5 : this.sim.playerZ;
    let powerMask = 0;
    for (let i = 0; i < this.sim.fuseBoxes.length; i += 1) {
      if (!this.sim.fuseBoxes[i]?.sabotaged) {
        powerMask |= 1 << i;
      }
    }
    const movedDistSq =
      (px - this.lastLightPx) * (px - this.lastLightPx) +
      (pz - this.lastLightPz) * (pz - this.lastLightPz);
    if (powerMask === this.lastLightPowerMask && movedDistSq < 0.0064) {
      return;
    }
    this.lastLightPx = px;
    this.lastLightPz = pz;
    this.lastLightPowerMask = powerMask;

    // Zero-alloc top-K selection over pre-allocated streetlamp + powered enterable house lights
    const picks = this.nearestLightPicks;
    picks.fill(null);
    for (const src of this.lightSourcePool) {
      if (src.houseId !== null && !this.sim.isHousePowered(src.houseId)) {
        continue;
      }
      const dx = src.x - px;
      const dz = src.z - pz;
      const distSq = dx * dx + dz * dz;
      src.distSq = distSq;

      let insertIdx = -1;
      for (let k = 0; k < picks.length; k += 1) {
        const cur = picks[k];
        if (!cur || distSq < cur.distSq) {
          insertIdx = k;
          break;
        }
      }
      if (insertIdx >= 0) {
        for (let k = picks.length - 1; k > insertIdx; k -= 1) {
          picks[k] = picks[k - 1] ?? null;
        }
        picks[insertIdx] = src;
      }
    }

    for (let i = 0; i < this.lampPoolLights.length; i += 1) {
      const light = this.lampPoolLights[i];
      const pick = picks[i];
      if (!light) continue;
      if (pick) {
        light.position.set(pick.x, pick.y, pick.z);
        light.setEnabled(true);
      } else {
        light.setEnabled(false);
      }
    }
  }

  private updateParticles(dtSec: number): void {
    if (dtSec <= 0 || this.sim.isSimulationFrozen()) {
      return;
    }
    for (const slot of this.particles) {
      if (!slot.active) continue;
      slot.age += dtSec;
      if (slot.age >= slot.lifetime) {
        slot.active = false;
        slot.mesh.setEnabled(false);
        continue;
      }
      slot.vy -= 6.8 * dtSec;
      slot.mesh.position.x += slot.vx * dtSec;
      slot.mesh.position.y = Math.max(0.03, slot.mesh.position.y + slot.vy * dtSec);
      slot.mesh.position.z += slot.vz * dtSec;
      const lifeRatio = Math.max(0.12, 1 - slot.age / slot.lifetime);
      const s = slot.baseScale * lifeRatio;
      // Flatten slightly on pavement impact, elongate slightly while airborne
      if (slot.mesh.position.y <= 0.035) {
        slot.mesh.scaling.set(s * 1.45, s * 0.28, s * 1.45);
      } else {
        slot.mesh.scaling.set(s * 0.72, s * 1.4, s * 0.72);
      }
    }
  }

  dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    if (this.playerRigs) {
      for (const spec of PLAYABLE_CHARACTERS) {
        const rig = this.playerRigs[spec.id];
        rig.modelInstance?.dispose();
        rig.fallbackMesh?.dispose();
        rig.root.dispose();
      }
      this.playerRigs = null;
    }
    this.selectGlowOuter.dispose();
    this.selectGlowInner.dispose();
    this.selectGlowRoot.dispose();
    this.fpKnifeInstance?.dispose();
    this.fpMacheteInstance?.dispose();
    this.fpHuntingKnifeInstance?.dispose();
    this.fpKnifeFallback?.dispose();
    this.fpKnifeFallback = null;
    this.fpKnifeRoot.dispose();

    for (const [, vis] of this.townVisuals) {
      vis.rig.modelInstance?.dispose();
      vis.rig.fallbackMesh?.dispose();
      vis.markerStem.dispose();
      vis.markerDot.dispose();
      vis.markerRoot.dispose();
      vis.auraRing.dispose();
      vis.flashlightCone.dispose();
      vis.rig.root.dispose();
    }
    this.townVisuals.clear();
    this.flashlightConeProto.dispose();
    this.fuseBoxVisuals.length = 0;
    for (const root of this.fuseBoxRoots) {
      root.dispose();
    }
    this.fuseBoxRoots.length = 0;
    this.houseLampMeshes.clear();
    this.moonHaloMats.length = 0;

    for (const inst of this.staticInstances) {
      inst.dispose();
    }
    this.staticInstances.length = 0;

    for (const mesh of this.staticMeshes) {
      mesh.dispose();
    }
    this.staticMeshes.length = 0;

    for (const slot of this.particles) {
      slot.mesh.dispose();
    }
    this.particles.length = 0;
    this.bloodParticleProto.dispose();

    this.redStainMesh.dispose();
    this.slashArcMesh.dispose();
    this.fpSlashTrailMesh.dispose();

    for (const light of this.lampPoolLights) {
      light.dispose();
    }
    this.lampPoolLights.length = 0;
    this.hemiLight.dispose();
    this.moonDirLight.dispose();
    this.camera.dispose();

    for (const mat of this.dynamicMaterials) {
      mat.dispose();
    }
    this.dynamicMaterials.length = 0;

    for (const mat of this.fallbackMaterials) {
      mat.dispose();
    }
    this.fallbackMaterials.length = 0;

    this.catalog.dispose();
  }
}
