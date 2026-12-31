import { VertexBuffer } from "@babylonjs/core/Buffers/buffer";
import { DirectionalLight } from "@babylonjs/core/Lights/directionalLight";
import { HemisphericLight } from "@babylonjs/core/Lights/hemisphericLight";
import { PointLight } from "@babylonjs/core/Lights/pointLight";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { Matrix, Quaternion, Vector3 } from "@babylonjs/core/Maths/math.vector";
import { CreateBox } from "@babylonjs/core/Meshes/Builders/boxBuilder";
import { CreateCylinder } from "@babylonjs/core/Meshes/Builders/cylinderBuilder";
import { CreateGround } from "@babylonjs/core/Meshes/Builders/groundBuilder";
import { CreateTorus } from "@babylonjs/core/Meshes/Builders/torusBuilder";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import "@babylonjs/core/Meshes/thinInstanceMesh";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import { Scene } from "@babylonjs/core/scene";
import { lookDirection } from "../../shared/gameMath.ts";
import type { ModelInstance } from "../../shared/modelAssets.ts";
import { CHUNK_COUNT, VOXEL_SIZE, WORLD_SIZE_X, WORLD_SIZE_Z } from "./constants.ts";
import type { TeardownModelCatalog } from "./modelCatalog.ts";
import { type TeardownSimulation } from "./simulation.ts";
import type { MissionId, SimEvent, StaticDecorItem, Vec3 } from "./types.ts";
import {
  buildChunkGeometry,
  getChunkWorldBounds,
  type RawMeshBuffers,
} from "./voxelMeshBuilder.ts";
import { getChunkCoords } from "./voxelWorld.ts";

const MAX_DIRTY_CHUNKS_PER_FRAME = 6;
const WORLD_CENTER_X = WORLD_SIZE_X * 0.5;
const WORLD_CENTER_Z = WORLD_SIZE_Z * 0.5;
const SKIRT_SIZE = 240;

function freezeStaticMesh(mesh: Mesh): void {
  mesh.isPickable = false;
  mesh.computeWorldMatrix(true);
  mesh.freezeWorldMatrix();
}

function createSolidMat(
  name: string,
  scene: Scene,
  diffuse: Color3,
  maxLights: number,
  emissive?: Color3,
  specular = new Color3(0.06, 0.06, 0.06),
): StandardMaterial {
  const mat = new StandardMaterial(name, scene);
  mat.diffuseColor = diffuse;
  mat.specularColor = specular;
  mat.maxSimultaneousLights = maxLights;
  if (emissive) {
    mat.emissiveColor = emissive;
  }
  return mat;
}

function createUnlitMat(
  name: string,
  scene: Color3,
  babylonScene: Scene,
  alpha = 1,
): StandardMaterial {
  const mat = new StandardMaterial(name, babylonScene);
  mat.disableLighting = true;
  mat.emissiveColor = scene;
  mat.alpha = alpha;
  return mat;
}

interface HorizonTreeSpec {
  readonly x: number;
  readonly z: number;
  readonly scale: number;
  readonly yaw: number;
}

function generateHorizonTreeRing(): readonly HorizonTreeSpec[] {
  const specs: HorizonTreeSpec[] = [];
  const count = 48;
  for (let i = 0; i < count; i += 1) {
    const angle = (i / count) * Math.PI * 2;
    const radius = 37 + ((i * 7) % 5) * 3.8;
    const x = WORLD_CENTER_X + Math.cos(angle) * radius;
    const z = WORLD_CENTER_Z + Math.sin(angle) * radius;
    specs.push({
      x,
      z,
      scale: 1.35 + ((i * 11) % 7) * 0.16,
      yaw: (i * 0.91) % (Math.PI * 2),
    });
  }
  return specs;
}

const HORIZON_TREE_SPECS = generateHorizonTreeRing();

export class TeardownWorldRenderer {
  private readonly scene: Scene;
  private readonly models: TeardownModelCatalog;

  // Strictly ≤ 4 active lights at any moment
  private readonly hemiLight: HemisphericLight;
  private readonly sunLight: DirectionalLight;
  private readonly explosionLight: PointLight;
  private readonly accentLight: PointLight;

  // Shared materials
  private readonly opaqueChunkMat: StandardMaterial;
  private readonly glassChunkMat: StandardMaterial;
  private readonly groundSkirtMat: StandardMaterial;
  private readonly waterMat: StandardMaterial;
  private readonly waterBedMat: StandardMaterial;
  private readonly escapeRingMat: StandardMaterial;
  private readonly searchlightMat: StandardMaterial;
  private readonly fallbackVanBodyMat: StandardMaterial;
  private readonly fallbackVanTrimMat: StandardMaterial;
  private readonly horizonTrunkMat: StandardMaterial;
  private readonly horizonCrownMat: StandardMaterial;
  private readonly missionDecorMaterials: StandardMaterial[] = [];

  // 36 chunk meshes (opaque pre-created, glass lazy-created)
  private readonly opaqueChunks: Mesh[] = [];
  private readonly glassChunks: (Mesh | null)[] = new Array<Mesh | null>(CHUNK_COUNT).fill(null);

