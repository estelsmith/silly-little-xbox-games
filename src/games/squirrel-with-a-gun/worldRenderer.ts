import { FreeCamera } from "@babylonjs/core/Cameras/freeCamera";
import { DirectionalLight } from "@babylonjs/core/Lights/directionalLight";
import { HemisphericLight } from "@babylonjs/core/Lights/hemisphericLight";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { Matrix, Quaternion, Vector3 } from "@babylonjs/core/Maths/math.vector";
import { CreateBox } from "@babylonjs/core/Meshes/Builders/boxBuilder";
import { CreateCylinder } from "@babylonjs/core/Meshes/Builders/cylinderBuilder";
import { CreateDisc } from "@babylonjs/core/Meshes/Builders/discBuilder";
import { CreateGround } from "@babylonjs/core/Meshes/Builders/groundBuilder";
import { CreateSphere } from "@babylonjs/core/Meshes/Builders/sphereBuilder";
import { CreateTorus } from "@babylonjs/core/Meshes/Builders/torusBuilder";
import type { InstancedMesh } from "@babylonjs/core/Meshes/instancedMesh";
import type { Mesh } from "@babylonjs/core/Meshes/mesh";
import "@babylonjs/core/Meshes/thinInstanceMesh";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import type { Node as BabylonNode } from "@babylonjs/core/node";
import { Scene } from "@babylonjs/core/scene";
import type { ModelContainerLoader, ModelInstance } from "../../shared/modelAssets.ts";
import {
  ARENA_HALF_SIZE,
  OAK_TREE_SPAWNS,
  RELOAD_DURATION_SEC,
  WEAPON_ORDER,
  WEAPON_SPECS,
  WORLD_SOLIDS,
  type WeaponId,
} from "./config.ts";
import { SquirrelModelCatalog, type SquirrelModelId } from "./modelCatalog.ts";
import {
  clampCameraAgainstSolids,
  computeThirdPersonCamera,
  raycastWorldSolids,
  type AgentEntity,
  type PropaneTankEntity,
  type SimEvent,
  type SquirrelSimulation,
  type TrashBinEntity,
  type UmbrellaEntity,
  type WeaponPickupEntity,
} from "./simulation.ts";

export { clampCameraAgainstSolids };

const MAX_LIGHTS = 2;
const MAX_BROWN_ACORN_VISUALS = 96;
const TRACER_POOL_SIZE = 18;
const PROJECTILE_POOL_SIZE = 16;
const EXPLOSION_POOL_SIZE = 6;
const PARTICLE_POOL_SIZE = 72;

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

interface SquirrelRigRefs {
  readonly root: TransformNode;
  readonly tiltPivot: TransformNode;
  readonly modelWrap: TransformNode;
  readonly gunMount: TransformNode;
  readonly muzzleFlashRoot: TransformNode;
  readonly fallbackRoot: TransformNode;
  readonly fallbackGun: Mesh;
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
  readonly fallbackRoot: TransformNode;
  readonly fallbackGun: Mesh;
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
  readonly fallbackMesh: Mesh;
  readonly haloRing: Mesh;
  modelInstance: ModelInstance | null;
}

interface BrownAcornSlot {
  readonly root: TransformNode;
  readonly fallbackMesh: Mesh;
  modelInstance: ModelInstance | null;
  active: boolean;
}

interface WeaponPickupVisual {
  readonly id: string;
  readonly weaponId: WeaponId;
  readonly root: TransformNode;
  readonly spinner: TransformNode;
  readonly fallbackMesh: Mesh;
  modelInstance: ModelInstance | null;
}

interface TrashBinVisual {
  readonly id: number;
  readonly root: TransformNode;
  readonly fallbackMesh: Mesh;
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

interface TracerSlot {
  readonly mesh: Mesh;
  active: boolean;
  age: number;
  lifetime: number;
}

interface ProjectileSlot {
  readonly mesh: Mesh;
  readonly mat: StandardMaterial;
  active: boolean;
}

interface ExplosionSlot {
  readonly sphere: Mesh;
  readonly ring: Mesh;
  readonly sphereMat: StandardMaterial;
  readonly ringMat: StandardMaterial;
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

function hexToColor3(hex: string): Color3 {
  return Color3.FromHexString(hex);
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
}

export class SquirrelWorldRenderer {
  private readonly scene: Scene;
  private readonly sim: SquirrelSimulation;
  private readonly catalog: SquirrelModelCatalog;
  private readonly camera: FreeCamera;

  private readonly hemiLight: HemisphericLight;
  private readonly sunLight: DirectionalLight;

  private readonly materials: StandardMaterial[] = [];
  private readonly staticMeshes: Mesh[] = [];
  private readonly staticInstances: ModelInstance[] = [];
  private readonly ownedNodes: TransformNode[] = [];

  private readonly squirrel: SquirrelRigRefs;
  private readonly agentVisuals: AgentVisual[] = [];
  private readonly goldenAcornVisuals: GoldenAcornVisual[] = [];
  private readonly brownAcornSlots: BrownAcornSlot[] = [];
  private readonly weaponPickupVisuals: WeaponPickupVisual[] = [];
  private readonly trashBinVisuals: TrashBinVisual[] = [];
  private readonly propaneVisuals: PropaneVisual[] = [];
  private readonly umbrellaVisuals: UmbrellaVisual[] = [];
  private readonly treeRoots: TransformNode[] = [];
  private readonly treeFallbacks: Mesh[] = [];

  private vaultDomeMesh: Mesh | null = null;
  private vaultDomeMat: StandardMaterial | null = null;

  private readonly markerAlertMat: StandardMaterial;
  private readonly markerStaggerMat: StandardMaterial;
  private readonly markerBossMat: StandardMaterial;
  private readonly aimLaserMat: StandardMaterial;
  private readonly tracerMat: StandardMaterial;
  private readonly muzzleMat: StandardMaterial;
  private readonly particleMat: StandardMaterial;
  private readonly particleProto: Mesh;

  private readonly tracers: TracerSlot[] = [];
  private readonly projectileSlots: ProjectileSlot[] = [];
  private readonly explosions: ExplosionSlot[] = [];
  private readonly particles: ParticleSlot[] = [];
  private tracerCursor = 0;
  private explosionCursor = 0;
  private particleCursor = 0;

  private readonly camTargetScratch = new Vector3();
  private readonly camLookScratch = new Vector3();
  private readonly tracerStartScratch = new Vector3();
  private readonly tracerEndScratch = new Vector3();

  private animClock = 0;
  private screenShake = 0;
  private lastWorldRevision = -1;
  private disposed = false;

