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
import { CreateGround } from "@babylonjs/core/Meshes/Builders/groundBuilder";
import { CreatePolyhedron } from "@babylonjs/core/Meshes/Builders/polyhedronBuilder";
import { CreateSphere } from "@babylonjs/core/Meshes/Builders/sphereBuilder";
import { CreateTorus } from "@babylonjs/core/Meshes/Builders/torusBuilder";
import "@babylonjs/core/Meshes/instancedMesh";
import type { InstancedMesh } from "@babylonjs/core/Meshes/instancedMesh";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { VertexData } from "@babylonjs/core/Meshes/mesh.vertexData";
import "@babylonjs/core/Meshes/thinInstanceMesh";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import { Scene } from "@babylonjs/core/scene";
import {
  CHARGER_PAD_POS,
  DIG_HALF_EXTENT,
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

const DAY_SKY = new Color4(0.46, 0.77, 0.96, 1);
const CAVE_SKY = new Color4(0.03, 0.04, 0.07, 1);
const DAY_FOG = new Color3(0.62, 0.84, 0.96);
const CAVE_FOG = new Color3(0.04, 0.05, 0.09);
const DEBRIS_POOL_SIZE = 36;
const UP_VECTOR = new Vector3(0, 1, 0);
const X_AXIS = new Vector3(1, 0, 0);
const IDENTITY_QUAT = Quaternion.Identity();
const FLIP_X_QUAT = Quaternion.RotationAxis(X_AXIS, Math.PI);
const CLOUD_INITIAL_POSITIONS: readonly (readonly [number, number, number])[] = [
  [-14, 18, 16],
  [9, 21, 20],
  [22, 17, 2],
  [-20, 19, -8],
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

export class WorldRenderer {
  readonly camera: FreeCamera;
  private readonly sunLight: DirectionalLight;
  private readonly hemiLight: HemisphericLight;
  private readonly headlamp: PointLight;
  private readonly lampLights: PointLight[] = [];

  private readonly terrainMaterial: StandardMaterial;
  private readonly lampBulbMaterial: StandardMaterial;
  private readonly dynamiteMaterial: StandardMaterial;
  private readonly lootMaterial: StandardMaterial;
  private readonly vaultLootMaterial: StandardMaterial;
  private readonly chunkMeshes: Mesh[] = [];

  private readonly toolRoot: TransformNode;
  private readonly toolModels: TransformNode[] = [];
  private readonly drillSpinNodes: TransformNode[] = [];
  private activeToolTier = -1;

  private readonly targetRing: Mesh;
  private readonly targetRingMat: StandardMaterial;
  private readonly targetRingQuat = new Quaternion();

  // Hidden prototypes + hardware-instanced dynamic meshes
  private readonly lootPrototypes = new Map<LootShape, Mesh>();
  private readonly lootMeshes = new Map<string, InstancedMesh>();
  private readonly pipeMeshes = new Map<string, Mesh>();
  private readonly dynamitePrototype: Mesh;
  private readonly dynamiteMeshes = new Map<string, InstancedMesh>();

  // Single ThinInstance sphere mesh for all placed Glow Lamps (up to MAX_PLACED_LAMPS -> 1 draw call)
  private readonly lampMesh: Mesh;
  private readonly lampMatrices = new Float32Array(MAX_PLACED_LAMPS * 16);
  private readonly syncedLampRefs: (PlacedLamp | undefined)[] = [];

  // Single ThinInstance mesh + shared material for all pooled 3D debris particles
  private readonly debrisMesh: Mesh;
  private readonly debrisMaterial: StandardMaterial;
  private readonly debrisPool: DebrisParticle[] = [];
  private readonly debrisMatrices = new Float32Array(DEBRIS_POOL_SIZE * 16);
  private readonly debrisColors = new Float32Array(DEBRIS_POOL_SIZE * 4);
  private debrisHadActive = false;

  // Reusable per-frame collections & math scratch values (zero per-frame heap allocations)
  private readonly activeLootIds = new Set<string>();
  private readonly activePipeIds = new Set<string>();
  private readonly activeDynIds = new Set<string>();
  private readonly lampSortEntries: LampSortEntry[] = [];
  private readonly scratchNormal = new Vector3();
  private readonly scratchAxis = new Vector3();
  private readonly scratchPos = new Vector3();
  private readonly scratchScale = new Vector3(1, 1, 1);
  private readonly scratchQuat = new Quaternion();
  private readonly scratchMat = new Matrix();

  private readonly chargerHalo: Mesh;
  private readonly shedBeacon: Mesh;
  private readonly clouds: Mesh[] = [];
  private elapsedTime = 0;
  private lastWorldRevision = -1;

  constructor(
    private readonly scene: Scene,
    private readonly sim: DigSimulation,
  ) {
    // First-person camera (Babylon default inputs intentionally NOT attached; driven by SharedInput)
    this.camera = new FreeCamera("digCamera", new Vector3(0, 1.42, -7.2), scene);
    this.camera.minZ = 0.08;
    this.camera.maxZ = 120;
    this.camera.fov = 1.05;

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

    // Pooled point lights for placed Glow Lamps
    for (let i = 0; i < MAX_ACTIVE_LAMP_LIGHTS; i += 1) {
      const light = new PointLight(`glowLampLight_${String(i)}`, new Vector3(0, -100, 0), scene);
      light.diffuse = new Color3(1.0, 0.82, 0.45);
      light.specular = new Color3(0.35, 0.28, 0.16);
      light.range = 10.5;
      light.intensity = 0;
      light.setEnabled(false);
      this.lampLights.push(light);
    }

    // Shared vertex-colored terrain material & shared dynamic entity materials
    this.terrainMaterial = new StandardMaterial("terrainMat", scene);
    this.terrainMaterial.diffuseColor = Color3.White();
    this.terrainMaterial.specularColor = new Color3(0.06, 0.06, 0.06);
    this.terrainMaterial.maxSimultaneousLights = 11;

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
    this.dynamiteMaterial.maxSimultaneousLights = 11;

    this.lootMaterial = createSolidMat(
      "lootMatShared",
      scene,
      Color3.White(),
      new Color3(0.45, 0.45, 0.45),
      new Color3(0.6, 0.6, 0.6),
    );
    this.lootMaterial.maxSimultaneousLights = 11;

    this.vaultLootMaterial = createSolidMat(
      "lootMatVault",
      scene,
      new Color3(1.0, 0.85, 0.18),
      new Color3(0.75, 0.58, 0.12),
      new Color3(0.6, 0.6, 0.6),
    );
    this.vaultLootMaterial.maxSimultaneousLights = 11;

    // Hidden prototype meshes for hardware-instanced revealed loot (1 prototype per shape)
    this.buildLootPrototypes();

    // Hidden cylinder prototype for thrown dynamite instances
    this.dynamitePrototype = CreateCylinder(
      "dynamiteProto",
      { height: 0.34, diameter: 0.12, tessellation: 8 },
      scene,
    );
    this.dynamitePrototype.material = this.dynamiteMaterial;
    this.dynamitePrototype.isVisible = false;
    this.dynamitePrototype.isPickable = false;

    // Single ThinInstance sphere mesh for all placed Glow Lamps
    this.lampMesh = CreateSphere("placedLampsInstanced", { diameter: 0.24, segments: 8 }, scene);
    this.lampMesh.material = this.lampBulbMaterial;
    this.lampMesh.isPickable = false;
    this.lampMesh.alwaysSelectAsActiveMesh = true;
    this.lampMesh.thinInstanceSetBuffer("matrix", this.lampMatrices, 16, false);
    this.lampMesh.thinInstanceCount = 0;
    this.lampMesh.setEnabled(false);

    for (let c = 0; c < this.sim.world.chunkCount; c += 1) {
      const mesh = new Mesh(`terrainChunk_${String(c)}`, scene);
      mesh.material = this.terrainMaterial;
      mesh.useVertexColors = true;
      mesh.isUnIndexed = true;
      mesh.isPickable = false;
      this.chunkMeshes.push(mesh);
    }

    // Build backyard surface props
    const stations = this.buildBackyardEnvironment();
    this.chargerHalo = stations.chargerHalo;
    this.shedBeacon = stations.shedBeacon;

    // Build first-person held tool viewmodel
    this.toolRoot = new TransformNode("toolRoot", scene);
    this.toolRoot.parent = this.camera;
    this.toolRoot.position.set(0.38, -0.34, 0.72);
    this.buildToolViewmodels();

    // Build 3D dig target indicator ring
    this.targetRingMat = createSolidMat(
      "targetRingMat",
      scene,
      new Color3(0.2, 0.92, 0.4),
      new Color3(0.18, 0.82, 0.32),
    );
    this.targetRingMat.disableLighting = true;
    this.targetRingMat.alpha = 0.72;
    this.targetRing = CreateTorus(
      "targetRing",
      { diameter: 1.4, thickness: 0.07, tessellation: 24 },
      scene,
    );
    this.targetRing.material = this.targetRingMat;
    this.targetRing.rotationQuaternion = this.targetRingQuat;
    this.targetRing.isPickable = false;
    this.targetRing.setEnabled(false);

    // Pre-allocate pooled 3D debris particles rendered via 1 ThinInstance mesh + 1 shared material
    this.debrisMaterial = createSolidMat("debrisMatShared", scene, Color3.White());
    this.debrisMaterial.maxSimultaneousLights = 11;
    this.debrisMesh = CreateBox("debrisInstanced", { size: 0.16 }, scene);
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

    this.lastWorldRevision = this.sim.worldRevision;
    this.syncDynamicWorld(0);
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

  private buildBackyardEnvironment(): { readonly chargerHalo: Mesh; readonly shedBeacon: Mesh } {
    const grassMat = createSolidMat("yardGrassMat", this.scene, new Color3(0.24, 0.56, 0.19));
    grassMat.maxSimultaneousLights = 6;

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
    mergeStaticGroup(grassParts, "yardGrassMerged", grassMat);

    // 4 bright orange utility marking flags at corners of the chalk dig square
    const flagPoleMat = createSolidMat("flagPoleMat", this.scene, new Color3(0.75, 0.78, 0.82));
    const flagMat = createSolidMat(
      "flagMat",
      this.scene,
      new Color3(0.98, 0.48, 0.12),
      new Color3(0.28, 0.1, 0.02),
    );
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
    mergeStaticGroup(flagPennantParts, "digFlagPennantsMerged", flagMat);

    // White picket fence hugging the tight walkable perimeter around the diggable yard
    const fenceMat = createSolidMat("fenceMat", this.scene, new Color3(0.93, 0.94, 0.92));
    fenceMat.maxSimultaneousLights = 2;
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
    mergeStaticGroup(fenceParts, "yardFenceMerged", fenceMat);

    // Suburban House Façade (North side, facing player)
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

    const houseZ = fenceMaxZ + 4.4;
    const houseBody = CreateBox("houseBody", { width: 16.5, height: 5.4, depth: 6.5 }, this.scene);
    houseBody.position.set(0, 2.7, houseZ);
    houseBody.material = houseWallMat;
    freezeStaticMesh(houseBody);

    const roofParts: Mesh[] = [];
    const houseRoofBase = CreateBox(
      "houseRoofBase",
      { width: 17.8, height: 1.0, depth: 7.6 },
      this.scene,
    );
    houseRoofBase.position.set(0, 5.9, houseZ);
    houseRoofBase.material = roofMat;
    roofParts.push(houseRoofBase);

    const houseRoofTop = CreateBox(
      "houseRoofTop",
      { width: 15.8, height: 1.2, depth: 5.2 },
      this.scene,
    );
    houseRoofTop.position.set(0, 6.95, houseZ);
    houseRoofTop.material = roofMat;
    roofParts.push(houseRoofTop);

    const houseDoor = CreateBox(
      "houseDoor",
      { width: 1.45, height: 2.55, depth: 0.18 },
      this.scene,
    );
    houseDoor.position.set(0, 1.28, houseZ - 3.3);
    houseDoor.material = doorMat;
    freezeStaticMesh(houseDoor);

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
    mergeStaticGroup(windowParts, "houseWindowsMerged", windowMat);

    // Red Backyard Shed + Glowing SELL & UPGRADE Shop Terminal (West alcove)
    const shedMat = createSolidMat("shedMat", this.scene, new Color3(0.74, 0.18, 0.16));
    const trimMat = createSolidMat("shedTrimMat", this.scene, new Color3(0.95, 0.95, 0.94));
    const shedCenterX = SHED_TERMINAL_POS.x - 2.2;
    const shedBody = CreateBox("shedBody", { width: 3.4, height: 3.1, depth: 4.2 }, this.scene);
    shedBody.position.set(shedCenterX, 1.55, SHED_TERMINAL_POS.z);
    shedBody.material = shedMat;
    freezeStaticMesh(shedBody);

    const shedRoof = CreateBox("shedRoof", { width: 3.9, height: 0.45, depth: 4.6 }, this.scene);
    shedRoof.position.set(shedCenterX, 3.3, SHED_TERMINAL_POS.z);
    shedRoof.material = roofMat;
    roofParts.push(shedRoof);
    mergeStaticGroup(roofParts, "yardRoofsMerged", roofMat);

    const shedSignMat = createSignMaterial("shedSignMat", this.scene, "#102018", "#2ec24f", [
      { text: "SHED SHOP", color: "#5ae077", size: 68, y: 92 },
      { text: "SELL & UPGRADE", color: "#f3f6fb", size: 42, y: 174 },
    ]);
    const shedSign = CreateBox("shedSign", { width: 2.2, height: 1.05, depth: 0.12 }, this.scene);
    shedSign.position.set(SHED_TERMINAL_POS.x - 0.46, 2.55, SHED_TERMINAL_POS.z);
    shedSign.rotation.y = -Math.PI / 2;
    shedSign.material = shedSignMat;
    freezeStaticMesh(shedSign);

    const kioskBaseMat = createSolidMat("kioskBaseMat", this.scene, new Color3(0.16, 0.21, 0.28));
    const kioskBase = CreateBox(
      "kioskBase",
      { width: 0.72, height: 1.45, depth: 0.92 },
      this.scene,
    );
    kioskBase.position.set(SHED_TERMINAL_POS.x - 0.18, 0.72, SHED_TERMINAL_POS.z);
    kioskBase.material = kioskBaseMat;
    freezeStaticMesh(kioskBase);

    const screenMat = createSolidMat(
      "kioskScreenMat",
      this.scene,
      new Color3(0.14, 0.85, 0.38),
      new Color3(0.14, 0.75, 0.34),
    );
    const kioskScreen = CreateBox(
      "kioskScreen",
      { width: 0.12, height: 0.56, depth: 0.72 },
      this.scene,
    );
    kioskScreen.position.set(SHED_TERMINAL_POS.x + 0.18, 1.15, SHED_TERMINAL_POS.z);
    kioskScreen.material = screenMat;
    freezeStaticMesh(kioskScreen);

    const shedBeacon = CreateTorus(
      "shedBeacon",
      { diameter: 1.75, thickness: 0.08, tessellation: 24 },
      this.scene,
    );
    shedBeacon.position.set(SHED_TERMINAL_POS.x + 0.5, 0.08, SHED_TERMINAL_POS.z);
    shedBeacon.material = screenMat;
    shedBeacon.isPickable = false;

    // Solar Charger Pad next to the shed
    const padMat = createSolidMat(
      "chargerPadMat",
      this.scene,
      new Color3(0.14, 0.2, 0.27),
      new Color3(0.03, 0.08, 0.05),
    );
    const chargerBase = CreateCylinder(
      "chargerPadBase",
      { height: 0.12, diameter: 2.4, tessellation: 24 },
      this.scene,
    );
    chargerBase.position.set(CHARGER_PAD_POS.x, 0.06, CHARGER_PAD_POS.z);
    chargerBase.material = padMat;
    freezeStaticMesh(chargerBase);

    const chargerGlowMat = createSolidMat(
      "chargerGlowMat",
      this.scene,
      new Color3(0.24, 0.96, 0.52),
      new Color3(0.18, 0.86, 0.42),
    );
    const chargerHalo = CreateTorus(
      "chargerHalo",
      { diameter: 2.15, thickness: 0.1, tessellation: 24 },
      this.scene,
    );
    chargerHalo.position.set(CHARGER_PAD_POS.x, 0.15, CHARGER_PAD_POS.z);
    chargerHalo.material = chargerGlowMat;
    chargerHalo.isPickable = false;

    const solarPanelMat = createSolidMat("solarPanelMat", this.scene, new Color3(0.1, 0.24, 0.58));
    const solarPanel = CreateBox(
      "solarPanel",
      { width: 1.3, height: 0.08, depth: 1.7 },
      this.scene,
    );
    solarPanel.position.set(CHARGER_PAD_POS.x - 1.55, 1.1, CHARGER_PAD_POS.z);
    solarPanel.rotation.z = -0.52;
    solarPanel.material = solarPanelMat;
    freezeStaticMesh(solarPanel);

    const solarPole = CreateCylinder(
      "solarPole",
      { height: 1.1, diameter: 0.14, tessellation: 8 },
      this.scene,
    );
    solarPole.position.set(CHARGER_PAD_POS.x - 1.55, 0.55, CHARGER_PAD_POS.z);
    solarPole.material = trimMat;
    freezeStaticMesh(solarPole);

    // Yellow "811 — CALL BEFORE YOU DIG" Yard Sign (next to the Shed Shop, safely outside dig zone)
    const woodMat = createSolidMat("signWoodMat", this.scene, new Color3(0.48, 0.34, 0.2));
    const signRoot = new TransformNode("sign811Root", this.scene);
    signRoot.position.set(SIGN_811_POS.x, 0, SIGN_811_POS.z);
    signRoot.rotation.y = -0.35;
    signRoot.computeWorldMatrix(true);
    signRoot.freezeWorldMatrix();

    for (const px of [-0.72, 0.72]) {
      const post = CreateBox(
        `signPost_${String(px)}`,
        { width: 0.12, height: 1.8, depth: 0.12 },
        this.scene,
      );
      post.position.set(px, 0.9, 0);
      post.material = woodMat;
      post.parent = signRoot;
      freezeStaticMesh(post);
    }

    const sign811Mat = createSignMaterial("sign811Mat", this.scene, "#facc15", "#111827", [
      { text: "811", color: "#111827", size: 92, y: 78 },
      { text: "CALL BEFORE", color: "#111827", size: 46, y: 152 },
      { text: "YOU DIG!", color: "#b91c1c", size: 48, y: 204 },
    ]);
    const signBoard = CreateBox(
      "sign811Board",
      { width: 2.1, height: 1.15, depth: 0.1 },
      this.scene,
    );
    signBoard.position.set(0, 1.62, 0);
    signBoard.material = sign811Mat;
    signBoard.parent = signRoot;
    freezeStaticMesh(signBoard);

    // Pink Suburban Lawn Flamingo (tucked safely on the East perimeter path by the fence)
    const pinkMat = createSolidMat("flamingoMat", this.scene, new Color3(0.98, 0.36, 0.62));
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
    mergeStaticGroup(flagPoleParts, "flagPolesMerged", flagPoleMat);

    const flamBody = CreateSphere("flamBody", { diameter: 0.44, segments: 8 }, this.scene);
    flamBody.scaling.set(1.2, 0.85, 0.85);
    flamBody.position.set(flamX, 0.82, flamZ);
    flamBody.material = pinkMat;
    const flamNeck = CreateCylinder(
      "flamNeck",
      { height: 0.42, diameter: 0.09, tessellation: 8 },
      this.scene,
    );
    flamNeck.position.set(flamX - 0.16, 1.08, flamZ);
    flamNeck.rotation.z = 0.25;
    flamNeck.material = pinkMat;
    const flamHead = CreateSphere("flamHead", { diameter: 0.2, segments: 8 }, this.scene);
    flamHead.position.set(flamX - 0.24, 1.28, flamZ);
    flamHead.material = pinkMat;
    mergeStaticGroup([flamBody, flamNeck, flamHead], "flamingoMerged", pinkMat);

    // Stylized background trees outside the fence
    const trunkMat = createSolidMat("treeTrunkMat", this.scene, new Color3(0.42, 0.28, 0.16));
    trunkMat.maxSimultaneousLights = 2;
    const leafMat = createSolidMat("treeLeafMat", this.scene, new Color3(0.18, 0.46, 0.18));
    leafMat.maxSimultaneousLights = 2;
    const treeCoords: readonly (readonly [number, number, number])[] = [
      [-23.2, 14.5, 1.35],
      [16.8, 13.8, 1.4],
      [17.5, -3.5, 1.15],
      [-23.2, -9.8, 1.25],
      [15.5, -16.5, 1.1],
    ];
    const treeTrunks: Mesh[] = [];
    const treeCrowns: Mesh[] = [];
    for (let i = 0; i < treeCoords.length; i += 1) {
      const tc = treeCoords[i];
      if (!tc) continue;
      const trunk = CreateCylinder(
        `treeTrunk_${String(i)}`,
        { height: 2.8 * tc[2], diameter: 0.55 * tc[2], tessellation: 7 },
        this.scene,
      );
      trunk.position.set(tc[0], 1.4 * tc[2], tc[1]);
      trunk.material = trunkMat;
      treeTrunks.push(trunk);

      const crown = CreatePolyhedron(
        `treeCrown_${String(i)}`,
        { type: 1, size: 1.85 * tc[2] },
        this.scene,
      );
      crown.position.set(tc[0], 3.7 * tc[2], tc[1]);
      crown.material = leafMat;
      treeCrowns.push(crown);
    }
    mergeStaticGroup(treeTrunks, "treeTrunksMerged", trunkMat);
    mergeStaticGroup(treeCrowns, "treeCrownsMerged", leafMat);

    // Drifting low-poly clouds
    const cloudMat = createSolidMat(
      "cloudMat",
      this.scene,
      Color3.White(),
      new Color3(0.95, 0.97, 1.0),
    );
    cloudMat.disableLighting = true;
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
      this.clouds.push(cloud);
    }

    return { chargerHalo, shedBeacon };
  }

  private buildToolViewmodels(): void {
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
      mat.maxSimultaneousLights = 11;
    }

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
    this.drillSpinNodes.push(bit2);
    this.toolModels.push(t2);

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
    this.drillSpinNodes.push(core3);
    this.toolModels.push(t3);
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

  rebuildDirtyChunks(): void {
    const dirty = this.sim.world.consumeDirtyChunks();
    if (dirty.length === 0) {
      return;
    }

    for (const chunkIdx of dirty) {
      const mesh = this.chunkMeshes[chunkIdx];
      if (!mesh) continue;
      const geom = this.sim.world.buildChunkGeometry(chunkIdx);

      if (geom.triangleCount === 0) {
        mesh.geometry?.dispose();
        mesh.setEnabled(false);
        continue;
      }

      const vertexData = new VertexData();
      vertexData.positions = geom.positions;
      vertexData.normals = geom.normals;
      vertexData.colors = geom.colors;
      vertexData.applyToMesh(mesh, false);
      mesh.isUnIndexed = true;
      mesh.setEnabled(true);
      freezeStaticMesh(mesh);
    }
  }

  private flushDynamicWorld(): void {
    for (const [, mesh] of this.lootMeshes) {
      mesh.dispose();
    }
    this.lootMeshes.clear();
    for (const [, mesh] of this.pipeMeshes) {
      mesh.material?.dispose();
      mesh.dispose();
    }
    this.pipeMeshes.clear();
    for (const [, mesh] of this.dynamiteMeshes) {
      mesh.dispose();
    }
    this.dynamiteMeshes.clear();

    this.syncedLampRefs.length = 0;
    this.lampMesh.thinInstanceCount = 0;
    this.lampMesh.setEnabled(false);

    for (const p of this.debrisPool) {
      p.active = false;
    }
    this.debrisMesh.thinInstanceCount = 0;
    this.debrisMesh.setEnabled(false);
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
      for (let i = 0; i < this.clouds.length; i += 1) {
        const cloud = this.clouds[i];
        const initPos = CLOUD_INITIAL_POSITIONS[i];
        if (cloud && initPos) {
          cloud.position.set(initPos[0], initPos[1], initPos[2]);
        }
      }
      for (const spinner of this.drillSpinNodes) {
        spinner.rotation.y = 0;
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

    // 3. Dynamic depth-based sky, fog, sun & headlamp blending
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

    this.headlamp.position.set(eyeX, eyeY + 0.05, eyeZ);
    const headlampIntensity =
      this.sim.headlampOwned && this.sim.headlampEnabled ? lerp(0.15, 1.45, darkFactor) : 0;
    this.headlamp.intensity = headlampIntensity;
    const headlampActive = headlampIntensity > 0.001;
    if (this.headlamp.isEnabled() !== headlampActive) {
      this.headlamp.setEnabled(headlampActive);
    }

    // 4. First-person tool viewmodel tier, walk bob & swing animation (hidden on Main Menu)
    this.toolRoot.setEnabled(this.sim.mode !== "menu");
    this.setActiveToolTier(this.sim.shovelTierIdx);
    const bobX = Math.sin(this.sim.walkPhase) * 0.018;
    const bobY = Math.abs(Math.cos(this.sim.walkPhase)) * 0.016;
    const swing = Math.sin(this.sim.swingAnim * Math.PI);
    this.toolRoot.position.set(0.38 + bobX, -0.34 - bobY - swing * 0.06, 0.7 + swing * 0.14);
    this.toolRoot.rotation.set(swing * 0.52, -swing * 0.18, 0);
    if (!worldChanged) {
      for (const spinner of this.drillSpinNodes) {
        spinner.rotation.y += animDt * (this.sim.swingAnim > 0.05 ? 18 : 2.5);
      }
    }

    // 5. Target dig ring projection
    const target = this.sim.currentTarget;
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
      this.scratchNormal.set(target.normal.x, target.normal.y, target.normal.z).normalize();
      const dot = Vector3.Dot(UP_VECTOR, this.scratchNormal);
      if (dot > 0.999) {
        this.targetRingQuat.copyFrom(IDENTITY_QUAT);
      } else if (dot < -0.999) {
        this.targetRingQuat.copyFrom(FLIP_X_QUAT);
      } else {
        Vector3.CrossToRef(UP_VECTOR, this.scratchNormal, this.scratchAxis);
        this.scratchAxis.normalize();
        const angle = Math.acos(clamp(dot, -1, 1));
        Quaternion.RotationAxisToRef(this.scratchAxis, angle, this.targetRingQuat);
      }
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

    // 6. Animate ambient station beacons & clouds
    this.chargerHalo.rotation.y = this.elapsedTime * 1.1;
    this.shedBeacon.rotation.y = -this.elapsedTime * 0.9;
    const pulse = 1 + Math.sin(this.elapsedTime * 3.2) * 0.05;
    this.chargerHalo.scaling.set(pulse, 1, pulse);
    if (!worldChanged) {
      for (let i = 0; i < this.clouds.length; i += 1) {
        const cloud = this.clouds[i];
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

  private syncDynamicWorld(dt: number): void {
    // Loot instances (hardware-instanced from shape prototypes; disposed on collection or reset)
    this.activeLootIds.clear();
    for (const item of this.sim.lootItems) {
      if (!item.revealed || item.collected) {
        continue;
      }
      this.activeLootIds.add(item.uid);
      let mesh = this.lootMeshes.get(item.uid);
      if (!mesh) {
        mesh = this.createLootMesh(item.uid, item.def.shape, item.def.color);
        this.lootMeshes.set(item.uid, mesh);
      }
      const bob = Math.sin(this.elapsedTime * 3.0 + item.pos.x * 2) * 0.08;
      mesh.position.set(item.pos.x, item.pos.y + bob, item.pos.z);
      mesh.rotation.y = this.elapsedTime * 1.6;
    }
    for (const [id, mesh] of this.lootMeshes) {
      if (!this.activeLootIds.has(id)) {
        mesh.dispose();
        this.lootMeshes.delete(id);
      }
    }

    // Utility pipes
    this.activePipeIds.clear();
    for (const pipe of this.sim.utilityPipes) {
      if (!pipe.revealed) continue;
      this.activePipeIds.add(pipe.spec.id);
      if (!this.pipeMeshes.has(pipe.spec.id)) {
        const mat = createSolidMat(
          `pipeMat_${pipe.spec.id}`,
          this.scene,
          new Color3(pipe.spec.color.r, pipe.spec.color.g, pipe.spec.color.b),
          new Color3(pipe.spec.color.r * 0.25, pipe.spec.color.g * 0.25, pipe.spec.color.b * 0.25),
        );
        mat.maxSimultaneousLights = 11;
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
    for (const [id, mesh] of this.pipeMeshes) {
      if (!this.activePipeIds.has(id)) {
        mesh.material?.dispose();
        mesh.dispose();
        this.pipeMeshes.delete(id);
      }
    }

    // Placed Glow Lamps via single ThinInstance sphere mesh (uploaded only when placedLamps changes)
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
    if (lampsDirty) {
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

    // Assign pooled PointLights to the nearest placed lamps (sorted nearest-first whenever lampCount > 1)
    if (lampCount === 0) {
      for (const light of this.lampLights) {
        if (light.intensity !== 0) {
          light.intensity = 0;
        }
        if (light.isEnabled()) {
          light.setEnabled(false);
        }
      }
    } else if (lampCount === 1) {
      const lamp = placedLamps[0];
      for (let i = 0; i < this.lampLights.length; i += 1) {
        const light = this.lampLights[i];
        if (!light) continue;
        if (i === 0 && lamp) {
          light.position.set(lamp.pos.x, lamp.pos.y, lamp.pos.z);
          light.intensity = 1.25;
          if (!light.isEnabled()) {
            light.setEnabled(true);
          }
        } else {
          if (light.intensity !== 0) {
            light.intensity = 0;
          }
          if (light.isEnabled()) {
            light.setEnabled(false);
          }
        }
      }
    } else {
      const px = this.sim.playerX;
      const py = this.sim.playerY;
      const pz = this.sim.playerZ;
      for (let i = 0; i < lampCount; i += 1) {
        const lamp = placedLamps[i];
        if (!lamp) continue;
        const dx = lamp.pos.x - px;
        const dy = lamp.pos.y - py;
        const dz = lamp.pos.z - pz;
        const distSq = dx * dx + dy * dy + dz * dz;
        const existing = this.lampSortEntries[i];
        if (existing) {
          existing.lamp = lamp;
          existing.distSq = distSq;
        } else {
          this.lampSortEntries.push({ lamp, distSq });
        }
      }
      this.lampSortEntries.length = lampCount;
      this.lampSortEntries.sort(compareLampSortEntries);
      for (let i = 0; i < this.lampLights.length; i += 1) {
        const light = this.lampLights[i];
        if (!light) continue;
        const entry = this.lampSortEntries[i];
        if (entry) {
          light.position.set(entry.lamp.pos.x, entry.lamp.pos.y, entry.lamp.pos.z);
          light.intensity = 1.25;
          if (!light.isEnabled()) {
            light.setEnabled(true);
          }
        } else {
          if (light.intensity !== 0) {
            light.intensity = 0;
          }
          if (light.isEnabled()) {
            light.setEnabled(false);
          }
        }
      }
    }

    // Active thrown dynamite sticks (instanced from shared cylinder prototype)
    this.activeDynIds.clear();
    for (const stick of this.sim.activeDynamite) {
      this.activeDynIds.add(stick.id);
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
    for (const [id, mesh] of this.dynamiteMeshes) {
      if (!this.activeDynIds.has(id)) {
        mesh.dispose();
        this.dynamiteMeshes.delete(id);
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
    this.flushDynamicWorld();
    this.lampSortEntries.length = 0;
    for (const [, proto] of this.lootPrototypes) {
      proto.dispose();
    }
    this.lootPrototypes.clear();
    this.lootMaterial.dispose();
    this.vaultLootMaterial.dispose();
    this.dynamitePrototype.dispose();
    this.dynamiteMaterial.dispose();
    this.lampMesh.dispose();
    this.lampBulbMaterial.dispose();
    this.debrisMesh.dispose();
    this.debrisMaterial.dispose();
    for (const mesh of this.chunkMeshes) {
      mesh.dispose();
    }
    this.chunkMeshes.length = 0;
    this.terrainMaterial.dispose();
    this.targetRing.dispose();
    this.targetRingMat.dispose();
  }
}