  // Environment meshes
  private readonly groundSkirt: Mesh;
  private readonly waterPlane: Mesh;
  private readonly waterBedPlane: Mesh;
  private readonly horizonTrunkMesh: Mesh;
  private readonly horizonCrownMesh: Mesh;
  private readonly escapeRoot: TransformNode;
  private readonly escapeRing: Mesh;
  private readonly escapeBeaconRing: Mesh;
  private readonly searchlightPivot: TransformNode;
  private readonly searchlightCone: Mesh;
  private readonly decorRoot: TransformNode;

  // Dynamic mission-scoped meshes & model instances
  private decorMeshes: Mesh[] = [];
  private escapeVanModel: ModelInstance | null = null;
  private escapeVanFallback: TransformNode | null = null;

  // Tracking state
  private lastWorldRevision = -1;
  private lastMissionId: MissionId | null = null;
  private explosionFlashIntensity = 0;
  private disposed = false;

  // Reusable scratch objects (zero per-frame allocations)
  private readonly scratchMin = new Vector3();
  private readonly scratchMax = new Vector3();
  private readonly scratchPos = new Vector3();
  private readonly scratchScale = new Vector3();
  private readonly scratchQuat = new Quaternion();
  private readonly scratchMat = new Matrix();

  constructor(scene: Scene, models: TeardownModelCatalog) {
    this.scene = scene;
    this.models = models;

    // 1. Strictly 4 lights (2 always-on + 2 dynamically enabled/disabled)
    this.hemiLight = new HemisphericLight("teardownHemi", new Vector3(0.15, 1, 0.1), scene);
    this.hemiLight.intensity = 0.72;

    this.sunLight = new DirectionalLight("teardownSun", new Vector3(-0.58, -0.42, -0.69), scene);
    this.sunLight.intensity = 1.15;

    this.explosionLight = new PointLight("teardownExplosionLight", new Vector3(0, 4, 0), scene);
    this.explosionLight.diffuse = new Color3(1.0, 0.62, 0.22);
    this.explosionLight.specular = new Color3(1.0, 0.72, 0.35);
    this.explosionLight.range = 20;
    this.explosionLight.intensity = 0;
    this.explosionLight.setEnabled(false);

    this.accentLight = new PointLight("teardownAccentLight", new Vector3(0, 6, 0), scene);
    this.accentLight.diffuse = new Color3(1.0, 0.2, 0.16);
    this.accentLight.specular = new Color3(0.6, 0.2, 0.2);
    this.accentLight.range = 18;
    this.accentLight.intensity = 0;
    this.accentLight.setEnabled(false);

    // 2. Chunk materials (vertex-colored flat-shaded opaque + translucent cyan glass)
    this.opaqueChunkMat = createSolidMat(
      "teardownChunkOpaqueMat",
      scene,
      Color3.White(),
      4,
      undefined,
      new Color3(0.05, 0.05, 0.05),
    );

    this.glassChunkMat = createSolidMat(
      "teardownChunkGlassMat",
      scene,
      Color3.White(),
      4,
      new Color3(0.06, 0.14, 0.18),
      new Color3(0.35, 0.45, 0.5),
    );
    this.glassChunkMat.alpha = 0.42;
    this.glassChunkMat.backFaceCulling = false;

    for (let i = 0; i < CHUNK_COUNT; i += 1) {
      const mesh = new Mesh(`teardownChunkOpaque_${String(i)}`, scene);
      mesh.material = this.opaqueChunkMat;
      mesh.isPickable = false;
      mesh.isUnIndexed = true;
      mesh.setEnabled(false);
      this.opaqueChunks.push(mesh);
    }

    // 3. Outer Scandinavian terrain skirt & water planes (lean 2-light budget)
    this.groundSkirtMat = createSolidMat(
      "teardownGroundSkirtMat",
      scene,
      new Color3(0.24, 0.31, 0.2),
      2,
    );
    this.groundSkirt = CreateGround(
      "teardownGroundSkirt",
      { width: SKIRT_SIZE, height: SKIRT_SIZE, subdivisions: 1 },
      scene,
    );
    this.groundSkirt.position.set(WORLD_CENTER_X, -0.06, WORLD_CENTER_Z);
    this.groundSkirt.material = this.groundSkirtMat;
    freezeStaticMesh(this.groundSkirt);

    this.waterBedMat = createSolidMat(
      "teardownWaterBedMat",
      scene,
      new Color3(0.05, 0.11, 0.16),
      2,
    );
    this.waterBedPlane = CreateGround(
      "teardownWaterBedPlane",
      {
        width: WORLD_SIZE_X - VOXEL_SIZE * 2,
        height: WORLD_SIZE_Z - VOXEL_SIZE * 2,
        subdivisions: 1,
      },
      scene,
    );
    this.waterBedPlane.position.set(WORLD_CENTER_X, 0.02, WORLD_CENTER_Z);
    this.waterBedPlane.material = this.waterBedMat;
    this.waterBedPlane.setEnabled(false);
    freezeStaticMesh(this.waterBedPlane);

    this.waterMat = createSolidMat(
      "teardownWaterMat",
      scene,
      new Color3(0.12, 0.28, 0.4),
      2,
      new Color3(0.03, 0.09, 0.13),
      new Color3(0.45, 0.55, 0.62),
    );
    this.waterMat.alpha = 0.78;
    this.waterMat.specularPower = 72;
    this.waterPlane = CreateGround(
      "teardownWaterPlane",
      {
        width: WORLD_SIZE_X - VOXEL_SIZE * 2,
        height: WORLD_SIZE_Z - VOXEL_SIZE * 2,
        subdivisions: 1,
      },
      scene,
    );
    this.waterPlane.position.set(WORLD_CENTER_X, 0.62, WORLD_CENTER_Z);
    this.waterPlane.material = this.waterMat;
    this.waterPlane.setEnabled(false);
    this.waterPlane.isPickable = false;

    // 4. Distant Nordic pine silhouette ring via ThinInstance (2 draw calls, 2-light budget)
    this.horizonTrunkMat = createSolidMat(
      "teardownHorizonTrunkMat",
      scene,
      new Color3(0.22, 0.17, 0.13),
      2,
    );
    this.horizonCrownMat = createSolidMat(
      "teardownHorizonCrownMat",
      scene,
      new Color3(0.14, 0.24, 0.15),
      2,
    );

    this.horizonTrunkMesh = CreateBox(
      "teardownHorizonTrunks",
      { width: 0.75, height: 3.4, depth: 0.75 },
      scene,
    );
    this.horizonTrunkMesh.material = this.horizonTrunkMat;

    this.horizonCrownMesh = CreateCylinder(
      "teardownHorizonCrowns",
      { diameterTop: 0.35, diameterBottom: 4.4, height: 9.2, tessellation: 6 },
      scene,
    );
    this.horizonCrownMesh.material = this.horizonCrownMat;

    this.populateHorizonTrees();

    // 5. Escape van & pulsing cyan escape zone ring
    this.escapeRoot = new TransformNode("teardownEscapeRoot", scene);
    this.escapeRingMat = createUnlitMat(
      "teardownEscapeRingMat",
      new Color3(0.18, 0.82, 0.78),
      scene,
      0.72,
    );
    this.escapeRing = CreateTorus(
      "teardownEscapeRing",
      { diameter: 7.4, thickness: 0.24, tessellation: 28 },
      scene,
    );
    this.escapeRing.parent = this.escapeRoot;
    this.escapeRing.position.set(0, 0.14, 0);
    this.escapeRing.material = this.escapeRingMat;
    this.escapeRing.isPickable = false;

    this.escapeBeaconRing = CreateTorus(
      "teardownEscapeBeaconRing",
      { diameter: 4.6, thickness: 0.14, tessellation: 24 },
      scene,
    );
    this.escapeBeaconRing.parent = this.escapeRoot;
    this.escapeBeaconRing.position.set(0, 3.2, 0);
    this.escapeBeaconRing.material = this.escapeRingMat;
    this.escapeBeaconRing.isPickable = false;
    this.escapeBeaconRing.setEnabled(false);

    this.fallbackVanBodyMat = createSolidMat(
      "teardownFallbackVanBodyMat",
      scene,
      new Color3(0.14, 0.22, 0.34),
      4,
    );
    this.fallbackVanTrimMat = createUnlitMat(
      "teardownFallbackVanTrimMat",
      new Color3(0.18, 0.85, 0.8),
      scene,
      1,
    );
    this.fallbackVanTrimMat.freeze();
    this.buildEscapeVanVisual();

    // 6. Final-15s sweeping overhead red security searchlight cone (pure emissive)
    this.searchlightMat = createUnlitMat(
      "teardownSearchlightMat",
      new Color3(0.95, 0.16, 0.18),
      scene,
      0.22,
    );
    this.searchlightMat.backFaceCulling = false;

    this.searchlightPivot = new TransformNode("teardownSearchlightPivot", scene);
    this.searchlightPivot.position.set(WORLD_CENTER_X, 27, WORLD_CENTER_Z);
    this.searchlightCone = CreateCylinder(
      "teardownSearchlightCone",
      { diameterTop: 0.8, diameterBottom: 9.2, height: 28, tessellation: 14 },
      scene,
    );
    this.searchlightCone.parent = this.searchlightPivot;
    this.searchlightCone.position.set(0, -14, 0);
    this.searchlightCone.material = this.searchlightMat;
    this.searchlightCone.isPickable = false;
    this.searchlightCone.setEnabled(false);

    // 7. Mission decor container
    this.decorRoot = new TransformNode("teardownDecorRoot", scene);
  }

