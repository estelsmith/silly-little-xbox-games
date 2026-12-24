import "@babylonjs/core/Culling/ray";
import "@babylonjs/core/Meshes/thinInstanceMesh";
import type { UniversalCamera } from "@babylonjs/core/Cameras/universalCamera";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { Matrix, Quaternion, Vector3 } from "@babylonjs/core/Maths/math.vector";
import type { AbstractMesh } from "@babylonjs/core/Meshes/abstractMesh";
import { CreateBox } from "@babylonjs/core/Meshes/Builders/boxBuilder";
import { CreateCapsule } from "@babylonjs/core/Meshes/Builders/capsuleBuilder";
import { CreateCylinder } from "@babylonjs/core/Meshes/Builders/cylinderBuilder";
import { CreateDisc } from "@babylonjs/core/Meshes/Builders/discBuilder";
import { CreateSphere } from "@babylonjs/core/Meshes/Builders/sphereBuilder";
import { CreateTorus } from "@babylonjs/core/Meshes/Builders/torusBuilder";
import type { Mesh } from "@babylonjs/core/Meshes/mesh";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import type { Scene } from "@babylonjs/core/scene";
import type { ModelInstance } from "../../shared/modelAssets.ts";
import {
  DEFAULT_CAMERA_FOV,
  MAX_ACTIVE_TRACERS,
  MAX_WALL_SPLATS,
  POSE_META,
  RAINBOW_TRACER_PALETTE,
  TAUNT_WAVE_SECONDS,
} from "./constants.ts";
import type { MecchaModelCatalog } from "./modelCatalog.ts";
import { hexToRgb } from "./paintMath.ts";
import {
  BODY_ZONE_UV_RECTS,
  ChameleonPaintSurface,
  remapMeshUvsToRect,
  resolveBodyZoneFromUv,
} from "./paintTexture.ts";
import { getStageDefinition } from "./stages.ts";
import type {
  BodyZoneId,
  ChameleonActorState,
  ChameleonPoseId,
  MecchaSnapshot,
  PaintSplatDecalState,
  RainbowTracerState,
  SeekerActorState,
  SimEvent,
} from "./types.ts";
import { readSurfacePickMeta, type SurfacePickMeta } from "./worldBuilder.ts";

export interface ChameleonPaintPickResult {
  readonly chameleonId: string;
  readonly zone: BodyZoneId;
  readonly u: number;
  readonly v: number;
}

interface ChameleonMeshMetadata {
  readonly chameleonId?: string;
  readonly isPlayerChameleon?: boolean;
  readonly bodyZone?: BodyZoneId;
}

interface RigPoseTarget {
  readonly pelvisY: number;
  readonly bodyPitch: number;
  readonly bodyScaleX: number;
  readonly bodyScaleY: number;
  readonly bodyScaleZ: number;
  readonly headPitch: number;
  readonly leftArmX: number;
  readonly leftArmZ: number;
  readonly rightArmX: number;
  readonly rightArmZ: number;
  readonly leftLegX: number;
  readonly leftLegZ: number;
  readonly rightLegX: number;
  readonly rightLegZ: number;
}

/**
 * 8 silhouette-breaking marshmallow poses with smoothly attached shoulder/hip pivots
 * (zero limb detachment across all transitions).
 */
const POSE_TARGETS: Readonly<Record<ChameleonPoseId, RigPoseTarget>> = {
  stand: {
    pelvisY: 0.78,
    bodyPitch: 0,
    bodyScaleX: 1,
    bodyScaleY: 1,
    bodyScaleZ: 1,
    headPitch: 0,
    leftArmX: 0,
    leftArmZ: 0.22,
    rightArmX: 0,
    rightArmZ: -0.22,
    leftLegX: 0,
    leftLegZ: 0.04,
    rightLegX: 0,
    rightLegZ: -0.04,
  },
  "balloon-ball": {
    pelvisY: 0.34,
    bodyPitch: 0.92,
    bodyScaleX: 1.18,
    bodyScaleY: 0.72,
    bodyScaleZ: 1.18,
    headPitch: 0.65,
    leftArmX: 0.95,
    leftArmZ: -0.35,
    rightArmX: 0.95,
    rightArmZ: 0.35,
    leftLegX: -1.45,
    leftLegZ: -0.16,
    rightLegX: -1.45,
    rightLegZ: 0.16,
  },
  "flat-plank": {
    pelvisY: 0.21,
    bodyPitch: Math.PI * 0.5,
    bodyScaleX: 1.0,
    bodyScaleY: 1.0,
    bodyScaleZ: 0.85,
    headPitch: -0.05,
    leftArmX: 0.05,
    leftArmZ: 0.08,
    rightArmX: 0.05,
    rightArmZ: -0.08,
    leftLegX: 0,
    leftLegZ: 0.03,
    rightLegX: 0,
    rightLegZ: -0.03,
  },
  "prone-sphinx": {
    pelvisY: 0.24,
    bodyPitch: 1.38,
    bodyScaleX: 1.02,
    bodyScaleY: 1.0,
    bodyScaleZ: 0.94,
    headPitch: -1.18,
    leftArmX: -1.35,
    leftArmZ: 0.26,
    rightArmX: -1.35,
    rightArmZ: -0.26,
    leftLegX: 0.06,
    leftLegZ: 0.08,
    rightLegX: 0.06,
    rightLegZ: -0.08,
  },
  "wall-hug": {
    pelvisY: 0.78,
    bodyPitch: 0,
    bodyScaleX: 1.04,
    bodyScaleY: 1.0,
    bodyScaleZ: 0.72,
    headPitch: 0,
    leftArmX: 0,
    leftArmZ: 1.45,
    rightArmX: 0,
    rightArmZ: -1.45,
    leftLegX: 0,
    leftLegZ: 0.22,
    rightLegX: 0,
    rightLegZ: -0.22,
  },
  "box-crouch": {
    pelvisY: 0.44,
    bodyPitch: 0.48,
    bodyScaleX: 1.08,
    bodyScaleY: 0.82,
    bodyScaleZ: 1.08,
    headPitch: -0.35,
    leftArmX: 0.88,
    leftArmZ: -0.18,
    rightArmX: 0.88,
    rightArmZ: 0.18,
    leftLegX: -1.25,
    leftLegZ: 0.12,
    rightLegX: -1.25,
    rightLegZ: -0.12,
  },
  starfish: {
    pelvisY: 0.74,
    bodyPitch: 0,
    bodyScaleX: 1.02,
    bodyScaleY: 0.98,
    bodyScaleZ: 0.95,
    headPitch: 0,
    leftArmX: 0,
    leftArmZ: 2.15,
    rightArmX: 0,
    rightArmZ: -2.15,
    leftLegX: 0,
    leftLegZ: 0.56,
    rightLegX: 0,
    rightLegZ: -0.56,
  },
  statue: {
    pelvisY: 0.82,
    bodyPitch: -0.06,
    bodyScaleX: 1.0,
    bodyScaleY: 1.03,
    bodyScaleZ: 1.0,
    headPitch: -0.14,
    leftArmX: 0.35,
    leftArmZ: 0.65,
    rightArmX: -0.18,
    rightArmZ: -2.68,
    leftLegX: -0.12,
    leftLegZ: 0.1,
    rightLegX: 0.14,
    rightLegZ: -0.08,
  },
};

const MAX_CONFETTI = 48;
const SEEKER_EYE_STAND = 1.48;
const SEEKER_EYE_CROUCH = 0.96;

const UP_AXIS = new Vector3(0, 1, 0);
const ZERO_SCALE = new Vector3(0, 0, 0);
const IDENTITY_QUAT = Quaternion.Identity();
const REVEAL_EMERALD = Color3.FromHexString("#16995C");
const REVEAL_GOLD = Color3.FromHexString("#B88B14");
const REVEAL_CRIMSON = Color3.FromHexString("#B8265C");
const SPOTTED_PULSE = Color3.FromHexString("#521E36");
const SUSPICION_AMBER = Color3.FromHexString("#FFD23A");
const SUSPICION_RED = Color3.FromHexString("#FF3A5E");

