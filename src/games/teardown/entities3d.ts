import { VertexBuffer } from "@babylonjs/core/Buffers/buffer";
import type { UniversalCamera } from "@babylonjs/core/Cameras/universalCamera";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { Matrix, Quaternion, Vector3 } from "@babylonjs/core/Maths/math.vector";
import { CreateBox } from "@babylonjs/core/Meshes/Builders/boxBuilder";
import { CreateCylinder } from "@babylonjs/core/Meshes/Builders/cylinderBuilder";
import { CreatePolyhedron } from "@babylonjs/core/Meshes/Builders/polyhedronBuilder";
import { CreateSphere } from "@babylonjs/core/Meshes/Builders/sphereBuilder";
import { CreateTorus } from "@babylonjs/core/Meshes/Builders/torusBuilder";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import "@babylonjs/core/Meshes/thinInstanceMesh";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import type { Scene } from "@babylonjs/core/scene";
import { lookDirection, nextLcgState, randomFromLcg } from "../../shared/gameMath.ts";
import type { ModelInstance } from "../../shared/modelAssets.ts";
import {
  MAX_DEBRIS_PARTICLES,
  MAX_FX_PARTICLES,
  MAX_PLACED_PLANKS,
  MAX_SPRAY_MARKS,
  VOXEL_SIZE,
} from "./constants.ts";
import type { TeardownModelCatalog } from "./modelCatalog.ts";
import { type TeardownSimulation } from "./simulation.ts";
import type {
  HeistTargetState,
  PropaneTankState,
  SimEvent,
  TeardownModelId,
  ToolId,
  Vec3,
  VehicleKind,
} from "./types.ts";

interface ToolViewPose {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly rotX: number;
  readonly rotY: number;
  readonly rotZ: number;
  readonly scale: number;
}

const TOOL_VIEW_POSES: Readonly<Record<ToolId, ToolViewPose>> = {
  sledgehammer: { x: 0.36, y: -0.34, z: 0.62, rotX: 0.14, rotY: -0.22, rotZ: 0.12, scale: 0.86 },
  "spray-can": { x: 0.3, y: -0.26, z: 0.5, rotX: 0.08, rotY: -0.15, rotZ: 0.05, scale: 0.92 },
  shotgun: { x: 0.3, y: -0.26, z: 0.58, rotX: 0.02, rotY: -0.06, rotZ: 0.0, scale: 0.88 },
  blowtorch: { x: 0.33, y: -0.32, z: 0.56, rotX: 0.06, rotY: -0.14, rotZ: 0.04, scale: 0.9 },
  "plank-gun": { x: 0.34, y: -0.28, z: 0.58, rotX: 0.08, rotY: -0.14, rotZ: 0.04, scale: 1.0 },
  "pipe-bomb": { x: 0.28, y: -0.24, z: 0.48, rotX: 0.18, rotY: -0.24, rotZ: 0.12, scale: 0.92 },
  extinguisher: { x: 0.36, y: -0.38, z: 0.6, rotX: 0.04, rotY: -0.18, rotZ: 0.02, scale: 0.86 },
};

const TOOL_MODEL_IDS: Readonly<Partial<Record<ToolId, TeardownModelId>>> = {
  sledgehammer: "sledgehammer",
  "spray-can": "spray-can",
  shotgun: "shotgun",
  blowtorch: "blowtorch",
  "pipe-bomb": "pipe-bomb",
  extinguisher: "extinguisher",
};

const ALL_TOOL_IDS: readonly ToolId[] = [
  "sledgehammer",
  "spray-can",
  "shotgun",
  "blowtorch",
  "plank-gun",
  "pipe-bomb",
  "extinguisher",
];

const MAX_THROWN_BOMBS = 16;
const UP_VEC = new Vector3(0, 1, 0);
const FWD_VEC = new Vector3(0, 0, 1);

interface VehicleVisual {
  readonly id: string;
  readonly kind: VehicleKind;
  readonly root: TransformNode;
  readonly bodyRoot: TransformNode;
  readonly headlightGlow: Mesh;
  model: ModelInstance | null;
  fallback: TransformNode | null;
}

interface TargetVisual {
  readonly id: string;
  readonly required: boolean;
  readonly root: TransformNode;
  readonly halo: Mesh;
  readonly beacon: Mesh;
  model: ModelInstance | null;
  fallback: TransformNode | null;
  readonly alarmRoot: TransformNode | null;
  readonly alarmLed: Mesh | null;
  alarmModel: ModelInstance | null;
  alarmFallback: Mesh | null;
  readonly wireMesh: Mesh | null;
}

interface PropaneVisual {
  readonly id: string;
  readonly root: TransformNode;
  readonly fuseGlow: Mesh;
  model: ModelInstance | null;
  fallback: TransformNode | null;
}

interface BombVisual {
  readonly root: TransformNode;
  readonly fuseOrb: Mesh;
  model: ModelInstance | null;
  fallback: Mesh | null;
}

interface DebrisSlot {
  active: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  rx: number;
  ry: number;
  vrx: number;
  vry: number;
  size: number;
  r: number;
  g: number;
  b: number;
  life: number;
  maxLife: number;
}

interface FxSlot {
  active: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  size: number;
  growRate: number;
  r: number;
  g: number;
  b: number;
  a: number;
  life: number;
  maxLife: number;
}

function createSolidMat(
  name: string,
  scene: Scene,
  diffuse: Color3,
  maxLights: number,
  emissive?: Color3,
): StandardMaterial {
  const mat = new StandardMaterial(name, scene);
  mat.diffuseColor = diffuse;
  mat.specularColor = new Color3(0.08, 0.08, 0.08);
  mat.maxSimultaneousLights = maxLights;
  if (emissive) {
    mat.emissiveColor = emissive;
  }
  return mat;
}

function createUnlitMat(name: string, scene: Scene, emissive: Color3, alpha = 1): StandardMaterial {
  const mat = new StandardMaterial(name, scene);
  mat.disableLighting = true;
  mat.emissiveColor = emissive;
  mat.alpha = alpha;
  return mat;
}

function createSprayChevronMesh(name: string, scene: Scene, mat: StandardMaterial): Mesh {
  // Crisp flat directional heist arrow lying in XZ plane pointing along +Z (y = 0, front-facing +Y)
  // Built from 3 quads (stem + left wing + right wing) = 6 triangles with verified Babylon LH +Y winding
  const positions = new Float32Array([
    // Stem quad: x [-0.07..0.07], z [-0.36..0.12]
    -0.07, 0, -0.36, 0.07, 0, -0.36, 0.07, 0, 0.12, -0.07, 0, -0.36, 0.07, 0, 0.12, -0.07, 0, 0.12,
    // Arrowhead triangle: tip at (0, 0, 0.42), wings at (-0.28, 0, 0.08) and (0.28, 0, 0.08)
    -0.28, 0, 0.08, 0.28, 0, 0.08, 0, 0, 0.42,
  ]);
  const normals = new Float32Array(positions.length);
  for (let i = 0; i < normals.length; i += 3) {
    normals[i] = 0;
    normals[i + 1] = 1;
    normals[i + 2] = 0;
  }

  const mesh = new Mesh(name, scene);
  mesh.setVerticesData(VertexBuffer.PositionKind, positions, false);
  mesh.setVerticesData(VertexBuffer.NormalKind, normals, false);
  mesh.isUnIndexed = true;
  mesh.material = mat;
  mesh.isPickable = false;
  return mesh;
}

export class TeardownEntities3D {
  private readonly scene: Scene;
  private readonly models: TeardownModelCatalog;

  // Shared materials
  private readonly materials: StandardMaterial[] = [];
  private readonly plankMat: StandardMaterial;
  private readonly ghostValidMat: StandardMaterial;
  private readonly ghostInvalidMat: StandardMaterial;
  private readonly requiredBeaconMat: StandardMaterial;
  private readonly optionalBeaconMat: StandardMaterial;
  private readonly alarmLedMat: StandardMaterial;
  private readonly alarmWireMat: StandardMaterial;
  private readonly sprayMat: StandardMaterial;
  private readonly debrisMat: StandardMaterial;
  private readonly fxMat: StandardMaterial;
  private readonly flameMat: StandardMaterial;
  private readonly muzzleFlashMat: StandardMaterial;
  private readonly headlightMat: StandardMaterial;
  private readonly fallbackYellowMat: StandardMaterial;
  private readonly fallbackRedMat: StandardMaterial;
  private readonly fallbackSteelMat: StandardMaterial;
  private readonly fallbackWoodMat: StandardMaterial;