  private populateHorizonTrees(): void {
    const count = HORIZON_TREE_SPECS.length;
    const trunkBuf = new Float32Array(count * 16);
    const crownBuf = new Float32Array(count * 16);

    for (let i = 0; i < count; i += 1) {
      const spec = HORIZON_TREE_SPECS[i];
      if (!spec) continue;
      Quaternion.FromEulerAnglesToRef(0, spec.yaw, 0, this.scratchQuat);

      this.scratchScale.set(spec.scale, spec.scale, spec.scale);
      this.scratchPos.set(spec.x, 1.7 * spec.scale, spec.z);
      Matrix.ComposeToRef(this.scratchScale, this.scratchQuat, this.scratchPos, this.scratchMat);
      this.scratchMat.copyToArray(trunkBuf, i * 16);

      this.scratchPos.set(spec.x, 6.8 * spec.scale, spec.z);
      Matrix.ComposeToRef(this.scratchScale, this.scratchQuat, this.scratchPos, this.scratchMat);
      this.scratchMat.copyToArray(crownBuf, i * 16);
    }

    this.horizonTrunkMesh.thinInstanceSetBuffer("matrix", trunkBuf, 16, true);
    this.horizonTrunkMesh.thinInstanceRefreshBoundingInfo(false);
    freezeStaticMesh(this.horizonTrunkMesh);

    this.horizonCrownMesh.thinInstanceSetBuffer("matrix", crownBuf, 16, true);
    this.horizonCrownMesh.thinInstanceRefreshBoundingInfo(false);
    freezeStaticMesh(this.horizonCrownMesh);
  }