const SCRATCH_POS = new Vector3();
const SCRATCH_DIR = new Vector3();
const SCRATCH_MID = new Vector3();
const SCRATCH_TARGET = new Vector3();
const SCRATCH_SCALE = new Vector3();
const SCRATCH_QUAT = new Quaternion();
const SCRATCH_MATRIX = new Matrix();
const SCRATCH_COLOR = new Color3();

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * clamp(t, 0, 1);
}

interface MutableRigPose {
  pelvisY: number;
  bodyPitch: number;
  bodyScaleX: number;
  bodyScaleY: number;
  bodyScaleZ: number;
  headPitch: number;
  leftArmX: number;
  leftArmZ: number;
  rightArmX: number;
  rightArmZ: number;
  leftLegX: number;
  leftLegZ: number;
  rightLegX: number;
  rightLegZ: number;
}

function clonePoseTarget(src: RigPoseTarget): MutableRigPose {
  return { ...src };
}

/**
 * Smooth marshmallow capsule humanoid chameleon with 6 UV-mapped body zones,
 * 0.14s pose blending, wall-stick orientation, whistle ring, and Reveal spotlight halo.
 */
class ChameleonRig {
  readonly id: string;
  readonly isPlayer: boolean;
  readonly root: TransformNode;
  readonly surface: ChameleonPaintSurface;

  private readonly bodyPivot: TransformNode;
  private readonly headPivot: TransformNode;
  private readonly leftArmPivot: TransformNode;
  private readonly rightArmPivot: TransformNode;
  private readonly leftLegPivot: TransformNode;
  private readonly rightLegPivot: TransformNode;

  private readonly limbMeshes: Mesh[] = [];
  private readonly tauntRing: Mesh;
  private readonly revealCone: Mesh;
  private readonly revealHalo: Mesh;
  private readonly revealConeMat: StandardMaterial;
  private readonly revealHaloMat: StandardMaterial;

  private readonly poseCur: MutableRigPose;
  private disposed = false;

  constructor(scene: Scene, actor: ChameleonActorState, sharedTauntMat: StandardMaterial) {
    this.id = actor.id;
    this.isPlayer = actor.isPlayer;
    this.root = new TransformNode(`cham-${actor.id}-root`, scene);
    this.surface = new ChameleonPaintSurface(
      scene,
      `cham-${actor.id}`,
      actor.isPlayer ? 512 : 256,
      4,
    );

    this.bodyPivot = new TransformNode(`cham-${actor.id}-body`, scene);
    this.bodyPivot.parent = this.root;

    const tagZone = (mesh: Mesh, zone: BodyZoneId): void => {
      remapMeshUvsToRect(mesh, BODY_ZONE_UV_RECTS[zone]);
      mesh.material = this.surface.material;
      mesh.isPickable = actor.isPlayer;
      const meta: ChameleonMeshMetadata = {
        chameleonId: actor.id,
        isPlayerChameleon: actor.isPlayer,
        bodyZone: zone,
      };
      mesh.metadata = meta;
      this.limbMeshes.push(mesh);
    };

    // Plump smooth marshmallow torso capsule (Ref #01, #04, #08)
    const torso = CreateCapsule(
      `cham-${actor.id}-torso`,
      { height: 0.72, radius: 0.215, tessellation: 14, subdivisions: 4 },
      scene,
    );
    torso.parent = this.bodyPivot;
    torso.position.set(0, 0.04, 0);
    tagZone(torso, "torso");

    // Smooth oval marshmallow head nestled directly into upper torso (zero neck gap)
    this.headPivot = new TransformNode(`cham-${actor.id}-head-piv`, scene);
    this.headPivot.parent = this.bodyPivot;
    this.headPivot.position.set(0, 0.42, 0);

    const head = CreateSphere(`cham-${actor.id}-head`, { diameter: 0.39, segments: 14 }, scene);
    head.parent = this.headPivot;
    head.position.set(0, 0.14, 0);
    head.scaling.set(0.96, 1.06, 0.96);
    tagZone(head, "head");

    // Plump rounded arms anchored inside shoulder sockets so rotation never detaches
    this.leftArmPivot = new TransformNode(`cham-${actor.id}-larm-piv`, scene);
    this.leftArmPivot.parent = this.bodyPivot;
    this.leftArmPivot.position.set(0.22, 0.27, 0);

    const leftArm = CreateCapsule(
      `cham-${actor.id}-larm`,
      { height: 0.56, radius: 0.1, tessellation: 12, subdivisions: 3 },
      scene,
    );
    leftArm.parent = this.leftArmPivot;
    leftArm.position.set(0.03, -0.22, 0);
    tagZone(leftArm, "leftArm");

    this.rightArmPivot = new TransformNode(`cham-${actor.id}-rarm-piv`, scene);
    this.rightArmPivot.parent = this.bodyPivot;
    this.rightArmPivot.position.set(-0.22, 0.27, 0);

    const rightArm = CreateCapsule(
      `cham-${actor.id}-rarm`,
      { height: 0.56, radius: 0.1, tessellation: 12, subdivisions: 3 },
      scene,
    );
    rightArm.parent = this.rightArmPivot;
    rightArm.position.set(-0.03, -0.22, 0);
    tagZone(rightArm, "rightArm");

    // Plump rounded legs anchored inside hip sockets (zero detachment in crouch/plank/ball)
    this.leftLegPivot = new TransformNode(`cham-${actor.id}-lleg-piv`, scene);
    this.leftLegPivot.parent = this.bodyPivot;
    this.leftLegPivot.position.set(0.115, -0.22, 0);

    const leftLeg = CreateCapsule(
      `cham-${actor.id}-lleg`,
      { height: 0.62, radius: 0.11, tessellation: 12, subdivisions: 3 },
      scene,
    );
    leftLeg.parent = this.leftLegPivot;
    leftLeg.position.set(0, -0.26, 0);
    tagZone(leftLeg, "leftLeg");

    this.rightLegPivot = new TransformNode(`cham-${actor.id}-rleg-piv`, scene);
    this.rightLegPivot.parent = this.bodyPivot;
    this.rightLegPivot.position.set(-0.115, -0.22, 0);

    const rightLeg = CreateCapsule(
      `cham-${actor.id}-rleg`,
      { height: 0.62, radius: 0.11, tessellation: 12, subdivisions: 3 },
      scene,
    );
    rightLeg.parent = this.rightLegPivot;
    rightLeg.position.set(0, -0.26, 0);
    tagZone(rightLeg, "rightLeg");

    // Expanding golden whistle taunt ring (pure emissive)
    this.tauntRing = CreateTorus(
      `cham-${actor.id}-taunt`,
      { diameter: 1.0, thickness: 0.08, tessellation: 20 },
      scene,
    );
    this.tauntRing.parent = this.root;
    this.tauntRing.position.set(0, 0.72, 0);
    this.tauntRing.material = sharedTauntMat;
    this.tauntRing.isPickable = false;
    this.tauntRing.setEnabled(false);

    // Reveal spotlight cone + glowing silhouette halo ring (pure emissive, disabled outside reveal)
    this.revealConeMat = new StandardMaterial(`cham-${actor.id}-rcone-mat`, scene);
    this.revealConeMat.disableLighting = true;
    this.revealConeMat.emissiveColor = Color3.FromHexString("#FFD84A");
    this.revealConeMat.alpha = 0.24;
    this.revealConeMat.backFaceCulling = false;

    this.revealCone = CreateCylinder(
      `cham-${actor.id}-rcone`,
      { height: 4.4, diameterTop: 0.28, diameterBottom: 1.65, tessellation: 16 },
      scene,
    );
    this.revealCone.parent = this.root;
    this.revealCone.position.set(0, 2.2, 0);
    this.revealCone.material = this.revealConeMat;
    this.revealCone.isPickable = false;
    this.revealCone.setEnabled(false);

    this.revealHaloMat = new StandardMaterial(`cham-${actor.id}-rhalo-mat`, scene);
    this.revealHaloMat.disableLighting = true;
    this.revealHaloMat.emissiveColor = Color3.FromHexString("#22FF99");
    this.revealHaloMat.alpha = 0.88;

    this.revealHalo = CreateTorus(
      `cham-${actor.id}-rhalo`,
      { diameter: 1.25, thickness: 0.09, tessellation: 24 },
      scene,
    );
    this.revealHalo.parent = this.root;
    this.revealHalo.position.set(0, 0.08, 0);
    this.revealHalo.material = this.revealHaloMat;
    this.revealHalo.isPickable = false;
    this.revealHalo.setEnabled(false);

    this.poseCur = clonePoseTarget(POSE_TARGETS[actor.pose]);
    this.surface.sync(actor.paint);
  }