  // First-person camera viewmodel rig
  private readonly viewmodelRoot: TransformNode;
  private readonly toolNodes = new Map<ToolId, TransformNode>();
  private readonly toolModels = new Map<ToolId, ModelInstance | null>();
  private readonly toolFallbacks = new Map<ToolId, TransformNode | null>();
  private readonly torchFlameCone: Mesh;
  private readonly shotgunFlash: Mesh;
  private attachedCamera: UniversalCamera | null = null;
  private lastSelectedTool: ToolId | null = null;
  private equipPopTimer = 0;

  // Mission entity visuals
  private vehicleVisuals: VehicleVisual[] = [];
  private targetVisuals: TargetVisual[] = [];
  private propaneVisuals: PropaneVisual[] = [];
  private readonly bombPool: BombVisual[] = [];

  // Placed planks pool + ghost preview
  private readonly plankPool: Mesh[] = [];
  private readonly ghostPlank: Mesh;
  private readonly anchorPin: Mesh;
  private lastPlankWorldRev = -1;
  private lastPlankCount = -1;
  private lastPlankTailId = -1;

  // ThinInstance pools: Spray arrows/dots, Debris cubes, FX particles
  private readonly sprayArrowMesh: Mesh;
  private readonly sprayDotMesh: Mesh;
  private readonly sprayArrowMatrices = new Float32Array(MAX_SPRAY_MARKS * 16);
  private readonly sprayDotMatrices = new Float32Array(MAX_SPRAY_MARKS * 16);
  private lastSprayWorldRev = -1;
  private lastSprayCount = -1;
  private lastSprayTailId = -1;

  private readonly debrisMesh: Mesh;
  private readonly debrisSlots: DebrisSlot[] = [];
  private readonly debrisMatrices = new Float32Array(MAX_DEBRIS_PARTICLES * 16);
  private readonly debrisColors = new Float32Array(MAX_DEBRIS_PARTICLES * 4);
  private debrisCursor = 0;
  private activeDebrisCount = 0;
  private debrisDirty = false;

  private readonly fxMesh: Mesh;
  private readonly fxSlots: FxSlot[] = [];
  private readonly fxMatrices = new Float32Array(MAX_FX_PARTICLES * 16);
  private readonly fxColors = new Float32Array(MAX_FX_PARTICLES * 4);
  private fxCursor = 0;
  private activeFxCount = 0;
  private fxDirty = false;
  private fireFxAccum = 0;
  private toolFxAccum = 0;
  private rngState = 0x243f6a88;

  private lastWorldRevision = -1;
  private disposed = false;

  // Pre-allocated scratch math objects (zero per-frame heap churn)
  private readonly scratchA = new Vector3();
  private readonly scratchB = new Vector3();
  private readonly scratchDelta = new Vector3();
  private readonly scratchMid = new Vector3();
  private readonly scratchDir = new Vector3();
  private readonly scratchNormal = new Vector3();
  private readonly scratchRight = new Vector3();
  private readonly scratchForward = new Vector3();
  private readonly scratchScale = new Vector3();
  private readonly scratchQuat = new Quaternion();
  private readonly scratchQuat2 = new Quaternion();
  private readonly scratchMat = new Matrix();

  constructor(scene: Scene, models: TeardownModelCatalog) {
    this.scene = scene;
    this.models = models;

    const track = <T extends StandardMaterial>(m: T): T => {
      this.materials.push(m);
      return m;
    };

    this.plankMat = track(
      createSolidMat("teardownPlankMat", scene, new Color3(0.73, 0.53, 0.31), 4),
    );
    this.ghostValidMat = track(
      createUnlitMat("teardownPlankGhostValidMat", scene, new Color3(0.18, 0.85, 0.78), 0.5),
    );
    this.ghostValidMat.freeze();
    this.ghostInvalidMat = track(
      createUnlitMat("teardownPlankGhostInvalidMat", scene, new Color3(0.92, 0.22, 0.24), 0.52),
    );
    this.ghostInvalidMat.freeze();
    this.requiredBeaconMat = track(
      createUnlitMat("teardownReqBeaconMat", scene, new Color3(0.98, 0.82, 0.14), 0.85),
    );
    this.requiredBeaconMat.freeze();
    this.optionalBeaconMat = track(
      createUnlitMat("teardownOptBeaconMat", scene, new Color3(0.88, 0.93, 0.98), 0.78),
    );
    this.optionalBeaconMat.freeze();
    this.alarmLedMat = track(
      createUnlitMat("teardownAlarmLedMat", scene, new Color3(1.0, 0.14, 0.14), 1),
    );
    this.alarmWireMat = track(
      createUnlitMat("teardownAlarmWireMat", scene, new Color3(0.98, 0.32, 0.16), 0.92),
    );
    this.alarmWireMat.freeze();
    this.sprayMat = track(
      createUnlitMat("teardownSprayMat", scene, new Color3(0.96, 0.83, 0.11), 0.95),
    );
    this.sprayMat.backFaceCulling = false;
    this.sprayMat.freeze();

    this.debrisMat = track(createSolidMat("teardownDebrisMat", scene, Color3.White(), 4));
    this.fxMat = track(createUnlitMat("teardownFxMat", scene, Color3.White(), 0.86));
    this.fxMat.freeze();
    this.flameMat = track(
      createUnlitMat("teardownTorchFlameMat", scene, new Color3(0.38, 0.86, 1.0), 0.88),
    );
    this.flameMat.freeze();
    this.muzzleFlashMat = track(
      createUnlitMat("teardownMuzzleFlashMat", scene, new Color3(1.0, 0.82, 0.32), 0.92),
    );
    this.muzzleFlashMat.freeze();
    this.headlightMat = track(
      createUnlitMat("teardownHeadlightMat", scene, new Color3(1.0, 0.95, 0.76), 0.85),
    );
    this.headlightMat.freeze();
    this.fallbackYellowMat = track(
      createSolidMat("teardownFallbackYellowMat", scene, new Color3(0.92, 0.72, 0.14), 4),
    );
    this.fallbackRedMat = track(
      createSolidMat("teardownFallbackRedMat", scene, new Color3(0.82, 0.18, 0.16), 4),
    );
    this.fallbackSteelMat = track(
      createSolidMat("teardownFallbackSteelMat", scene, new Color3(0.32, 0.36, 0.42), 4),
    );
    this.fallbackWoodMat = track(
      createSolidMat("teardownFallbackWoodMat", scene, new Color3(0.62, 0.42, 0.24), 4),
    );

    // 1. First-person tool viewmodel rig
    this.viewmodelRoot = new TransformNode("teardownViewmodelRoot", scene);
    this.torchFlameCone = CreateCylinder(
      "teardownTorchFlame",
      { diameterTop: 0.01, diameterBottom: 0.09, height: 0.28, tessellation: 8 },
      scene,
    );
    this.torchFlameCone.material = this.flameMat;
    this.torchFlameCone.isPickable = false;
    this.torchFlameCone.setEnabled(false);

    this.shotgunFlash = CreatePolyhedron("teardownShotgunFlash", { type: 1, size: 0.11 }, scene);
    this.shotgunFlash.material = this.muzzleFlashMat;
    this.shotgunFlash.isPickable = false;
    this.shotgunFlash.setEnabled(false);

    for (const toolId of ALL_TOOL_IDS) {
      const node = new TransformNode(`teardownTool_${toolId}`, scene);
      node.parent = this.viewmodelRoot;
      node.setEnabled(false);
      this.toolNodes.set(toolId, node);
      this.toolModels.set(toolId, null);
      this.toolFallbacks.set(toolId, null);
    }
    this.buildToolViewmodels();

    // 2. Placed planks pool (24 reused meshes) + ghost preview + anchor pin
    for (let i = 0; i < MAX_PLACED_PLANKS; i += 1) {
      const plank = CreateBox(`teardownPlank_${String(i)}`, { size: 1 }, scene);
      plank.material = this.plankMat;
      plank.isPickable = false;
      plank.setEnabled(false);
      this.plankPool.push(plank);
    }

    this.ghostPlank = CreateBox("teardownPlankGhost", { size: 1 }, scene);
    this.ghostPlank.material = this.ghostValidMat;
    this.ghostPlank.isPickable = false;
    this.ghostPlank.setEnabled(false);

    this.anchorPin = CreateSphere("teardownPlankAnchorPin", { diameter: 0.22, segments: 8 }, scene);
    this.anchorPin.material = this.ghostValidMat;
    this.anchorPin.isPickable = false;
    this.anchorPin.setEnabled(false);

    // 3. Thrown pipe bombs pool
    for (let i = 0; i < MAX_THROWN_BOMBS; i += 1) {
      const root = new TransformNode(`teardownBomb_${String(i)}`, scene);
      const fuseOrb = CreateSphere(
        `teardownBombFuse_${String(i)}`,
        { diameter: 0.12, segments: 6 },
        scene,
      );
      fuseOrb.parent = root;
      fuseOrb.position.set(0, 0.18, 0.16);
      fuseOrb.material = this.alarmLedMat;
      fuseOrb.isPickable = false;
      root.setEnabled(false);
      this.bombPool.push({ root, fuseOrb, model: null, fallback: null });
    }
    this.buildBombPoolVisuals();

    // 4. Spray paint ThinInstance meshes (arrows + round dots)
    this.sprayArrowMesh = createSprayChevronMesh("teardownSprayArrows", scene, this.sprayMat);
    this.sprayArrowMesh.thinInstanceSetBuffer("matrix", this.sprayArrowMatrices, 16, false);
    this.sprayArrowMesh.thinInstanceCount = 0;

    this.sprayDotMesh = CreateCylinder(
      "teardownSprayDots",
      { diameter: 0.42, height: 0.02, tessellation: 10 },
      scene,
    );
    this.sprayDotMesh.material = this.sprayMat;
    this.sprayDotMesh.isPickable = false;
    this.sprayDotMesh.thinInstanceSetBuffer("matrix", this.sprayDotMatrices, 16, false);
    this.sprayDotMesh.thinInstanceCount = 0;

    // 5. Tumbling voxel debris ThinInstance pool
    this.debrisMesh = CreateBox("teardownDebrisPool", { size: 1 }, scene);
    this.debrisMesh.material = this.debrisMat;
    this.debrisMesh.isPickable = false;
    this.debrisMesh.thinInstanceSetBuffer("matrix", this.debrisMatrices, 16, false);
    this.debrisMesh.thinInstanceSetBuffer("color", this.debrisColors, 4, false);
    this.debrisMesh.thinInstanceCount = 0;

    for (let i = 0; i < MAX_DEBRIS_PARTICLES; i += 1) {
      this.debrisSlots.push({
        active: false,
        x: 0,
        y: 0,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        rx: 0,
        ry: 0,
        vrx: 0,
        vry: 0,
        size: 0.25,
        r: 0.6,
        g: 0.3,
        b: 0.2,
        life: 0,
        maxLife: 1,
      });
    }

    // 6. FX particles ThinInstance pool (fire, smoke, sparks, fireball, foam)
    this.fxMesh = CreatePolyhedron("teardownFxPool", { type: 1, size: 0.5 }, scene);
    this.fxMesh.material = this.fxMat;
    this.fxMesh.isPickable = false;
    this.fxMesh.thinInstanceSetBuffer("matrix", this.fxMatrices, 16, false);
    this.fxMesh.thinInstanceSetBuffer("color", this.fxColors, 4, false);
    this.fxMesh.thinInstanceCount = 0;

    for (let i = 0; i < MAX_FX_PARTICLES; i += 1) {
      this.fxSlots.push({
        active: false,
        x: 0,
        y: 0,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        size: 0.3,
        growRate: 0.4,
        r: 1,
        g: 0.6,
        b: 0.2,
        a: 1,
        life: 0,
        maxLife: 1,
      });
    }
  }