  private disposeEscapeVanVisual(): void {
    if (this.escapeVanModel) {
      this.escapeVanModel.dispose();
      this.escapeVanModel = null;
    }
    if (this.escapeVanFallback) {
      this.escapeVanFallback.dispose(false, false);
      this.escapeVanFallback = null;
    }
  }

  private buildEscapeVanVisual(): void {
    this.disposeEscapeVanVisual();
    const inst = this.models.instantiate("escape-van", { namePrefix: "escapeVan" });
    if (inst) {
      inst.root.parent = this.escapeRoot;
      inst.root.position.set(0, 0, 0);
      this.escapeVanModel = inst;
      return;
    }

    // Crisp procedural fallback van for headless NullEngine / pre-load frames
    const root = new TransformNode("escapeVanFallback", this.scene);
    root.parent = this.escapeRoot;
    const body = CreateBox(
      "escapeVanFallbackBody",
      { width: 2.2, height: 1.9, depth: 4.8 },
      this.scene,
    );
    body.parent = root;
    body.position.set(0, 1.15, 0);
    body.material = this.fallbackVanBodyMat;
    body.isPickable = false;

    const beacon = CreateBox(
      "escapeVanFallbackBeacon",
      { width: 1.5, height: 0.22, depth: 0.4 },
      this.scene,
    );
    beacon.parent = root;
    beacon.position.set(0, 2.22, 0.5);
    beacon.material = this.fallbackVanTrimMat;
    beacon.isPickable = false;

    this.escapeVanFallback = root;
  }

  rebuildModels(): void {
    if (this.disposed) {
      return;
    }
    this.buildEscapeVanVisual();
  }

  triggerExplosionFlash(pos: Vec3, radius = 3.0): void {
    this.explosionLight.position.set(pos.x, pos.y + 0.9, pos.z);
    this.explosionFlashIntensity = Math.min(
      7.5,
      Math.max(this.explosionFlashIntensity, 3.8 + radius * 0.65),
    );
    this.explosionLight.intensity = this.explosionFlashIntensity;
    this.explosionLight.setEnabled(true);
  }

  private applyMissionAtmosphere(sim: TeardownSimulation): void {
    const palette = sim.mission.palette;
    this.scene.clearColor.set(
      palette.skyRgba[0],
      palette.skyRgba[1],
      palette.skyRgba[2],
      palette.skyRgba[3],
    );
    this.scene.fogMode = Scene.FOGMODE_EXP2;
    this.scene.fogColor.set(palette.fogRgb[0], palette.fogRgb[1], palette.fogRgb[2]);
    this.scene.fogDensity = palette.fogDensity;

    this.sunLight.direction.set(palette.sunDir.x, palette.sunDir.y, palette.sunDir.z);
    this.sunLight.diffuse.set(palette.sunColor[0], palette.sunColor[1], palette.sunColor[2]);
    this.sunLight.specular.set(
      palette.sunColor[0] * 0.45,
      palette.sunColor[1] * 0.45,
      palette.sunColor[2] * 0.45,
    );
    this.sunLight.intensity = palette.sunIntensity;

    this.hemiLight.diffuse.set(palette.hemiSky[0], palette.hemiSky[1], palette.hemiSky[2]);
    this.hemiLight.groundColor.set(
      palette.hemiGround[0],
      palette.hemiGround[1],
      palette.hemiGround[2],
    );
    this.hemiLight.intensity = palette.hemiIntensity;

    if (sim.missionId === "west-point-marina") {
      this.groundSkirtMat.diffuseColor.set(0.16, 0.25, 0.31);
    } else if (sim.missionId === "villa-gordon") {
      this.groundSkirtMat.diffuseColor.set(0.32, 0.41, 0.23);
    } else {
      this.groundSkirtMat.diffuseColor.set(0.24, 0.31, 0.2);
    }

    this.waterPlane.setEnabled(palette.hasWaterPlane);
    this.waterBedPlane.setEnabled(palette.hasWaterPlane);
    if (palette.hasWaterPlane) {
      this.waterPlane.position.y = palette.waterLevelY;
      this.waterMat.diffuseColor.set(
        palette.waterColor[0],
        palette.waterColor[1],
        palette.waterColor[2],
      );
      this.waterMat.emissiveColor.set(
        palette.waterColor[0] * 0.22,
        palette.waterColor[1] * 0.25,
        palette.waterColor[2] * 0.28,
      );
    }

    // Position escape van & zone ring
    const esc = sim.mission.escapeZonePos;
    this.escapeRoot.position.set(esc.x, esc.y, esc.z);
    this.escapeRoot.rotation.set(0, sim.mission.escapeZoneYaw, 0);
    const ringScale = sim.mission.escapeZoneRadius / 3.7;
    this.escapeRing.scaling.set(ringScale, 1, ringScale);
  }