  sync(actor: ChameleonActorState, isReveal: boolean, dtSeconds: number, visualTime: number): void {
    if (this.disposed) {
      return;
    }

    // 1. Update painted texture / roughness only when dirty
    this.surface.sync(actor.paint);

    // 2. Position & wall-stick alignment
    this.root.position.set(actor.x, actor.y, actor.z);
    const targetYaw = actor.wallStuck
      ? Math.atan2(actor.wallNormalX, actor.wallNormalZ)
      : actor.yaw;
    this.root.rotation.set(0, targetYaw, 0);

    // 3. Smooth 0.14s pose interpolation (instant snap if dt === 0 / frozen)
    const target = POSE_TARGETS[actor.pose];
    const blend = dtSeconds <= 0 ? 1 : 1 - Math.exp(-dtSeconds / 0.048);
    this.poseCur.pelvisY = lerp(this.poseCur.pelvisY, target.pelvisY, blend);
    this.poseCur.bodyPitch = lerp(this.poseCur.bodyPitch, target.bodyPitch, blend);
    this.poseCur.bodyScaleX = lerp(this.poseCur.bodyScaleX, target.bodyScaleX, blend);
    this.poseCur.bodyScaleY = lerp(this.poseCur.bodyScaleY, target.bodyScaleY, blend);
    this.poseCur.bodyScaleZ = lerp(this.poseCur.bodyScaleZ, target.bodyScaleZ, blend);
    this.poseCur.headPitch = lerp(this.poseCur.headPitch, target.headPitch, blend);
    this.poseCur.leftArmX = lerp(this.poseCur.leftArmX, target.leftArmX, blend);
    this.poseCur.leftArmZ = lerp(this.poseCur.leftArmZ, target.leftArmZ, blend);
    this.poseCur.rightArmX = lerp(this.poseCur.rightArmX, target.rightArmX, blend);
    this.poseCur.rightArmZ = lerp(this.poseCur.rightArmZ, target.rightArmZ, blend);
    this.poseCur.leftLegX = lerp(this.poseCur.leftLegX, target.leftLegX, blend);
    this.poseCur.leftLegZ = lerp(this.poseCur.leftLegZ, target.leftLegZ, blend);
    this.poseCur.rightLegX = lerp(this.poseCur.rightLegX, target.rightLegX, blend);
    this.poseCur.rightLegZ = lerp(this.poseCur.rightLegZ, target.rightLegZ, blend);

    // Subtle walk cycle when moving upright in prep
    const moveSpeed = Math.hypot(actor.vx, actor.vz);
    const walkSwing =
      moveSpeed > 0.35 && actor.pose === "stand" && !actor.wallStuck
        ? Math.sin(visualTime * 11.5) * 0.45 * clamp(moveSpeed / 5.0, 0, 1)
        : 0;

    // Springy pop-out wobble when spotted!
    const popWobble =
      actor.popOutTimer > 0
        ? Math.sin(actor.popOutTimer * 24) * 0.16 * clamp(actor.popOutTimer, 0, 1)
        : 0;
    const popLift = actor.popOutTimer > 0 ? Math.abs(Math.sin(actor.popOutTimer * 12)) * 0.24 : 0;

    this.bodyPivot.position.set(0, this.poseCur.pelvisY + popLift, 0);
    this.bodyPivot.rotation.set(this.poseCur.bodyPitch, 0, 0);
    this.bodyPivot.scaling.set(
      this.poseCur.bodyScaleX * (1 + popWobble),
      this.poseCur.bodyScaleY * (1 - popWobble * 0.65),
      this.poseCur.bodyScaleZ * (1 + popWobble),
    );

    this.headPivot.rotation.set(this.poseCur.headPitch, 0, 0);
    this.leftArmPivot.rotation.set(this.poseCur.leftArmX + walkSwing, 0, this.poseCur.leftArmZ);
    this.rightArmPivot.rotation.set(this.poseCur.rightArmX - walkSwing, 0, this.poseCur.rightArmZ);
    this.leftLegPivot.rotation.set(this.poseCur.leftLegX - walkSwing, 0, this.poseCur.leftLegZ);
    this.rightLegPivot.rotation.set(this.poseCur.rightLegX + walkSwing, 0, this.poseCur.rightLegZ);

    // 4. Whistle taunt golden wave ring
    if (actor.tauntWaveTimer > 0) {
      const progress = clamp(1 - actor.tauntWaveTimer / TAUNT_WAVE_SECONDS, 0, 1);
      const ringScale = 0.65 + progress * 3.8;
      if (!this.tauntRing.isEnabled()) {
        this.tauntRing.setEnabled(true);
      }
      this.tauntRing.scaling.set(ringScale, 1, ringScale);
      this.tauntRing.position.y = 0.55 + progress * 0.85;
    } else if (this.tauntRing.isEnabled()) {
      this.tauntRing.setEnabled(false);
    }

    // 5. Reveal spotlight cone + glowing silhouette outline highlight
    if (isReveal) {
      const highlight = actor.isPlayer
        ? actor.spotted
          ? REVEAL_CRIMSON
          : REVEAL_EMERALD
        : actor.spotted
          ? REVEAL_GOLD
          : REVEAL_EMERALD;
      this.surface.setRevealHighlight(highlight);
      this.revealConeMat.emissiveColor.copyFrom(highlight);
      this.revealHaloMat.emissiveColor.copyFrom(highlight);
      const pulse = 1 + Math.sin(visualTime * 4.5) * 0.08;
      this.revealHalo.scaling.set(pulse, 1, pulse);
      if (!this.revealCone.isEnabled()) {
        this.revealCone.setEnabled(true);
      }
      if (!this.revealHalo.isEnabled()) {
        this.revealHalo.setEnabled(true);
      }
    } else {
      if (this.revealCone.isEnabled()) {
        this.revealCone.setEnabled(false);
      }
      if (this.revealHalo.isEnabled()) {
        this.revealHalo.setEnabled(false);
      }
      this.surface.setRevealHighlight(actor.spotted ? SPOTTED_PULSE : null);
    }
  }

  dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    for (const mesh of this.limbMeshes) {
      mesh.dispose();
    }
    this.limbMeshes.length = 0;
    this.tauntRing.dispose();
    this.revealCone.dispose();
    this.revealHalo.dispose();
    this.revealConeMat.dispose();
    this.revealHaloMat.dispose();
    this.surface.dispose();
    this.root.dispose();
  }
}

interface TracerSlot {
  readonly root: TransformNode;
  readonly ribbons: readonly Mesh[];
  readonly mats: readonly StandardMaterial[];
}

interface SplatSlot {
  readonly mesh: Mesh;
  readonly mat: StandardMaterial;
  activeId: number;
}

interface ConfettiParticle {
  active: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  rotX: number;
  rotY: number;
  rotZ: number;
  age: number;
  maxAge: number;
  r: number;
  g: number;
  b: number;
}

export class MecchaEntities3D {
  private readonly scene: Scene;
  private readonly camera: UniversalCamera;
  private readonly catalog: MecchaModelCatalog;

  private readonly chameleonRigs = new Map<string, ChameleonRig>();
  private readonly activeIdScratch = new Set<string>();
  private readonly tauntRingMat: StandardMaterial;

  // 1st-person Painted Shotgun viewmodel (Seeker mode)
  private readonly fpGunRoot: TransformNode;
  private readonly fpGunAnchor: TransformNode;
  private readonly fpForearmMesh: Mesh;
  private readonly fpForearmMat: StandardMaterial;
  private fpShotgunInstance: ModelInstance | null = null;
  private fpShotgunFallback: Mesh | null = null;
  private fpShotgunMatFallback: StandardMaterial | null = null;
  private fpShotgunUsingModel = false;