  private nextRand(): number {
    this.rngState = nextLcgState(this.rngState);
    return randomFromLcg(this.rngState);
  }

  private buildToolViewmodels(): void {
    for (const toolId of ALL_TOOL_IDS) {
      const parentNode = this.toolNodes.get(toolId);
      if (!parentNode) continue;

      const oldModel = this.toolModels.get(toolId);
      if (oldModel) {
        oldModel.dispose();
        this.toolModels.set(toolId, null);
      }
      const oldFallback = this.toolFallbacks.get(toolId);
      if (oldFallback) {
        oldFallback.dispose(false, false);
        this.toolFallbacks.set(toolId, null);
      }

      const modelId = TOOL_MODEL_IDS[toolId];
      if (modelId) {
        const inst = this.models.instantiate(modelId, { namePrefix: `vm_${toolId}` });
        if (inst) {
          inst.root.parent = parentNode;
          inst.root.position.set(0, 0, 0);
          this.toolModels.set(toolId, inst);
          continue;
        }
      }

      // Procedural fallback (and bespoke Plank Gun nailed-board + steel nailer rig!)
      const fb = new TransformNode(`vmFallback_${toolId}`, this.scene);
      fb.parent = parentNode;

      if (toolId === "plank-gun") {
        const board = CreateBox(
          "vmPlankBoard",
          { width: 0.14, height: 0.045, depth: 0.62 },
          this.scene,
        );
        board.parent = fb;
        board.position.set(0, 0.02, 0.18);
        board.material = this.plankMat;
        board.isPickable = false;

        const bracket = CreateBox(
          "vmPlankBracket",
          { width: 0.17, height: 0.09, depth: 0.22 },
          this.scene,
        );
        bracket.parent = fb;
        bracket.position.set(0, -0.02, 0.02);
        bracket.material = this.fallbackSteelMat;
        bracket.isPickable = false;

        const sight = CreateBox(
          "vmPlankSight",
          { width: 0.06, height: 0.04, depth: 0.12 },
          this.scene,
        );
        sight.parent = fb;
        sight.position.set(0, 0.065, 0.08);
        sight.material = this.fallbackYellowMat;
        sight.isPickable = false;
      } else {
        const shaft = CreateBox(
          `vmShaft_${toolId}`,
          { width: 0.09, height: 0.11, depth: 0.56 },
          this.scene,
        );
        shaft.parent = fb;
        shaft.position.set(0, 0, 0.18);
        shaft.material =
          toolId === "sledgehammer"
            ? this.fallbackWoodMat
            : toolId === "spray-can"
              ? this.fallbackYellowMat
              : toolId === "extinguisher" || toolId === "pipe-bomb"
                ? this.fallbackRedMat
                : this.fallbackSteelMat;
        shaft.isPickable = false;
      }
      this.toolFallbacks.set(toolId, fb);
    }

    // Attach blowtorch flame tip and shotgun muzzle flash cleanly to their tool nodes
    const torchNode = this.toolNodes.get("blowtorch");
    if (torchNode) {
      this.torchFlameCone.parent = torchNode;
      this.torchFlameCone.position.set(0, 0.18, 0.44);
      this.torchFlameCone.rotation.set(Math.PI * 0.5, 0, 0);
    }
    const shotgunNode = this.toolNodes.get("shotgun");
    if (shotgunNode) {
      this.shotgunFlash.parent = shotgunNode;
      this.shotgunFlash.position.set(0, 0.06, 0.64);
    }
  }

  private buildBombPoolVisuals(): void {
    for (let i = 0; i < this.bombPool.length; i += 1) {
      const slot = this.bombPool[i];
      if (!slot) continue;
      if (slot.model) {
        slot.model.dispose();
        slot.model = null;
      }
      if (slot.fallback) {
        slot.fallback.dispose();
        slot.fallback = null;
      }

      const inst = this.models.instantiate("pipe-bomb", { namePrefix: `thrownBomb_${String(i)}` });
      if (inst) {
        inst.root.parent = slot.root;
        inst.root.position.set(0, 0, 0);
        slot.model = inst;
      } else {
        const cyl = CreateCylinder(
          `thrownBombFb_${String(i)}`,
          { diameter: 0.16, height: 0.42, tessellation: 8 },
          this.scene,
        );
        cyl.parent = slot.root;
        cyl.rotation.x = Math.PI * 0.5;
        cyl.material = this.fallbackSteelMat;
        cyl.isPickable = false;
        slot.fallback = cyl;
      }
    }
  }

  private disposeMissionEntities(): void {
    for (const v of this.vehicleVisuals) {
      v.model?.dispose();
      v.fallback?.dispose(false, false);
      v.headlightGlow.dispose();
      v.bodyRoot.dispose();
      v.root.dispose();
    }
    this.vehicleVisuals = [];

    for (const t of this.targetVisuals) {
      t.model?.dispose();
      t.fallback?.dispose(false, false);
      t.halo.dispose();
      t.beacon.dispose();
      t.root.dispose();
      t.alarmModel?.dispose();
      t.alarmFallback?.dispose();
      t.alarmLed?.dispose();
      t.alarmRoot?.dispose();
      t.wireMesh?.dispose();
    }
    this.targetVisuals = [];

    for (const p of this.propaneVisuals) {
      p.model?.dispose();
      p.fallback?.dispose(false, false);
      p.fuseGlow.dispose();
      p.root.dispose();
    }
    this.propaneVisuals = [];
  }