  private clearMissionDecor(): void {
    for (const mesh of this.decorMeshes) {
      mesh.dispose();
    }
    this.decorMeshes = [];
    for (const mat of this.missionDecorMaterials) {
      mat.dispose();
    }
    this.missionDecorMaterials.length = 0;
  }

  private createDecorMat(name: string, diffuse: Color3, emissive?: Color3): StandardMaterial {
    const mat = createSolidMat(name, this.scene, diffuse, 2, emissive);
    this.missionDecorMaterials.push(mat);
    return mat;
  }

  private createUnlitDecorMat(name: string, emissive: Color3, alpha = 1): StandardMaterial {
    const mat = createUnlitMat(name, emissive, this.scene, alpha);
    mat.freeze();
    this.missionDecorMaterials.push(mat);
    return mat;
  }

  private buildMissionDecor(items: readonly StaticDecorItem[]): void {
    this.clearMissionDecor();
    if (items.length === 0) {
      return;
    }

    const byKind = new Map<string, StaticDecorItem[]>();
    for (const item of items) {
      let arr = byKind.get(item.kind);
      if (!arr) {
        arr = [];
        byKind.set(item.kind, arr);
      }
      arr.push(item);
    }

    const registerBatch = (
      mesh: Mesh,
      list: readonly StaticDecorItem[],
      yOffset: number,
      scaleX = 1,
      scaleY = 1,
      scaleZ = 1,
    ): void => {
      const matrices = new Float32Array(list.length * 16);
      for (let i = 0; i < list.length; i += 1) {
        const it = list[i];
        if (!it) continue;
        Quaternion.FromEulerAnglesToRef(0, it.yaw, 0, this.scratchQuat);
        const sx = (it.width ?? scaleX) * it.scale;
        const sy = scaleY * it.scale;
        const sz = (it.length ?? scaleZ) * it.scale;
        this.scratchScale.set(sx, sy, sz);
        this.scratchPos.set(it.pos.x, it.pos.y + yOffset * it.scale, it.pos.z);
        Matrix.ComposeToRef(this.scratchScale, this.scratchQuat, this.scratchPos, this.scratchMat);
        this.scratchMat.copyToArray(matrices, i * 16);
      }
      mesh.parent = this.decorRoot;
      mesh.thinInstanceSetBuffer("matrix", matrices, 16, true);
      mesh.thinInstanceRefreshBoundingInfo(false);
      freezeStaticMesh(mesh);
      this.decorMeshes.push(mesh);
    };

    // 1. Industrial Nordic Lattice Power Pylons (white steel + red warning bands + cross-arm)
    const pylons = byKind.get("pylon");
    if (pylons && pylons.length > 0) {
      const whiteSteel = this.createDecorMat("teardownPylonWhiteMat", new Color3(0.84, 0.85, 0.84));
      const redBand = this.createDecorMat("teardownPylonRedMat", new Color3(0.76, 0.18, 0.14));

      const shaft = CreateBox(
        "teardownPylonShaft",
        { width: 1.5, height: 14.0, depth: 1.5 },
        this.scene,
      );
      shaft.material = whiteSteel;
      registerBatch(shaft, pylons, 7.0);

      const arm = CreateBox(
        "teardownPylonArm",
        { width: 7.4, height: 0.55, depth: 0.85 },
        this.scene,
      );
      arm.material = whiteSteel;
      registerBatch(arm, pylons, 12.8);

      const bandLow = CreateBox(
        "teardownPylonBandLow",
        { width: 1.66, height: 1.2, depth: 1.66 },
        this.scene,
      );
      bandLow.material = redBand;
      registerBatch(bandLow, pylons, 5.2);

      const bandHigh = CreateBox(
        "teardownPylonBandHigh",
        { width: 1.66, height: 1.2, depth: 1.66 },
        this.scene,
      );
      bandHigh.material = redBand;
      registerBatch(bandHigh, pylons, 10.6);
    }

    // 2. Chunky Voxel-Style Nordic Pines
    const pines = byKind.get("pine-tree");
    if (pines && pines.length > 0) {
      const trunkMat = this.createDecorMat("teardownPineTrunkMat", new Color3(0.32, 0.22, 0.14));
      const crownDarkMat = this.createDecorMat(
        "teardownPineCrownDarkMat",
        new Color3(0.16, 0.3, 0.16),
      );
      const crownMidMat = this.createDecorMat(
        "teardownPineCrownMidMat",
        new Color3(0.21, 0.36, 0.19),
      );

      const trunk = CreateBox(
        "teardownPineTrunks",
        { width: 0.58, height: 2.8, depth: 0.58 },
        this.scene,
      );
      trunk.material = trunkMat;
      registerBatch(trunk, pines, 1.4);

      const tier1 = CreateBox(
        "teardownPineTier1",
        { width: 3.1, height: 2.1, depth: 3.1 },
        this.scene,
      );
      tier1.material = crownDarkMat;
      registerBatch(tier1, pines, 3.2);

      const tier2 = CreateBox(
        "teardownPineTier2",
        { width: 2.2, height: 2.0, depth: 2.2 },
        this.scene,
      );
      tier2.material = crownMidMat;
      registerBatch(tier2, pines, 5.1);

      const tier3 = CreateBox(
        "teardownPineTier3",
        { width: 1.2, height: 1.6, depth: 1.2 },
        this.scene,
      );
      tier3.material = crownDarkMat;
      registerBatch(tier3, pines, 6.7);
    }

    // 3. Villa Gordon Modernist Olive Trees
    const olives = byKind.get("olive-tree");
    if (olives && olives.length > 0) {
      const trunkMat = this.createDecorMat("teardownOliveTrunkMat", new Color3(0.38, 0.3, 0.22));
      const leafMat = this.createDecorMat("teardownOliveLeafMat", new Color3(0.36, 0.48, 0.25));

      const trunk = CreateBox(
        "teardownOliveTrunks",
        { width: 0.5, height: 2.4, depth: 0.5 },
        this.scene,
      );
      trunk.material = trunkMat;
      registerBatch(trunk, olives, 1.2);

      const canopy = CreateBox(
        "teardownOliveCanopy",
        { width: 2.9, height: 2.0, depth: 2.9 },
        this.scene,
      );
      canopy.material = leafMat;
      registerBatch(canopy, olives, 3.2);
    }

    // 4. Industrial Yard Lampposts
    const lamps = byKind.get("lamppost");
    if (lamps && lamps.length > 0) {
      const poleMat = this.createDecorMat("teardownLampPoleMat", new Color3(0.26, 0.3, 0.34));
      const bulbMat = this.createUnlitDecorMat("teardownLampBulbMat", new Color3(1.0, 0.88, 0.56));

      const pole = CreateBox(
        "teardownLampPoles",
        { width: 0.2, height: 5.6, depth: 0.2 },
        this.scene,
      );
      pole.material = poleMat;
      registerBatch(pole, lamps, 2.8);

      const head = CreateBox(
        "teardownLampHeads",
        { width: 0.9, height: 0.24, depth: 0.42 },
        this.scene,
      );
      head.material = bulbMat;
      registerBatch(head, lamps, 5.65);
    }

    // 5. Marina Wooden Mooring Pilings
    const dockPosts = byKind.get("dock-post");
    if (dockPosts && dockPosts.length > 0) {
      const woodMat = this.createDecorMat("teardownDockPostMat", new Color3(0.36, 0.27, 0.19));
      const post = CreateCylinder(
        "teardownDockPosts",
        { diameter: 0.42, height: 1.5, tessellation: 8 },
        this.scene,
      );
      post.material = woodMat;
      registerBatch(post, dockPosts, 0.75);
    }

    // 6. Estate Gate Bollards
    const bollards = byKind.get("bollard");
    if (bollards && bollards.length > 0) {
      const concreteMat = this.createDecorMat("teardownBollardMat", new Color3(0.75, 0.73, 0.68));
      const capMat = this.createUnlitDecorMat(
        "teardownBollardCapMat",
        new Color3(0.96, 0.78, 0.12),
      );

      const body = CreateCylinder(
        "teardownBollardBodies",
        { diameter: 0.36, height: 1.0, tessellation: 8 },
        this.scene,
      );
      body.material = concreteMat;
      registerBatch(body, bollards, 0.5);

      const cap = CreateCylinder(
        "teardownBollardCaps",
        { diameter: 0.38, height: 0.16, tessellation: 8 },
        this.scene,
      );
      cap.material = capMat;
      registerBatch(cap, bollards, 1.04);
    }

    // 7. Painted Yard Guide Stripes
    const stripes = byKind.get("yard-stripe");
    if (stripes && stripes.length > 0) {
      const stripeMat = this.createUnlitDecorMat(
        "teardownYardStripeMat",
        new Color3(0.95, 0.8, 0.14),
      );

      const strip = CreateBox(
        "teardownYardStripes",
        { width: 1, height: 0.04, depth: 1 },
        this.scene,
      );
      strip.material = stripeMat;
      registerBatch(strip, stripes, 0.02, 0.4, 1, 10);
    }
  }