  // 3rd-person AI Seeker mesh (Hider mode & Reveal)
  private readonly aiSeekerRoot: TransformNode;
  private readonly aiSeekerGunAnchor: TransformNode;
  private readonly aiSeekerMeshes: Mesh[] = [];
  private readonly aiSeekerMats: StandardMaterial[] = [];
  private readonly aiSuspicionOrb: Mesh;
  private readonly aiSuspicionMat: StandardMaterial;
  private readonly aiVisionCone: Mesh;
  private readonly aiVisionMat: StandardMaterial;
  private aiShotgunInstance: ModelInstance | null = null;
  private aiShotgunFallback: Mesh | null = null;
  private aiShotgunUsingModel = false;

  // Pooled Rainbow Neon Tracers, Wall Paint Splats & Confetti
  private readonly tracerSlots: TracerSlot[] = [];
  private readonly splatSlots: SplatSlot[] = [];
  private readonly confettiMesh: Mesh;
  private readonly confettiMat: StandardMaterial;
  private readonly confettiPool: ConfettiParticle[] = [];
  private readonly confettiMatrices = new Float32Array(MAX_CONFETTI * 16);
  private readonly confettiColors = new Float32Array(MAX_CONFETTI * 4);
  private confettiCursor = 0;

  private lastWorldRevision = -1;
  private visualTime = 0;
  private disposed = false;

  constructor(scene: Scene, camera: UniversalCamera, catalog: MecchaModelCatalog) {
    this.scene = scene;
    this.camera = camera;
    this.catalog = catalog;

    // Shared pure-emissive golden taunt wave material
    this.tauntRingMat = new StandardMaterial("meccha-taunt-mat", scene);
    this.tauntRingMat.disableLighting = true;
    this.tauntRingMat.emissiveColor = Color3.FromHexString("#FFE042");
    this.tauntRingMat.alpha = 0.78;
    this.tauntRingMat.freeze();

    // 1st-person Painted Shotgun viewmodel parented directly to camera
    this.fpGunRoot = new TransformNode("meccha-fp-gun-root", scene);
    this.fpGunRoot.parent = camera;
    this.fpGunRoot.position.set(0.28, -0.25, 0.56);

    this.fpGunAnchor = new TransformNode("meccha-fp-gun-anchor", scene);
    this.fpGunAnchor.parent = this.fpGunRoot;

    this.fpForearmMat = new StandardMaterial("meccha-fp-arm-mat", scene);
    this.fpForearmMat.diffuseColor = Color3.FromHexString("#EDEFF2");
    this.fpForearmMat.specularColor = new Color3(0.24, 0.24, 0.24);
    this.fpForearmMat.specularPower = 36;
    this.fpForearmMat.maxSimultaneousLights = 4;

    // Smooth white marshmallow right forearm gripping the painted shotgun (Ref #02 & #04)
    this.fpForearmMesh = CreateCapsule(
      "meccha-fp-forearm",
      { height: 0.52, radius: 0.082, tessellation: 12, subdivisions: 3 },
      scene,
    );
    this.fpForearmMesh.parent = this.fpGunRoot;
    this.fpForearmMesh.position.set(0.14, -0.09, -0.14);
    this.fpForearmMesh.rotation.set(1.36, -0.34, 0.22);
    this.fpForearmMesh.material = this.fpForearmMat;
    this.fpForearmMesh.isPickable = false;

    this.fpGunRoot.setEnabled(false);

    // 3rd-person AI Seeker rig
    this.aiSeekerRoot = new TransformNode("meccha-ai-seeker-root", scene);
    this.aiSeekerGunAnchor = new TransformNode("meccha-ai-seeker-gun", scene);
    this.aiSeekerGunAnchor.parent = this.aiSeekerRoot;
    this.aiSeekerGunAnchor.position.set(0.24, 1.02, 0.36);

    const seekerBodyMat = new StandardMaterial("meccha-seeker-body-mat", scene);
    seekerBodyMat.diffuseColor = Color3.FromHexString("#F2F4F7");
    seekerBodyMat.specularColor = new Color3(0.25, 0.25, 0.25);
    seekerBodyMat.specularPower = 32;
    seekerBodyMat.maxSimultaneousLights = 4;
    this.aiSeekerMats.push(seekerBodyMat);

    const seekerVisorMat = new StandardMaterial("meccha-seeker-visor-mat", scene);
    seekerVisorMat.diffuseColor = Color3.FromHexString("#E8342A");
    seekerVisorMat.emissiveColor = Color3.FromHexString("#521010");
    seekerVisorMat.specularColor = new Color3(0.45, 0.45, 0.45);
    seekerVisorMat.maxSimultaneousLights = 4;
    this.aiSeekerMats.push(seekerVisorMat);

    const sTorso = CreateCapsule(
      "meccha-seeker-torso",
      { height: 0.78, radius: 0.23, tessellation: 12, subdivisions: 3 },
      scene,
    );
    sTorso.parent = this.aiSeekerRoot;
    sTorso.position.set(0, 0.84, 0);
    sTorso.material = seekerBodyMat;
    sTorso.isPickable = false;
    this.aiSeekerMeshes.push(sTorso);

    const sHead = CreateSphere("meccha-seeker-head", { diameter: 0.42, segments: 12 }, scene);
    sHead.parent = this.aiSeekerRoot;
    sHead.position.set(0, 1.4, 0);
    sHead.material = seekerBodyMat;
    sHead.isPickable = false;
    this.aiSeekerMeshes.push(sHead);

    // Bold crimson seeker headband / visor so AI Seeker reads immediately across the room
    const sVisor = CreateCylinder(
      "meccha-seeker-visor",
      { height: 0.12, diameter: 0.435, tessellation: 14 },
      scene,
    );
    sVisor.parent = this.aiSeekerRoot;
    sVisor.position.set(0, 1.44, 0.02);
    sVisor.material = seekerVisorMat;
    sVisor.isPickable = false;
    this.aiSeekerMeshes.push(sVisor);

    const legXs: readonly number[] = [-0.12, 0.12];
    for (let i = 0; i < legXs.length; i += 1) {
      const leg = CreateCapsule(
        `meccha-seeker-leg-${String(i)}`,
        { height: 0.64, radius: 0.11, tessellation: 10, subdivisions: 2 },
        scene,
      );
      leg.parent = this.aiSeekerRoot;
      leg.position.set(legXs[i] ?? 0, 0.32, 0);
      leg.material = seekerBodyMat;
      leg.isPickable = false;
      this.aiSeekerMeshes.push(leg);
    }

    // Floating ? / ! suspicion beacon above AI Seeker head
    this.aiSuspicionMat = new StandardMaterial("meccha-suspicion-mat", scene);
    this.aiSuspicionMat.disableLighting = true;
    this.aiSuspicionMat.emissiveColor = SUSPICION_AMBER.clone();

    this.aiSuspicionOrb = CreateCapsule(
      "meccha-suspicion-orb",
      { height: 0.34, radius: 0.075, tessellation: 8, subdivisions: 2 },
      scene,
    );
    this.aiSuspicionOrb.parent = this.aiSeekerRoot;
    this.aiSuspicionOrb.position.set(0, 1.92, 0);
    this.aiSuspicionOrb.material = this.aiSuspicionMat;
    this.aiSuspicionOrb.isPickable = false;
    this.aiSuspicionOrb.setEnabled(false);

    // Subtle translucent vision cone on floor in front of AI Seeker
    this.aiVisionMat = new StandardMaterial("meccha-vision-mat", scene);
    this.aiVisionMat.disableLighting = true;
    this.aiVisionMat.emissiveColor = Color3.FromHexString("#FF4D6D");
    this.aiVisionMat.alpha = 0.16;
    this.aiVisionMat.backFaceCulling = false;

    this.aiVisionCone = CreateDisc(
      "meccha-vision-cone",
      { radius: 6.2, tessellation: 16, arc: 0.3 },
      scene,
    );
    this.aiVisionCone.parent = this.aiSeekerRoot;
    this.aiVisionCone.position.set(0, 0.03, 0);
    // Lay flat on floor pointing forward (+Z)
    this.aiVisionCone.rotation.set(Math.PI * 0.5, -Math.PI * 0.5 + 0.3 * Math.PI, 0);
    this.aiVisionCone.material = this.aiVisionMat;
    this.aiVisionCone.isPickable = false;

    this.aiSeekerRoot.setEnabled(false);

    // Pooled Rainbow Neon Tracers (3 glowing offset ribbons per shot, Ref #04)
    const ribbonHexes: readonly string[] = [
      RAINBOW_TRACER_PALETTE[0] ?? "#3AF2FF",
      RAINBOW_TRACER_PALETTE[1] ?? "#FFE63B",
      RAINBOW_TRACER_PALETTE[2] ?? "#FF4D8D",
    ];
    const ribbonOffsets: readonly (readonly [number, number])[] = [
      [0, 0.032],
      [-0.028, -0.02],
      [0.028, -0.02],
    ];
    for (let i = 0; i < MAX_ACTIVE_TRACERS; i += 1) {
      const root = new TransformNode(`meccha-tracer-${String(i)}`, scene);
      const ribbons: Mesh[] = [];
      const mats: StandardMaterial[] = [];
      for (let r = 0; r < 3; r += 1) {
        const mat = new StandardMaterial(`meccha-tracer-${String(i)}-m${String(r)}`, scene);
        mat.disableLighting = true;
        mat.emissiveColor = Color3.FromHexString(ribbonHexes[r] ?? "#3AF2FF");
        mat.alpha = 0.92;
        const beam = CreateCylinder(
          `meccha-tracer-${String(i)}-r${String(r)}`,
          { height: 1, diameter: r === 0 ? 0.048 : 0.034, tessellation: 6 },
          scene,
        );
        beam.parent = root;
        const off = ribbonOffsets[r];
        beam.position.set(off?.[0] ?? 0, 0, off?.[1] ?? 0);
        beam.material = mat;
        beam.isPickable = false;
        ribbons.push(beam);
        mats.push(mat);
      }
      root.setEnabled(false);
      this.tracerSlots.push({ root, ribbons, mats });
    }

    // Pooled Wall Paint Splats (capped 24)
    for (let i = 0; i < MAX_WALL_SPLATS; i += 1) {
      const mat = new StandardMaterial(`meccha-splat-mat-${String(i)}`, scene);
      mat.disableLighting = true;
      mat.emissiveColor = Color3.FromHexString("#3EFFD3");
      mat.alpha = 0.9;
      mat.backFaceCulling = false;

      const disc = CreateDisc(
        `meccha-splat-${String(i)}`,
        { radius: 0.5, tessellation: 14 },
        scene,
      );
      disc.material = mat;
      disc.isPickable = false;
      disc.setEnabled(false);
      this.splatSlots.push({ mesh: disc, mat, activeId: -1 });
    }

    // Pooled Confetti / Paint Droplet burst (1 ThinInstance draw call, 48 slots)
    this.confettiMat = new StandardMaterial("meccha-confetti-mat", scene);
    this.confettiMat.disableLighting = true;
    this.confettiMat.emissiveColor = Color3.White();
    this.confettiMat.freeze();

    this.confettiMesh = CreateBox("meccha-confetti-base", { size: 0.11 }, scene);
    this.confettiMesh.material = this.confettiMat;
    this.confettiMesh.isPickable = false;
    this.confettiMesh.alwaysSelectAsActiveMesh = true;

    for (let i = 0; i < MAX_CONFETTI; i += 1) {
      this.confettiPool.push({
        active: false,
        x: 0,
        y: -20,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        rotX: 0,
        rotY: 0,
        rotZ: 0,
        age: 0,
        maxAge: 1,
        r: 1,
        g: 1,
        b: 1,
      });
      Matrix.ComposeToRef(ZERO_SCALE, IDENTITY_QUAT, Vector3.ZeroReadOnly, SCRATCH_MATRIX);
      SCRATCH_MATRIX.copyToArray(this.confettiMatrices, i * 16);
      this.confettiColors[i * 4] = 1;
      this.confettiColors[i * 4 + 1] = 1;
      this.confettiColors[i * 4 + 2] = 1;
      this.confettiColors[i * 4 + 3] = 1;
    }
    this.confettiMesh.thinInstanceSetBuffer("matrix", this.confettiMatrices, 16, false);
    this.confettiMesh.thinInstanceSetBuffer("color", this.confettiColors, 4, false);
    this.confettiMesh.setEnabled(false);

    this.ensureShotgunVisuals();
  }