  private buildVehicleVisual(
    id: string,
    kind: VehicleKind,
    halfWidth: number,
    halfLength: number,
    height: number,
  ): VehicleVisual {
    const root = new TransformNode(`vehicle_${id}`, this.scene);
    const bodyRoot = new TransformNode(`vehicleBody_${id}`, this.scene);
    bodyRoot.parent = root;

    const headlightGlow = CreateBox(
      `vehicleHeadlight_${id}`,
      { width: halfWidth * 1.45, height: 0.22, depth: 0.08 },
      this.scene,
    );
    headlightGlow.parent = bodyRoot;
    headlightGlow.position.set(0, height * 0.36, halfLength + 0.05);
    headlightGlow.material = this.headlightMat;
    headlightGlow.isPickable = false;
    headlightGlow.setEnabled(false);

    const visual: VehicleVisual = {
      id,
      kind,
      root,
      bodyRoot,
      headlightGlow,
      model: null,
      fallback: null,
    };
    this.attachVehicleMesh(visual, halfWidth, halfLength, height);
    return visual;
  }

  private attachVehicleMesh(
    visual: VehicleVisual,
    halfWidth: number,
    halfLength: number,
    height: number,
  ): void {
    visual.model?.dispose();
    visual.model = null;
    visual.fallback?.dispose(false, false);
    visual.fallback = null;

    const inst = this.models.instantiate(visual.kind, { namePrefix: `veh_${visual.id}` });
    if (inst) {
      inst.root.parent = visual.bodyRoot;
      inst.root.position.set(0, 0, 0);
      visual.model = inst;
      return;
    }

    const fb = new TransformNode(`vehFb_${visual.id}`, this.scene);
    fb.parent = visual.bodyRoot;
    const chassis = CreateBox(
      `vehFbChassis_${visual.id}`,
      { width: halfWidth * 1.9, height: height * 0.72, depth: halfLength * 1.92 },
      this.scene,
    );
    chassis.parent = fb;
    chassis.position.set(0, height * 0.48, 0);
    chassis.material = visual.kind === "dump-truck" ? this.fallbackYellowMat : this.fallbackRedMat;
    chassis.isPickable = false;
    visual.fallback = fb;
  }

  private buildTargetVisual(target: HeistTargetState): TargetVisual {
    const root = new TransformNode(`target_${target.id}`, this.scene);
    root.position.set(target.pos.x, target.pos.y, target.pos.z);

    const beaconMat = target.required ? this.requiredBeaconMat : this.optionalBeaconMat;
    const halo = CreateTorus(
      `targetHalo_${target.id}`,
      { diameter: 1.38, thickness: 0.09, tessellation: 18 },
      this.scene,
    );
    halo.parent = root;
    halo.position.set(0, 0.12, 0);
    halo.material = beaconMat;
    halo.isPickable = false;

    const beacon = CreatePolyhedron(
      `targetBeacon_${target.id}`,
      { type: 1, size: target.required ? 0.22 : 0.16 },
      this.scene,
    );
    beacon.parent = root;
    beacon.position.set(0, 1.55, 0);
    beacon.material = beaconMat;
    beacon.isPickable = false;

    let alarmRoot: TransformNode | null = null;
    let alarmLed: Mesh | null = null;
    let wireMesh: Mesh | null = null;

    if (target.alarmBoxPos) {
      alarmRoot = new TransformNode(`alarm_${target.id}`, this.scene);
      alarmRoot.position.set(target.alarmBoxPos.x, target.alarmBoxPos.y, target.alarmBoxPos.z);

      alarmLed = CreateSphere(`alarmLed_${target.id}`, { diameter: 0.18, segments: 6 }, this.scene);
      alarmLed.parent = alarmRoot;
      alarmLed.position.set(0, 0.18, 0);
      alarmLed.material = this.alarmLedMat;
      alarmLed.isPickable = false;

      // Emissive security wire connecting target terminal to its wall-mounted alarm box
      wireMesh = CreateBox(`alarmWire_${target.id}`, { size: 1 }, this.scene);
      wireMesh.material = this.alarmWireMat;
      wireMesh.isPickable = false;
      this.orientBoxBetween(
        wireMesh,
        target.pos.x,
        target.pos.y + 0.58,
        target.pos.z,
        target.alarmBoxPos.x,
        target.alarmBoxPos.y,
        target.alarmBoxPos.z,
        0.045,
        0.045,
      );
    }

    const visual: TargetVisual = {
      id: target.id,
      required: target.required,
      root,
      halo,
      beacon,
      model: null,
      fallback: null,
      alarmRoot,
      alarmLed,
      alarmModel: null,
      alarmFallback: null,
      wireMesh,
    };
    this.attachTargetMeshes(visual);
    return visual;
  }

  private attachTargetMeshes(visual: TargetVisual): void {
    visual.model?.dispose();
    visual.model = null;
    visual.fallback?.dispose(false, false);
    visual.fallback = null;

    const inst = this.models.instantiate("heist-target", { namePrefix: `tgt_${visual.id}` });
    if (inst) {
      inst.root.parent = visual.root;
      inst.root.position.set(0, 0, 0);
      visual.model = inst;
    } else {
      const fb = new TransformNode(`tgtFb_${visual.id}`, this.scene);
      fb.parent = visual.root;
      const box = CreateBox(
        `tgtFbBox_${visual.id}`,
        { width: 0.78, height: 0.96, depth: 0.62 },
        this.scene,
      );
      box.parent = fb;
      box.position.set(0, 0.48, 0);
      box.material = visual.required ? this.fallbackYellowMat : this.fallbackSteelMat;
      box.isPickable = false;
      visual.fallback = fb;
    }

    if (visual.alarmRoot) {
      visual.alarmModel?.dispose();
      visual.alarmModel = null;
      visual.alarmFallback?.dispose();
      visual.alarmFallback = null;

      const alarmInst = this.models.instantiate("alarm-box", { namePrefix: `alm_${visual.id}` });
      if (alarmInst) {
        alarmInst.root.parent = visual.alarmRoot;
        alarmInst.root.position.set(0, 0, 0);
        visual.alarmModel = alarmInst;
      } else {
        const box = CreateBox(
          `almFb_${visual.id}`,
          { width: 0.42, height: 0.48, depth: 0.28 },
          this.scene,
        );
        box.parent = visual.alarmRoot;
        box.material = this.fallbackSteelMat;
        box.isPickable = false;
        visual.alarmFallback = box;
      }
    }
  }

  private buildPropaneVisual(tank: PropaneTankState): PropaneVisual {
    const root = new TransformNode(`propane_${tank.id}`, this.scene);
    root.position.set(tank.x, tank.y, tank.z);

    const fuseGlow = CreateSphere(
      `propaneFuse_${tank.id}`,
      { diameter: 0.26, segments: 6 },
      this.scene,
    );
    fuseGlow.parent = root;
    fuseGlow.position.set(0, 1.18, 0);
    fuseGlow.material = this.muzzleFlashMat;
    fuseGlow.isPickable = false;
    fuseGlow.setEnabled(false);

    const visual: PropaneVisual = {
      id: tank.id,
      root,
      fuseGlow,
      model: null,
      fallback: null,
    };
    this.attachPropaneMesh(visual);
    return visual;
  }

  private attachPropaneMesh(visual: PropaneVisual): void {
    visual.model?.dispose();
    visual.model = null;
    visual.fallback?.dispose(false, false);
    visual.fallback = null;

    const inst = this.models.instantiate("propane-tank", { namePrefix: `prop_${visual.id}` });
    if (inst) {
      inst.root.parent = visual.root;
      inst.root.position.set(0, 0, 0);
      visual.model = inst;
      return;
    }

    const fb = new TransformNode(`propFb_${visual.id}`, this.scene);
    fb.parent = visual.root;
    const cyl = CreateCylinder(
      `propFbCyl_${visual.id}`,
      { diameter: 0.52, height: 1.08, tessellation: 10 },
      this.scene,
    );
    cyl.parent = fb;
    cyl.position.set(0, 0.54, 0);
    cyl.material = this.fallbackRedMat;
    cyl.isPickable = false;
    visual.fallback = fb;
  }