  private applyBuffersToChunkMesh(
    mesh: Mesh,
    buffers: RawMeshBuffers,
    chunkX: number,
    chunkZ: number,
  ): void {
    if (buffers.triangleCount === 0) {
      mesh.geometry?.dispose();
      mesh.setEnabled(false);
      return;
    }

    // Frozen unindexed static chunk geometry (updatable = false)
    mesh.unfreezeWorldMatrix();
    mesh.geometry?.dispose();
    mesh.setVerticesData(VertexBuffer.PositionKind, buffers.positions, false);
    mesh.setVerticesData(VertexBuffer.NormalKind, buffers.normals, false);
    mesh.setVerticesData(VertexBuffer.ColorKind, buffers.colors, false, 3);
    mesh.isUnIndexed = true;
    mesh.isPickable = false;

    const bounds = getChunkWorldBounds(chunkX, chunkZ);
    this.scratchMin.set(bounds.minX, bounds.minY, bounds.minZ);
    this.scratchMax.set(bounds.maxX, bounds.maxY, bounds.maxZ);
    mesh.buildBoundingInfo(this.scratchMin, this.scratchMax);
    mesh.setEnabled(true);
    freezeStaticMesh(mesh);
  }

  private rebuildChunk(sim: TeardownSimulation, chunkIndex: number): void {
    const opaqueMesh = this.opaqueChunks[chunkIndex];
    if (!opaqueMesh) {
      return;
    }
    const { chunkX, chunkZ } = getChunkCoords(chunkIndex);
    const geom = buildChunkGeometry(sim.world, chunkX, chunkZ);

    this.applyBuffersToChunkMesh(opaqueMesh, geom.opaque, chunkX, chunkZ);

    let glassMesh = this.glassChunks[chunkIndex] ?? null;
    if (geom.glass.triangleCount > 0) {
      if (!glassMesh) {
        glassMesh = new Mesh(`teardownChunkGlass_${String(chunkIndex)}`, this.scene);
        glassMesh.material = this.glassChunkMat;
        glassMesh.isPickable = false;
        glassMesh.isUnIndexed = true;
        this.glassChunks[chunkIndex] = glassMesh;
      }
      this.applyBuffersToChunkMesh(glassMesh, geom.glass, chunkX, chunkZ);
    } else if (glassMesh) {
      glassMesh.geometry?.dispose();
      glassMesh.setEnabled(false);
    }
  }