  /** Resets visual oscillation phase for deterministic E2E screenshots. */
  resetVisualPhase(): void {
    this.visualTime = 0;
  }

  /**
   * Synchronizes all chameleons, AI/FP seeker visuals, rainbow tracers, wall splats,
   * confetti bursts, and camera transform from the current simulation snapshot.
   */
  sync(snapshot: MecchaSnapshot, events: readonly SimEvent[], dtSeconds: number): void {
    if (this.disposed) {
      return;
    }

    const effectiveDt = snapshot.frozen || snapshot.paused ? 0 : Math.max(0, dtSeconds);
    this.visualTime += effectiveDt;

    if (snapshot.worldRevision !== this.lastWorldRevision) {
      this.lastWorldRevision = snapshot.worldRevision;
      this.flushRoundVisuals();
    }

    // Upgrade procedural shotgun fallbacks once compiled .glb loads
    if (
      (!this.fpShotgunUsingModel || !this.aiShotgunUsingModel) &&
      this.catalog.isLoaded("painted-shotgun")
    ) {
      this.ensureShotgunVisuals();
    }

    // Handle burst events
    for (const ev of events) {
      if (ev.type === "chameleon-spotted") {
        this.spawnConfettiBurst(ev.x, ev.y + 0.9, ev.z, 16);
      } else if (ev.type === "shot-miss") {
        this.spawnConfettiBurst(
          ev.splat.pos.x,
          ev.splat.pos.y,
          ev.splat.pos.z,
          6,
          ev.splat.colorHex,
        );
      } else if (ev.type === "round-reveal") {
        for (const hider of snapshot.hiders) {
          this.spawnConfettiBurst(hider.x, hider.y + 1.2, hider.z, 8);
        }
      }
    }

    this.syncChameleons(snapshot, effectiveDt);
    this.syncSeekerVisuals(snapshot, effectiveDt);
    this.syncTracers(snapshot.tracers);
    this.syncSplats(snapshot.splats);
    this.syncConfetti(effectiveDt);
    this.syncCamera(snapshot);
  }

  /** Raycasts screen coordinates against the player chameleon for direct 3D brush painting. */
  pickChameleonPaintTarget(screenX: number, screenY: number): ChameleonPaintPickResult | null {
    if (this.disposed) {
      return null;
    }
    const pick = this.scene.pick(screenX, screenY, (mesh: AbstractMesh) => {
      if (!mesh.isEnabled() || !mesh.metadata || typeof mesh.metadata !== "object") {
        return false;
      }
      return (mesh.metadata as ChameleonMeshMetadata).isPlayerChameleon === true;
    });
    if (!pick.hit || !pick.pickedMesh) {
      return null;
    }
    const meta = pick.pickedMesh.metadata as ChameleonMeshMetadata;
    const uv = pick.getTextureCoordinates();
    const zone = meta.bodyZone ?? (uv ? resolveBodyZoneFromUv(uv.x, uv.y) : "torso");
    const rect = BODY_ZONE_UV_RECTS[zone];
    const u = uv ? clamp(uv.x, rect.u0, rect.u1) : (rect.u0 + rect.u1) * 0.5;
    const v = uv ? clamp(uv.y, rect.v0, rect.v1) : (rect.v0 + rect.v1) * 0.5;
    return {
      chameleonId: meta.chameleonId ?? "player-hider",
      zone,
      u,
      v,
    };
  }

  /** Raycasts screen coordinates against room walls, floors, and props for the 3D Eyedropper. */
  pickWorldEyedropperTarget(screenX: number, screenY: number): SurfacePickMeta | null {
    if (this.disposed) {
      return null;
    }
    const pick = this.scene.pick(screenX, screenY, (mesh: AbstractMesh) => {
      if (!mesh.isEnabled()) {
        return false;
      }
      return readSurfacePickMeta(mesh) !== null;
    });
    if (!pick.hit || !pick.pickedMesh) {
      return null;
    }
    return readSurfacePickMeta(pick.pickedMesh);
  }