  private rebuildMissionEntities(sim: TeardownSimulation): void {
    this.disposeMissionEntities();
    this.lastPlankWorldRev = -1;
    this.lastPlankCount = -1;
    this.lastPlankTailId = -1;

    for (const v of sim.vehicles) {
      this.vehicleVisuals.push(
        this.buildVehicleVisual(v.id, v.kind, v.halfWidth, v.halfLength, v.height),
      );
    }
    for (const t of sim.targets) {
      this.targetVisuals.push(this.buildTargetVisual(t));
    }
    for (const p of sim.propaneTanks) {
      this.propaneVisuals.push(this.buildPropaneVisual(p));
    }
  }

  rebuildModels(): void {
    if (this.disposed) {
      return;
    }
    this.buildToolViewmodels();
    this.buildBombPoolVisuals();
    for (const v of this.vehicleVisuals) {
      const halfW = v.kind === "dump-truck" ? 1.35 : 1.02;
      const halfL = v.kind === "dump-truck" ? 2.7 : 2.05;
      const h = v.kind === "dump-truck" ? 2.45 : 1.45;
      this.attachVehicleMesh(v, halfW, halfL, h);
    }
    for (const t of this.targetVisuals) {
      this.attachTargetMeshes(t);
    }
    for (const p of this.propaneVisuals) {
      this.attachPropaneMesh(p);
    }
  }

  private orientBoxBetween(
    mesh: Mesh,
    ax: number,
    ay: number,
    az: number,
    bx: number,
    by: number,
    bz: number,
    width: number,
    thickness: number,
  ): void {
    this.scratchA.set(ax, ay, az);
    this.scratchB.set(bx, by, bz);
    this.scratchB.subtractToRef(this.scratchA, this.scratchDelta);
    const len = this.scratchDelta.length();
    if (len < 1e-4) {
      mesh.setEnabled(false);
      return;
    }

    this.scratchMid.set((ax + bx) * 0.5, (ay + by) * 0.5, (az + bz) * 0.5);
    this.scratchDelta.scaleToRef(1 / len, this.scratchDir);

    // Align local +Z along scratchDir while keeping local +Y upright whenever possible
    const dotUp = Math.abs(Vector3.Dot(this.scratchDir, UP_VEC));
    if (dotUp > 0.99) {
      Quaternion.FromUnitVectorsToRef(FWD_VEC, this.scratchDir, this.scratchQuat);
    } else {
      Vector3.CrossToRef(UP_VEC, this.scratchDir, this.scratchRight);
      this.scratchRight.normalize();
      Vector3.CrossToRef(this.scratchDir, this.scratchRight, this.scratchNormal);
      this.scratchNormal.normalize();
      Quaternion.RotationQuaternionFromAxisToRef(
        this.scratchRight,
        this.scratchNormal,
        this.scratchDir,
        this.scratchQuat,
      );
    }

    mesh.position.copyFrom(this.scratchMid);
    if (!mesh.rotationQuaternion) {
      mesh.rotationQuaternion = this.scratchQuat.clone();
    } else {
      mesh.rotationQuaternion.copyFrom(this.scratchQuat);
    }
    mesh.scaling.set(width, thickness, len);
    mesh.setEnabled(true);
  }

  private flushTransientParticles(): void {
    for (const slot of this.debrisSlots) {
      slot.active = false;
    }
    for (const slot of this.fxSlots) {
      slot.active = false;
    }
    this.activeDebrisCount = 0;
    this.activeFxCount = 0;
    this.debrisDirty = false;
    this.fxDirty = false;
    this.debrisMesh.thinInstanceCount = 0;
    this.fxMesh.thinInstanceCount = 0;
    this.lastSprayWorldRev = -1;
    this.lastSprayCount = -1;
    this.lastSprayTailId = -1;
    this.lastPlankWorldRev = -1;
    this.lastPlankCount = -1;
    this.lastPlankTailId = -1;
  }

  private spawnDebrisBurst(
    pos: Vec3,
    count: number,
    rgb: readonly [number, number, number],
    speedScale: number,
  ): void {
    const n = Math.min(28, Math.max(2, count));
    for (let i = 0; i < n; i += 1) {
      const slot = this.debrisSlots[this.debrisCursor];
      this.debrisCursor = (this.debrisCursor + 1) % MAX_DEBRIS_PARTICLES;
      if (!slot) continue;

      const angle = this.nextRand() * Math.PI * 2;
      const horiz = (1.6 + this.nextRand() * 4.8) * speedScale;
      const shade = 0.85 + this.nextRand() * 0.3;

      slot.active = true;
      slot.x = pos.x + (this.nextRand() - 0.5) * 0.8;
      slot.y = pos.y + (this.nextRand() - 0.5) * 0.6;
      slot.z = pos.z + (this.nextRand() - 0.5) * 0.8;
      slot.vx = Math.cos(angle) * horiz;
      slot.vy = (2.6 + this.nextRand() * 5.2) * speedScale;
      slot.vz = Math.sin(angle) * horiz;
      slot.rx = this.nextRand() * 6.28;
      slot.ry = this.nextRand() * 6.28;
      slot.vrx = (this.nextRand() - 0.5) * 12;
      slot.vry = (this.nextRand() - 0.5) * 12;
      slot.size = 0.16 + this.nextRand() * 0.24;
      slot.r = Math.min(1, rgb[0] * shade);
      slot.g = Math.min(1, rgb[1] * shade);
      slot.b = Math.min(1, rgb[2] * shade);
      slot.maxLife = 1.4 + this.nextRand() * 1.4;
      slot.life = slot.maxLife;
      this.debrisDirty = true;
    }
  }

  private spawnFxParticle(
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    size: number,
    growRate: number,
    r: number,
    g: number,
    b: number,
    maxLife: number,
  ): void {
    const slot = this.fxSlots[this.fxCursor];
    this.fxCursor = (this.fxCursor + 1) % MAX_FX_PARTICLES;
    if (!slot) return;

    slot.active = true;
    slot.x = x;
    slot.y = y;
    slot.z = z;
    slot.vx = vx;
    slot.vy = vy;
    slot.vz = vz;
    slot.size = size;
    slot.growRate = growRate;
    slot.r = r;
    slot.g = g;
    slot.b = b;
    slot.a = 0.92;
    slot.life = maxLife;
    slot.maxLife = maxLife;
    this.fxDirty = true;
  }

  private spawnExplosionFx(pos: Vec3, radius: number): void {
    // Incandescent core + orange fireballs
    const fireCount = Math.min(20, Math.round(8 + radius * 3));
    for (let i = 0; i < fireCount; i += 1) {
      const a = this.nextRand() * Math.PI * 2;
      const spd = 1.2 + this.nextRand() * radius * 1.4;
      const hot = this.nextRand() > 0.45;
      this.spawnFxParticle(
        pos.x + (this.nextRand() - 0.5) * 0.9,
        pos.y + (this.nextRand() - 0.5) * 0.7,
        pos.z + (this.nextRand() - 0.5) * 0.9,
        Math.cos(a) * spd,
        2.0 + this.nextRand() * 4.2,
        Math.sin(a) * spd,
        0.55 + this.nextRand() * 0.65,
        1.8,
        1.0,
        hot ? 0.86 : 0.42,
        hot ? 0.35 : 0.08,
        0.42 + this.nextRand() * 0.36,
      );
    }

    // Billowing dark Nordic charcoal smoke plumes
    const smokeCount = Math.min(16, Math.round(6 + radius * 2.5));
    for (let i = 0; i < smokeCount; i += 1) {
      const a = this.nextRand() * Math.PI * 2;
      const spd = 0.7 + this.nextRand() * 2.4;
      const grey = 0.16 + this.nextRand() * 0.16;
      this.spawnFxParticle(
        pos.x + (this.nextRand() - 0.5) * 1.1,
        pos.y + 0.3 + this.nextRand() * 0.8,
        pos.z + (this.nextRand() - 0.5) * 1.1,
        Math.cos(a) * spd,
        1.6 + this.nextRand() * 2.6,
        Math.sin(a) * spd,
        0.65 + this.nextRand() * 0.55,
        1.25,
        grey,
        grey * 0.96,
        grey * 0.94,
        1.0 + this.nextRand() * 0.9,
      );
    }
  }