  prepareMissionEnvironment(sim: TeardownSimulation): void {
    if (this.disposed) {
      return;
    }
    this.explosionFlashIntensity = 0;
    this.explosionLight.intensity = 0;
    this.explosionLight.setEnabled(false);

    if (this.lastMissionId !== sim.missionId) {
      this.lastMissionId = sim.missionId;
      this.applyMissionAtmosphere(sim);
      this.buildMissionDecor(sim.staticDecor);
    }
  }

  flushChunkBatch(sim: TeardownSimulation, maxCount: number): number {
    if (this.disposed) {
      return 0;
    }
    if (this.lastMissionId !== sim.missionId) {
      this.prepareMissionEnvironment(sim);
    }
    const limit = Math.max(0, Math.floor(maxCount));
    if (limit === 0 || !sim.world.hasDirtyChunks()) {
      if (!sim.world.hasDirtyChunks()) {
        this.lastWorldRevision = sim.worldRevision;
      }
      return 0;
    }

    const dirty = sim.world.consumeDirtyChunks(limit);
    for (let i = 0; i < dirty.length; i += 1) {
      const idx = dirty[i];
      if (idx !== undefined) {
        this.rebuildChunk(sim, idx);
      }
    }
    if (!sim.world.hasDirtyChunks()) {
      this.lastWorldRevision = sim.worldRevision;
    }
    return dirty.length;
  }

  flushAllChunks(sim: TeardownSimulation): void {
    if (!sim.world.hasDirtyChunks()) {
      return;
    }
    const dirty = sim.world.consumeDirtyChunks(CHUNK_COUNT);
    for (let i = 0; i < dirty.length; i += 1) {
      const idx = dirty[i];
      if (idx !== undefined) {
        this.rebuildChunk(sim, idx);
      }
    }
  }