  private ensureShotgunVisuals(): void {
    const modelReady = this.catalog.isLoaded("painted-shotgun");

    // 1. First-person viewmodel shotgun
    if (modelReady && !this.fpShotgunUsingModel) {
      if (this.fpShotgunFallback) {
        this.fpShotgunFallback.dispose();
        this.fpShotgunFallback = null;
      }
      const inst = this.catalog.instantiate("painted-shotgun", {
        namePrefix: "fp-painted-shotgun",
        freezeWorldMatrix: false,
      });
      if (inst) {
        inst.root.parent = this.fpGunAnchor;
        inst.root.position.set(0, 0, 0);
        inst.root.rotation.set(0.03, -0.04, 0);
        inst.root.scaling.set(0.95, 0.95, 0.95);
        this.fpShotgunInstance = inst;
        this.fpShotgunUsingModel = true;
      }
    } else if (!this.fpShotgunUsingModel && !this.fpShotgunFallback) {
      const mat = new StandardMaterial("fp-shotgun-fb-mat", this.scene);
      mat.diffuseColor = Color3.FromHexString("#B84B1E");
      mat.specularColor = new Color3(0.35, 0.35, 0.35);
      mat.maxSimultaneousLights = 4;
      this.fpShotgunMatFallback = mat;

      const fb = CreateBox("fp-shotgun-fb", { width: 0.08, height: 0.14, depth: 0.85 }, this.scene);
      fb.parent = this.fpGunAnchor;
      fb.position.set(0, 0, 0.12);
      fb.material = mat;
      fb.isPickable = false;
      this.fpShotgunFallback = fb;
    }

    // 2. Third-person AI Seeker shotgun
    if (modelReady && !this.aiShotgunUsingModel) {
      if (this.aiShotgunFallback) {
        this.aiShotgunFallback.dispose();
        this.aiShotgunFallback = null;
      }
      const inst = this.catalog.instantiate("painted-shotgun", {
        namePrefix: "ai-painted-shotgun",
        freezeWorldMatrix: false,
      });
      if (inst) {
        inst.root.parent = this.aiSeekerGunAnchor;
        inst.root.position.set(0, 0, 0);
        inst.root.rotation.set(0, 0, 0);
        inst.root.scaling.set(1.05, 1.05, 1.05);
        this.aiShotgunInstance = inst;
        this.aiShotgunUsingModel = true;
      }
    } else if (!this.aiShotgunUsingModel && !this.aiShotgunFallback) {
      const fb = CreateBox("ai-shotgun-fb", { width: 0.09, height: 0.14, depth: 0.85 }, this.scene);
      fb.parent = this.aiSeekerGunAnchor;
      fb.material = this.fpShotgunMatFallback;
      fb.isPickable = false;
      this.aiShotgunFallback = fb;
    }

    if (this.fpShotgunUsingModel && this.aiShotgunUsingModel && this.fpShotgunMatFallback) {
      this.fpShotgunMatFallback.dispose();
      this.fpShotgunMatFallback = null;
    }
  }

  private syncChameleons(snapshot: MecchaSnapshot, dtSeconds: number): void {
    const isReveal = snapshot.mode === "reveal";
    this.activeIdScratch.clear();

    for (const hider of snapshot.hiders) {
      this.activeIdScratch.add(hider.id);
      let rig = this.chameleonRigs.get(hider.id);
      if (!rig) {
        rig = new ChameleonRig(this.scene, hider, this.tauntRingMat);
        this.chameleonRigs.set(hider.id, rig);
      }
      rig.sync(hider, isReveal, dtSeconds, this.visualTime);
    }

    for (const [id, rig] of this.chameleonRigs) {
      if (!this.activeIdScratch.has(id)) {
        rig.dispose();
        this.chameleonRigs.delete(id);
      }
    }
  }

  private syncSeekerVisuals(snapshot: MecchaSnapshot, _dtSeconds: number): void {
    const seeker: SeekerActorState = snapshot.seeker;
    const showFirstPersonGun =
      snapshot.role === "seeker" &&
      (snapshot.mode === "hunt" || snapshot.mode === "prep" || snapshot.mode === "paused");

    if (showFirstPersonGun) {
      if (!this.fpGunRoot.isEnabled()) {
        this.fpGunRoot.setEnabled(true);
      }
      const zoomBlend = seeker.zooming ? 1 : 0;
      const recoil = clamp(seeker.recoilTimer / 0.24, 0, 1);
      const moveSpeed = Math.hypot(seeker.vx, seeker.vz);
      const bob =
        moveSpeed > 0.25 && !seeker.zooming
          ? Math.sin(this.visualTime * 9.5) * 0.012 * clamp(moveSpeed / 5.5, 0, 1)
          : 0;
      const swayX = Math.sin(this.visualTime * 1.9) * 0.004 * (1 - zoomBlend * 0.7);
      const swayY = Math.cos(this.visualTime * 1.4) * 0.004 * (1 - zoomBlend * 0.7);

      const baseX = lerp(0.27, 0.14, zoomBlend) + swayX;
      const baseY = lerp(-0.24, -0.18, zoomBlend) + bob + swayY + recoil * 0.035;
      const baseZ = lerp(0.54, 0.44, zoomBlend) - recoil * 0.09;

      this.fpGunRoot.position.set(baseX, baseY, baseZ);
      this.fpGunRoot.rotation.set(-recoil * 0.24, lerp(-0.06, -0.01, zoomBlend), 0);
    } else if (this.fpGunRoot.isEnabled()) {
      this.fpGunRoot.setEnabled(false);
    }

    // 3rd-person AI Seeker visible in Hider Hunt & Reveal (and only when paused from Hunt/Reveal)
    const showAiSeeker =
      !seeker.isPlayer &&
      (snapshot.mode === "hunt" ||
        snapshot.mode === "reveal" ||
        (snapshot.mode === "paused" &&
          (snapshot.pausedFromMode === "hunt" || snapshot.pausedFromMode === "reveal")));
    if (showAiSeeker) {
      if (!this.aiSeekerRoot.isEnabled()) {
        this.aiSeekerRoot.setEnabled(true);
      }
      this.aiSeekerRoot.position.set(seeker.x, seeker.y, seeker.z);
      this.aiSeekerRoot.rotation.set(0, seeker.yaw, 0);

      // Show suspicion beacon above head when AI Seeker gets curious or aims
      if (seeker.suspicion > 0.12 && snapshot.mode !== "reveal") {
        if (!this.aiSuspicionOrb.isEnabled()) {
          this.aiSuspicionOrb.setEnabled(true);
        }
        const isAlert = seeker.aiBehavior === "aiming" || seeker.suspicion > 0.72;
        this.aiSuspicionMat.emissiveColor.copyFrom(isAlert ? SUSPICION_RED : SUSPICION_AMBER);
        const s = 0.7 + seeker.suspicion * 0.65;
        this.aiSuspicionOrb.scaling.set(s, s, s);
      } else if (this.aiSuspicionOrb.isEnabled()) {
        this.aiSuspicionOrb.setEnabled(false);
      }

      const wantCone = snapshot.mode === "hunt";
      if (this.aiVisionCone.isEnabled() !== wantCone) {
        this.aiVisionCone.setEnabled(wantCone);
      }
    } else if (this.aiSeekerRoot.isEnabled()) {
      this.aiSeekerRoot.setEnabled(false);
    }
  }

  private syncTracers(tracers: readonly RainbowTracerState[]): void {
    for (let i = 0; i < this.tracerSlots.length; i += 1) {
      const slot = this.tracerSlots[i];
      if (!slot) continue;
      const tracer = tracers[i];
      if (!tracer) {
        if (slot.root.isEnabled()) {
          slot.root.setEnabled(false);
        }
        continue;
      }

      SCRATCH_DIR.set(
        tracer.end.x - tracer.start.x,
        tracer.end.y - tracer.start.y,
        tracer.end.z - tracer.start.z,
      );
      const length = SCRATCH_DIR.length();
      if (length < 0.05) {
        if (slot.root.isEnabled()) {
          slot.root.setEnabled(false);
        }
        continue;
      }

      SCRATCH_MID.set(
        (tracer.start.x + tracer.end.x) * 0.5,
        (tracer.start.y + tracer.end.y) * 0.5,
        (tracer.start.z + tracer.end.z) * 0.5,
      );
      SCRATCH_DIR.scaleInPlace(1 / length);
      Quaternion.FromUnitVectorsToRef(UP_AXIS, SCRATCH_DIR, SCRATCH_QUAT);

      if (!slot.root.isEnabled()) {
        slot.root.setEnabled(true);
      }
      slot.root.position.copyFrom(SCRATCH_MID);
      if (!slot.root.rotationQuaternion) {
        slot.root.rotationQuaternion = SCRATCH_QUAT.clone();
      } else {
        slot.root.rotationQuaternion.copyFrom(SCRATCH_QUAT);
      }
      slot.root.scaling.set(1, length, 1);

      const alpha = clamp(1 - tracer.age / Math.max(0.05, tracer.maxAge), 0.08, 0.95);
      for (const mat of slot.mats) {
        mat.alpha = alpha;
      }
    }
  }