  private processSimEvents(events: readonly SimEvent[]): void {
    for (let i = 0; i < events.length; i += 1) {
      const ev = events[i];
      if (!ev) continue;

      if (ev.type === "voxel-break") {
        this.spawnDebrisBurst(
          ev.pos,
          Math.min(24, Math.max(4, Math.ceil(ev.count * 0.7))),
          ev.rgb,
          1.0,
        );
        // Dust puff at break impact
        for (let k = 0; k < 3; k += 1) {
          this.spawnFxParticle(
            ev.pos.x + (this.nextRand() - 0.5) * 0.5,
            ev.pos.y + (this.nextRand() - 0.5) * 0.4,
            ev.pos.z + (this.nextRand() - 0.5) * 0.5,
            (this.nextRand() - 0.5) * 1.4,
            0.8 + this.nextRand() * 1.2,
            (this.nextRand() - 0.5) * 1.4,
            0.35,
            0.7,
            ev.rgb[0] * 0.8 + 0.15,
            ev.rgb[1] * 0.8 + 0.15,
            ev.rgb[2] * 0.8 + 0.15,
            0.55,
          );
        }
      } else if (ev.type === "explosion") {
        this.spawnExplosionFx(ev.pos, ev.radius);
        this.spawnDebrisBurst(ev.pos, 22, [0.55, 0.3, 0.2], 1.55);
      } else if (ev.type === "vehicle-ram") {
        this.spawnDebrisBurst(ev.pos, 14, [0.64, 0.32, 0.18], 0.9 + ev.intensity * 0.6);
      } else if (ev.type === "tool-use") {
        if (ev.tool === "blowtorch") {
          for (let k = 0; k < 4; k += 1) {
            this.spawnFxParticle(
              ev.pos.x,
              ev.pos.y,
              ev.pos.z,
              (this.nextRand() - 0.5) * 3.8,
              1.0 + this.nextRand() * 2.5,
              (this.nextRand() - 0.5) * 3.8,
              0.14,
              -0.1,
              1.0,
              0.78,
              0.28,
              0.32,
            );
          }
        } else if (ev.tool === "extinguisher") {
          for (let k = 0; k < 3; k += 1) {
            this.spawnFxParticle(
              ev.pos.x + (this.nextRand() - 0.5) * 0.35,
              ev.pos.y + (this.nextRand() - 0.5) * 0.3,
              ev.pos.z + (this.nextRand() - 0.5) * 0.35,
              (this.nextRand() - 0.5) * 1.2,
              0.5 + this.nextRand() * 0.9,
              (this.nextRand() - 0.5) * 1.2,
              0.32,
              0.8,
              0.88,
              0.95,
              0.98,
              0.55,
            );
          }
        } else if (ev.tool === "shotgun") {
          for (let k = 0; k < 5; k += 1) {
            this.spawnFxParticle(
              ev.pos.x + (this.nextRand() - 0.5) * 0.4,
              ev.pos.y + (this.nextRand() - 0.5) * 0.4,
              ev.pos.z + (this.nextRand() - 0.5) * 0.4,
              (this.nextRand() - 0.5) * 2.2,
              0.8 + this.nextRand() * 1.5,
              (this.nextRand() - 0.5) * 2.2,
              0.24,
              0.6,
              0.92,
              0.72,
              0.42,
              0.36,
            );
          }
        }
      } else if (ev.type === "fire-extinguished") {
        for (let k = 0; k < 6; k += 1) {
          this.spawnFxParticle(
            ev.pos.x + (this.nextRand() - 0.5) * 0.5,
            ev.pos.y + 0.2,
            ev.pos.z + (this.nextRand() - 0.5) * 0.5,
            (this.nextRand() - 0.5) * 1.2,
            1.2 + this.nextRand() * 1.4,
            (this.nextRand() - 0.5) * 1.2,
            0.35,
            0.9,
            0.85,
            0.92,
            0.96,
            0.65,
          );
        }
      }
    }
  }

  private syncPlacedPlanks(sim: TeardownSimulation): void {
    const planks = sim.planks;
    const count = planks.length;
    const tailId = count > 0 ? (planks[count - 1]?.id ?? 0) : 0;
    if (
      sim.worldRevision === this.lastPlankWorldRev &&
      count === this.lastPlankCount &&
      tailId === this.lastPlankTailId
    ) {
      return;
    }
    this.lastPlankWorldRev = sim.worldRevision;
    this.lastPlankCount = count;
    this.lastPlankTailId = tailId;

    for (let i = 0; i < MAX_PLACED_PLANKS; i += 1) {
      const mesh = this.plankPool[i];
      const plank = planks[i];
      if (!mesh) continue;
      if (!plank) {
        mesh.setEnabled(false);
        continue;
      }
      this.orientBoxBetween(
        mesh,
        plank.start.x,
        plank.start.y,
        plank.start.z,
        plank.end.x,
        plank.end.y,
        plank.end.z,
        plank.width,
        plank.thickness,
      );
    }
  }

  private syncSprayMarks(sim: TeardownSimulation): void {
    const marks = sim.sprayMarks;
    const count = marks.length;
    const tailId = count > 0 ? (marks[count - 1]?.id ?? 0) : 0;
    if (
      sim.worldRevision === this.lastSprayWorldRev &&
      count === this.lastSprayCount &&
      tailId === this.lastSprayTailId
    ) {
      return;
    }
    this.lastSprayWorldRev = sim.worldRevision;
    this.lastSprayCount = count;
    this.lastSprayTailId = tailId;

    let arrowCount = 0;
    let dotCount = 0;
    this.scratchScale.set(1, 1, 1);

    for (let i = 0; i < marks.length; i += 1) {
      const m = marks[i];
      if (!m) continue;

      this.scratchNormal.set(m.normal.x, m.normal.y, m.normal.z);
      if (this.scratchNormal.lengthSquared() < 1e-4) {
        this.scratchNormal.set(0, 1, 0);
      } else {
        this.scratchNormal.normalize();
      }

      if (Math.abs(this.scratchNormal.y) > 0.7) {
        // Floor or ceiling mark: align arrow with player yaw
        Quaternion.FromEulerAnglesToRef(
          this.scratchNormal.y > 0 ? 0 : Math.PI,
          m.yaw,
          0,
          this.scratchQuat,
        );
      } else {
        // Wall mark: align local +Y with surface normal and local +Z pointing up the wall
        Vector3.CrossToRef(this.scratchNormal, UP_VEC, this.scratchRight);
        if (this.scratchRight.lengthSquared() < 1e-4) {
          this.scratchRight.set(1, 0, 0);
        } else {
          this.scratchRight.normalize();
        }
        Vector3.CrossToRef(this.scratchRight, this.scratchNormal, this.scratchForward);
        this.scratchForward.normalize();
        Quaternion.RotationQuaternionFromAxisToRef(
          this.scratchRight,
          this.scratchNormal,
          this.scratchForward,
          this.scratchQuat,
        );
      }

      this.scratchMid.set(
        m.pos.x + this.scratchNormal.x * 0.015,
        m.pos.y + this.scratchNormal.y * 0.015,
        m.pos.z + this.scratchNormal.z * 0.015,
      );
      Matrix.ComposeToRef(this.scratchScale, this.scratchQuat, this.scratchMid, this.scratchMat);

      if (m.isArrow && arrowCount < MAX_SPRAY_MARKS) {
        this.scratchMat.copyToArray(this.sprayArrowMatrices, arrowCount * 16);
        arrowCount += 1;
      } else if (dotCount < MAX_SPRAY_MARKS) {
        this.scratchMat.copyToArray(this.sprayDotMatrices, dotCount * 16);
        dotCount += 1;
      }
    }

    this.sprayArrowMesh.thinInstanceCount = arrowCount;
    if (arrowCount > 0) {
      this.sprayArrowMesh.thinInstanceBufferUpdated("matrix");
      this.sprayArrowMesh.thinInstanceRefreshBoundingInfo(false);
    }

    this.sprayDotMesh.thinInstanceCount = dotCount;
    if (dotCount > 0) {
      this.sprayDotMesh.thinInstanceBufferUpdated("matrix");
      this.sprayDotMesh.thinInstanceRefreshBoundingInfo(false);
    }
  }