  sync(
    sim: TeardownSimulation,
    dtSeconds: number,
    visualPhase: number,
    events?: readonly SimEvent[],
  ): void {
    if (this.disposed) {
      return;
    }

    // 1. Handle mission switches / full restarts / prep-snapshot restores via monotonic worldRevision
    if (sim.worldRevision !== this.lastWorldRevision) {
      this.lastWorldRevision = sim.worldRevision;
      this.prepareMissionEnvironment(sim);
      this.flushAllChunks(sim);
    } else if (sim.world.hasDirtyChunks()) {
      // Smooth incremental dirty chunk rebuilds during play
      const dirty = sim.world.consumeDirtyChunks(MAX_DIRTY_CHUNKS_PER_FRAME);
      for (let i = 0; i < dirty.length; i += 1) {
        const idx = dirty[i];
        if (idx !== undefined) {
          this.rebuildChunk(sim, idx);
        }
      }
    }

    // 2. React to explosion events for dynamic point-light flash
    if (events) {
      for (let i = 0; i < events.length; i += 1) {
        const ev = events[i];
        if (ev?.type === "explosion") {
          this.triggerExplosionFlash(ev.pos, ev.radius);
        }
      }
    }

    // 3. Decay dynamic explosion point light and disable completely when idle
    if (this.explosionFlashIntensity > 0.01) {
      this.explosionFlashIntensity = Math.max(
        0,
        this.explosionFlashIntensity - Math.max(0, dtSeconds) * 11.5,
      );
      if (this.explosionFlashIntensity <= 0.01) {
        this.explosionFlashIntensity = 0;
        this.explosionLight.intensity = 0;
        this.explosionLight.setEnabled(false);
      } else {
        this.explosionLight.intensity = this.explosionFlashIntensity;
        this.explosionLight.setEnabled(true);
      }
    }

    // 4. Shared accent light: blowtorch spark glow OR alarm strobe (disabled when idle)
    if (sim.blowtorchActive) {
      const eye = sim.getPlayerEyePos();
      const dir = lookDirection(sim.player.yaw, sim.player.pitch);
      this.accentLight.position.set(eye.x + dir.x * 1.6, eye.y + dir.y * 1.6, eye.z + dir.z * 1.6);
      this.accentLight.diffuse.set(0.45, 0.85, 1.0);
      this.accentLight.intensity = 2.6 + Math.sin(visualPhase * 28) * 0.45;
      this.accentLight.setEnabled(true);
    } else if (sim.phase === "alarm" && sim.mode === "playing") {
      const pulse = 0.5 + 0.5 * Math.sin(visualPhase * 7.5);
      if (pulse > 0.12) {
        this.accentLight.position.set(sim.player.x, sim.player.y + 4.5, sim.player.z);
        this.accentLight.diffuse.set(1.0, 0.16, 0.14);
        this.accentLight.intensity = pulse * 1.8;
        this.accentLight.setEnabled(true);
      } else {
        this.accentLight.intensity = 0;
        this.accentLight.setEnabled(false);
      }
    } else if (this.accentLight.isEnabled()) {
      this.accentLight.intensity = 0;
      this.accentLight.setEnabled(false);
    }

    // 5. Escape zone ring pulse (brightens & raises beacon ring once all required targets are secured)
    let canEscape = sim.mode === "playing";
    for (let i = 0; i < sim.targets.length; i += 1) {
      const target = sim.targets[i];
      if (target && target.required && !target.collected) {
        canEscape = false;
        break;
      }
    }
    const escapePulse = 0.5 + 0.5 * Math.sin(visualPhase * (canEscape ? 6.0 : 2.2));
    this.escapeRingMat.alpha = canEscape ? 0.68 + escapePulse * 0.28 : 0.34 + escapePulse * 0.16;
    this.escapeBeaconRing.setEnabled(canEscape);
    if (canEscape) {
      this.escapeBeaconRing.position.y = 3.0 + Math.sin(visualPhase * 4.0) * 0.35;
      const bScale = 0.92 + escapePulse * 0.18;
      this.escapeBeaconRing.scaling.set(bScale, 1, bScale);
    }

    // 6. Final-15s overhead sweeping red security searchlight cone
    const showSearchlight =
      sim.phase === "alarm" && sim.mode === "playing" && sim.alarmTimeRemaining <= 15;
    this.searchlightCone.setEnabled(showSearchlight);
    if (showSearchlight) {
      const angle = sim.searchlightAngle;
      this.searchlightPivot.rotation.set(
        Math.sin(angle) * 0.44,
        angle * 0.65,
        Math.cos(angle) * 0.44,
      );
      this.searchlightMat.alpha = 0.18 + 0.08 * Math.sin(visualPhase * 10);
    }
  }

  getActiveLightCount(): number {
    let count = 0;
    if (this.hemiLight.isEnabled()) count += 1;
    if (this.sunLight.isEnabled()) count += 1;
    if (this.explosionLight.isEnabled()) count += 1;
    if (this.accentLight.isEnabled()) count += 1;
    return count;
  }

  resetVisualPhase(): void {
    this.explosionFlashIntensity = 0;
    this.explosionLight.intensity = 0;
    this.explosionLight.setEnabled(false);
    this.accentLight.intensity = 0;
    this.accentLight.setEnabled(false);
  }

  dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;

    this.clearMissionDecor();
    this.disposeEscapeVanVisual();

    for (const mesh of this.opaqueChunks) {
      mesh.dispose();
    }
    this.opaqueChunks.length = 0;

    for (let i = 0; i < this.glassChunks.length; i += 1) {
      this.glassChunks[i]?.dispose();
      this.glassChunks[i] = null;
    }

    this.groundSkirt.dispose();
    this.waterPlane.dispose();
    this.waterBedPlane.dispose();
    this.horizonTrunkMesh.dispose();
    this.horizonCrownMesh.dispose();
    this.escapeRing.dispose();
    this.escapeBeaconRing.dispose();
    this.escapeRoot.dispose();
    this.searchlightCone.dispose();
    this.searchlightPivot.dispose();
    this.decorRoot.dispose();

    this.opaqueChunkMat.dispose();
    this.glassChunkMat.dispose();
    this.groundSkirtMat.dispose();
    this.waterMat.dispose();
    this.waterBedMat.dispose();
    this.escapeRingMat.dispose();
    this.searchlightMat.dispose();
    this.fallbackVanBodyMat.dispose();
    this.fallbackVanTrimMat.dispose();
    this.horizonTrunkMat.dispose();
    this.horizonCrownMat.dispose();

    this.hemiLight.dispose();
    this.sunLight.dispose();
    this.explosionLight.dispose();
    this.accentLight.dispose();
  }
}