  private syncSplats(splats: readonly PaintSplatDecalState[]): void {
    for (let i = 0; i < this.splatSlots.length; i += 1) {
      const slot = this.splatSlots[i];
      if (!slot) continue;
      const splat = splats[i];
      if (!splat) {
        if (slot.mesh.isEnabled()) {
          slot.mesh.setEnabled(false);
          slot.activeId = -1;
        }
        continue;
      }

      if (slot.activeId !== splat.id) {
        slot.activeId = splat.id;
        const rgb = hexToRgb(splat.colorHex);
        SCRATCH_COLOR.set(rgb.r / 255, rgb.g / 255, rgb.b / 255);
        slot.mat.emissiveColor.copyFrom(SCRATCH_COLOR);

        // Offset slightly off surface normal to avoid z-fighting
        SCRATCH_DIR.set(splat.normal.x, splat.normal.y, splat.normal.z);
        if (SCRATCH_DIR.lengthSquared() < 0.001) {
          SCRATCH_DIR.set(0, 1, 0);
        } else {
          SCRATCH_DIR.normalize();
        }

        slot.mesh.position.set(
          splat.pos.x + SCRATCH_DIR.x * 0.028,
          splat.pos.y + SCRATCH_DIR.y * 0.028,
          splat.pos.z + SCRATCH_DIR.z * 0.028,
        );
        // Disc faces -Z locally; orient +Z toward wall normal
        SCRATCH_TARGET.set(
          slot.mesh.position.x + SCRATCH_DIR.x,
          slot.mesh.position.y + SCRATCH_DIR.y,
          slot.mesh.position.z + SCRATCH_DIR.z,
        );
        slot.mesh.lookAt(SCRATCH_TARGET);
        const s = clamp(splat.radius * 2, 0.25, 1.2);
        slot.mesh.scaling.set(s, s, 1);
        slot.mesh.setEnabled(true);
      }
    }
  }

  private spawnConfettiBurst(
    x: number,
    y: number,
    z: number,
    count: number,
    overrideHex?: string,
  ): void {
    if (count <= 0) {
      return;
    }
    if (!this.confettiMesh.isEnabled()) {
      this.confettiMesh.setEnabled(true);
    }
    for (let i = 0; i < count; i += 1) {
      const p = this.confettiPool[this.confettiCursor];
      this.confettiCursor = (this.confettiCursor + 1) % MAX_CONFETTI;
      if (!p) continue;

      const angle = (i / Math.max(1, count)) * Math.PI * 2 + this.visualTime;
      const speed = 1.4 + ((i * 37) % 10) * 0.28;
      p.active = true;
      p.x = x;
      p.y = y;
      p.z = z;
      p.vx = Math.cos(angle) * speed;
      p.vy = 2.6 + ((i * 19) % 7) * 0.45;
      p.vz = Math.sin(angle) * speed;
      p.rotX = i * 0.7;
      p.rotY = i * 1.1;
      p.rotZ = i * 0.4;
      p.age = 0;
      p.maxAge = 1.1 + (i % 4) * 0.25;

      const hex =
        overrideHex ?? RAINBOW_TRACER_PALETTE[i % RAINBOW_TRACER_PALETTE.length] ?? "#3EFFD3";
      const rgb = hexToRgb(hex);
      p.r = rgb.r / 255;
      p.g = rgb.g / 255;
      p.b = rgb.b / 255;
    }
  }

  private syncConfetti(dtSeconds: number): void {
    if (!this.confettiMesh.isEnabled()) {
      return;
    }
    let anyDirty = false;
    let anyActive = false;
    for (let i = 0; i < MAX_CONFETTI; i += 1) {
      const p = this.confettiPool[i];
      if (!p || !p.active) continue;
      anyDirty = true;
      p.age += dtSeconds;
      if (p.age >= p.maxAge) {
        p.active = false;
        Matrix.ComposeToRef(ZERO_SCALE, IDENTITY_QUAT, Vector3.ZeroReadOnly, SCRATCH_MATRIX);
        SCRATCH_MATRIX.copyToArray(this.confettiMatrices, i * 16);
        continue;
      }
      anyActive = true;
      p.vy -= 8.8 * dtSeconds;
      p.x += p.vx * dtSeconds;
      p.y = Math.max(0.06, p.y + p.vy * dtSeconds);
      p.z += p.vz * dtSeconds;
      p.rotX += 5.2 * dtSeconds;
      p.rotY += 4.1 * dtSeconds;

      const lifeScale = clamp(1 - p.age / p.maxAge, 0.2, 1);
      SCRATCH_SCALE.set(lifeScale, lifeScale * 0.4, lifeScale);
      Quaternion.RotationYawPitchRollToRef(p.rotY, p.rotX, p.rotZ, SCRATCH_QUAT);
      SCRATCH_POS.set(p.x, p.y, p.z);
      Matrix.ComposeToRef(SCRATCH_SCALE, SCRATCH_QUAT, SCRATCH_POS, SCRATCH_MATRIX);
      SCRATCH_MATRIX.copyToArray(this.confettiMatrices, i * 16);

      const ci = i * 4;
      this.confettiColors[ci] = p.r;
      this.confettiColors[ci + 1] = p.g;
      this.confettiColors[ci + 2] = p.b;
      this.confettiColors[ci + 3] = 1;
    }

    if (anyDirty) {
      this.confettiMesh.thinInstanceBufferUpdated("matrix");
      this.confettiMesh.thinInstanceBufferUpdated("color");
    }
    if (!anyActive) {
      this.confettiMesh.setEnabled(false);
    }
  }