  private stepParticles(sim: TeardownSimulation, dt: number): void {
    // Emit ambient fire/smoke FX from burning fire cells
    if (sim.fires.length > 0 && dt > 0) {
      this.fireFxAccum += dt;
      if (this.fireFxAccum >= 0.08) {
        this.fireFxAccum = 0;
        const maxEmit = Math.min(sim.fires.length, 6);
        for (let i = 0; i < maxEmit; i += 1) {
          const f = sim.fires[i];
          if (!f) continue;
          const cx = (f.gx + 0.5) * VOXEL_SIZE;
          const cy = (f.gy + 0.5) * VOXEL_SIZE;
          const cz = (f.gz + 0.5) * VOXEL_SIZE;
          this.spawnFxParticle(
            cx + (this.nextRand() - 0.5) * 0.4,
            cy,
            cz + (this.nextRand() - 0.5) * 0.4,
            (this.nextRand() - 0.5) * 0.5,
            1.6 + this.nextRand() * 1.4,
            (this.nextRand() - 0.5) * 0.5,
            0.28 + this.nextRand() * 0.2,
            0.35,
            1.0,
            0.46 + this.nextRand() * 0.35,
            0.08,
            0.45 + this.nextRand() * 0.25,
          );
        }
      }
    }

    // Continuous nozzle FX when blowtorch or extinguisher is held
    if ((sim.blowtorchActive || sim.extinguisherActive) && dt > 0) {
      this.toolFxAccum += dt;
      if (this.toolFxAccum >= 0.05) {
        this.toolFxAccum = 0;
        const eye = sim.getPlayerEyePos();
        const dir = lookDirection(sim.player.yaw, sim.player.pitch);
        if (sim.blowtorchActive) {
          this.spawnFxParticle(
            eye.x + dir.x * 1.35,
            eye.y + dir.y * 1.35 - 0.14,
            eye.z + dir.z * 1.35,
            dir.x * 2.5 + (this.nextRand() - 0.5) * 1.2,
            dir.y * 2.5 + (this.nextRand() - 0.5) * 1.2,
            dir.z * 2.5 + (this.nextRand() - 0.5) * 1.2,
            0.12,
            0.1,
            0.55,
            0.88,
            1.0,
            0.22,
          );
        } else if (sim.extinguisherActive) {
          this.spawnFxParticle(
            eye.x + dir.x * 1.2,
            eye.y + dir.y * 1.2 - 0.16,
            eye.z + dir.z * 1.2,
            dir.x * 5.2 + (this.nextRand() - 0.5) * 0.9,
            dir.y * 5.2 + (this.nextRand() - 0.5) * 0.9,
            dir.z * 5.2 + (this.nextRand() - 0.5) * 0.9,
            0.22,
            0.85,
            0.9,
            0.96,
            1.0,
            0.42,
          );
        }
      }
    }

    // Update tumbling voxel debris (skip loop & GPU upload when frozen/paused with clean buffer)
    if (this.debrisDirty || (dt > 0 && this.activeDebrisCount > 0)) {
      let activeDebris = 0;
      for (let i = 0; i < MAX_DEBRIS_PARTICLES; i += 1) {
        const d = this.debrisSlots[i];
        if (!d || !d.active) continue;

        if (dt > 0) {
          d.life -= dt;
          if (d.life <= 0) {
            d.active = false;
            continue;
          }
          d.vy -= 18.5 * dt;
          d.x += d.vx * dt;
          d.y += d.vy * dt;
          d.z += d.vz * dt;
          d.rx += d.vrx * dt;
          d.ry += d.vry * dt;

          const floorY = VOXEL_SIZE + d.size * 0.5;
          if (d.y < floorY) {
            d.y = floorY;
            d.vy = Math.abs(d.vy) > 1.8 ? -d.vy * 0.34 : 0;
            d.vx *= 0.72;
            d.vz *= 0.72;
            d.vrx *= 0.65;
            d.vry *= 0.65;
          }
        }

        const lifeT = Math.min(1, d.life / Math.max(0.01, d.maxLife));
        const scale = d.size * (lifeT < 0.25 ? lifeT * 4 : 1);
        this.scratchScale.set(scale, scale, scale);
        Quaternion.FromEulerAnglesToRef(d.rx, d.ry, 0, this.scratchQuat);
        this.scratchMid.set(d.x, d.y, d.z);
        Matrix.ComposeToRef(this.scratchScale, this.scratchQuat, this.scratchMid, this.scratchMat);
        this.scratchMat.copyToArray(this.debrisMatrices, activeDebris * 16);

        const co = activeDebris * 4;
        this.debrisColors[co] = d.r;
        this.debrisColors[co + 1] = d.g;
        this.debrisColors[co + 2] = d.b;
        this.debrisColors[co + 3] = 1;
        activeDebris += 1;
      }

      this.activeDebrisCount = activeDebris;
      this.debrisDirty = false;
      this.debrisMesh.thinInstanceCount = activeDebris;
      if (activeDebris > 0) {
        this.debrisMesh.thinInstanceBufferUpdated("matrix");
        this.debrisMesh.thinInstanceBufferUpdated("color");
        this.debrisMesh.thinInstanceRefreshBoundingInfo(false);
      }
    }

    // Update FX particles (skip loop & GPU upload when frozen/paused with clean buffer)
    if (this.fxDirty || (dt > 0 && this.activeFxCount > 0)) {
      let activeFx = 0;
      for (let i = 0; i < MAX_FX_PARTICLES; i += 1) {
        const f = this.fxSlots[i];
        if (!f || !f.active) continue;

        if (dt > 0) {
          f.life -= dt;
          if (f.life <= 0) {
            f.active = false;
            continue;
          }
          f.x += f.vx * dt;
          f.y += f.vy * dt;
          f.z += f.vz * dt;
          f.vx *= Math.max(0, 1 - dt * 1.4);
          f.vz *= Math.max(0, 1 - dt * 1.4);
          f.size = Math.max(0.04, f.size + f.growRate * dt);
        }

        const lifeT = Math.min(1, f.life / Math.max(0.01, f.maxLife));
        const scale = f.size * (lifeT < 0.35 ? lifeT / 0.35 : 1);
        this.scratchScale.set(scale, scale, scale);
        this.scratchQuat2.set(0, 0, 0, 1);
        this.scratchMid.set(f.x, f.y, f.z);
        Matrix.ComposeToRef(this.scratchScale, this.scratchQuat2, this.scratchMid, this.scratchMat);
        this.scratchMat.copyToArray(this.fxMatrices, activeFx * 16);

        const co = activeFx * 4;
        this.fxColors[co] = f.r;
        this.fxColors[co + 1] = f.g;
        this.fxColors[co + 2] = f.b;
        this.fxColors[co + 3] = f.a * lifeT;
        activeFx += 1;
      }

      this.activeFxCount = activeFx;
      this.fxDirty = false;
      this.fxMesh.thinInstanceCount = activeFx;
      if (activeFx > 0) {
        this.fxMesh.thinInstanceBufferUpdated("matrix");
        this.fxMesh.thinInstanceBufferUpdated("color");
        this.fxMesh.thinInstanceRefreshBoundingInfo(false);
      }
    }
  }

  private syncViewmodel(
    sim: TeardownSimulation,
    camera: UniversalCamera,
    dt: number,
    visualPhase: number,
  ): void {
    if (this.attachedCamera !== camera) {
      this.attachedCamera = camera;
      this.viewmodelRoot.parent = camera;
    }

    const showViewmodel = sim.mode === "playing" && sim.activeVehicleId === null;
    this.viewmodelRoot.setEnabled(showViewmodel);
    if (!showViewmodel) {
      this.torchFlameCone.setEnabled(false);
      this.shotgunFlash.setEnabled(false);
      return;
    }

    const activeTool = sim.selectedTool;
    if (this.lastSelectedTool !== activeTool) {
      this.lastSelectedTool = activeTool;
      this.equipPopTimer = 0.16;
      for (const toolId of ALL_TOOL_IDS) {
        this.toolNodes.get(toolId)?.setEnabled(toolId === activeTool);
      }
    }

    if (this.equipPopTimer > 0 && dt > 0) {
      this.equipPopTimer = Math.max(0, this.equipPopTimer - dt);
    }

    const pose = TOOL_VIEW_POSES[activeTool];
    const node = this.toolNodes.get(activeTool);
    if (!node) {
      return;
    }

    // Subtle walk bob + equip pop + carried propane dip
    const bobX = Math.cos(sim.player.bobPhase) * 0.016;
    const bobY = Math.abs(Math.sin(sim.player.bobPhase)) * 0.018;
    const equipDip = (this.equipPopTimer / 0.16) * -0.18;
    const carryDip = sim.player.carriedPropaneId ? -0.22 : 0;

    let animX = 0;
    let animY = 0;
    let animZ = 0;
    let animRotX = 0;
    let animRotY = 0;
    let animRotZ = 0;

    // Sledgehammer overhead-to-diagonal smash arc
    if (activeTool === "sledgehammer" && sim.player.swingTimer > 0) {
      const t = 1 - sim.player.swingTimer / 0.34;
      const arc = Math.sin(Math.min(1, t) * Math.PI);
      animX = -arc * 0.24;
      animY = Math.sin(t * Math.PI * 2) * 0.06 - arc * 0.08;
      animZ = arc * 0.18;
      animRotX = arc * 1.15;
      animRotY = -arc * 0.45;
      animRotZ = arc * 0.65;
    }

    // Shotgun crisp kickback recoil
    if (activeTool === "shotgun" && sim.player.recoilTimer > 0) {
      const t = sim.player.recoilTimer / 0.25;
      animZ = -t * 0.14;
      animY = t * 0.04;
      animRotX = -t * 0.34;
    }

    // Continuous tool vibration when spraying / torching / extinguishing
    if (
      (activeTool === "blowtorch" && sim.blowtorchActive) ||
      (activeTool === "extinguisher" && sim.extinguisherActive) ||
      (activeTool === "spray-can" && sim.sprayActive)
    ) {
      animX += Math.sin(visualPhase * 42) * 0.008;
      animY += Math.cos(visualPhase * 36) * 0.008;
    }

    node.position.set(
      pose.x + bobX + animX,
      pose.y - bobY + equipDip + carryDip + animY,
      pose.z + animZ,
    );
    node.rotation.set(pose.rotX + animRotX, pose.rotY + animRotY, pose.rotZ + animRotZ);
    node.scaling.set(pose.scale, pose.scale, pose.scale);

    // Nozzle FX
    const flameOn = activeTool === "blowtorch" && sim.blowtorchActive;
    this.torchFlameCone.setEnabled(flameOn);
    if (flameOn) {
      const flicker = 0.85 + 0.3 * Math.sin(visualPhase * 48);
      this.torchFlameCone.scaling.set(flicker, flicker, flicker);
    }

    const muzzleOn = activeTool === "shotgun" && sim.player.recoilTimer > 0.17;
    this.shotgunFlash.setEnabled(muzzleOn);
    if (muzzleOn) {
      this.shotgunFlash.rotation.z = visualPhase * 25;
    }
  }