  constructor(scene: Scene, sim: SquirrelSimulation, options: SquirrelWorldRendererOptions = {}) {
    this.scene = scene;
    this.sim = sim;
    this.lastWorldRevision = sim.worldRevision;

    // Crisp sunny sky-blue distant linear fog (keeps cul-de-sac bright & vibrant)
    scene.fogMode = Scene.FOGMODE_LINEAR;
    scene.fogColor = hexToColor3("#88ccf9");
    scene.fogStart = 72;
    scene.fogEnd = 160;
    scene.ambientColor = new Color3(0.12, 0.14, 0.16);

    // Camera (all input flows through SharedInput; disable Babylon's default camera inputs)
    this.camera = new FreeCamera("squirrel-cam", new Vector3(0, 2.2, -31), scene);
    this.camera.inputs.clear();
    this.camera.minZ = 0.12;
    this.camera.maxZ = 220;
    this.camera.fov = 0.94;
    scene.activeCamera = this.camera;

    // Exactly 2 scene lights: warm sunlit sky hemisphere + golden noon directional sun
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

    // Shared emissive VFX & marker materials
    this.markerAlertMat = this.createMat("sq-marker-alert", new Color3(0, 0, 0), {
      emissive: new Color3(1.0, 0.24, 0.18),
      disableLighting: true,
    });
    this.markerStaggerMat = this.createMat("sq-marker-stagger", new Color3(0, 0, 0), {
      emissive: new Color3(1.0, 0.85, 0.15),
      disableLighting: true,
    });
    this.markerBossMat = this.createMat("sq-marker-boss", new Color3(0, 0, 0), {
      emissive: new Color3(1.0, 0.72, 0.12),
      disableLighting: true,
    });
    this.aimLaserMat = this.createMat("sq-aim-laser", new Color3(0, 0, 0), {
      emissive: new Color3(1.0, 0.18, 0.16),
      alpha: 0.78,
      disableLighting: true,
    });
    this.tracerMat = this.createMat("sq-tracer-mat", new Color3(0, 0, 0), {
      emissive: new Color3(1.0, 0.9, 0.35),
      alpha: 0.92,
      disableLighting: true,
    });
    this.muzzleMat = this.createMat("sq-muzzle-mat", new Color3(0, 0, 0), {
      emissive: new Color3(1.0, 0.76, 0.18),
      alpha: 0.95,
      disableLighting: true,
    });
    this.particleMat = this.createMat("sq-particle-mat", new Color3(0, 0, 0), {
      emissive: new Color3(1.0, 0.92, 0.65),
      alpha: 0.88,
      disableLighting: true,
    });

    // Build sunlit cul-de-sac ground, roads, sky clouds, treeline, and 100% collision-matched architecture
    this.buildSkyAndGround();
    this.buildWorldSolids();
    this.buildTreePlaceholders();

    // Build dynamic actors, collectibles, props & VFX pools
    this.squirrel = this.createSquirrelRig();
    for (const agent of sim.agents) {
      this.agentVisuals.push(this.createAgentVisual(agent));
    }
    this.buildCollectiblesAndProps();
    this.particleProto = this.buildVfxPools();

    // Load all 10 compiled Blender .glb models asynchronously (sync ready in headless NullEngine)
    this.catalog = new SquirrelModelCatalog(scene, {
      ...(options.modelLoader ? { loader: options.modelLoader } : {}),
      onAllLoaded: () => {
        if (!this.disposed) {
          this.populateCompiledModels();
        }
      },
    });

    if (this.catalog.isReady() && this.catalog.getLoadedCount() > 0) {
      this.populateCompiledModels();
    }

    this.update(0);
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

  private createMat(
    name: string,
    diffuse: Color3,
    opts: {
      readonly emissive?: Color3;
      readonly specular?: Color3;
      readonly alpha?: number;
      readonly disableLighting?: boolean;
      readonly backFaceCulling?: boolean;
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
    this.materials.push(mat);
    return mat;
  }

  private registerStaticMesh(mesh: Mesh, material: StandardMaterial, freeze = true): Mesh {
    mesh.material = material;
    mesh.isPickable = false;
    if (freeze) {
      mesh.freezeWorldMatrix();
    }
    this.staticMeshes.push(mesh);
    return mesh;
  }

  private buildSkyAndGround(): void {
    const scene = this.scene;

    // Outer distant suburban grass skirt so horizon stays green
    const skirtMat = this.createMat("sq-skirt-mat", hexToColor3("#428a32"), {
      specular: Color3.Black(),
    });
    const skirt = CreateGround(
      "sq-outer-lawn",
      { width: 240, height: 240, subdivisions: 2 },
      scene,
    );
    skirt.position.y = -0.04;
    this.registerStaticMesh(skirt, skirtMat);

    // Vibrant manicured inner suburban lawn (84 m x 84 m)
    const lawnMat = this.createMat("sq-lawn-mat", hexToColor3("#4ea33b"), {
      specular: Color3.Black(),
    });
    const lawn = CreateGround(
      "sq-main-lawn",
      { width: ARENA_HALF_SIZE * 2, height: ARENA_HALF_SIZE * 2, subdivisions: 2 },
      scene,
    );
    lawn.position.y = 0;
    this.registerStaticMesh(lawn, lawnMat);

    // Crisp sunlit suburban asphalt cul-de-sac road + South Avenue + sidewalks + curbs
    const roadMat = this.createMat("sq-road-mat", hexToColor3("#7a8391"), {
      specular: Color3.Black(),
    });
    const curbMat = this.createMat("sq-curb-mat", hexToColor3("#c9d1dc"), {
      specular: Color3.Black(),
    });
    const drivewayMat = this.createMat("sq-driveway-mat", hexToColor3("#b5beca"), {
      specular: Color3.Black(),
    });

    // South Avenue roadway leading north into the cul-de-sac
    const southAve = CreateBox("sq-south-ave", { width: 11.4, height: 0.04, depth: 32.0 }, scene);
    southAve.position.set(0, 0.012, -26.0);
    this.registerStaticMesh(southAve, roadMat);

    // South Avenue raised sidewalks & curbs on both sides
    for (const sx of [-1, 1]) {
      const walk = CreateBox(
        `sq-ave-walk-${String(sx)}`,
        { width: 2.0, height: 0.08, depth: 30.5 },
        scene,
      );
      walk.position.set(sx * 6.7, 0.036, -26.5);
      this.registerStaticMesh(walk, curbMat);
    }

    // Cul-de-sac circular sidewalk/curb outer ring
    const culSidewalk = CreateDisc("sq-cul-sidewalk", { radius: 13.4, tessellation: 40 }, scene);
    culSidewalk.rotation.x = Math.PI / 2;
    culSidewalk.position.set(0, 0.015, 0);
    this.registerStaticMesh(culSidewalk, curbMat);

    // Cul-de-sac circular roadway surface
    const culRoad = CreateDisc("sq-cul-road", { radius: 12.1, tessellation: 40 }, scene);
    culRoad.rotation.x = Math.PI / 2;
    culRoad.position.set(0, 0.025, 0);
    this.registerStaticMesh(culRoad, roadMat);

    // Central roundabout manicured island lawn framing the Gazebo
    const islandCurb = CreateDisc("sq-island-curb", { radius: 6.5, tessellation: 32 }, scene);
    islandCurb.rotation.x = Math.PI / 2;
    islandCurb.position.set(0, 0.034, 0);
    this.registerStaticMesh(islandCurb, curbMat);

    const islandLawn = CreateDisc("sq-island-lawn", { radius: 6.1, tessellation: 32 }, scene);
    islandLawn.rotation.x = Math.PI / 2;
    islandLawn.position.set(0, 0.042, 0);
    this.registerStaticMesh(islandLawn, lawnMat);

    // Gazebo stone plaza apron
    const gazeboPlaza = CreateBox(
      "sq-gazebo-plaza",
      { width: 11.2, height: 0.04, depth: 11.2 },
      scene,
    );
    gazeboPlaza.position.set(0, 0.045, 0);
    this.registerStaticMesh(gazeboPlaza, drivewayMat);

    // 4 paved driveways connecting cul-de-sac to each of the 4 suburban houses
    const driveways: readonly { x: number; z: number; w: number; d: number }[] = [
      { x: -13.5, z: -10.0, w: 6.8, d: 4.8 }, // Yellow Ranch walk/drive
      { x: 13.0, z: -8.0, w: 6.6, d: 4.8 }, // Lime Ranch walk/drive
      { x: -15.5, z: 14.5, w: 5.4, d: 7.4 }, // Coral Cottage drive
      { x: 20.5, z: 13.5, w: 7.6, d: 6.4 }, // Blue Colonial drive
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
      this.registerStaticMesh(slab, drivewayMat);
    }

    // Dashed cream-white cul-de-sac avenue lane stripe (1 ThinInstance call)
    const stripeMat = this.createMat("sq-lane-stripe-mat", hexToColor3("#ffffff"), {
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
    this.buildThinBoxBatch("sq-lane-dashes", dashMats, stripeMat);

    // Perimeter low white picket fence border framing the 84x84 cul-de-sac
    const borderFenceMat = this.createMat("sq-perim-fence-mat", hexToColor3("#f3f5f8"));
    const edge = ARENA_HALF_SIZE + 0.25;
    const perimMats: Matrix[] = [
      Matrix.Compose(
        new Vector3(ARENA_HALF_SIZE * 2, 0.95, 0.32),
        Quaternion.Identity(),
        new Vector3(0, 0.475, edge),
      ),
      Matrix.Compose(
        new Vector3(ARENA_HALF_SIZE * 2, 0.95, 0.32),
        Quaternion.Identity(),
        new Vector3(0, 0.475, -edge),
      ),
      Matrix.Compose(
        new Vector3(0.32, 0.95, ARENA_HALF_SIZE * 2),
        Quaternion.Identity(),
        new Vector3(edge, 0.475, 0),
      ),
      Matrix.Compose(
        new Vector3(0.32, 0.95, ARENA_HALF_SIZE * 2),
        Quaternion.Identity(),
        new Vector3(-edge, 0.475, 0),
      ),
    ];
    this.buildThinBoxBatch("sq-perim-fence", perimMats, borderFenceMat);

    // Distant lush green low-poly neighborhood treeline ring (1 ThinInstance call)
    const distantTreeMat = this.createMat("sq-distant-trees-mat", hexToColor3("#3f8a36"));
    const treeMats: Matrix[] = [];
    let seed = 424242;
    const nextRand = (): number => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    const ringDist = ARENA_HALF_SIZE + 7.5;
    for (let pos = -ARENA_HALF_SIZE - 8; pos <= ARENA_HALF_SIZE + 8; pos += 5.4) {
      for (const [tx, tz] of [
        [pos, ringDist],
        [pos, -ringDist],
        [ringDist, pos],
        [-ringDist, pos],
      ] as const) {
        if (Math.abs(tx) < 9.5 && tz < -ARENA_HALF_SIZE) continue;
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
      this.registerStaticMesh(cone, distantTreeMat);
    }

    // Bright fluffy low-poly white sunlit clouds in the sky (1 ThinInstance call)
    const cloudMat = this.createMat("sq-clouds-mat", new Color3(0, 0, 0), {
      emissive: new Color3(0.98, 0.99, 1.0),
      disableLighting: true,
    });
    const cloudSpecs: readonly (readonly [number, number, number, number])[] = [
      [-32, 34, 46, 1.3],
      [26, 38, 52, 1.5],
      [-55, 30, -10, 1.2],
      [56, 32, -8, 1.35],
      [0, 40, 62, 1.6],
      [-28, 36, -54, 1.2],
      [34, 34, -50, 1.25],
    ];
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
    this.buildThinBoxBatch("sq-sky-clouds", cloudMats, cloudMat);

    // Warm golden sun disc high in the sunny sky
    const sunMat = this.createMat("sq-sun-disc-mat", new Color3(0, 0, 0), {
      emissive: new Color3(1.0, 0.95, 0.72),
      disableLighting: true,
    });
    const sunOrb = CreateSphere("sq-sun-orb", { diameter: 9.5, segments: 10 }, scene);
    sunOrb.position.set(52, 68, -42);
    this.registerStaticMesh(sunOrb, sunMat);
  }

  private buildThinBoxBatch(
    name: string,
    matrices: readonly Matrix[],
    material: StandardMaterial,
  ): void {
    if (matrices.length === 0) return;
    const mesh = CreateBox(name, { size: 1 }, this.scene);
    const buf = new Float32Array(matrices.length * 16);
    for (let i = 0; i < matrices.length; i += 1) {
      matrices[i]?.copyToArray(buf, i * 16);
    }
    mesh.thinInstanceSetBuffer("matrix", buf, 16, true);
    mesh.thinInstanceRefreshBoundingInfo(false);
    this.registerStaticMesh(mesh, material);
  }

  private buildWorldSolids(): void {
    const scene = this.scene;
    const matCache = new Map<string, StandardMaterial>();
    const getColorMat = (hex: string): StandardMaterial => {
      const existing = matCache.get(hex);
      if (existing) return existing;
      const mat = this.createMat(`sq-solid-${hex.replace("#", "")}`, hexToColor3(hex));
      matCache.set(hex, mat);
      return mat;
    };

    const trimWhiteMat = this.createMat("sq-arch-trim-white", hexToColor3("#f8fafc"));
    const glassMat = this.createMat("sq-arch-window-glass", hexToColor3("#87cefa"), {
      emissive: new Color3(0.14, 0.28, 0.42),
      specular: new Color3(0.65, 0.75, 0.85),
    });
    const doorWoodMat = this.createMat("sq-arch-door-wood", hexToColor3("#6b3f23"));
    const brassMat = this.createMat("sq-arch-brass", hexToColor3("#f0b429"), {
      emissive: new Color3(0.18, 0.12, 0.02),
    });

    const trimMats: Matrix[] = [];
    const glassMats: Matrix[] = [];
    const doorMats: Matrix[] = [];
    const brassMats: Matrix[] = [];
    const picketMats: Matrix[] = [];

    for (const solid of WORLD_SOLIDS) {
      const w = solid.maxX - solid.minX;
      const h = solid.maxY - solid.minY;
      const d = solid.maxZ - solid.minZ;
      const cx = (solid.minX + solid.maxX) * 0.5;
      const cy = (solid.minY + solid.maxY) * 0.5;
      const cz = (solid.minZ + solid.maxZ) * 0.5;

      if (solid.kind === "fence") {
        // Render picket fences as crisp horizontal rails + vertical picket slats matching the AABB!
        const alongZ = d >= w;
        const length = alongZ ? d : w;
        const slats = Math.max(4, Math.round(length / 0.36));

        // Top & bottom horizontal rails
        for (const railY of [solid.minY + 0.32, solid.minY + 0.82]) {
          picketMats.push(
            Matrix.Compose(
              new Vector3(alongZ ? 0.12 : w, 0.1, alongZ ? d : 0.12),
              Quaternion.Identity(),
              new Vector3(cx, railY, cz),
            ),
          );
        }
        // Individual vertical picket slats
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

      // Main collision-matched solid mesh
      const box = CreateBox(`solid-${solid.id}`, { width: w, height: h, depth: d }, scene);
      box.position.set(cx, cy, cz);
      this.registerStaticMesh(box, getColorMat(solid.colorHex));

      if (solid.kind === "house-wall") {
        // White corner vertical trim boards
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
        // White foundation skirt band
        trimMats.push(
          Matrix.Compose(
            new Vector3(w + 0.12, 0.26, d + 0.12),
            Quaternion.Identity(),
            new Vector3(cx, solid.minY + 0.13, cz),
          ),
        );

        // Windows on both X faces and both Z faces (2 stories for tall houses like Blue Colonial!)
        const floors = h >= 5.0 ? [1.75, 4.15] : [1.85];
        for (const wy of floors) {
          // Front/back Z faces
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
          // Left/right X faces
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

        // Front door facing the cul-de-sac center (0, 0)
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
        // Crisp white eave trim framing the roof edge
        trimMats.push(
          Matrix.Compose(
            new Vector3(w + 0.18, 0.12, d + 0.18),
            Quaternion.Identity(),
            new Vector3(cx, solid.minY + 0.06, cz),
          ),
        );
        if (solid.kind === "gazebo-roof") {
          // Golden decorative roof trim band around the Gazebo Vault
          brassMats.push(
            Matrix.Compose(
              new Vector3(w + 0.24, 0.14, d + 0.24),
              Quaternion.Identity(),
              new Vector3(cx, solid.maxY - 0.05, cz),
            ),
          );
        }
      } else if (solid.kind === "chimney") {
        // Crisp light stone chimney coping rim
        trimMats.push(
          Matrix.Compose(
            new Vector3(w + 0.24, 0.18, d + 0.24),
            Quaternion.Identity(),
            new Vector3(cx, solid.maxY - 0.09, cz),
          ),
        );
      } else if (solid.kind === "awning") {
        // Slender white porch support columns under outer awning corners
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
      }
    }

    this.buildThinBoxBatch("sq-picket-fences", picketMats, trimWhiteMat);
    this.buildThinBoxBatch("sq-arch-trim", trimMats, trimWhiteMat);
    this.buildThinBoxBatch("sq-arch-glass", glassMats, glassMat);
    this.buildThinBoxBatch("sq-arch-doors", doorMats, doorWoodMat);
    this.buildThinBoxBatch("sq-arch-brass", brassMats, brassMat);
  }

  private buildTreePlaceholders(): void {
    const trunkMat = this.createMat("sq-tree-fallback-trunk", hexToColor3("#6e472b"));
    const canopyMat = this.createMat("sq-tree-fallback-canopy", hexToColor3("#4ea83a"));
    for (let i = 0; i < OAK_TREE_SPAWNS.length; i += 1) {
      const t = OAK_TREE_SPAWNS[i];
      if (!t) continue;
      const root = new TransformNode(`sq-oak-root-${String(i)}`, this.scene);
      root.position.set(t.x, 0, t.z);
      root.rotation.y = t.yaw;
      root.scaling.setAll(t.scale);
      this.ownedNodes.push(root);
      this.treeRoots.push(root);

      const fallback = CreateCylinder(
        `sq-oak-fb-${String(i)}`,
        { height: 2.6, diameterTop: 0.45, diameterBottom: 0.65, tessellation: 7 },
        this.scene,
      );
      fallback.parent = root;
      fallback.position.y = 1.3;
      fallback.material = trunkMat;
      fallback.isPickable = false;

      const crown = CreateSphere(
        `sq-oak-fb-crown-${String(i)}`,
        { diameter: 3.4, segments: 6 },
        this.scene,
      );
      crown.parent = fallback;
      crown.position.y = 2.1;
      crown.material = canopyMat;
      crown.isPickable = false;

      this.treeFallbacks.push(fallback);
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

    // Fallback low-poly squirrel meshes (used in headless NullEngine or before .glb loads)
    const fallbackRoot = new TransformNode("sq-player-fb-root", scene);
    fallbackRoot.parent = modelWrap;
    const furMat = this.createMat("sq-fb-fur", hexToColor3("#9e5c30"));
    const bellyMat = this.createMat("sq-fb-belly", hexToColor3("#f2e4cc"));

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

    // Fallback gun box (hidden once compiled weapon .glb attaches)
    const gunFallbackMat = this.createMat("sq-fb-gun", hexToColor3("#2e394b"));
    const fallbackGun = CreateBox(
      "sq-fb-gun-mesh",
      { width: 0.08, height: 0.14, depth: 0.5 },
      scene,
    );
    fallbackGun.parent = gunMount;
    fallbackGun.position.set(0, 0.1, 0.15);
    fallbackGun.material = gunFallbackMat;
    fallbackGun.isPickable = false;

    // Bright multi-blade golden-orange muzzle flash star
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

    this.ownedNodes.push(root);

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

  private createAgentVisual(agent: AgentEntity): AgentVisual {
    const scene = this.scene;
    const root = new TransformNode(`sq-agent-root-${String(agent.id)}`, scene);
    root.position.set(agent.x, agent.y, agent.z);
    root.rotation.y = agent.yaw;

    const bodyPivot = new TransformNode(`sq-agent-body-${String(agent.id)}`, scene);
    bodyPivot.parent = root;

    const modelWrap = new TransformNode(`sq-agent-wrap-${String(agent.id)}`, scene);
    modelWrap.parent = bodyPivot;

    // Babylon-space right-arm weapon mount (prevents nesting glTF negative-determinant roots)
    const weaponShoulder = new TransformNode(`sq-agent-shoulder-${String(agent.id)}`, scene);
    weaponShoulder.parent = bodyPivot;
    weaponShoulder.position.set(0.245, 1.42, 0);

    const weaponHandOffset = new TransformNode(`sq-agent-hand-${String(agent.id)}`, scene);
    weaponHandOffset.parent = weaponShoulder;
    weaponHandOffset.position.set(0, -0.545, 0.055);
    weaponHandOffset.rotation.x = Math.PI * 0.5;

    // Fallback charcoal Men-in-Black Agent primitive
    const fallbackRoot = new TransformNode(`sq-agent-fb-${String(agent.id)}`, scene);
    fallbackRoot.parent = modelWrap;
    const suitMat = this.createMat(
      `sq-agent-fb-suit-${String(agent.id)}`,
      agent.isBoss ? hexToColor3("#161b26") : hexToColor3("#222a3a"),
    );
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
    fbHead.material = this.createMat(
      `sq-agent-fb-skin-${String(agent.id)}`,
      hexToColor3("#e6b79a"),
    );
    fbHead.isPickable = false;

    const fallbackGun = CreateBox(
      `sq-agent-fb-gun-${String(agent.id)}`,
      { width: 0.06, height: 0.1, depth: 0.34 },
      scene,
    );
    fallbackGun.parent = weaponHandOffset;
    fallbackGun.position.set(0, 0.08, 0.14);
    fallbackGun.material = suitMat;
    fallbackGun.isPickable = false;

    // Overhead status marker (! for alert, golden star/bar for stagger, golden crown for Boss)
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

    // Red aim-telegraph laser sight beam (visible during aim_telegraph!)
    const aimLaser = CreateCylinder(
      `sq-agent-laser-${String(agent.id)}`,
      { height: 1, diameter: 0.045, tessellation: 6 },
      scene,
    );
    aimLaser.material = this.aimLaserMat;
    aimLaser.isPickable = false;
    aimLaser.setEnabled(false);
    this.staticMeshes.push(aimLaser);

    // Boss Agent Vance golden ring around feet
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

    this.ownedNodes.push(root);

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

  private buildCollectiblesAndProps(): void {
    const scene = this.scene;

    // 1. 6 Golden Acorns + aura rings + Gazebo Vault laser forcefield dome
    const goldFallbackMat = this.createMat("sq-gold-fb-mat", hexToColor3("#fbbf24"), {
      emissive: new Color3(0.42, 0.3, 0.04),
    });
    const goldHaloMat = this.createMat("sq-gold-halo-mat", new Color3(0, 0, 0), {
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

      const fallbackMesh = CreateSphere(
        `sq-golden-fb-${String(g.id)}`,
        { diameter: 0.56, segments: 8 },
        scene,
      );
      fallbackMesh.parent = spinner;
      fallbackMesh.position.y = 0.32;
      fallbackMesh.material = goldFallbackMat;
      fallbackMesh.isPickable = false;

      const haloRing = CreateTorus(
        `sq-golden-halo-${String(g.id)}`,
        { diameter: 1.05, thickness: 0.06, tessellation: 24 },
        scene,
      );
      haloRing.parent = root;
      haloRing.position.y = 0.25;
      haloRing.material = goldHaloMat;
      haloRing.isPickable = false;

      this.ownedNodes.push(root);
      this.goldenAcornVisuals.push({
        id: g.id,
        root,
        spinner,
        fallbackMesh,
        haloRing,
        modelInstance: null,
      });

      if (g.vaultProtected) {
        this.vaultDomeMat = this.createMat("sq-vault-dome-mat", new Color3(0, 0, 0), {
          emissive: new Color3(0.95, 0.26, 0.18),
          alpha: 0.3,
          disableLighting: true,
          backFaceCulling: false,
        });
        const dome = CreateSphere("sq-vault-dome", { diameter: 2.3, segments: 12 }, scene);
        dome.position.set(g.x, g.y + 0.3, g.z);
        dome.material = this.vaultDomeMat;
        dome.isPickable = false;
        this.vaultDomeMesh = dome;
        this.staticMeshes.push(dome);
      }
    }

    // 2. Pooled floating & dynamic Brown Acorns (up to MAX_BROWN_ACORN_VISUALS)
    const brownFbMat = this.createMat("sq-brown-acorn-fb", hexToColor3("#b86b2b"), {
      emissive: new Color3(0.14, 0.07, 0.02),
    });
    for (let i = 0; i < MAX_BROWN_ACORN_VISUALS; i += 1) {
      const root = new TransformNode(`sq-acorn-slot-${String(i)}`, scene);
      root.scaling.setAll(0.62);
      const fallbackMesh = CreateSphere(
        `sq-acorn-fb-${String(i)}`,
        { diameter: 0.34, segments: 6 },
        scene,
      );
      fallbackMesh.parent = root;
      fallbackMesh.position.y = 0.18;
      fallbackMesh.material = brownFbMat;
      fallbackMesh.isPickable = false;
      root.setEnabled(false);
      this.ownedNodes.push(root);
      this.brownAcornSlots.push({
        root,
        fallbackMesh,
        modelInstance: null,
        active: false,
      });
    }

    // 3. 3 Weapon Pickup Pedestals
    const pickupRingMat = this.createMat("sq-pickup-ring-mat", new Color3(0, 0, 0), {
      emissive: new Color3(0.22, 0.85, 1.0),
      alpha: 0.72,
      disableLighting: true,
    });
    const pickupFbMat = this.createMat("sq-pickup-fb-mat", hexToColor3("#334155"));
    for (const w of this.sim.weaponPickups) {
      this.weaponPickupVisuals.push(this.createWeaponPickupVisual(w, pickupRingMat, pickupFbMat));
    }

    // 4. 6 Dynamic Trash Bins
    const binFbMat = this.createMat("sq-bin-fb-mat", hexToColor3("#2d8a6e"));
    for (const bin of this.sim.trashBins) {
      this.trashBinVisuals.push(this.createTrashBinVisual(bin, binFbMat));
    }

    // 5. 6 Explosive Red Propane Tanks
    const propaneRedMat = this.createMat("sq-propane-red", hexToColor3("#dc2626"), {
      specular: new Color3(0.35, 0.25, 0.25),
    });
    const propaneSilverMat = this.createMat("sq-propane-silver", hexToColor3("#d1d5db"));
    const propaneBandMat = this.createMat("sq-propane-band", hexToColor3("#facc15"));
    for (const tank of this.sim.propaneTanks) {
      this.propaneVisuals.push(
        this.createPropaneVisual(tank, propaneRedMat, propaneSilverMat, propaneBandMat),
      );
    }

    // 6. 4 Bouncy Backyard Patio Umbrellas
    const poleMat = this.createMat("sq-umb-pole", hexToColor3("#e2e8f0"));
    const canopyGreenMat = this.createMat("sq-umb-green", hexToColor3("#22a854"));
    const canopyTrimMat = this.createMat("sq-umb-trim", hexToColor3("#f8fafc"));
    for (const umb of this.sim.umbrellas) {
      this.umbrellaVisuals.push(
        this.createUmbrellaVisual(umb, poleMat, canopyGreenMat, canopyTrimMat),
      );
    }
  }

  private createWeaponPickupVisual(
    w: WeaponPickupEntity,
    ringMat: StandardMaterial,
    fbMat: StandardMaterial,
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

    const spinner = new TransformNode(`sq-wp-spin-${w.id}`, scene);
    spinner.parent = root;
    spinner.position.y = 0.65;

    const fallbackMesh = CreateBox(
      `sq-wp-fb-${w.id}`,
      { width: 0.18, height: 0.24, depth: 0.65 },
      scene,
    );
    fallbackMesh.parent = spinner;
    fallbackMesh.material = fbMat;
    fallbackMesh.isPickable = false;

    this.ownedNodes.push(root);
    return {
      id: w.id,
      weaponId: w.weaponId,
      root,
      spinner,
      fallbackMesh,
      modelInstance: null,
    };
  }

  private createTrashBinVisual(bin: TrashBinEntity, fbMat: StandardMaterial): TrashBinVisual {
    const root = new TransformNode(`sq-bin-${String(bin.id)}`, this.scene);
    root.position.set(bin.x, bin.y, bin.z);

    const fallbackMesh = CreateBox(
      `sq-bin-fb-${String(bin.id)}`,
      { width: 0.68, height: 1.02, depth: 0.78 },
      this.scene,
    );
    fallbackMesh.parent = root;
    fallbackMesh.position.y = 0.51;
    fallbackMesh.material = fbMat;
    fallbackMesh.isPickable = false;

    this.ownedNodes.push(root);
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

    this.ownedNodes.push(root);
    return { id: tank.id, root };
  }

  private createUmbrellaVisual(
    umb: UmbrellaEntity,
    poleMat: StandardMaterial,
    canopyMat: StandardMaterial,
    trimMat: StandardMaterial,
  ): UmbrellaVisual {
    const scene = this.scene;
    const root = new TransformNode(`sq-umb-${String(umb.id)}`, scene);
    root.position.set(umb.x, umb.y, umb.z);

    const base = CreateCylinder(
      `sq-umb-base-${String(umb.id)}`,
      { height: 0.14, diameter: 0.65, tessellation: 8 },
      scene,
    );
    base.parent = root;
    base.position.y = 0.07;
    base.material = poleMat;
    base.isPickable = false;

    const pole = CreateCylinder(
      `sq-umb-pole-${String(umb.id)}`,
      { height: umb.canopyY, diameter: 0.11, tessellation: 8 },
      scene,
    );
    pole.parent = root;
    pole.position.y = umb.canopyY * 0.5;
    pole.material = poleMat;
    pole.isPickable = false;

    const canopy = new TransformNode(`sq-umb-canopy-${String(umb.id)}`, scene);
    canopy.parent = root;
    canopy.position.y = umb.canopyY;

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

    this.ownedNodes.push(root);
    return { id: umb.id, root, canopy };
  }

  private buildVfxPools(): Mesh {
    const scene = this.scene;

    // 1. Bullet tracer pool
    for (let i = 0; i < TRACER_POOL_SIZE; i += 1) {
      const mesh = CreateBox(
        `sq-tracer-${String(i)}`,
        { width: 0.055, height: 0.055, depth: 1.0 },
        scene,
      );
      mesh.material = this.tracerMat;
      mesh.isPickable = false;
      mesh.setEnabled(false);
      this.staticMeshes.push(mesh);
      this.tracers.push({ mesh, active: false, age: 0, lifetime: 0.09 });
    }

    // 2. Active projectile visuals (rockets + agent bullets)
    for (let i = 0; i < PROJECTILE_POOL_SIZE; i += 1) {
      const mat = this.createMat(`sq-proj-mat-${String(i)}`, new Color3(0, 0, 0), {
        emissive: new Color3(1.0, 0.42, 0.14),
        disableLighting: true,
      });
      const mesh = CreateSphere(`sq-proj-${String(i)}`, { diameter: 0.28, segments: 6 }, scene);
      mesh.material = mat;
      mesh.isPickable = false;
      mesh.setEnabled(false);
      this.staticMeshes.push(mesh);
      this.projectileSlots.push({ mesh, mat, active: false });
    }

    // 3. Explosion spheres & shockwave rings
    for (let i = 0; i < EXPLOSION_POOL_SIZE; i += 1) {
      const sphereMat = this.createMat(`sq-exp-sphere-mat-${String(i)}`, new Color3(0, 0, 0), {
        emissive: new Color3(1.0, 0.56, 0.12),
        alpha: 0.85,
        disableLighting: true,
      });
      const ringMat = this.createMat(`sq-exp-ring-mat-${String(i)}`, new Color3(0, 0, 0), {
        emissive: new Color3(1.0, 0.92, 0.55),
        alpha: 0.9,
        disableLighting: true,
      });
      const sphere = CreateSphere(
        `sq-exp-sphere-${String(i)}`,
        { diameter: 1.0, segments: 8 },
        scene,
      );
      sphere.material = sphereMat;
      sphere.isPickable = false;
      sphere.setEnabled(false);

      const ring = CreateTorus(
        `sq-exp-ring-${String(i)}`,
        { diameter: 1.0, thickness: 0.14, tessellation: 20 },
        scene,
      );
      ring.material = ringMat;
      ring.isPickable = false;
      ring.setEnabled(false);

      this.staticMeshes.push(sphere, ring);
      this.explosions.push({
        sphere,
        ring,
        sphereMat,
        ringMat,
        active: false,
        age: 0,
        lifetime: 0.48,
        maxRadius: 4.2,
      });
    }

    // 4. Pooled spark/puff particles (1 shared prototype + 72 instances)
    const proto = CreateSphere("sq-vfx-particle-proto", { diameter: 0.14, segments: 5 }, scene);
    proto.material = this.particleMat;
    proto.isPickable = false;
    proto.setEnabled(false);
    this.staticMeshes.push(proto);

    for (let i = 0; i < PARTICLE_POOL_SIZE; i += 1) {
      const inst = proto.createInstance(`sq-vfx-p-${String(i)}`);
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

    return proto;
  }

  private populateCompiledModels(): void {
    // 1. Hero Squirrel articulated rig
    const sqInst = this.catalog.instantiate("squirrel", "hero-squirrel");
    if (sqInst) {
      this.squirrel.fallbackRoot.setEnabled(false);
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

    // 2. Hero oversized weapons mounted on squirrelGunMount (outside squirrel's glTF __root__)
    let anyWeaponLoaded = false;
    for (const weaponId of WEAPON_ORDER) {
      const inst = this.catalog.instantiate(WEAPON_MODEL_IDS[weaponId], `hero-${weaponId}`);
      if (inst) {
        anyWeaponLoaded = true;
        inst.root.parent = this.squirrel.gunMount;
        inst.root.position.set(0, 0, 0);
        inst.root.rotation.set(0, 0, 0);
        inst.root.scaling.setAll(1.16);
        inst.root.setEnabled(weaponId === this.sim.player.equippedWeapon);
        this.squirrel.weaponInstances[weaponId] = inst;
      }
    }
    if (anyWeaponLoaded) {
      this.squirrel.fallbackGun.setEnabled(false);
      this.squirrel.lastWeaponId = null;
    }

    // 3. Men-in-Black Agents (8) + their weapons
    for (const agent of this.sim.agents) {
      const vis = this.agentVisuals[agent.id];
      if (!vis) continue;
      const inst = this.catalog.instantiate("agent", `agent-${String(agent.id)}`);
      if (inst) {
        vis.fallbackRoot.setEnabled(false);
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

      const wId = WEAPON_MODEL_IDS[agent.weaponId];
      const wInst = this.catalog.instantiate(wId, `agent-w-${String(agent.id)}`);
      if (wInst) {
        vis.fallbackGun.setEnabled(false);
        wInst.root.parent = vis.weaponHandOffset;
        wInst.root.position.set(0, 0, 0);
        wInst.root.rotation.set(0, 0, 0);
        wInst.root.scaling.setAll(0.74);
        vis.weaponInstance = wInst;
      }
    }

    // 4. 6 Golden Acorns
    for (const gVis of this.goldenAcornVisuals) {
      const inst = this.catalog.instantiate("golden-acorn", `golden-acorn-${String(gVis.id)}`);
      if (inst) {
        gVis.fallbackMesh.setEnabled(false);
        inst.root.parent = gVis.spinner;
        inst.root.position.set(0, 0, 0);
        gVis.modelInstance = inst;
      }
    }

    // 5. Pooled Brown Acorns
    for (let i = 0; i < this.brownAcornSlots.length; i += 1) {
      const slot = this.brownAcornSlots[i];
      if (!slot) continue;
      const inst = this.catalog.instantiate("acorn", `acorn-${String(i)}`);
      if (inst) {
        slot.fallbackMesh.setEnabled(false);
        inst.root.parent = slot.root;
        inst.root.position.set(0, 0, 0);
        slot.modelInstance = inst;
      }
    }

    // 6. 3 Weapon Pickup pedestals
    for (const wp of this.weaponPickupVisuals) {
      const inst = this.catalog.instantiate(WEAPON_MODEL_IDS[wp.weaponId], `pickup-${wp.id}`);
      if (inst) {
        wp.fallbackMesh.setEnabled(false);
        inst.root.parent = wp.spinner;
        inst.root.position.set(0, 0, 0);
        inst.root.scaling.setAll(1.25);
        wp.modelInstance = inst;
      }
    }

    // 7. 6 Dynamic Trash Bins
    for (const bin of this.trashBinVisuals) {
      const inst = this.catalog.instantiate("trash-bin", `trash-bin-${String(bin.id)}`);
      if (inst) {
        bin.fallbackMesh.setEnabled(false);
        inst.root.parent = bin.root;
        inst.root.position.set(0, 0, 0);
        bin.modelInstance = inst;
      }
    }

    // 8. 10 Suburban Oak Trees (frozen world matrices!)
    for (let i = 0; i < this.treeRoots.length; i += 1) {
      const treeRoot = this.treeRoots[i];
      const fallback = this.treeFallbacks[i];
      if (!treeRoot) continue;
      const inst = this.catalog.instantiate("oak-tree", `oak-tree-${String(i)}`, false);
      if (inst) {
        fallback?.setEnabled(false);
        inst.root.parent = treeRoot;
        inst.root.position.set(0, 0, 0);
        inst.freeze();
        this.staticInstances.push(inst);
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
    for (const vis of this.agentVisuals) {
      vis.ragdollRotX = 0;
      vis.ragdollRotZ = 0;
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
    slot.sphereMat.alpha = 0.88;
    slot.ringMat.alpha = 0.92;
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
    for (const ev of events) {
      switch (ev.type) {
        case "weapon-fired": {
          const isHeavy = ev.weaponId === "shotgun" || ev.weaponId === "rocket";
          this.screenShake = Math.max(this.screenShake, isHeavy ? 0.24 : 0.09);
          if (ev.weaponId !== "rocket") {
            this.spawnTracer(ev.originX, ev.originY, ev.originZ, ev.hitX, ev.hitY, ev.hitZ);
          }
          // Bright recoil-jetpack puff / muzzle spark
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
        case "player-damaged":
          this.screenShake = Math.max(this.screenShake, 0.26);
          break;
        default:
          break;
      }
    }
  }

  update(dtSeconds: number): void {
    if (this.disposed) {
      return;
    }

    const dt = Math.max(0, Math.min(0.05, Number.isFinite(dtSeconds) ? dtSeconds : 0));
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

    this.updateSquirrelRig();
    this.updateAgents(vfxDt);
    this.updateCollectiblesAndProps();
    this.updateVfxPools(vfxDt);
    this.updateCamera();
  }

  private updateSquirrelRig(): void {
    const p = this.sim.player;
    const sq = this.squirrel;

    sq.root.position.set(p.x, p.y, p.z);
    sq.root.rotation.y = p.facingYaw;

    // Switch active weapon mesh on weapon change
    if (sq.lastWeaponId !== p.equippedWeapon) {
      sq.lastWeaponId = p.equippedWeapon;
      for (const wId of WEAPON_ORDER) {
        sq.weaponInstances[wId]?.root.setEnabled(wId === p.equippedWeapon);
      }
      const muzzleZ = WEAPON_MUZZLE_LOCAL_Z[p.equippedWeapon];
      sq.muzzleFlashRoot.position.set(0, 0.14, muzzleZ);
    }

    // Body tilt: inverted recoil-jetpack flip, dodge-roll spin, or bite lunge!
    const invert = p.jetpackInvertBlend;
    const dashSpin = p.dashTimer > 0 ? (1 - p.dashTimer / 0.22) * Math.PI * 2 : 0;
    const bitePitch = p.biteTimer > 0 ? Math.sin((p.biteTimer / 0.22) * Math.PI) * 0.52 : 0;

    // During inverted recoil-jetpack flight, pitch body forward/inverted so the gun points downward!
    sq.tiltPivot.rotation.x = invert * 1.56 + bitePitch;
    sq.tiltPivot.rotation.z = dashSpin;

    // Gun aim pitch + recoil kickback + snappy reload spin
    const spec = WEAPON_SPECS[p.equippedWeapon];
    const recoilFrac =
      p.recoilVisualTimer > 0
        ? Math.min(1, p.recoilVisualTimer / Math.max(0.12, spec.fireIntervalSec))
        : 0;
    const reloadSpin =
      p.reloadingTimer > 0 ? (1 - p.reloadingTimer / RELOAD_DURATION_SEC) * Math.PI * 2 : 0;

    // When inverted, keep gun aligned straight downward; otherwise pitch toward camera aim
    const aimPitchOffset = invert > 0.25 ? 0.04 : clampNum(-p.pitch * 0.72, -0.75, 0.75);
    const gunSideOffset = lerpNum(0.095, 0.03, invert);
    sq.gunMount.position.set(gunSideOffset, 0.055 + recoilFrac * 0.025, 0.148 - recoilFrac * 0.065);
    sq.gunMount.rotation.x =
      aimPitchOffset - recoilFrac * (invert > 0.25 ? 0.1 : 0.26) + reloadSpin;

    // Muzzle flash visibility & snappy jitter scale
    const showFlash = p.muzzleFlashTimer > 0;
    sq.muzzleFlashRoot.setEnabled(showFlash);
    if (showFlash) {
      const flashScale =
        (p.equippedWeapon === "shotgun" || p.equippedWeapon === "rocket" ? 1.45 : 1.0) *
        (0.85 + Math.abs(Math.sin(this.animClock * 42)) * 0.35);
      sq.muzzleFlashRoot.scaling.setAll(flashScale);
      sq.muzzleFlashRoot.rotation.z = this.animClock * 24;
    }

    // Articulated limb animation (scurry cycle, airborne flutter, expressive fluffy tail)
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
    for (const agent of this.sim.agents) {
      const vis = this.agentVisuals[agent.id];
      if (!vis) continue;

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
        vis.aimLaser.setEnabled(false);
        vis.bossRing?.setEnabled(false);
        continue;
      }

      if (agent.state === "defeated") {
        vis.bodyPivot.position.set(0, 0.16, 0);
        vis.bodyPivot.rotation.set(Math.PI * 0.48, 0, 0.25);
        vis.modelWrap.position.set(0, -0.1, 0);
        vis.markerRoot.setEnabled(false);
        vis.aimLaser.setEnabled(false);
        vis.bossRing?.setEnabled(false);
        continue;
      }

      // Upright active Agent
      vis.bodyPivot.position.set(0, 0, 0);
      vis.bodyPivot.rotation.set(0, 0, 0);
      vis.modelWrap.position.set(0, 0, 0);
      vis.bossRing?.setEnabled(agent.isBoss);
      if (vis.bossRing) {
        const pulse = 1 + Math.sin(this.animClock * 4.0) * 0.08;
        vis.bossRing.scaling.set(pulse, 0.35, pulse);
      }

      // Limb animations by state
      const isMoving = agent.state === "patrol" || agent.state === "chase";
      const stride = isMoving
        ? Math.sin(this.animClock * (agent.state === "chase" ? 9.5 : 5.5) + agent.id)
        : 0;

      if (vis.legLeft && vis.legRight) {
        vis.legLeft.rotation.x = stride * 0.44;
        vis.legRight.rotation.x = -stride * 0.44;
      }

      if (agent.state === "staggered") {
        // Panicked arms flung out/upward & knees wobbled (unmistakable Takedown cue!)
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

      // Aim-telegraph laser sight beam pointing toward the squirrel (clipped cleanly against walls)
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
        const wallT = raycastWorldSolids(ox, oy, oz, nx, ny, nz, rawDist);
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

      // Overhead marker (! for alert/aim, golden stagger indicator, golden boss badge)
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
  }

  private updateCollectiblesAndProps(): void {
    const t = this.animClock;

    // 1. 6 Golden Acorns & Vault Forcefield Dome
    for (const g of this.sim.goldenAcorns) {
      const vis = this.goldenAcornVisuals[g.id];
      if (!vis) continue;
      vis.root.setEnabled(!g.collected);
      if (!g.collected) {
        vis.root.position.set(g.x, g.y + Math.sin(t * 2.8 + g.id) * 0.14, g.z);
        vis.spinner.rotation.y = t * 1.9 + g.id;
        vis.haloRing.rotation.x = Math.PI * 0.5 + Math.sin(t * 2.2 + g.id) * 0.25;
        vis.haloRing.rotation.z = t * 1.4;
      }
    }
    if (this.vaultDomeMesh) {
      const vaultAcorn = this.sim.goldenAcorns.find((g) => g.vaultProtected);
      const showDome = Boolean(vaultAcorn && !vaultAcorn.collected && !this.sim.vaultUnlocked);
      this.vaultDomeMesh.setEnabled(showDome);
      if (showDome && this.vaultDomeMat) {
        this.vaultDomeMat.alpha = 0.24 + Math.sin(t * 4.5) * 0.07;
        this.vaultDomeMesh.rotation.y = t * 0.7;
      }
    }

    // 2. Floating & Dynamic Brown Acorns
    const acorns = this.sim.brownAcorns;
    for (let i = 0; i < this.brownAcornSlots.length; i += 1) {
      const slot = this.brownAcornSlots[i];
      if (!slot) continue;
      const entity = acorns[i];
      const visible = Boolean(entity && !entity.collected);
      if (slot.active !== visible) {
        slot.active = visible;
        slot.root.setEnabled(visible);
      }
      if (visible && entity) {
        const bob = entity.dynamic ? 0 : Math.sin(t * 3.1 + entity.bobPhase) * 0.12;
        slot.root.position.set(entity.x, entity.y + bob, entity.z);
        slot.root.rotation.y = t * 2.2 + entity.bobPhase;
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

    // 6. Bouncy Patio Umbrellas
    for (let i = 0; i < this.sim.umbrellas.length; i += 1) {
      const entity = this.sim.umbrellas[i];
      const vis = this.umbrellaVisuals[i];
      if (!entity || !vis) continue;
      const squash = entity.squashTimer > 0 ? Math.sin((entity.squashTimer / 0.28) * Math.PI) : 0;
      vis.canopy.scaling.set(1 + squash * 0.22, 1 - squash * 0.34, 1 + squash * 0.22);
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

    // 2. Live projectiles (rockets + agent bullets)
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
      if (proj.kind === "rocket") {
        slot.mesh.scaling.set(1.2, 1.2, 2.2);
        slot.mat.emissiveColor.set(1.0, 0.45, 0.12);
      } else {
        slot.mesh.scaling.set(0.6, 0.6, 1.3);
        slot.mat.emissiveColor.set(1.0, 0.2, 0.18);
      }
    }

    // 3. Expanding explosions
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
      exp.sphereMat.alpha = Math.max(0, 0.85 * (1 - p));
      exp.ringMat.alpha = Math.max(0, 0.9 * (1 - p));
    }

    // 4. Pooled sparks & puffs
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
      pt.mesh.position.y = Math.max(0.05, pt.mesh.position.y + pt.vy * dt);
      pt.mesh.position.z += pt.vz * dt;
      const s = pt.baseScale * (1 - p * 0.75);
      pt.mesh.scaling.setAll(Math.max(0.05, s));
    }
  }

  private updateCamera(): void {
    const sim = this.sim;
    const p = sim.player;

    // 1. Title screen hero establishing shot (squirrel in right-foreground facing cul-de-sac & houses!)
    if (sim.mode === "menu") {
      const orbit = Math.sin(this.animClock * 0.35) * 0.22;
      this.camera.fov = 0.88;
      this.camera.position.set(p.x - 1.35 + orbit, p.y + 0.85, p.z - 2.35);
      this.camLookScratch.set(p.x + 1.2, p.y + 0.95, p.z + 11.0);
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
      const clamped = clampCameraAgainstSolids(focusX, focusY, focusZ, rawX, rawY, rawZ);

      const shakeX = Math.sin(this.animClock * 58) * this.screenShake * 0.14;
      const shakeY = Math.cos(this.animClock * 64) * this.screenShake * 0.14;
      this.camera.fov = 0.84;
      this.camera.position.set(clamped.x + shakeX, clamped.y + shakeY, clamped.z);
      this.camLookScratch.set(focusX, focusY, focusZ);
      this.camera.setTarget(this.camLookScratch);
      return;
    }

    // 3. Dynamic over-the-shoulder 3rd-person camera (shared exact geometry with simulation crosshair convergence!)
    const view = computeThirdPersonCamera(p, WORLD_SOLIDS);
    this.camera.fov = view.fov;

    const shakeX = Math.sin(this.animClock * 55) * this.screenShake * 0.12;
    const shakeY = Math.cos(this.animClock * 61) * this.screenShake * 0.12;
    this.camera.position.set(view.camX + shakeX, view.camY + shakeY, view.camZ);

    // Aim point along the squirrel's forward aim ray so the centered acorn reticle matches hitscan!
    this.camTargetScratch.set(view.targetX, view.targetY, view.targetZ);
    this.camera.setTarget(this.camTargetScratch);
  }

  dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;

    this.squirrel.modelInstance?.dispose();
    for (const wId of WEAPON_ORDER) {
      this.squirrel.weaponInstances[wId]?.dispose();
    }
    for (const vis of this.agentVisuals) {
      vis.modelInstance?.dispose();
      vis.weaponInstance?.dispose();
    }
    for (const gVis of this.goldenAcornVisuals) {
      gVis.modelInstance?.dispose();
    }
    for (const slot of this.brownAcornSlots) {
      slot.modelInstance?.dispose();
    }
    for (const wp of this.weaponPickupVisuals) {
      wp.modelInstance?.dispose();
    }
    for (const bin of this.trashBinVisuals) {
      bin.modelInstance?.dispose();
    }
    for (const inst of this.staticInstances) {
      inst.dispose();
    }
    for (const pt of this.particles) {
      pt.mesh.dispose();
    }
    this.particleProto.dispose();
    for (const mesh of this.staticMeshes) {
      mesh.dispose();
    }
    for (const node of this.ownedNodes) {
      node.dispose();
    }
    for (const mat of this.materials) {
      mat.dispose();
    }

    this.hemiLight.dispose();
    this.sunLight.dispose();
    this.camera.dispose();
    this.catalog.dispose();
  }
}