  private syncCamera(snapshot: MecchaSnapshot): void {
    const stage = getStageDefinition(snapshot.stageId);

    if (snapshot.mode === "title") {
      const sway = Math.sin(this.visualTime * 0.32) * 0.55;
      this.camera.position.set(
        stage.titleCameraPos.x + sway,
        stage.titleCameraPos.y,
        stage.titleCameraPos.z,
      );
      SCRATCH_TARGET.set(
        stage.titleCameraTarget.x,
        stage.titleCameraTarget.y,
        stage.titleCameraTarget.z,
      );
      this.camera.setTarget(SCRATCH_TARGET);
      this.camera.fov = DEFAULT_CAMERA_FOV;
      return;
    }

    if (snapshot.mode === "reveal") {
      // Wide dramatic high-angle showcase framing the spotlighted chameleons & rainbow tracers
      const sweep = Math.sin(this.visualTime * 0.4) * 1.15;
      this.camera.position.set(
        clamp(
          stage.titleCameraPos.x * 0.92 + sweep,
          -stage.arenaHalfW + 0.8,
          stage.arenaHalfW - 0.8,
        ),
        Math.min(stage.ceilingY - 0.55, stage.titleCameraPos.y + 0.75),
        clamp(stage.titleCameraPos.z * 0.95, -stage.arenaHalfD + 0.8, stage.arenaHalfD - 0.8),
      );
      SCRATCH_TARGET.set(0, 1.05, 1.4);
      this.camera.setTarget(SCRATCH_TARGET);
      this.camera.fov = DEFAULT_CAMERA_FOV;
      return;
    }

    if (snapshot.role === "seeker") {
      const seeker = snapshot.seeker;
      const eyeY = seeker.crouching ? SEEKER_EYE_CROUCH : SEEKER_EYE_STAND;
      this.camera.position.set(seeker.x, seeker.y + eyeY, seeker.z);
      // Matches simulation.ts: dx = sin(yaw)*cos(pitch), dy = sin(pitch), dz = cos(yaw)*cos(pitch)
      this.camera.rotation.set(-seeker.pitch, seeker.yaw, 0);
      this.camera.fov = snapshot.cameraFov;
      return;
    }

    // Hider 3rd-person orbit camera (clamped cleanly inside room walls)
    const player = snapshot.playerHider;
    if (!player) {
      return;
    }

    const poseH = POSE_META[player.pose].height;
    const focusY = player.y + Math.max(0.45, poseH * 0.58);
    const paintOpen = snapshot.activeOverlay === "paint";
    const dist = paintOpen ? Math.min(snapshot.orbitDistance, 2.55) : snapshot.orbitDistance;
    const cosP = Math.cos(snapshot.orbitPitch);
    const sinP = Math.sin(snapshot.orbitPitch);
    const sinY = Math.sin(snapshot.orbitYaw);
    const cosY = Math.cos(snapshot.orbitYaw);

    // When Paint Studio is docked on the left, nudge target slightly left of screen center so
    // the chameleon sits squarely in the unobstructed right 72% viewport (Ref #01 & #08).
    // Camera looks along (-sinY, 0, -cosY), so left-handed right = up × forward = (-cosY, 0, sinY).
    const rightX = -cosY;
    const rightZ = sinY;
    const panelOffset = paintOpen ? -0.42 : 0;

    const targetX = player.x + rightX * panelOffset;
    const targetZ = player.z + rightZ * panelOffset;

    const armDirX = sinY * cosP;
    const armDirY = sinP;
    const armDirZ = cosY * cosP;

    // Pull orbit arm cleanly inside outer room walls and tall interior partitions/columns
    let maxArmT = dist;
    const wallMargin = 0.45;
    if (Math.abs(armDirX) > 1e-5) {
      const tx =
        armDirX > 0
          ? (stage.arenaHalfW - wallMargin - targetX) / armDirX
          : (-stage.arenaHalfW + wallMargin - targetX) / armDirX;
      if (tx > 0 && tx < maxArmT) maxArmT = tx;
    }
    if (Math.abs(armDirZ) > 1e-5) {
      const tz =
        armDirZ > 0
          ? (stage.arenaHalfD - wallMargin - targetZ) / armDirZ
          : (-stage.arenaHalfD + wallMargin - targetZ) / armDirZ;
      if (tz > 0 && tz < maxArmT) maxArmT = tz;
    }
    if (Math.abs(armDirY) > 1e-5) {
      const ty =
        armDirY > 0 ? (stage.ceilingY - 0.35 - focusY) / armDirY : (0.35 - focusY) / armDirY;
      if (ty > 0 && ty < maxArmT) maxArmT = ty;
    }

    // Ray-AABB check against tall solid interior walls/partitions so camera never clips behind them
    for (const box of stage.colliders) {
      if (box.solid === false || box.maxY < 1.8) continue;
      let tMin = 0;
      let tMax = maxArmT;

      // X slab
      if (Math.abs(armDirX) < 1e-6) {
        if (targetX < box.minX - 0.2 || targetX > box.maxX + 0.2) continue;
      } else {
        const invX = 1 / armDirX;
        let t1 = (box.minX - 0.2 - targetX) * invX;
        let t2 = (box.maxX + 0.2 - targetX) * invX;
        if (t1 > t2) {
          const tmp = t1;
          t1 = t2;
          t2 = tmp;
        }
        if (t1 > tMin) tMin = t1;
        if (t2 < tMax) tMax = t2;
        if (tMin > tMax) continue;
      }

      // Y slab
      if (Math.abs(armDirY) < 1e-6) {
        if (focusY < box.minY || focusY > box.maxY) continue;
      } else {
        const invY = 1 / armDirY;
        let t1 = (box.minY - focusY) * invY;
        let t2 = (box.maxY - focusY) * invY;
        if (t1 > t2) {
          const tmp = t1;
          t1 = t2;
          t2 = tmp;
        }
        if (t1 > tMin) tMin = t1;
        if (t2 < tMax) tMax = t2;
        if (tMin > tMax) continue;
      }

      // Z slab
      if (Math.abs(armDirZ) < 1e-6) {
        if (targetZ < box.minZ - 0.2 || targetZ > box.maxZ + 0.2) continue;
      } else {
        const invZ = 1 / armDirZ;
        let t1 = (box.minZ - 0.2 - targetZ) * invZ;
        let t2 = (box.maxZ + 0.2 - targetZ) * invZ;
        if (t1 > t2) {
          const tmp = t1;
          t1 = t2;
          t2 = tmp;
        }
        if (t1 > tMin) tMin = t1;
        if (t2 < tMax) tMax = t2;
        if (tMin > tMax) continue;
      }

      if (tMin > 0.08 && tMin < maxArmT) {
        maxArmT = Math.max(0.75, tMin - 0.06);
      }
    }

    const finalDist = Math.max(0.65, maxArmT);
    const rawCamX = targetX + armDirX * finalDist;
    const rawCamY = focusY + armDirY * finalDist;
    const rawCamZ = targetZ + armDirZ * finalDist;

    this.camera.position.set(
      clamp(rawCamX, -stage.arenaHalfW + wallMargin, stage.arenaHalfW - wallMargin),
      clamp(rawCamY, 0.35, stage.ceilingY - 0.35),
      clamp(rawCamZ, -stage.arenaHalfD + wallMargin, stage.arenaHalfD - wallMargin),
    );
    SCRATCH_TARGET.set(targetX, focusY, targetZ);
    this.camera.setTarget(SCRATCH_TARGET);
    this.camera.fov = DEFAULT_CAMERA_FOV;
  }

  private flushRoundVisuals(): void {
    for (const rig of this.chameleonRigs.values()) {
      rig.dispose();
    }
    this.chameleonRigs.clear();

    for (const slot of this.tracerSlots) {
      slot.root.setEnabled(false);
    }
    for (const slot of this.splatSlots) {
      slot.mesh.setEnabled(false);
      slot.activeId = -1;
    }
    for (let i = 0; i < MAX_CONFETTI; i += 1) {
      const p = this.confettiPool[i];
      if (p) {
        p.active = false;
      }
      Matrix.ComposeToRef(ZERO_SCALE, IDENTITY_QUAT, Vector3.ZeroReadOnly, SCRATCH_MATRIX);
      SCRATCH_MATRIX.copyToArray(this.confettiMatrices, i * 16);
    }
    this.confettiMesh.thinInstanceBufferUpdated("matrix");
    if (this.confettiMesh.isEnabled()) {
      this.confettiMesh.setEnabled(false);
    }
  }

  dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;

    for (const rig of this.chameleonRigs.values()) {
      rig.dispose();
    }
    this.chameleonRigs.clear();
    this.activeIdScratch.clear();

    this.fpShotgunInstance?.dispose();
    this.fpShotgunInstance = null;
    this.fpShotgunFallback?.dispose();
    this.fpShotgunFallback = null;
    this.fpShotgunMatFallback?.dispose();
    this.fpShotgunMatFallback = null;
    this.fpForearmMesh.dispose();
    this.fpForearmMat.dispose();
    this.fpGunAnchor.dispose();
    this.fpGunRoot.dispose();

    this.aiShotgunInstance?.dispose();
    this.aiShotgunInstance = null;
    this.aiShotgunFallback?.dispose();
    this.aiShotgunFallback = null;
    for (const mesh of this.aiSeekerMeshes) {
      mesh.dispose();
    }
    this.aiSeekerMeshes.length = 0;
    for (const mat of this.aiSeekerMats) {
      mat.dispose();
    }
    this.aiSeekerMats.length = 0;
    this.aiSuspicionOrb.dispose();
    this.aiSuspicionMat.dispose();
    this.aiVisionCone.dispose();
    this.aiVisionMat.dispose();
    this.aiSeekerGunAnchor.dispose();
    this.aiSeekerRoot.dispose();

    for (const slot of this.tracerSlots) {
      for (const beam of slot.ribbons) {
        beam.dispose();
      }
      for (const mat of slot.mats) {
        mat.dispose();
      }
      slot.root.dispose();
    }
    this.tracerSlots.length = 0;

    for (const slot of this.splatSlots) {
      slot.mesh.dispose();
      slot.mat.dispose();
    }
    this.splatSlots.length = 0;

    this.confettiMesh.dispose();
    this.confettiMat.dispose();
    this.tauntRingMat.dispose();
  }
}