  sync(
    sim: TeardownSimulation,
    camera: UniversalCamera,
    events: readonly SimEvent[],
    dtSeconds: number,
    visualPhase: number,
  ): void {
    if (this.disposed) {
      return;
    }

    const dt = Math.max(0, Math.min(0.1, dtSeconds));

    // 1. Rebuild mission entity visuals & flush transient VFX on worldRevision change
    if (sim.worldRevision !== this.lastWorldRevision) {
      this.lastWorldRevision = sim.worldRevision;
      this.rebuildMissionEntities(sim);
      this.flushTransientParticles();
    }

    // 2. Process simulation events into debris & FX bursts
    if (events.length > 0) {
      this.processSimEvents(events);
    }

    // 3. First-person tool viewmodel rig
    this.syncViewmodel(sim, camera, dt, visualPhase);

    // 4. Drivable vehicles
    for (let i = 0; i < sim.vehicles.length; i += 1) {
      const state = sim.vehicles[i];
      const visual = this.vehicleVisuals[i];
      if (!state || !visual) continue;
      visual.root.position.set(state.x, state.y, state.z);
      visual.root.rotation.set(0, state.yaw, 0);
      const roll = -state.steerAngle * Math.min(1, Math.abs(state.speed) / 10) * 0.08;
      const pitch = Math.max(-0.04, Math.min(0.04, -state.speed * 0.002));
      visual.bodyRoot.rotation.set(pitch, 0, roll);
      visual.headlightGlow.setEnabled(state.occupant);
    }

    // 5. Heist targets, pulsing beacon halos, alarm boxes & security wires
    const isAlarm = sim.phase === "alarm" && sim.mode === "playing";
    const ledBlinkFast = Math.sin(visualPhase * 16) > 0;
    const ledBlinkSlow = Math.sin(visualPhase * 3.4) > 0.2;
    this.alarmLedMat.emissiveColor.set(
      isAlarm ? (ledBlinkFast ? 1.0 : 0.25) : ledBlinkSlow ? 0.95 : 0.22,
      0.08,
      0.08,
    );

    for (let i = 0; i < sim.targets.length; i += 1) {
      const target = sim.targets[i];
      const visual = this.targetVisuals[i];
      if (!target || !visual) continue;

      const visible = !target.collected;
      visual.root.setEnabled(visible);
      if (visible) {
        visual.beacon.position.y = 1.52 + Math.sin(visualPhase * 3.2 + i) * 0.14;
        visual.beacon.rotation.y = visualPhase * 1.8 + i;
        const pulse = 0.92 + 0.12 * Math.sin(visualPhase * 4.0 + i);
        visual.halo.scaling.set(pulse, 1, pulse);
      }
      if (visual.wireMesh) {
        visual.wireMesh.setEnabled(visible && !target.alarmTripped);
      }
      if (visual.alarmRoot) {
        visual.alarmRoot.setEnabled(visible || target.alarmTripped);
      }
    }

    // 6. Explosive propane tanks (world pose or carried in front of player + fuse spark)
    for (let i = 0; i < sim.propaneTanks.length; i += 1) {
      const tank = sim.propaneTanks[i];
      const visual = this.propaneVisuals[i];
      if (!tank || !visual) continue;

      const alive = !tank.exploded;
      visual.root.setEnabled(alive);
      if (!alive) continue;

      visual.root.position.set(tank.x, tank.y, tank.z);
      visual.root.rotation.set(0, tank.yaw, 0);
      const lit = tank.fuseTimer > 0;
      visual.fuseGlow.setEnabled(lit);
      if (lit) {
        const s = 0.8 + 0.4 * Math.sin(visualPhase * 36);
        visual.fuseGlow.scaling.set(s, s, s);
      }
    }

    // 7. Placed wooden planks + live placement ghost preview
    this.syncPlacedPlanks(sim);

    if (sim.plankAnchor && sim.mode === "playing" && sim.activeVehicleId === null) {
      this.anchorPin.position.set(sim.plankAnchor.x, sim.plankAnchor.y, sim.plankAnchor.z);
      this.anchorPin.setEnabled(true);
      if (sim.plankPreviewEnd) {
        this.ghostPlank.material = sim.plankPreviewValid
          ? this.ghostValidMat
          : this.ghostInvalidMat;
        this.orientBoxBetween(
          this.ghostPlank,
          sim.plankAnchor.x,
          sim.plankAnchor.y,
          sim.plankAnchor.z,
          sim.plankPreviewEnd.x,
          sim.plankPreviewEnd.y,
          sim.plankPreviewEnd.z,
          0.95,
          0.16,
        );
      } else {
        this.ghostPlank.setEnabled(false);
      }
    } else {
      this.anchorPin.setEnabled(false);
      this.ghostPlank.setEnabled(false);
    }

    // 8. Thrown pipe bombs
    for (let i = 0; i < MAX_THROWN_BOMBS; i += 1) {
      const slot = this.bombPool[i];
      const bomb = sim.bombs[i];
      if (!slot) continue;
      if (!bomb || bomb.exploded) {
        slot.root.setEnabled(false);
        continue;
      }
      slot.root.setEnabled(true);
      slot.root.position.set(bomb.x, bomb.y, bomb.z);
      slot.root.rotation.set(visualPhase * 6 + bomb.id, visualPhase * 4.5, 0);
      slot.fuseOrb.setEnabled(Math.sin(visualPhase * 28) > -0.2);
    }

    // 9. Spray paint marks & tumbling debris / FX particle pools
    this.syncSprayMarks(sim);
    this.stepParticles(sim, dt);
  }

  resetVisualPhase(): void {
    this.equipPopTimer = 0;
    this.fireFxAccum = 0;
    this.toolFxAccum = 0;
    this.flushTransientParticles();
  }

  dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;

    this.disposeMissionEntities();

    for (const model of this.toolModels.values()) {
      model?.dispose();
    }
    this.toolModels.clear();
    for (const fb of this.toolFallbacks.values()) {
      fb?.dispose(false, false);
    }
    this.toolFallbacks.clear();
    this.torchFlameCone.dispose();
    this.shotgunFlash.dispose();
    for (const node of this.toolNodes.values()) {
      node.dispose();
    }
    this.toolNodes.clear();
    this.viewmodelRoot.dispose();

    for (const plank of this.plankPool) {
      plank.dispose();
    }
    this.plankPool.length = 0;
    this.ghostPlank.dispose();
    this.anchorPin.dispose();

    for (const slot of this.bombPool) {
      slot.model?.dispose();
      slot.fallback?.dispose();
      slot.fuseOrb.dispose();
      slot.root.dispose();
    }
    this.bombPool.length = 0;

    this.sprayArrowMesh.dispose();
    this.sprayDotMesh.dispose();
    this.debrisMesh.dispose();
    this.fxMesh.dispose();

    for (const mat of this.materials) {
      mat.dispose();
    }
    this.materials.length = 0;
  }
}
