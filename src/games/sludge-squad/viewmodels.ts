import "@babylonjs/core/Meshes/instancedMesh";
import "@babylonjs/core/Meshes/thinInstanceMesh";
import type { Camera } from "@babylonjs/core/Cameras/camera";
import { TargetCamera } from "@babylonjs/core/Cameras/targetCamera";
import { Constants } from "@babylonjs/core/Engines/constants";
import type { Material } from "@babylonjs/core/Materials/material";
import { PBRMaterial } from "@babylonjs/core/Materials/PBR/pbrMaterial";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { DynamicTexture } from "@babylonjs/core/Materials/Textures/dynamicTexture";
import { Texture } from "@babylonjs/core/Materials/Textures/texture";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { AbstractMesh } from "@babylonjs/core/Meshes/abstractMesh";
import { Matrix, Quaternion, Vector3 } from "@babylonjs/core/Maths/math.vector";
import { CreateBox } from "@babylonjs/core/Meshes/Builders/boxBuilder";
import { CreateCylinder } from "@babylonjs/core/Meshes/Builders/cylinderBuilder";
import { CreatePlane } from "@babylonjs/core/Meshes/Builders/planeBuilder";
import { VertexBuffer } from "@babylonjs/core/Buffers/buffer";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { VertexData } from "@babylonjs/core/Meshes/mesh.vertexData";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import type { Node } from "@babylonjs/core/node";
import type { Scene } from "@babylonjs/core/scene";
import type { ModelInstance } from "../../shared/modelAssets.ts";
import { GRENADE_RELEASE_SEC, GRENADE_THROW_ANIM_SEC, WEAPON_SPECS } from "./constants.ts";
import type { ToxicModelCatalog } from "./modelCatalog.ts";
import { createMuzzleFlashRig, type MuzzleFlashRig } from "./muzzleFlash.ts";
import type {
  CommandoClassId,
  GameMode,
  HubModalKind,
  MeleeWeaponId,
  PlayerSimState,
  ThrowableKind,
  ToxicModelId,
  WeaponId,
} from "./types.ts";
import { sampleTerrainHeight } from "./worldData.ts";

export interface ViewmodelMotionInput {
  readonly lookDeltaYaw: number;
  readonly lookDeltaPitch: number;
  readonly strafeVel: number;
  readonly forwardVel: number;
  readonly verticalVel: number;
  readonly landedImpulse: number;
}

interface ViewmodelSimState {
  readonly worldRevision: number;
  readonly mode: GameMode;
  readonly hubModal?: HubModalKind;
  readonly classId?: CommandoClassId;
  readonly visualTimeSec: number;
  readonly player: PlayerSimState;
}

type ViewmodelSlotId = WeaponId | MeleeWeaponId;

const FIREARM_SLOT_IDS: readonly WeaponId[] = [
  "assault-rifle",
  "holo-shotgun",
  "keris-smg",
  "mk110-sniper",
  "casull-revolver",
  "flamethrower",
  "thumper-gl",
];

const MELEE_SLOT_IDS: readonly MeleeWeaponId[] = ["wonderboy-bat", "katana", "fire-axe"];

const VIEWMODEL_MODEL_IDS: Readonly<Partial<Record<ViewmodelSlotId, ToxicModelId>>> = {
  "assault-rifle": "assault-rifle",
  "holo-shotgun": "holo-shotgun",
  "keris-smg": "vm-smg",
  "mk110-sniper": "vm-sniper",
  "casull-revolver": "vm-sidearm",
  flamethrower: "flamethrower",
  "thumper-gl": "vm-thumper",
  "wonderboy-bat": "wonderboy-bat",
  katana: "vm-katana",
  "fire-axe": "vm-fire-axe",
};

const GLB_VIEWMODEL_SLOT_IDS: readonly ViewmodelSlotId[] = [
  "assault-rifle",
  "holo-shotgun",
  "keris-smg",
  "mk110-sniper",
  "casull-revolver",
  "flamethrower",
  "thumper-gl",
  "wonderboy-bat",
  "katana",
  "fire-axe",
];

/** Sight centres in weapon space. The ADS pose is their negation, which puts them on the view axis. */
const SMG_SIGHT_Y = 0.078;
const SMG_SIGHT_Z = 0.082;
const FLAMER_SIGHT_Y = 0.1804;
const FLAMER_SIGHT_Z = 0.014;
const REVOLVER_SIGHT_Y = 0.1145;
const REVOLVER_SIGHT_Z = 0.046;
const THUMPER_SIGHT_Y = 0.152;
const THUMPER_SIGHT_Z = 0.205;

interface WeaponPoseConfig {
  readonly hipX: number;
  readonly hipY: number;
  readonly hipZ: number;
  readonly adsX: number;
  readonly adsY: number;
  readonly adsZ: number;
  readonly muzzleX: number;
  readonly muzzleY: number;
  readonly muzzleZ: number;
  readonly scale: number;
}

const WEAPON_POSE_CONFIGS: Readonly<Record<WeaponId, WeaponPoseConfig>> = {
  "assault-rifle": {
    hipX: 0.25,
    hipY: -0.22,
    hipZ: 0.44,
    adsX: 0.0,
    adsY: -0.12,
    adsZ: 0.23,
    muzzleX: 0.0,
    muzzleY: 0.0585,
    muzzleZ: 0.478,
    scale: 1.0,
  },
  "holo-shotgun": {
    hipX: 0.26,
    hipY: -0.23,
    hipZ: 0.46,
    adsX: 0.0,
    adsY: -0.141,
    adsZ: 0.24,
    muzzleX: 0.0,
    muzzleY: 0.0648,
    muzzleZ: 0.538,
    scale: 1.0,
  },
  "keris-smg": {
    hipX: 0.23,
    hipY: -0.21,
    hipZ: 0.42,
    adsX: 0.0,
    adsY: -SMG_SIGHT_Y,
    adsZ: 0.23,
    muzzleX: 0.0,
    muzzleY: 0.056,
    muzzleZ: 0.37,
    scale: 1.0,
  },
  "mk110-sniper": {
    hipX: 0.27,
    hipY: -0.24,
    hipZ: 0.45,
    adsX: 0.0,
    adsY: -0.14,
    adsZ: 0.22,
    muzzleX: 0.0,
    muzzleY: 0.064,
    muzzleZ: 0.68,
    scale: 1.0,
  },
  "casull-revolver": {
    hipX: 0.22,
    hipY: -0.2,
    hipZ: 0.43,
    adsX: 0.0,
    adsY: -REVOLVER_SIGHT_Y,
    adsZ: 0.26,
    muzzleX: 0.0,
    muzzleY: 0.072,
    muzzleZ: 0.27,
    scale: 1.0,
  },
  flamethrower: {
    hipX: 0.27,
    hipY: -0.24,
    hipZ: 0.48,
    adsX: 0.0,
    adsY: -FLAMER_SIGHT_Y,
    adsZ: 0.34,
    muzzleX: 0.0,
    muzzleY: 0.0684,
    muzzleZ: 0.585,
    scale: 1.0,
  },
  "thumper-gl": {
    hipX: 0.26,
    hipY: -0.23,
    hipZ: 0.45,
    adsX: 0.0,
    adsY: -THUMPER_SIGHT_Y,
    adsZ: 0.26,
    muzzleX: 0.0,
    muzzleY: 0.068,
    muzzleZ: 0.458,
    scale: 1.0,
  },
};

const VIEWMODEL_RENDERING_GROUP = 1;
const WORLD_RENDERING_GROUP = 0;
const MELEE_TOTAL_DURATION_SEC = 0.32;
const WEAPON_SWAP_CUTOVER = 0.44;
/** Fraction of the throw animation at which the simulation spawns the live projectile. */
const OFFHAND_GRENADE_RELEASE_T = GRENADE_RELEASE_SEC / GRENADE_THROW_ANIM_SEC;
const SKILL_CAST_DURATION_SEC = 0.42;
/** Every shot shows its flash for at least this long, however light its recoil. */
const SHOT_FLASH_HOLD_SEC = 0.034;
const FLASH_TEX_SIZE = 128;
const GOLDEN_ANGLE_RAD = 2.399963229728653;

const FLAME_PUFF_POOL_SIZE = 56;
const FLAME_SPARK_POOL_SIZE = 26;
const FLAME_SMOKE_POOL_SIZE = 14;
const FLAME_PUFF_EMIT_INTERVAL_SEC = 1 / 76;
const FLAME_SPARK_EMIT_INTERVAL_SEC = 1 / 30;
const FLAME_SMOKE_EMIT_INTERVAL_SEC = 1 / 16;
const FLAME_AIR_DRAG = 1.5;
const FLAME_PUFF_LIFE_SEC = 0.66;
/** Muzzle speed at which an average puff fades out right at the weapon's damage range. */
const FLAME_PUFF_SPEED =
  (WEAPON_SPECS.flamethrower.range * FLAME_AIR_DRAG) /
  (1 - Math.exp(-FLAME_AIR_DRAG * FLAME_PUFF_LIFE_SEC));
/** Range at which the stream meets the reticle. */
const FLAME_CONVERGE_M = 10;
const FLAME_SPARK_DRAG = 1.45;
const FLAME_SMOKE_DRAG = 3.2;
const FLAME_BUOYANCY = 1.5;
const FLAME_GROUND_CLEARANCE = 0.22;
const FLAME_PUFF_BASE_ALPHA = 0.92;
const FLAME_SPARK_BASE_ALPHA = 0.92;
const FLAME_SMOKE_BASE_ALPHA = 0.44;
// 4 temperature-stage RGBA tints (white-gold -> bright orange -> deep orange -> crimson) for per-instance color buffer
const FLAME_PUFF_TIERS: readonly (readonly [number, number, number, number])[] = [
  [1.0, 244 / 255, 176 / 255, 1.0],
  [1.0, 156 / 255, 30 / 255, 0.86 / FLAME_PUFF_BASE_ALPHA],
  [235 / 255, 78 / 255, 12 / 255, 0.78 / FLAME_PUFF_BASE_ALPHA],
  [184 / 255, 34 / 255, 8 / 255, 0.66 / FLAME_PUFF_BASE_ALPHA],
];
const FLAME_SPARK_RGB: readonly [number, number, number] = [1.0, 224 / 255, 122 / 255];
const FLAME_SMOKE_RGB: readonly [number, number, number] = [108 / 255, 104 / 255, 100 / 255];
const IDENTITY_QUAT = Quaternion.Identity();

const AR_SHELL_POOL_SIZE = 24;
const SG_SHELL_POOL_SIZE = 12;
const DROPPED_PART_POOL_SIZE = 2;
const BALLISTIC_GRAVITY = 14.0;
const BALLISTIC_RESTITUTION = 0.38;
const BALLISTIC_REST_DURATION_SEC = 2.2;
const BALLISTIC_MAX_LIFE_SEC = 5.0;
const BALLISTIC_RNG_SEED = 0x54434d31;

const REVOLVER_CHAMBERS = 6;
/** [diameter, length] multipliers on the 11 x 36 mm case prototype. */
const CASING_SCALE_DEFAULT: readonly [number, number] = [1, 1];
const CASING_SCALES: Readonly<Partial<Record<WeaponId, readonly [number, number]>>> = {
  "assault-rifle": [0.87, 1.05],
  "keris-smg": [0.9, 0.55],
  "mk110-sniper": [1.1, 1.5],
};

const LOCAL_RIGHT = new Vector3(1, 0, 0);
const LOCAL_UP = new Vector3(0, 1, 0);
const LOCAL_FORWARD = new Vector3(0, 0, 1);

// Exact Wonderboy bat handle & tactical-hands HandRight local geometry for shoulder-aimed melee wrist rig
const BAT_SWING_Y_OFFSET = -0.13;
const BAT_GRIP_LOCAL = new Vector3(0, 0.035, -0.009);
const BAT_SHAFT_DIR = new Vector3(0, 0.966, -0.257).normalize();
const BAT_HAND_GRIP_CAVITY = new Vector3(-0.014, 0.003, 0.018);
const BAT_HAND_ELBOW_DIR = new Vector3(0.09, -0.122, -0.258).normalize();
const BAT_HAND_SHAFT_DIR = new Vector3(0, 0.96, 0.28).normalize();
const BAT_HAND_SHOULDER_CAM = new Vector3(0.58, -0.62, 0.12);
const BAT_HAND_SCALE = 1.25;
const BAT_HAND_BASIS_HT = (() => {
  const hFwd = BAT_HAND_ELBOW_DIR;
  const hSide = Vector3.Cross(hFwd, BAT_HAND_SHAFT_DIR).normalize();
  const hUp = Vector3.Cross(hSide, hFwd).normalize();
  return Matrix.FromValues(
    hFwd.x,
    hFwd.y,
    hFwd.z,
    0,
    hSide.x,
    hSide.y,
    hSide.z,
    0,
    hUp.x,
    hUp.y,
    hUp.z,
    0,
    0,
    0,
    0,
    1,
  ).transpose();
})();

interface FlamePuffSlot {
  active: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  ageSec: number;
  maxAgeSec: number;
  yaw: number;
  pitch: number;
  roll: number;
  spin: number;
  sizeScale: number;
  scale: number;
  alpha: number;
  turbPhase: number;
  turbAxisX: number;
  turbAxisZ: number;
  matTier: number;
}

interface FlameSparkSlot {
  active: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  ageSec: number;
  maxAgeSec: number;
  yaw: number;
  pitch: number;
  roll: number;
  width: number;
  height: number;
  scaleX: number;
  scaleY: number;
  alpha: number;
}

interface FlameSmokeSlot {
  active: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  ageSec: number;
  maxAgeSec: number;
  yaw: number;
  pitch: number;
  roll: number;
  spin: number;
  sizeScale: number;
  scale: number;
  alpha: number;
}

interface SpringAxis {
  value: number;
  velocity: number;
}

interface BallisticBodySlot {
  readonly node: TransformNode;
  /** Set only for real weapon parts, which keep the exact orientation they had in the weapon. */
  readonly quat: Quaternion | null;
  /** Local axis along which the part is thinnest; it settles with this axis vertical. */
  readonly thinAxis: Vector3 | null;
  active: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  rx: number;
  ry: number;
  rz: number;
  avx: number;
  avy: number;
  avz: number;
  restHalfHeight: number;
  restitution: number;
  groundFriction: number;
  restTimerSec: number;
  lifeRemainingSec: number;
  settled: boolean;
}

/** A detachable weapon part (magazine, fuel tank, spent shell) plus its pooled world-space copies. */
interface DroppablePart {
  readonly part: AnimatedSubPart;
  readonly slots: BallisticBodySlot[];
  cursor: number;
}

/** Sight window in weapon space; the reticle is projected onto it along the true line of fire. */
interface HoloSight {
  readonly reticle: Mesh;
  readonly glass: Mesh | null;
  readonly centerY: number;
  readonly centerZ: number;
  readonly halfWidth: number;
  readonly halfHeight: number;
}

/** Keyframe: [progress, x, y, z, rotX, rotY, rotZ] in weapon space (+X screen right, +Z muzzle). */
type PoseKey = readonly [number, number, number, number, number, number, number];

interface IdleMergedGroup {
  readonly mergedMeshes: Mesh[];
  readonly replacedSourceMeshes: Mesh[];
  mergedActive: boolean;
}

interface ViewmodelSlotRig {
  readonly id: ViewmodelSlotId;
  readonly root: TransformNode;
  readonly fallbacks: Mesh[];
  instance: ModelInstance | null;
  idleMergedGroup: IdleMergedGroup | null;
  usingModel: boolean;
}

interface AnimatedSubPart {
  readonly node: TransformNode;
  readonly baseX: number;
  readonly baseY: number;
  readonly baseZ: number;
  readonly baseRotX: number;
  readonly baseRotY: number;
  readonly baseRotZ: number;
  readonly baseScaleX: number;
  readonly baseScaleY: number;
  readonly baseScaleZ: number;
  readonly invertX: boolean;
  enabledCached: boolean;
}

interface RigPoseOffset {
  posX: number;
  posY: number;
  posZ: number;
  rotX: number;
  rotY: number;
  rotZ: number;
}

function createRigPoseOffset(): RigPoseOffset {
  return { posX: 0, posY: 0, posZ: 0, rotX: 0, rotY: 0, rotZ: 0 };
}

function assignViewmodelRenderingGroup(node: TransformNode): void {
  for (const mesh of node.getChildMeshes(false)) {
    mesh.isPickable = false;
    mesh.renderingGroupId = VIEWMODEL_RENDERING_GROUP;
  }
}

/** Rest positions of the two hands of tactical-hands.glb, in weapon space (+X screen right). */
const HAND_LEFT_REST = { x: -0.024, y: 0.03, z: 0.222 } as const;

/** Left forearm direction (hand to elbow) in the hand model's own mirrored space. */
const FOREARM_LEFT_DIR = new Vector3(0.2, -0.16, -0.32).normalize();
/** Where the left elbow points during reloads, camera space: low and just outside the frame. */
const SHOULDER_LEFT_CAM = new Vector3(-0.3, -0.6, 0.05);

/** Reload cue points shared with the simulation's `reload-stage` events. */
const RELOAD_MAG_IN_P = 0.58;
const RELOAD_ACTION_P = 0.78;

interface MagazineReloadSpec {
  /** Progress at which the old magazine lets go (the `mag-out` cue). */
  readonly releaseP: number;
  /** Progress from which the fresh magazine is in the hand, still below the screen. */
  readonly freshP: number;
  /** Magazine offset from its seated position. */
  readonly magTrack: readonly PoseKey[];
  /** Left hand position while it holds the seated magazine. */
  readonly grip: PoseKey;
}

const POUCH_KEY_REST = [-0.12, -0.27, -0.12, 0.35, 0, 0.3] as const;
const MAGAZINE_RELOADS: Readonly<
  Record<"assault-rifle" | "keris-smg" | "mk110-sniper", MagazineReloadSpec>
> = {
  "assault-rifle": {
    releaseP: 0.345,
    freshP: 0.4,
    magTrack: [
      [0.08, 0, 0, 0, 0, 0, 0],
      [0.2, 0, -0.034, 0.004, 0.03, 0, 0],
      [0.34, -0.014, -0.132, 0.02, 0.18, 0, 0.08],
      [0.42, ...POUCH_KEY_REST],
      [0.53, 0, -0.07, 0.012, 0.08, 0, 0.02],
      [RELOAD_MAG_IN_P, 0, 0, 0, 0, 0, 0],
    ],
    grip: [0, -0.006, -0.066, 0.102, -0.18, 0, 0.18],
  },
  "keris-smg": {
    releaseP: 0.205,
    freshP: 0.35,
    magTrack: [
      [0.1, 0, 0, 0, 0, 0, 0],
      [0.2, 0, -0.06, 0.006, 0.06, 0, 0],
      [0.35, ...POUCH_KEY_REST],
      [0.51, 0, -0.07, 0.01, 0.08, 0, 0.02],
      [RELOAD_MAG_IN_P, 0, 0, 0, 0, 0, 0],
    ],
    grip: [0, -0.006, -0.09, 0.1, -0.18, 0, 0.18],
  },
  "mk110-sniper": {
    releaseP: 0.205,
    freshP: 0.35,
    magTrack: [
      [0.1, 0, 0, 0, 0, 0, 0],
      [0.2, 0, -0.055, 0.008, 0.1, 0, 0],
      [0.35, ...POUCH_KEY_REST],
      [0.51, 0, -0.065, 0.012, 0.1, 0, 0.02],
      [RELOAD_MAG_IN_P, 0, 0, 0, 0, 0, 0],
    ],
    grip: [0, -0.006, -0.08, 0.1, -0.18, 0, 0.18],
  },
};

/** Held props sit close to the lens; full size would fill a quarter of the frame. */
const OFFHAND_THROWABLE_SCALE = 0.62;
/** Straight-pull bolt: travel, and the left hand on its knob on the left side of the receiver. */
const SNIPER_BOLT_TRAVEL = 0.045;
/** Chamber centre of the opened revolver cylinder, weapon space. */
const REVOLVER_OPEN_CHAMBER = { x: -0.044, y: 0.041, z: -0.004 } as const;

/** Swing poses of the melee pivot. Both start with the weapon raised in view, not off-screen. */
const MELEE_FOREHAND: readonly PoseKey[] = [
  [0, 0.21, -0.2, 0.52, 0.42, -0.2, -0.1],
  [0.12, 0.23, -0.17, 0.5, 0.32, -0.32, -0.2],
  [0.4, 0.06, -0.06, 0.6, 0.92, 0.1, 0.52],
  [0.68, -0.26, -0.27, 0.56, 0.95, 0.62, 1.2],
  [1, -0.4, -0.42, 0.45, 0.55, 0.9, 1.4],
];
const MELEE_BACKHAND: readonly PoseKey[] = [
  [0, -0.13, -0.27, 0.52, 0.5, 0.4, 0.5],
  [0.12, -0.16, -0.27, 0.5, 0.42, 0.5, 0.68],
  [0.4, -0.08, -0.16, 0.6, 0.9, 0.2, 0.55],
  [0.68, 0.26, -0.06, 0.56, 0.95, -0.35, -0.2],
  [1, 0.46, -0.26, 0.5, 0.4, -0.6, -0.75],
];
const MELEE_TRAIL_SEGMENTS = 10;
/** Share of the swing that the trail reaches back. */
const MELEE_TRAIL_SPAN = 0.2;
/** Inner and outer end of the striking edge along each weapon, melee pivot space. */
const MELEE_EDGE: Readonly<Record<MeleeWeaponId, readonly [Vector3, Vector3]>> = {
  "wonderboy-bat": [new Vector3(0, 0.36, -0.09), new Vector3(0, 0.67, -0.18)],
  katana: [new Vector3(0, 0.24, -0.06), new Vector3(0, 0.79, -0.25)],
  "fire-axe": [new Vector3(0, 0.44, -0.1), new Vector3(0, 0.65, -0.26)],
};

/** Left hand on a charging handle; `aimForearm` turns the elbow down and out of the view. */
const CHARGE_HAND_AR: PoseKey = [0, -0.062, 0.03, -0.035, 0.1, 0.15, 0];
const CHARGE_HAND_SMG: PoseKey = [0, -0.055, 0.0, 0.035, 0.1, 0.15, 0];
const CHARGE_HAND_SNIPER: PoseKey = [0, -0.1, 0.022, -0.02, 0.1, 0.15, 0];

/** Revolver: cylinder swings out on the crane, cases drop, a full speedloader goes in. */
const REVOLVER_SWING_RAD = 1.745;
const SPEEDLOADER_TRACK: readonly PoseKey[] = [
  [0.34, -0.12, -0.24, -0.1, 0.4, 0, 0.3],
  [0.5, 0, 0, -0.07, 0, 0, 0],
  [RELOAD_MAG_IN_P, 0, 0, -0.012, 0, 0, 0],
];

/** Thumper: barrel drops on its hinge, the spent case comes out and a fresh round slides in. */
const THUMPER_BREAK_RAD = 0.73;
const THUMPER_SHELL_TRACK: readonly PoseKey[] = [
  [0.34, -0.14, -0.22, -0.2, 0.5, 0, 0.3],
  [0.49, 0, 0.006, -0.12, 0.06, 0, 0],
  [RELOAD_MAG_IN_P, 0, 0, 0, 0, 0, 0],
];

/**
 * Samples a keyframe track with monotone cubic easing: motion flows through intermediate keys,
 * stops at reversals and holds, and never overshoots a key.
 */
function samplePoseTrack(keys: readonly PoseKey[], p: number, out: RigPoseOffset): void {
  const last = keys.length - 1;
  let seg = 0;
  while (seg < last - 1 && p > (keys[seg + 1]?.[0] ?? 1)) {
    seg += 1;
  }
  out.posX = samplePoseChannel(keys, seg, last, p, 1);
  out.posY = samplePoseChannel(keys, seg, last, p, 2);
  out.posZ = samplePoseChannel(keys, seg, last, p, 3);
  out.rotX = samplePoseChannel(keys, seg, last, p, 4);
  out.rotY = samplePoseChannel(keys, seg, last, p, 5);
  out.rotZ = samplePoseChannel(keys, seg, last, p, 6);
}

/** Barrel closing stroke of the Thumper, landing on the `bolt-rack` cue. */
function closeEase(p: number): number {
  const t = clamp01((p - 0.69) / (RELOAD_ACTION_P - 0.69));
  return t * t;
}

function samplePoseChannel(
  keys: readonly PoseKey[],
  seg: number,
  last: number,
  p: number,
  channel: 1 | 2 | 3 | 4 | 5 | 6,
): number {
  const a = keys[seg];
  const b = keys[Math.min(last, seg + 1)];
  if (!a || !b) {
    return 0;
  }
  const span = b[0] - a[0];
  if (p <= a[0] || span <= 0) {
    return a[channel];
  }
  if (p >= b[0]) {
    return b[channel];
  }
  const slope = (b[channel] - a[channel]) / span;
  const before = seg > 0 ? keys[seg - 1] : undefined;
  const after = seg + 2 <= last ? keys[seg + 2] : undefined;
  const slopeIn = before ? (a[channel] - before[channel]) / Math.max(1e-4, a[0] - before[0]) : 0;
  const slopeOut = after ? (after[channel] - b[channel]) / Math.max(1e-4, after[0] - b[0]) : 0;
  // Harmonic-mean tangents (Fritsch-Butland): zero at reversals, no overshoot
  const m0 = slopeIn * slope > 0 ? (2 * slopeIn * slope) / (slopeIn + slope) : 0;
  const m1 = slopeOut * slope > 0 ? (2 * slopeOut * slope) / (slopeOut + slope) : 0;
  const t = (p - a[0]) / span;
  const t2 = t * t;
  const t3 = t2 * t;
  return (
    (2 * t3 - 3 * t2 + 1) * a[channel] +
    (t3 - 2 * t2 + t) * span * m0 +
    (3 * t2 - 2 * t3) * b[channel] +
    (t3 - t2) * span * m1
  );
}

const SHOTGUN_HAND_RIGHT_OFFSET_X = -0.002;
const SHOTGUN_HAND_RIGHT_OFFSET_Y = 0.02;
const SHOTGUN_HAND_RIGHT_OFFSET_Z = -0.058;

function matchesNodeSuffix(name: string, suffix: string): boolean {
  return name === suffix || name.endsWith(`_${suffix}`) || name.endsWith(`.${suffix}`);
}

function hasNodeOrAncestorSuffix(node: Node | null, suffix: string): boolean {
  let cur: Node | null = node;
  while (cur) {
    if (matchesNodeSuffix(cur.name, suffix)) {
      return true;
    }
    cur = cur.parent;
  }
  return false;
}

/**
 * Merges static same-material child meshes under `sourceRoot` into one combined mesh per shared
 * material for idle/aim/fire rendering while keeping original sub-parts intact for animated
 * reload/pump/throw/cast choreography.
 */
function buildIdleMergedGroup(
  sourceRoot: TransformNode,
  namePrefix: string,
  excludeSuffixes?: readonly string[],
): IdleMergedGroup | null {
  const childMeshes = sourceRoot.getChildMeshes(false);
  const buckets = new Map<Material, Mesh[]>();

  for (let i = 0; i < childMeshes.length; i += 1) {
    const candidate = childMeshes[i];
    if (
      !(candidate instanceof Mesh) ||
      candidate.isAnInstance ||
      candidate.getTotalVertices() <= 0 ||
      candidate.material === null
    ) {
      continue;
    }
    if (excludeSuffixes) {
      let excluded = false;
      for (let s = 0; s < excludeSuffixes.length; s += 1) {
        const suffix = excludeSuffixes[s];
        if (suffix && hasNodeOrAncestorSuffix(candidate, suffix)) {
          excluded = true;
          break;
        }
      }
      if (excluded) {
        continue;
      }
    }
    const mat = candidate.material;
    const existing = buckets.get(mat);
    if (existing) {
      existing.push(candidate);
    } else {
      buckets.set(mat, [candidate]);
    }
  }

  const mergeableBuckets: Mesh[][] = [];
  for (const bucket of buckets.values()) {
    if (bucket.length < 2) {
      continue;
    }
    const firstOrientation = bucket[0]?.sideOrientation;
    if (bucket.every((m) => m.sideOrientation === firstOrientation)) {
      mergeableBuckets.push(bucket);
    }
  }
  if (mergeableBuckets.length === 0) {
    return null;
  }

  // Temporarily detach from camera/pivot hierarchy so MergeMeshes bakes exact sourceRoot-local matrices
  const savedParent = sourceRoot.parent;
  sourceRoot.parent = null;
  sourceRoot.computeWorldMatrix(true);

  const mergedMeshes: Mesh[] = [];
  const replacedSourceMeshes: Mesh[] = [];

  try {
    for (let b = 0; b < mergeableBuckets.length; b += 1) {
      const bucket = mergeableBuckets[b];
      const firstSrc = bucket?.[0];
      if (!bucket || !firstSrc) {
        continue;
      }
      const merged = Mesh.MergeMeshes(bucket, false, true, undefined, false, false);
      if (!merged) {
        continue;
      }
      merged.name = `${namePrefix}-merged-${String(b)}`;
      merged.parent = sourceRoot;
      merged.isPickable = false;
      merged.renderingGroupId = VIEWMODEL_RENDERING_GROUP;
      merged.receiveShadows = firstSrc.receiveShadows;
      merged.setEnabled(false);
      mergedMeshes.push(merged);
      for (let i = 0; i < bucket.length; i += 1) {
        const src = bucket[i];
        if (src) {
          replacedSourceMeshes.push(src);
        }
      }
    }
  } finally {
    sourceRoot.parent = savedParent;
    sourceRoot.computeWorldMatrix(true);
  }

  if (mergedMeshes.length === 0) {
    return null;
  }

  return {
    mergedMeshes,
    replacedSourceMeshes,
    mergedActive: false,
  };
}

function setIdleMergedGroupActive(group: IdleMergedGroup | null, active: boolean): void {
  if (!group || group.mergedActive === active) {
    return;
  }
  group.mergedActive = active;
  for (let i = 0; i < group.mergedMeshes.length; i += 1) {
    group.mergedMeshes[i]?.setEnabled(active);
  }
  for (let i = 0; i < group.replacedSourceMeshes.length; i += 1) {
    const src = group.replacedSourceMeshes[i];
    if (src) {
      src.isVisible = !active;
    }
  }
}

function disposeIdleMergedGroup(group: IdleMergedGroup | null): void {
  if (!group) {
    return;
  }
  for (let i = 0; i < group.replacedSourceMeshes.length; i += 1) {
    const src = group.replacedSourceMeshes[i];
    if (src && !src.isDisposed()) {
      src.isVisible = true;
    }
  }
  for (let i = 0; i < group.mergedMeshes.length; i += 1) {
    group.mergedMeshes[i]?.dispose();
  }
  group.mergedMeshes.length = 0;
  group.replacedSourceMeshes.length = 0;
  group.mergedActive = false;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) {
    return 0;
  }
  return value < min ? min : value > max ? max : value;
}

function clamp01(value: number): number {
  return value <= 0 ? 0 : value >= 1 ? 1 : value;
}

function createSpringAxis(): SpringAxis {
  return { value: 0, velocity: 0 };
}

function createBallisticSlot(
  node: TransformNode,
  quat: Quaternion | null,
  thinAxis: Vector3 | null,
  restHalfHeight: number,
): BallisticBodySlot {
  return {
    node,
    quat,
    thinAxis,
    active: false,
    x: 0,
    y: 0,
    z: 0,
    vx: 0,
    vy: 0,
    vz: 0,
    rx: 0,
    ry: 0,
    rz: 0,
    avx: 0,
    avy: 0,
    avz: 0,
    restHalfHeight,
    restitution: BALLISTIC_RESTITUTION,
    groundFriction: 0.6,
    restTimerSec: BALLISTIC_REST_DURATION_SEC,
    lifeRemainingSec: BALLISTIC_MAX_LIFE_SEC,
    settled: false,
  };
}

function resetSpring(axis: SpringAxis): void {
  axis.value = 0;
  axis.velocity = 0;
}

/**
 * Unconditionally stable implicit Euler 2nd-order spring step (zero allocations).
 * `zeta = 1` is critically damped; `zeta ~ 0.78–0.88` yields subtle weighty settle.
 */
function stepSpring(
  axis: SpringAxis,
  target: number,
  omega: number,
  zeta: number,
  dt: number,
): number {
  if (dt <= 0) {
    return axis.value;
  }
  const f = 1 + 2 * dt * zeta * omega;
  const oo = omega * omega;
  const hoo = dt * oo;
  const hhoo = dt * hoo;
  const detInv = 1 / (f + hhoo);
  const detX = f * axis.value + dt * axis.velocity + hhoo * target;
  const detV = axis.velocity + hoo * (target - axis.value);
  axis.value = detX * detInv;
  axis.velocity = detV * detInv;
  return axis.value;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

function easeInOutCubic(t: number): number {
  const u = clamp01(t);
  return u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) * 0.5;
}

function overshootEase(t: number, overshoot = 1.15): number {
  const u = clamp01(t) - 1;
  return 1 + (overshoot + 1) * u * u * u + overshoot * u * u;
}

/**
 * Asymmetric tactile impulse curve: rapid snap attack (`start -> peak`) followed by
 * weighty damped follow-through (`peak -> end`).
 */
function snapCurve(start: number, peak: number, end: number, x: number): number {
  if (x <= start || x >= end) {
    return 0;
  }
  if (x < peak) {
    const u = (x - start) / Math.max(1e-5, peak - start);
    const inv = 1 - u;
    return 1 - inv * inv * inv;
  }
  const v = (x - peak) / Math.max(1e-5, end - peak);
  const decay = (1 - v) * (1 - v);
  return decay * Math.cos(v * Math.PI * 0.65);
}

function bellCurve(start: number, end: number, x: number): number {
  if (x <= start || x >= end) {
    return 0;
  }
  const u = (x - start) / (end - start);
  return Math.sin(u * Math.PI);
}

function trapezoid(a: number, b: number, c: number, d: number, x: number): number {
  if (x <= a || x >= d) {
    return 0;
  }
  if (x < b) {
    return smoothstep(a, b, x);
  }
  if (x > c) {
    return 1 - smoothstep(c, d, x);
  }
  return 1;
}

function canCreateFlashTexture(scene: Scene): boolean {
  if (!scene.getEngine().getRenderingCanvas() || typeof document === "undefined") {
    return false;
  }
  try {
    const probe = document.createElement("canvas");
    probe.width = 4;
    probe.height = 4;
    return probe.getContext("2d") !== null;
  } catch {
    return false;
  }
}

function detachQuaternion(node: TransformNode): TransformNode {
  if (node.rotationQuaternion) {
    node.rotationQuaternion.toEulerAnglesToRef(node.rotation);
    node.rotationQuaternion = null;
  }
  return node;
}

function findModelNode(root: TransformNode, suffix: string): TransformNode | null {
  const childNodes = root.getChildTransformNodes(false);
  for (let i = 0; i < childNodes.length; i += 1) {
    const node = childNodes[i];
    if (node && matchesNodeSuffix(node.name, suffix)) {
      return node;
    }
  }
  const childMeshes = root.getChildMeshes(false);
  for (let i = 0; i < childMeshes.length; i += 1) {
    const mesh = childMeshes[i];
    if (mesh && matchesNodeSuffix(mesh.name, suffix)) {
      return mesh;
    }
  }
  return null;
}

function createAnimatedSubPart(node: TransformNode, invertX = true): AnimatedSubPart {
  detachQuaternion(node);
  return {
    node,
    baseX: node.position.x,
    baseY: node.position.y,
    baseZ: node.position.z,
    baseRotX: node.rotation.x,
    baseRotY: node.rotation.y,
    baseRotZ: node.rotation.z,
    baseScaleX: node.scaling.x,
    baseScaleY: node.scaling.y,
    baseScaleZ: node.scaling.z,
    invertX,
    enabledCached: node.isEnabled(false),
  };
}

function captureSubPart(root: TransformNode, suffix: string): AnimatedSubPart | null {
  const found = findModelNode(root, suffix);
  if (!found) {
    return null;
  }
  return createAnimatedSubPart(found, true);
}

function setSubPartEnabled(part: AnimatedSubPart | null, enabled: boolean): void {
  if (!part || part.enabledCached === enabled) {
    return;
  }
  part.enabledCached = enabled;
  part.node.setEnabled(enabled);
}

function applySubPartOffset(
  part: AnimatedSubPart | null,
  dxScreen: number,
  dyUp: number,
  dzFwd: number,
  rx = 0,
  ry = 0,
  rz = 0,
): void {
  if (!part) {
    return;
  }
  // glTF __root__ reflects local +X -> world -X; negate dxScreen for screen-right motion on GLB nodes
  const signedDx = part.invertX ? -dxScreen : dxScreen;
  part.node.position.set(part.baseX + signedDx, part.baseY + dyUp, part.baseZ + dzFwd);
  part.node.rotation.set(part.baseRotX + rx, part.baseRotY + ry, part.baseRotZ + rz);
}

function resetSubPart(part: AnimatedSubPart | null, enabled = true): void {
  if (!part) {
    return;
  }
  part.node.position.set(part.baseX, part.baseY, part.baseZ);
  part.node.rotation.set(part.baseRotX, part.baseRotY, part.baseRotZ);
  part.node.scaling.set(part.baseScaleX, part.baseScaleY, part.baseScaleZ);
  setSubPartEnabled(part, enabled);
}

function createFlamePuffTexture(scene: Scene): DynamicTexture {
  const size = FLASH_TEX_SIZE;
  const half = size * 0.5;
  const invHalf = 1 / half;
  const tex = new DynamicTexture("vm-tex-flame-puff", { width: size, height: size }, scene, false);
  const ctx = tex.getContext();
  const img = ctx.getImageData(0, 0, size, size);
  const data = img.data;

  // 5 asymmetric organic fireball lobes so puffs never read as smooth circles
  const lobes: ReadonlyArray<{
    readonly cx: number;
    readonly cy: number;
    readonly rad: number;
    readonly weight: number;
  }> = [
    { cx: 0.0, cy: 0.02, rad: 0.54, weight: 0.92 },
    { cx: -0.22, cy: -0.14, rad: 0.42, weight: 0.72 },
    { cx: 0.24, cy: -0.1, rad: 0.4, weight: 0.68 },
    { cx: -0.1, cy: 0.24, rad: 0.38, weight: 0.64 },
    { cx: 0.16, cy: 0.2, rad: 0.36, weight: 0.58 },
  ];

  for (let y = 0; y < size; y += 1) {
    const ny = (y + 0.5 - half) * invHalf;
    for (let x = 0; x < size; x += 1) {
      const idx = (y * size + x) * 4;
      if (x <= 2 || x >= size - 3 || y <= 2 || y >= size - 3) {
        data[idx] = 0;
        data[idx + 1] = 0;
        data[idx + 2] = 0;
        data[idx + 3] = 0;
        continue;
      }

      const nx = (x + 0.5 - half) * invHalf;
      const dist = Math.hypot(nx, ny);
      if (dist >= 0.92) {
        data[idx] = 0;
        data[idx + 1] = 0;
        data[idx + 2] = 0;
        data[idx + 3] = 0;
        continue;
      }

      // Multi-octave domain warp for ragged billowing flame tongues
      const warpX =
        Math.sin(ny * 5.2 + nx * 2.4 + 0.7) * 0.11 + Math.cos(ny * 9.8 - nx * 6.3) * 0.055;
      const warpY =
        Math.cos(nx * 5.6 - ny * 2.7 + 1.3) * 0.11 + Math.sin(nx * 10.4 + ny * 5.9) * 0.055;
      const wx = nx + warpX;
      const wy = ny + warpY;

      let field = 0;
      for (let i = 0; i < lobes.length; i += 1) {
        const lobe = lobes[i];
        if (!lobe) continue;
        const dx = wx - lobe.cx;
        const dy = wy - lobe.cy;
        const d = Math.hypot(dx, dy) / lobe.rad;
        if (d < 1) {
          const falloff = 1 - d * d;
          field = Math.max(field, falloff * falloff * lobe.weight);
        }
      }

      const detail =
        0.5 + 0.3 * Math.sin(wx * 8.4 + wy * 6.2) + 0.2 * Math.cos(wx * 14.5 - wy * 12.1 + 0.9);
      const borderFade = 1 - smoothstep(0.62, 0.9, dist);
      const density = clamp01(field * (0.65 + 0.55 * detail) * borderFade);

      if (density <= 0.01) {
        data[idx] = 0;
        data[idx + 1] = 0;
        data[idx + 2] = 0;
        data[idx + 3] = 0;
        continue;
      }

      // White-hot core -> bright orange-gold mid -> deep fiery red edge
      const heat = clamp01(density * 1.18);
      const r = Math.round(clamp01(0.75 + heat * 0.45) * 255);
      const g = Math.round(clamp01(Math.pow(heat, 1.35) * 1.05) * 255);
      const b = Math.round(clamp01(Math.max(0, heat - 0.52) * 1.9) * 255);
      const a = Math.round(clamp01(Math.pow(density, 0.85) * 1.1) * 255);

      data[idx] = r;
      data[idx + 1] = g;
      data[idx + 2] = b;
      data[idx + 3] = a;
    }
  }

  ctx.putImageData(img, 0, 0);
  tex.update(true);
  tex.hasAlpha = true;
  tex.wrapU = Texture.CLAMP_ADDRESSMODE;
  tex.wrapV = Texture.CLAMP_ADDRESSMODE;
  return tex;
}

function createSoftMuzzleGlowTexture(scene: Scene): DynamicTexture {
  const size = FLASH_TEX_SIZE;
  const half = size * 0.5;
  const tex = new DynamicTexture(
    "vm-tex-soft-muzzle-glow",
    { width: size, height: size },
    scene,
    false,
  );
  const ctx = tex.getContext();
  ctx.clearRect(0, 0, size, size);

  // Smooth Gaussian photographic muzzle flash bloom (zero cartoon jagged spikes)
  const outer = ctx.createRadialGradient(half, half, 1, half, half, half * 0.88);
  outer.addColorStop(0.0, "rgba(255, 252, 236, 0.98)");
  outer.addColorStop(0.18, "rgba(255, 230, 152, 0.82)");
  outer.addColorStop(0.42, "rgba(255, 162, 62, 0.38)");
  outer.addColorStop(0.7, "rgba(220, 96, 26, 0.11)");
  outer.addColorStop(1.0, "rgba(0, 0, 0, 0)");
  ctx.fillStyle = outer;
  ctx.beginPath();
  ctx.arc(half, half, half * 0.88, 0, Math.PI * 2);
  ctx.fill();

  // Subtle organic warm cloudlets around the core for natural gas turbulence
  const puffs: readonly (readonly [number, number, number, number])[] = [
    [half + 7, half - 5, 22, 0.24],
    [half - 8, half + 6, 20, 0.22],
    [half + 5, half + 8, 18, 0.18],
    [half - 6, half - 7, 19, 0.2],
  ];
  for (let i = 0; i < puffs.length; i += 1) {
    const p = puffs[i];
    if (!p) continue;
    const g = ctx.createRadialGradient(p[0], p[1], 1, p[0], p[1], p[2]);
    g.addColorStop(0.0, `rgba(255, 218, 128, ${p[3].toFixed(2)})`);
    g.addColorStop(0.6, `rgba(240, 134, 48, ${(p[3] * 0.35).toFixed(2)})`);
    g.addColorStop(1.0, "rgba(0, 0, 0, 0)");
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(p[0], p[1], p[2], 0, Math.PI * 2);
    ctx.fill();
  }

  // Hot compact incandescent center
  const core = ctx.createRadialGradient(half, half, 0.5, half, half, half * 0.3);
  core.addColorStop(0.0, "rgba(255, 255, 250, 1.0)");
  core.addColorStop(0.48, "rgba(255, 245, 204, 0.85)");
  core.addColorStop(1.0, "rgba(0, 0, 0, 0)");
  ctx.fillStyle = core;
  ctx.beginPath();
  ctx.arc(half, half, half * 0.3, 0, Math.PI * 2);
  ctx.fill();

  tex.update(true);
  tex.hasAlpha = true;
  tex.wrapU = Texture.CLAMP_ADDRESSMODE;
  tex.wrapV = Texture.CLAMP_ADDRESSMODE;
  return tex;
}

function createSoftMuzzleGasPlumeTexture(scene: Scene): DynamicTexture {
  const size = FLASH_TEX_SIZE;
  const midY = size * 0.5;
  const tex = new DynamicTexture(
    "vm-tex-soft-muzzle-plume",
    { width: size, height: size },
    scene,
    false,
  );
  const ctx = tex.getContext();
  ctx.clearRect(0, 0, size, size);

  // Soft layered forward-expanding teardrop gas puffs (no ctx.scale for headless mock compatibility, zero spiky rays)
  const blobs: readonly (readonly [number, number, number, string, string])[] = [
    [size * 0.24, midY, size * 0.22, "rgba(255, 252, 232, 0.94)", "rgba(255, 212, 118, 0.42)"],
    [size * 0.42, midY, size * 0.28, "rgba(255, 206, 108, 0.62)", "rgba(232, 126, 44, 0.2)"],
    [size * 0.6, midY, size * 0.24, "rgba(238, 146, 62, 0.34)", "rgba(204, 96, 32, 0.08)"],
  ];
  for (let i = 0; i < blobs.length; i += 1) {
    const b = blobs[i];
    if (!b) continue;
    const grad = ctx.createRadialGradient(b[0], b[1], 1, b[0], b[1], b[2]);
    grad.addColorStop(0.0, b[3]);
    grad.addColorStop(0.55, b[4]);
    grad.addColorStop(1.0, "rgba(0, 0, 0, 0)");
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(b[0], b[1], b[2], 0, Math.PI * 2);
    ctx.fill();
  }

  tex.update(true);
  tex.hasAlpha = true;
  tex.wrapU = Texture.CLAMP_ADDRESSMODE;
  tex.wrapV = Texture.CLAMP_ADDRESSMODE;
  return tex;
}

function createSoftMuzzleEmberTexture(scene: Scene): DynamicTexture {
  const size = FLASH_TEX_SIZE;
  const half = size * 0.5;
  const tex = new DynamicTexture(
    "vm-tex-soft-muzzle-embers",
    { width: size, height: size },
    scene,
    false,
  );
  const ctx = tex.getContext();
  ctx.clearRect(0, 0, size, size);

  // Subtle translucent gunpowder haze + tiny hot unburned powder flecks (no jagged spiky needles)
  const mist = ctx.createRadialGradient(half, half, 4, half, half, half * 0.78);
  mist.addColorStop(0.0, "rgba(255, 224, 152, 0.28)");
  mist.addColorStop(0.55, "rgba(210, 178, 148, 0.1)");
  mist.addColorStop(1.0, "rgba(0, 0, 0, 0)");
  ctx.fillStyle = mist;
  ctx.beginPath();
  ctx.arc(half, half, half * 0.78, 0, Math.PI * 2);
  ctx.fill();

  const specks: readonly (readonly [number, number, number])[] = [
    [0.24, -0.32, 3.2],
    [-0.38, -0.18, 2.8],
    [0.44, 0.14, 2.5],
    [-0.22, 0.36, 3.0],
    [0.12, -0.46, 2.2],
    [-0.44, 0.24, 2.4],
    [0.34, 0.38, 2.6],
    [-0.14, -0.38, 2.1],
  ];
  for (let i = 0; i < specks.length; i += 1) {
    const sp = specks[i];
    if (!sp) continue;
    const cx = half + sp[0] * half;
    const cy = half + sp[1] * half;
    const r = sp[2];
    const g = ctx.createRadialGradient(cx, cy, 0.2, cx, cy, r);
    g.addColorStop(0.0, "rgba(255, 248, 214, 0.92)");
    g.addColorStop(0.55, "rgba(255, 186, 82, 0.45)");
    g.addColorStop(1.0, "rgba(0, 0, 0, 0)");
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();
  }

  tex.update(true);
  tex.hasAlpha = true;
  tex.wrapU = Texture.CLAMP_ADDRESSMODE;
  tex.wrapV = Texture.CLAMP_ADDRESSMODE;
  return tex;
}

function createSmokeWispTexture(scene: Scene): DynamicTexture {
  const size = FLASH_TEX_SIZE;
  const half = size * 0.5;
  const invHalf = 1 / half;
  const tex = new DynamicTexture("vm-tex-smoke-wisp", { width: size, height: size }, scene, false);
  const ctx = tex.getContext();
  const img = ctx.getImageData(0, 0, size, size);
  const data = img.data;

  const lobes: ReadonlyArray<{
    readonly cx: number;
    readonly cy: number;
    readonly rad: number;
    readonly weight: number;
  }> = [
    { cx: -0.08, cy: 0.04, rad: 0.56, weight: 0.85 },
    { cx: 0.2, cy: -0.12, rad: 0.46, weight: 0.72 },
    { cx: -0.22, cy: -0.18, rad: 0.42, weight: 0.64 },
    { cx: 0.1, cy: 0.22, rad: 0.44, weight: 0.68 },
  ];

  for (let y = 0; y < size; y += 1) {
    const ny = (y + 0.5 - half) * invHalf;
    for (let x = 0; x < size; x += 1) {
      const idx = (y * size + x) * 4;
      if (x <= 2 || x >= size - 3 || y <= 2 || y >= size - 3) {
        data[idx] = 0;
        data[idx + 1] = 0;
        data[idx + 2] = 0;
        data[idx + 3] = 0;
        continue;
      }

      const nx = (x + 0.5 - half) * invHalf;
      const dist = Math.hypot(nx, ny);
      if (dist >= 0.92) {
        data[idx] = 0;
        data[idx + 1] = 0;
        data[idx + 2] = 0;
        data[idx + 3] = 0;
        continue;
      }

      const wx = nx + Math.sin(ny * 4.4 + 0.5) * 0.12;
      const wy = ny + Math.cos(nx * 4.8 - 0.8) * 0.12;
      let field = 0;
      for (let i = 0; i < lobes.length; i += 1) {
        const lobe = lobes[i];
        if (!lobe) continue;
        const d = Math.hypot(wx - lobe.cx, wy - lobe.cy) / lobe.rad;
        if (d < 1) {
          const f = 1 - d * d;
          field = Math.max(field, f * f * lobe.weight);
        }
      }

      const curl = 0.62 + 0.38 * Math.sin(wx * 6.5 - wy * 5.3 + 1.2);
      const borderFade = 1 - smoothstep(0.55, 0.9, dist);
      const alpha = clamp01(field * curl * borderFade);

      const shade = Math.round(32 + alpha * 18);
      data[idx] = shade + 4;
      data[idx + 1] = shade + 1;
      data[idx + 2] = shade;
      data[idx + 3] = Math.round(alpha * 255);
    }
  }

  ctx.putImageData(img, 0, 0);
  tex.update(true);
  tex.hasAlpha = true;
  tex.wrapU = Texture.CLAMP_ADDRESSMODE;
  tex.wrapV = Texture.CLAMP_ADDRESSMODE;
  return tex;
}

function createEmberSparkTexture(scene: Scene): DynamicTexture {
  const size = FLASH_TEX_SIZE;
  const half = size * 0.5;
  const tex = new DynamicTexture("vm-tex-ember-spark", { width: size, height: size }, scene, false);
  const ctx = tex.getContext();
  ctx.clearRect(0, 0, size, size);

  // Elongated fiery ember streak with incandescent white-gold head & warm orange tail
  const grad = ctx.createLinearGradient(half, 10, half, size - 10);
  grad.addColorStop(0.0, "rgba(0, 0, 0, 0)");
  grad.addColorStop(0.18, "rgba(255, 250, 214, 1.0)");
  grad.addColorStop(0.45, "rgba(255, 174, 48, 0.88)");
  grad.addColorStop(0.8, "rgba(224, 72, 12, 0.32)");
  grad.addColorStop(1.0, "rgba(0, 0, 0, 0)");
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.moveTo(half, 10);
  ctx.quadraticCurveTo(half + 16, size * 0.32, half, size - 10);
  ctx.quadraticCurveTo(half - 16, size * 0.32, half, 10);
  ctx.closePath();
  ctx.fill();

  const core = ctx.createRadialGradient(half, size * 0.28, 1, half, size * 0.28, 16);
  core.addColorStop(0.0, "rgba(255, 255, 248, 1.0)");
  core.addColorStop(0.48, "rgba(255, 224, 128, 0.72)");
  core.addColorStop(1.0, "rgba(0, 0, 0, 0)");
  ctx.fillStyle = core;
  ctx.beginPath();
  ctx.arc(half, size * 0.28, 16, 0, Math.PI * 2);
  ctx.fill();

  tex.update(true);
  tex.hasAlpha = true;
  tex.wrapU = Texture.CLAMP_ADDRESSMODE;
  tex.wrapV = Texture.CLAMP_ADDRESSMODE;
  return tex;
}

function createSkillFlareTexture(scene: Scene): DynamicTexture {
  const size = FLASH_TEX_SIZE;
  const half = size * 0.5;
  const tex = new DynamicTexture("vm-tex-skill-flare", { width: size, height: size }, scene, false);
  const ctx = tex.getContext();
  ctx.clearRect(0, 0, size, size);

  // Soft outer plasma halo
  const halo = ctx.createRadialGradient(half, half, 2, half, half, half - 6);
  halo.addColorStop(0.0, "rgba(255, 255, 255, 1.0)");
  halo.addColorStop(0.22, "rgba(255, 255, 255, 0.85)");
  halo.addColorStop(0.55, "rgba(220, 240, 255, 0.34)");
  halo.addColorStop(1.0, "rgba(0, 0, 0, 0)");
  ctx.fillStyle = halo;
  ctx.beginPath();
  ctx.arc(half, half, half - 6, 0, Math.PI * 2);
  ctx.fill();

  // 8 crisp radial energy spikes / lightning filaments
  ctx.save();
  ctx.translate(half, half);
  for (let i = 0; i < 8; i += 1) {
    ctx.rotate(Math.PI * 0.25);
    const len = i % 2 === 0 ? half - 8 : half - 18;
    const width = i % 2 === 0 ? 5.5 : 3.5;
    const spike = ctx.createLinearGradient(0, 0, len, 0);
    spike.addColorStop(0.0, "rgba(255, 255, 255, 0.95)");
    spike.addColorStop(0.45, "rgba(255, 255, 255, 0.52)");
    spike.addColorStop(1.0, "rgba(255, 255, 255, 0)");
    ctx.fillStyle = spike;
    ctx.beginPath();
    ctx.moveTo(0, -width);
    ctx.quadraticCurveTo(len * 0.45, -width * 0.35, len, 0);
    ctx.quadraticCurveTo(len * 0.45, width * 0.35, 0, width);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();

  tex.update(true);
  tex.hasAlpha = true;
  tex.wrapU = Texture.CLAMP_ADDRESSMODE;
  tex.wrapV = Texture.CLAMP_ADDRESSMODE;
  return tex;
}

function traceSoftWindowPath(
  ctx: CanvasRenderingContext2D,
  pad: number,
  size: number,
  radius: number,
): void {
  const left = pad;
  const top = pad;
  const right = size - pad;
  const bottom = size - pad;
  ctx.beginPath();
  ctx.moveTo(left + radius, top);
  ctx.lineTo(right - radius, top);
  ctx.quadraticCurveTo(right, top, right, top + radius);
  ctx.lineTo(right, bottom - radius);
  ctx.quadraticCurveTo(right, bottom, right - radius, bottom);
  ctx.lineTo(left + radius, bottom);
  ctx.quadraticCurveTo(left, bottom, left, bottom - radius);
  ctx.lineTo(left, top + radius);
  ctx.quadraticCurveTo(left, top, left + radius, top);
  ctx.closePath();
}

function createOpticGlassTexture(scene: Scene): DynamicTexture {
  const size = 64;
  const half = size * 0.5;
  const tex = new DynamicTexture("vm-tex-optic-glass", { width: size, height: size }, scene, false);
  const ctx = tex.getContext() as unknown as CanvasRenderingContext2D;
  ctx.clearRect(0, 0, size, size);

  // Faint rectangular anti-reflective cyan-slate coating: crystal clear at center, subtle rim edge
  const coat = ctx.createRadialGradient(half, half, 4, half, half, half + 6);
  coat.addColorStop(0.0, "rgba(96, 198, 224, 0.10)");
  coat.addColorStop(0.68, "rgba(86, 188, 218, 0.22)");
  coat.addColorStop(0.92, "rgba(64, 160, 198, 0.36)");
  coat.addColorStop(1.0, "rgba(0, 0, 0, 0)");
  ctx.fillStyle = coat;
  traceSoftWindowPath(ctx, 2, size, 8);
  ctx.fill();

  // Subtle diagonal optical sheen reflection across upper-left glass corner
  const sheen = ctx.createLinearGradient(6, 6, size - 10, size - 10);
  sheen.addColorStop(0.0, "rgba(210, 248, 255, 0.30)");
  sheen.addColorStop(0.28, "rgba(180, 238, 252, 0.10)");
  sheen.addColorStop(0.55, "rgba(180, 238, 252, 0.0)");
  sheen.addColorStop(1.0, "rgba(160, 225, 248, 0.12)");
  ctx.fillStyle = sheen;
  traceSoftWindowPath(ctx, 4, size, 7);
  ctx.fill();

  tex.update(true);
  tex.hasAlpha = true;
  tex.wrapU = Texture.CLAMP_ADDRESSMODE;
  tex.wrapV = Texture.CLAMP_ADDRESSMODE;
  return tex;
}

function createArHoloReticleTexture(scene: Scene): DynamicTexture {
  const size = FLASH_TEX_SIZE;
  const half = size * 0.5;
  const tex = new DynamicTexture(
    "vm-tex-ar-holo-reticle",
    { width: size, height: size },
    scene,
    false,
  );
  const ctx = tex.getContext() as unknown as CanvasRenderingContext2D;
  ctx.clearRect(0, 0, size, size);

  // Soft red holographic bloom around ring and center (strictly inside reticle plane margins)
  const glow = ctx.createRadialGradient(half, half, 2, half, half, 36);
  glow.addColorStop(0.0, "rgba(255, 86, 72, 0.58)");
  glow.addColorStop(0.24, "rgba(255, 48, 48, 0.18)");
  glow.addColorStop(0.68, "rgba(255, 48, 48, 0.14)");
  glow.addColorStop(1.0, "rgba(255, 32, 32, 0)");
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(half, half, 36, 0, Math.PI * 2);
  ctx.fill();

  // Crisp EOTech-style outer segmented holographic ring (#FF3030) within 32px radius
  const ringR = 24;
  ctx.strokeStyle = "rgba(255, 56, 48, 0.94)";
  ctx.lineWidth = 2.6;
  ctx.lineCap = "round";
  const gap = 0.2;
  for (let i = 0; i < 4; i += 1) {
    const start = i * Math.PI * 0.5 + gap;
    const end = (i + 1) * Math.PI * 0.5 - gap;
    ctx.beginPath();
    ctx.arc(half, half, ringR, start, end);
    ctx.stroke();
  }

  // 4 cardinal micro hash ticks pointing inward (outer radius = 29 <= 32px)
  ctx.strokeStyle = "rgba(255, 72, 62, 0.96)";
  ctx.lineWidth = 2.6;
  const tickInner = ringR - 5;
  const tickOuter = ringR + 5;
  const dirs: readonly (readonly [number, number])[] = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ];
  for (let i = 0; i < dirs.length; i += 1) {
    const d = dirs[i];
    if (!d) continue;
    ctx.beginPath();
    ctx.moveTo(half + d[0] * tickInner, half + d[1] * tickInner);
    ctx.lineTo(half + d[0] * tickOuter, half + d[1] * tickOuter);
    ctx.stroke();
  }

  // Incandescent 2-MOA crimson center dot
  const dot = ctx.createRadialGradient(half, half, 0.5, half, half, 5.5);
  dot.addColorStop(0.0, "rgba(255, 244, 240, 1.0)");
  dot.addColorStop(0.45, "rgba(255, 48, 48, 0.98)");
  dot.addColorStop(1.0, "rgba(255, 48, 48, 0)");
  ctx.fillStyle = dot;
  ctx.beginPath();
  ctx.arc(half, half, 5.5, 0, Math.PI * 2);
  ctx.fill();

  tex.update(true);
  tex.hasAlpha = true;
  tex.wrapU = Texture.CLAMP_ADDRESSMODE;
  tex.wrapV = Texture.CLAMP_ADDRESSMODE;
  return tex;
}

function createShotgunHoloReticleTexture(scene: Scene): DynamicTexture {
  const size = FLASH_TEX_SIZE;
  const half = size * 0.5;
  const tex = new DynamicTexture(
    "vm-tex-sg-holo-reticle",
    { width: size, height: size },
    scene,
    false,
  );
  const ctx = tex.getContext() as unknown as CanvasRenderingContext2D;
  ctx.clearRect(0, 0, size, size);

  // Warm crimson holographic ring aura strictly bounded inside the aperture
  const glow = ctx.createRadialGradient(half, half, 2, half, half, 36);
  glow.addColorStop(0.0, "rgba(255, 92, 74, 0.56)");
  glow.addColorStop(0.3, "rgba(255, 48, 48, 0.14)");
  glow.addColorStop(0.74, "rgba(255, 48, 48, 0.18)");
  glow.addColorStop(1.0, "rgba(255, 32, 32, 0)");
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(half, half, 36, 0, Math.PI * 2);
  ctx.fill();

  // Crisp 65-MOA EOTech buckshot spread ring kept strictly within 32px / 64px half-size
  const ringR = 24;
  ctx.strokeStyle = "rgba(255, 58, 46, 0.96)";
  ctx.lineWidth = 3.0;
  ctx.lineCap = "round";
  const gap = 0.18;
  for (let i = 0; i < 4; i += 1) {
    const start = i * Math.PI * 0.5 + gap;
    const end = (i + 1) * Math.PI * 0.5 - gap;
    ctx.beginPath();
    ctx.arc(half, half, ringR, start, end);
    ctx.stroke();
  }

  // Bold cardinal stadia posts (outer radius = 29 <= 32px)
  ctx.lineWidth = 3.0;
  const dirs: readonly (readonly [number, number])[] = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ];
  for (let i = 0; i < dirs.length; i += 1) {
    const d = dirs[i];
    if (!d) continue;
    ctx.beginPath();
    ctx.moveTo(half + d[0] * (ringR - 5), half + d[1] * (ringR - 5));
    ctx.lineTo(half + d[0] * (ringR + 5), half + d[1] * (ringR + 5));
    ctx.stroke();
  }

  // Crisp center 1-MOA red dot
  const dot = ctx.createRadialGradient(half, half, 0.5, half, half, 5.5);
  dot.addColorStop(0.0, "rgba(255, 244, 240, 1.0)");
  dot.addColorStop(0.45, "rgba(255, 48, 48, 0.98)");
  dot.addColorStop(1.0, "rgba(255, 48, 48, 0)");
  ctx.fillStyle = dot;
  ctx.beginPath();
  ctx.arc(half, half, 5.5, 0, Math.PI * 2);
  ctx.fill();

  tex.update(true);
  tex.hasAlpha = true;
  tex.wrapU = Texture.CLAMP_ADDRESSMODE;
  tex.wrapV = Texture.CLAMP_ADDRESSMODE;
  return tex;
}

/** Motion smear: bright at the weapon, fading along the trail (U) and towards the hands (V). */
function createMeleeTrailTexture(scene: Scene): DynamicTexture {
  const width = 64;
  const height = 32;
  const tex = new DynamicTexture("vm-tex-bat-slash", { width, height }, scene, false);
  const ctx = tex.getContext();
  ctx.clearRect(0, 0, width, height);
  for (let row = 0; row < height; row += 1) {
    // Canvas row 0 is V = 1, the tip of the weapon
    const across = 1 - row / (height - 1);
    const strength = across * across * Math.min(1, (1 - across) * 9);
    const grad = ctx.createLinearGradient(0, 0, width, 0);
    grad.addColorStop(0.0, `rgba(255, 248, 240, ${strength.toFixed(3)})`);
    grad.addColorStop(0.35, `rgba(236, 206, 196, ${(0.62 * strength).toFixed(3)})`);
    grad.addColorStop(1.0, "rgba(190, 120, 112, 0)");
    ctx.fillStyle = grad;
    ctx.fillRect(0, row, width, 1);
  }
  tex.update(true);
  tex.hasAlpha = true;
  tex.wrapU = Texture.CLAMP_ADDRESSMODE;
  tex.wrapV = Texture.CLAMP_ADDRESSMODE;
  return tex;
}

/** Small red dot for sights whose window is too small for a ring. */
function createDotReticleTexture(scene: Scene): DynamicTexture {
  const size = 32;
  const half = size * 0.5;
  const tex = new DynamicTexture("vm-tex-dot-reticle", { width: size, height: size }, scene, false);
  const ctx = tex.getContext();
  ctx.clearRect(0, 0, size, size);
  const dot = ctx.createRadialGradient(half, half, 1, half, half, 12);
  dot.addColorStop(0.0, "rgba(255, 236, 228, 1)");
  dot.addColorStop(0.32, "rgba(255, 64, 48, 1)");
  dot.addColorStop(0.5, "rgba(255, 40, 40, 0.3)");
  dot.addColorStop(1.0, "rgba(255, 32, 32, 0)");
  ctx.fillStyle = dot;
  ctx.beginPath();
  ctx.arc(half, half, 12, 0, Math.PI * 2);
  ctx.fill();
  tex.update(true);
  tex.hasAlpha = true;
  tex.wrapU = Texture.CLAMP_ADDRESSMODE;
  tex.wrapV = Texture.CLAMP_ADDRESSMODE;
  return tex;
}

/**
 * Height of the 40 mm round relative to the line of sight, as an angle (radians, positive above),
 * when it has travelled `rangeM`. Mirrors the launch in `simulation.ts` (28 m/s forward, 4.2 m/s
 * upward, 15 m/s2 drop, muzzle 0.065 m under and 0.76 m ahead of the eye,
 * integrated in 1/60 s steps).
 */
export function thumperImpactAngleRad(rangeM: number): number {
  const t = Math.max(0, rangeM - 0.76) / 28;
  return Math.atan2(-0.065 + 4.2 * t - 7.5 * t * (t + 1 / 60), rangeM);
}

/** Ladder for the Thumper leaf sight: each bar marks where the round lands at that range. */
const THUMPER_LADDER_RANGES_M: readonly number[] = [15, 20, 25, 30];
const THUMPER_LADDER_HALF_ANGLE_RAD = 0.16;

function createThumperLadderTexture(scene: Scene): DynamicTexture {
  const size = FLASH_TEX_SIZE;
  const half = size * 0.5;
  const tex = new DynamicTexture("vm-tex-gl-ladder", { width: size, height: size }, scene, false);
  const ctx = tex.getContext() as unknown as CanvasRenderingContext2D;
  ctx.clearRect(0, 0, size, size);
  ctx.strokeStyle = "rgba(255, 150, 40, 0.95)";
  ctx.fillStyle = "rgba(255, 176, 72, 1)";
  ctx.lineWidth = 2;
  ctx.font = "700 11px sans-serif";
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  THUMPER_LADDER_RANGES_M.forEach((rangeM, i) => {
    const y =
      half -
      (Math.tan(thumperImpactAngleRad(rangeM)) / Math.tan(THUMPER_LADDER_HALF_ANGLE_RAD)) * half;
    const reach = i === 0 ? 15 : 11 - i;
    ctx.beginPath();
    ctx.moveTo(half - reach, y);
    ctx.lineTo(half - 3.5, y);
    ctx.moveTo(half + 3.5, y);
    ctx.lineTo(half + reach, y);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(half, y, i === 0 ? 2 : 1.4, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillText(String(rangeM), half + 18, y);
  });
  tex.update(true);
  tex.hasAlpha = true;
  tex.wrapU = Texture.CLAMP_ADDRESSMODE;
  tex.wrapV = Texture.CLAMP_ADDRESSMODE;
  return tex;
}

export class ToxicViewmodelRenderer {
  private readonly scene: Scene;
  private readonly camera: Camera;
  private readonly catalog: ToxicModelCatalog;

  private readonly viewmodelRoot: TransformNode;
  private readonly gunRigPivot: TransformNode;
  private readonly forearmScratch = {
    pivotQuat: Quaternion.Identity(),
    handQuat: Quaternion.Identity(),
    arc: Quaternion.Identity(),
    target: new Vector3(),
    current: new Vector3(),
  };
  private forearmLeftWeight = 0;
  private readonly sniperAdsScopeRoot: TransformNode;
  private readonly batRigPivot: TransformNode;
  private readonly batHandAnchor: TransformNode;
  private readonly offhandThrowRoot: TransformNode;
  private readonly offhandHandAnchor: TransformNode;
  private readonly offhandGrenadeRoot: TransformNode;
  private readonly offhandMolotovRoot: TransformNode;
  private readonly offhandMolotovWick: Mesh;
  private readonly offhandBaitRoot: TransformNode;
  private readonly offhandBaitBeacon: Mesh;
  private readonly handsRoot: TransformNode;
  private readonly muzzleFlashRig: MuzzleFlashRig;
  private readonly muzzleFlashNode: TransformNode;
  private readonly gunFlashMeshes: readonly AbstractMesh[];
  private readonly flameNozzleFlare: Mesh;
  private readonly flameNozzleJet: Mesh;
  private readonly flameNozzleMeshes: readonly Mesh[];
  private readonly skillCastFlareMesh: Mesh;
  private readonly skillCastCoreMesh: Mesh;
  private readonly skillFlareMats: Readonly<
    Record<CommandoClassId, { readonly outer: StandardMaterial; readonly core: StandardMaterial }>
  >;
  private readonly arOpticGlassMesh: Mesh;
  private readonly arHoloReticleMesh: Mesh;
  private readonly sgOpticGlassMesh: Mesh;
  private readonly sgHoloReticleMesh: Mesh;
  private readonly sgTritiumFrontMesh: Mesh;
  private readonly sgTritiumRearLMesh: Mesh;
  private readonly sgTritiumRearRMesh: Mesh;
  private readonly batSlashArcMesh: Mesh;
  private readonly meleeTrailPositions = new Float32Array((MELEE_TRAIL_SEGMENTS + 1) * 6);
  private readonly holoSights = new Map<WeaponId, HoloSight>();
  private readonly aimCamera: TargetCamera | null;
  private readonly sightQuatScratch = new Quaternion();
  private readonly sightOriginScratch = new Vector3();
  private readonly sightDirScratch = new Vector3();
  private readonly scopeLensMat: Material;

  // World-space billowing flamethrower stream ThinInstance batches (outside camera hierarchy, renderingGroupId = 0)
  private readonly flameStreamRoot: TransformNode;
  private readonly flamePuffMat: StandardMaterial;
  private readonly flameSparkMat: StandardMaterial;
  private readonly flameSmokeMat: StandardMaterial;
  private flamePuffBatchMesh!: Mesh;
  private flameSparkBatchMesh!: Mesh;
  private flameSmokeBatchMesh!: Mesh;
  private readonly flamePuffMatrices = new Float32Array(FLAME_PUFF_POOL_SIZE * 16);
  private readonly flamePuffColors = new Float32Array(FLAME_PUFF_POOL_SIZE * 4);
  private readonly flameSparkMatrices = new Float32Array(FLAME_SPARK_POOL_SIZE * 16);
  private readonly flameSparkColors = new Float32Array(FLAME_SPARK_POOL_SIZE * 4);
  private readonly flameSmokeMatrices = new Float32Array(FLAME_SMOKE_POOL_SIZE * 16);
  private readonly flameSmokeColors = new Float32Array(FLAME_SMOKE_POOL_SIZE * 4);
  private readonly flameScaleScratch = new Vector3();
  private readonly flamePosScratch = new Vector3();
  private readonly flameRotScratch = new Quaternion();
  private readonly flameMatScratch = new Matrix();
  private readonly flamePuffPool: FlamePuffSlot[] = [];
  private readonly flameSparkPool: FlameSparkSlot[] = [];
  private readonly flameSmokePool: FlameSmokeSlot[] = [];
  private flamePuffCursor = 0;
  private flameSparkCursor = 0;
  private flameSmokeCursor = 0;
  private activeFlameParticleCount = 0;
  private flamePuffActiveCount = 0;
  private flameSparkActiveCount = 0;
  private flameSmokeActiveCount = 0;
  private flameStreamDirty = false;
  private flamePuffEmitAccum = 0;
  private flameSparkEmitAccum = 0;
  private flameSmokeEmitAccum = 0;
  private wasFlamingThisStream = false;
  /** Lateral aim that brings the off-axis nozzle stream onto the line of sight. */
  private flameConvergeR = 0;
  private flameConvergeU = 0;

  // World-space ballistic shell casing & dropped magazine pools (outside camera hierarchy)
  private readonly ballisticsRoot: TransformNode;
  private readonly ballisticPrototypes: Mesh[] = [];
  private readonly arShellPool: BallisticBodySlot[] = [];
  private readonly sgShellPool: BallisticBodySlot[] = [];
  private readonly droppables = new Map<WeaponId, DroppablePart[]>();
  private arShellCursor = 0;
  private sgShellCursor = 0;
  /** Spent case still in the chamber of a manually worked action. */
  private pendingCasing: WeaponId | null = null;
  private carriedStrafeVel = 0;
  private carriedForwardVel = 0;
  private lastReloadProgress = 0;
  private readonly slotAxisScratch = new Vector3();
  private readonly slotThinScratch = new Vector3();
  private readonly slotQuatScratch = new Quaternion();
  private activeBallisticCount = 0;
  private ballisticRngState = BALLISTIC_RNG_SEED;
  private readonly camRightScratch = new Vector3();
  private readonly camUpScratch = new Vector3();
  private readonly camForwardScratch = new Vector3();

  // Zero-alloc scratch transforms for shoulder-aimed Wonderboy bat wrist orientation
  private readonly batQuatScratch = new Quaternion();
  private readonly batRotMatScratch = new Matrix();
  private readonly batInvRotMatScratch = new Matrix();
  private readonly batHandTargetMatScratch = new Matrix();
  private readonly batHandRotMatScratch = new Matrix();
  private readonly batHandQuatScratch = new Quaternion();
  private readonly batPalmCamScratch = new Vector3();
  private readonly batForearmCamScratch = new Vector3();
  private readonly batForearmLocalScratch = new Vector3();
  private readonly batSideScratch = new Vector3();
  private readonly batUpScratch = new Vector3();
  private readonly batCavityScratch = new Vector3();

  // Zero-alloc 2nd-order spring channels for fluid FPS weapon feel
  private readonly swayYawSpring = createSpringAxis();
  private readonly swayPitchSpring = createSpringAxis();
  private readonly strafeRollSpring = createSpringAxis();
  private readonly sprintCantSpring = createSpringAxis();
  private readonly verticalSpring = createSpringAxis();
  private readonly recoilKickSpring = createSpringAxis();
  private readonly recoilClimbSpring = createSpringAxis();
  private readonly recoilRattleSpring = createSpringAxis();

  private readonly slots: Readonly<Record<ViewmodelSlotId, ViewmodelSlotRig>>;
  private readonly handsFallbacks: Mesh[] = [];
  private readonly handsFallbackMaterials: StandardMaterial[] = [];
  private readonly sharedGloveFallbackMaterials: StandardMaterial[] = [];
  private handsInstance: ModelInstance | null = null;
  private handsMergedGroup: IdleMergedGroup | null = null;
  private handsUsingModel = false;
  private readonly batHandFallbacks: Mesh[] = [];
  private batHandInstance: ModelInstance | null = null;
  private batHandUsingModel = false;
  private readonly offhandHandFallbacks: Mesh[] = [];
  private readonly offhandHandFallbackMaterials: StandardMaterial[] = [];
  private offhandHandInstance: ModelInstance | null = null;
  private offhandHandUsingModel = false;
  private readonly offhandGrenadeFallbacks: Mesh[] = [];
  private readonly offhandGrenadeFallbackMaterials: StandardMaterial[] = [];
  private offhandGrenadeInstance: ModelInstance | null = null;
  private offhandGrenadeUsingModel = false;
  private readonly offhandThrowableInstances = new Map<ToxicModelId, ModelInstance>();

  // Cached animated weapon & tactical-hand sub-parts captured on rebuildFromModels()
  private arMagazine: AnimatedSubPart | null = null;
  private arChargingHandle: AnimatedSubPart | null = null;
  private arBoltCarrier: AnimatedSubPart | null = null;
  private smgMagazine: AnimatedSubPart | null = null;
  private sniperMagazine: AnimatedSubPart | null = null;
  private sniperBolt: AnimatedSubPart | null = null;
  private revolverCylinder: AnimatedSubPart | null = null;
  private thumperBarrel: AnimatedSubPart | null = null;
  private thumperShell: AnimatedSubPart | null = null;
  private readonly speedloader: TransformNode;
  private speedloaderEnabledCached = false;
  private shotgunPumpForend: AnimatedSubPart | null = null;
  private shotgunReloadShell: AnimatedSubPart | null = null;
  private shotgunFallbackShell: AnimatedSubPart | null = null;
  private readonly shotgunFallbackShellMeshes: Mesh[] = [];
  private readonly shotgunFallbackShellMaterials: StandardMaterial[] = [];
  private flamerTankL: AnimatedSubPart | null = null;
  private flamerTankR: AnimatedSubPart | null = null;
  private handRight: AnimatedSubPart | null = null;
  private handLeft: AnimatedSubPart | null = null;

  private readonly ownedMaterials: Material[] = [];
  private readonly fallbackMaterials: StandardMaterial[] = [];
  private readonly ownedMeshes: Mesh[] = [];
  private readonly ownedTextures: DynamicTexture[] = [];

  private readonly flameNozzleMat: StandardMaterial;

  // Reusable zero-alloc scratch pose for reload, weapon swap, grenade throw & post-shot pump choreography
  private readonly rigOffsetScratch: RigPoseOffset = createRigPoseOffset();
  private readonly partPoseScratch: RigPoseOffset = createRigPoseOffset();
  private readonly handPoseScratch: RigPoseOffset = createRigPoseOffset();

  private lastWorldRevision = -1;
  private smoothAds = 0;
  private prevRecoilKick = 0;
  private shotFlashSeed = 0;
  private currentFlashRoll = 0;
  private subPartsDirty = false;
  private visibleCached: boolean | null = null;
  private activeGunCached: WeaponId | null = null;
  private activeMeleeCached: MeleeWeaponId | null = null;
  private meleeActiveCached: boolean | null = null;
  private sniperScopeHiddenCached = false;
  private offhandThrowEnabledCached = false;
  private offhandGrenadeEnabledCached = false;
  private offhandThrowableCached: ThrowableKind = "frag";
  private skillFlareEnabledCached = false;
  private skillFlareClassCached: CommandoClassId | null = null;
  private batSlashEnabledCached = false;
  private meleeFrozenProgress: number | null = null;
  private barrelHeat = 0;
  private shotFlashHoldSec = 0;
  private muzzleFlashEnabledCached = false;
  private flameModeCached = false;
  private shaderWarmupActive = false;
  private disposed = false;

  constructor(scene: Scene, camera: Camera, catalog: ToxicModelCatalog) {
    this.scene = scene;
    this.camera = camera;
    this.aimCamera = camera instanceof TargetCamera ? camera : null;
    this.catalog = catalog;

    // Clear depth buffer before rendering viewmodels so FPS weapons never clip into walls/zombies
    scene.setRenderingAutoClearDepthStencil(VIEWMODEL_RENDERING_GROUP, true, true, false);

    this.viewmodelRoot = new TransformNode("toxic-vm-root", scene);
    this.viewmodelRoot.parent = camera;

    this.ballisticsRoot = new TransformNode("toxic-vm-ballistics-root", scene);
    this.flameStreamRoot = new TransformNode("toxic-vm-flame-stream-root", scene);

    this.gunRigPivot = new TransformNode("toxic-vm-gun-pivot", scene);
    this.gunRigPivot.parent = this.viewmodelRoot;

    // Coated scope lens seen from outside: near-black glass that reads by its sky reflection
    this.scopeLensMat = this.makePhysicalMat("vm-scope-lens", "#05080C", 0, 0.06, 1.3, true, 0.78);
    this.sniperAdsScopeRoot = this.buildSniperAdsScopeHousing(scene);
    this.sniperAdsScopeRoot.parent = this.viewmodelRoot;
    this.sniperAdsScopeRoot.setEnabled(false);

    this.batRigPivot = new TransformNode("toxic-vm-bat-pivot", scene);
    this.batRigPivot.parent = this.viewmodelRoot;
    this.batRigPivot.setEnabled(false);

    this.batHandAnchor = new TransformNode("toxic-vm-bat-hand-anchor", scene);
    this.batHandAnchor.parent = this.batRigPivot;

    this.offhandThrowRoot = new TransformNode("toxic-vm-offhand-throw-root", scene);
    this.offhandThrowRoot.parent = this.viewmodelRoot;
    this.offhandThrowRoot.setEnabled(false);

    this.offhandHandAnchor = new TransformNode("toxic-vm-offhand-hand-anchor", scene);
    this.offhandHandAnchor.parent = this.offhandThrowRoot;

    this.offhandGrenadeRoot = new TransformNode("toxic-vm-offhand-grenade-root", scene);
    this.offhandGrenadeRoot.parent = this.offhandThrowRoot;
    this.offhandGrenadeRoot.setEnabled(false);

    this.offhandMolotovRoot = new TransformNode("toxic-vm-offhand-molotov-root", scene);
    this.offhandMolotovRoot.parent = this.offhandThrowRoot;
    this.offhandMolotovRoot.position.set(0.008, 0.022, 0.044);
    this.offhandMolotovRoot.setEnabled(false);

    this.offhandBaitRoot = new TransformNode("toxic-vm-offhand-bait-root", scene);
    this.offhandBaitRoot.parent = this.offhandThrowRoot;
    this.offhandBaitRoot.position.set(0.006, 0.016, 0.044);
    this.offhandBaitRoot.setEnabled(false);

    // Shared procedural fallback materials (high-contrast 10-foot silhouettes)
    const matDark = this.makeMat("vm-fb-dark", "#212529", 0.35, 4, this.fallbackMaterials);
    const matOrange = this.makeMat("vm-fb-orange", "#D94A22", 0.3, 4, this.fallbackMaterials);
    const matYellow = this.makeMat("vm-fb-yellow", "#E0B84C", 0.3, 4, this.fallbackMaterials);
    const matAcid = this.makeMat("vm-fb-acid", "#4CC438", 0.35, 4, this.fallbackMaterials);
    const matCrimson = this.makeMat("vm-fb-crimson", "#C92424", 0.3, 4, this.fallbackMaterials);
    const matSteel = this.makeMat("vm-fb-steel", "#94A3B8", 0.5, 4, this.fallbackMaterials);
    const matSleeve = this.makeMat("vm-fb-sleeve", "#262E36", 0.15, 4, this.handsFallbackMaterials);
    const matGlove = this.makeMat(
      "vm-fb-glove",
      "#1A1E24",
      0.12,
      4,
      this.sharedGloveFallbackMaterials,
    );

    // Dedicated tactical hands rig attached to gunRigPivot (swapped to tactical-hands.glb on load)
    this.handsRoot = new TransformNode("vm-slot-tactical-hands", scene);
    this.handsRoot.parent = this.gunRigPivot;

    // Fallback gloved right hand & rolled sleeve anchoring weapon grip until tactical-hands loads
    const glove = CreateBox("vm-glove", { width: 0.082, height: 0.09, depth: 0.12 }, scene);
    glove.parent = this.handsRoot;
    glove.position.set(0.01, -0.045, 0.01);
    glove.material = matGlove;
    glove.isPickable = false;
    glove.renderingGroupId = VIEWMODEL_RENDERING_GROUP;
    this.handsFallbacks.push(glove);

    const forearm = CreateBox("vm-forearm", { width: 0.095, height: 0.095, depth: 0.32 }, scene);
    forearm.parent = this.handsRoot;
    forearm.position.set(0.07, -0.12, -0.14);
    forearm.rotation.set(0.24, -0.26, 0.08);
    forearm.material = matSleeve;
    forearm.isPickable = false;
    forearm.renderingGroupId = VIEWMODEL_RENDERING_GROUP;
    this.handsFallbacks.push(forearm);

    // Fallback gloved hand gripping the Wonderboy bat (swapped to real tactical-hands.glb HandRight on load)
    const batGlove = CreateBox("vm-bat-glove", { width: 0.09, height: 0.1, depth: 0.11 }, scene);
    batGlove.parent = this.batHandAnchor;
    batGlove.position.set(0, -0.01, 0);
    batGlove.material = matGlove;
    batGlove.isPickable = false;
    batGlove.renderingGroupId = VIEWMODEL_RENDERING_GROUP;
    this.batHandFallbacks.push(batGlove);

    // Slim contoured offhand tactical fingerless glove + olive-camo sleeve fallback (swapped to real tactical-hands.glb HandLeft)
    const matOffhandSleeve = this.makeMat(
      "vm-offhand-sleeve-mat",
      "#2B3426",
      0.1,
      4,
      this.offhandHandFallbackMaterials,
    );
    const matOffhandCuff = this.makeMat(
      "vm-offhand-cuff-mat",
      "#22291F",
      0.14,
      4,
      this.offhandHandFallbackMaterials,
    );
    const matOffhandSkin = this.makeMat(
      "vm-offhand-skin-mat",
      "#B48464",
      0.08,
      4,
      this.offhandHandFallbackMaterials,
    );
    const matOffhandGlove = this.makeMat(
      "vm-offhand-glove-mat",
      "#1E2228",
      0.12,
      4,
      this.offhandHandFallbackMaterials,
    );
    const matOffhandKnuckle = this.makeMat(
      "vm-offhand-knuckle-mat",
      "#2B3038",
      0.22,
      4,
      this.offhandHandFallbackMaterials,
    );
    const matGrenadeOlive = this.makeMat(
      "vm-offhand-grenade-olive",
      "#3F4D34",
      0.22,
      4,
      this.offhandGrenadeFallbackMaterials,
    );
    const matGrenadeSpoon = this.makeMat(
      "vm-offhand-grenade-spoon",
      "#C83226",
      0.34,
      4,
      this.offhandGrenadeFallbackMaterials,
    );
    const matGrenadeSteel = this.makeMat(
      "vm-offhand-grenade-steel",
      "#707B86",
      0.55,
      4,
      this.offhandGrenadeFallbackMaterials,
    );

    const offhandForearm = CreateCylinder(
      "vm-offhand-forearm",
      { height: 0.24, diameterBottom: 0.064, diameterTop: 0.05, tessellation: 10 },
      scene,
    );
    offhandForearm.parent = this.offhandThrowRoot;
    offhandForearm.position.set(-0.028, -0.034, -0.155);
    offhandForearm.rotation.set(Math.PI * 0.5 + 0.18, 0.18, -0.08);
    offhandForearm.material = matOffhandSleeve;
    offhandForearm.isPickable = false;
    offhandForearm.renderingGroupId = VIEWMODEL_RENDERING_GROUP;
    this.offhandHandFallbacks.push(offhandForearm);

    const offhandCuff = CreateCylinder(
      "vm-offhand-cuff",
      { height: 0.026, diameterBottom: 0.056, diameterTop: 0.052, tessellation: 10 },
      scene,
    );
    offhandCuff.parent = this.offhandThrowRoot;
    offhandCuff.position.set(-0.011, -0.014, -0.052);
    offhandCuff.rotation.set(Math.PI * 0.5 + 0.14, 0.14, -0.06);
    offhandCuff.material = matOffhandCuff;
    offhandCuff.isPickable = false;
    offhandCuff.renderingGroupId = VIEWMODEL_RENDERING_GROUP;
    this.offhandHandFallbacks.push(offhandCuff);

    const offhandWrist = CreateCylinder(
      "vm-offhand-wrist",
      { height: 0.04, diameterBottom: 0.044, diameterTop: 0.042, tessellation: 10 },
      scene,
    );
    offhandWrist.parent = this.offhandThrowRoot;
    offhandWrist.position.set(-0.004, -0.006, -0.026);
    offhandWrist.rotation.set(Math.PI * 0.5 + 0.1, 0.08, -0.04);
    offhandWrist.material = matOffhandSkin;
    offhandWrist.isPickable = false;
    offhandWrist.renderingGroupId = VIEWMODEL_RENDERING_GROUP;
    this.offhandHandFallbacks.push(offhandWrist);

    const offhandGlove = CreateBox(
      "vm-offhand-glove",
      { width: 0.048, height: 0.036, depth: 0.062 },
      scene,
    );
    offhandGlove.parent = this.offhandThrowRoot;
    offhandGlove.position.set(0, 0, 0.012);
    offhandGlove.material = matOffhandGlove;
    offhandGlove.isPickable = false;
    offhandGlove.renderingGroupId = VIEWMODEL_RENDERING_GROUP;
    this.offhandHandFallbacks.push(offhandGlove);

    const offhandKnuckles = CreateBox(
      "vm-offhand-knuckles",
      { width: 0.046, height: 0.012, depth: 0.022 },
      scene,
    );
    offhandKnuckles.parent = this.offhandThrowRoot;
    offhandKnuckles.position.set(0, 0.018, 0.026);
    offhandKnuckles.material = matOffhandKnuckle;
    offhandKnuckles.isPickable = false;
    offhandKnuckles.renderingGroupId = VIEWMODEL_RENDERING_GROUP;
    this.offhandHandFallbacks.push(offhandKnuckles);

    const offhandFingers = CreateBox(
      "vm-offhand-fingers",
      { width: 0.042, height: 0.02, depth: 0.032 },
      scene,
    );
    offhandFingers.parent = this.offhandThrowRoot;
    offhandFingers.position.set(0, -0.004, 0.052);
    offhandFingers.rotation.set(0.28, 0, 0);
    offhandFingers.material = matOffhandSkin;
    offhandFingers.isPickable = false;
    offhandFingers.renderingGroupId = VIEWMODEL_RENDERING_GROUP;
    this.offhandHandFallbacks.push(offhandFingers);

    const offhandThumb = CreateBox(
      "vm-offhand-thumb",
      { width: 0.014, height: 0.016, depth: 0.034 },
      scene,
    );
    offhandThumb.parent = this.offhandThrowRoot;
    offhandThumb.position.set(0.026, -0.002, 0.028);
    offhandThumb.rotation.set(0.12, 0.36, -0.2);
    offhandThumb.material = matOffhandSkin;
    offhandThumb.isPickable = false;
    offhandThumb.renderingGroupId = VIEWMODEL_RENDERING_GROUP;
    this.offhandHandFallbacks.push(offhandThumb);

    // Compact rounded grenade fallback (swapped to sculpted frag-grenade.glb when loaded)
    this.offhandGrenadeRoot.position.set(0.006, 0.016, 0.044);
    const grenadeHull = CreateCylinder(
      "vm-offhand-grenade-body",
      { height: 0.056, diameterTop: 0.034, diameterBottom: 0.038, tessellation: 10 },
      scene,
    );
    grenadeHull.parent = this.offhandGrenadeRoot;
    grenadeHull.material = matGrenadeOlive;
    grenadeHull.isPickable = false;
    grenadeHull.renderingGroupId = VIEWMODEL_RENDERING_GROUP;
    this.offhandGrenadeFallbacks.push(grenadeHull);

    const grenadeSpoon = CreateBox(
      "vm-offhand-grenade-spoon",
      { width: 0.008, height: 0.042, depth: 0.008 },
      scene,
    );
    grenadeSpoon.parent = this.offhandGrenadeRoot;
    grenadeSpoon.position.set(0.019, 0.006, 0.004);
    grenadeSpoon.rotation.z = -0.16;
    grenadeSpoon.material = matGrenadeSpoon;
    grenadeSpoon.isPickable = false;
    grenadeSpoon.renderingGroupId = VIEWMODEL_RENDERING_GROUP;
    this.offhandGrenadeFallbacks.push(grenadeSpoon);

    const grenadeFuse = CreateCylinder(
      "vm-offhand-grenade-cap",
      { height: 0.016, diameterTop: 0.018, diameterBottom: 0.02, tessellation: 8 },
      scene,
    );
    grenadeFuse.parent = this.offhandGrenadeRoot;
    grenadeFuse.position.set(0, 0.034, 0);
    grenadeFuse.material = matGrenadeSteel;
    grenadeFuse.isPickable = false;
    grenadeFuse.renderingGroupId = VIEWMODEL_RENDERING_GROUP;
    this.offhandGrenadeFallbacks.push(grenadeFuse);

    // Offhand Molotov bottle (amber glass bottle + glowing orange burning rag wick; 3 primitives)
    const matMolotovGlass = this.makeMat(
      "vm-offhand-molotov-glass",
      "#9A4C14",
      0.72,
      4,
      this.ownedMaterials,
    );
    const matMolotovWick = new StandardMaterial("vm-offhand-molotov-wick", scene);
    matMolotovWick.disableLighting = true;
    matMolotovWick.maxSimultaneousLights = 0;
    matMolotovWick.emissiveColor = Color3.FromHexString("#FF7B1C");
    matMolotovWick.freeze();
    this.ownedMaterials.push(matMolotovWick);

    const molotovBody = CreateCylinder(
      "vm-offhand-molotov-body",
      { height: 0.095, diameterTop: 0.044, diameterBottom: 0.048, tessellation: 10 },
      scene,
    );
    molotovBody.parent = this.offhandMolotovRoot;
    molotovBody.material = matMolotovGlass;
    molotovBody.isPickable = false;
    molotovBody.renderingGroupId = VIEWMODEL_RENDERING_GROUP;
    this.ownedMeshes.push(molotovBody);

    const molotovNeck = CreateCylinder(
      "vm-offhand-molotov-neck",
      { height: 0.045, diameterTop: 0.018, diameterBottom: 0.024, tessellation: 8 },
      scene,
    );
    molotovNeck.parent = this.offhandMolotovRoot;
    molotovNeck.position.set(0, 0.066, 0);
    molotovNeck.material = matMolotovGlass;
    molotovNeck.isPickable = false;
    molotovNeck.renderingGroupId = VIEWMODEL_RENDERING_GROUP;
    this.ownedMeshes.push(molotovNeck);

    this.offhandMolotovWick = CreateCylinder(
      "vm-offhand-molotov-wick",
      { height: 0.042, diameterTop: 0.008, diameterBottom: 0.024, tessellation: 7 },
      scene,
    );
    this.offhandMolotovWick.parent = this.offhandMolotovRoot;
    this.offhandMolotovWick.position.set(0.004, 0.1, 0.004);
    this.offhandMolotovWick.rotation.z = -0.22;
    this.offhandMolotovWick.material = matMolotovWick;
    this.offhandMolotovWick.isPickable = false;
    this.offhandMolotovWick.renderingGroupId = VIEWMODEL_RENDERING_GROUP;
    this.ownedMeshes.push(this.offhandMolotovWick);

    // Offhand Bait Grenade lure canister (tactical slate cylinder + pulsing cyan/amber beacon)
    const matBaitHull = this.makeMat(
      "vm-offhand-bait-hull",
      "#232C36",
      0.42,
      4,
      this.ownedMaterials,
    );
    const matBaitBeacon = new StandardMaterial("vm-offhand-bait-beacon", scene);
    matBaitBeacon.disableLighting = true;
    matBaitBeacon.maxSimultaneousLights = 0;
    matBaitBeacon.emissiveColor = Color3.FromHexString("#19D8FF");
    matBaitBeacon.freeze();
    this.ownedMaterials.push(matBaitBeacon);

    const baitBody = CreateCylinder(
      "vm-offhand-bait-body",
      { height: 0.072, diameter: 0.042, tessellation: 10 },
      scene,
    );
    baitBody.parent = this.offhandBaitRoot;
    baitBody.material = matBaitHull;
    baitBody.isPickable = false;
    baitBody.renderingGroupId = VIEWMODEL_RENDERING_GROUP;
    this.ownedMeshes.push(baitBody);

    this.offhandBaitBeacon = CreateCylinder(
      "vm-offhand-bait-beacon",
      { height: 0.018, diameter: 0.048, tessellation: 10 },
      scene,
    );
    this.offhandBaitBeacon.parent = this.offhandBaitRoot;
    this.offhandBaitBeacon.position.set(0, 0.028, 0);
    this.offhandBaitBeacon.material = matBaitBeacon;
    this.offhandBaitBeacon.isPickable = false;
    this.offhandBaitBeacon.renderingGroupId = VIEWMODEL_RENDERING_GROUP;
    this.ownedMeshes.push(this.offhandBaitBeacon);

    // Build all 7 firearm slots + 3 melee slots with crisp procedural fallbacks ready immediately
    const arSlot = this.createWeaponSlot("assault-rifle", this.gunRigPivot, [
      this.makeFallbackBox("vm-ar-body", 0.055, 0.09, 0.44, 0, 0.05, 0.16, matDark),
      this.makeFallbackBox("vm-ar-guard", 0.068, 0.055, 0.22, 0, 0.055, 0.26, matOrange),
      this.makeFallbackBox("vm-ar-barrel", 0.025, 0.025, 0.24, 0, 0.064, 0.44, matSteel),
      this.makeFallbackBox("vm-ar-optic-l", 0.008, 0.04, 0.05, -0.024, 0.12, 0.06, matDark),
      this.makeFallbackBox("vm-ar-optic-r", 0.008, 0.04, 0.05, 0.024, 0.12, 0.06, matDark),
      this.makeFallbackBox("vm-ar-optic-t", 0.054, 0.008, 0.05, 0, 0.142, 0.06, matDark),
    ]);

    const sgSlot = this.createWeaponSlot("holo-shotgun", this.gunRigPivot, [
      this.makeFallbackBox("vm-sg-body", 0.068, 0.095, 0.56, 0, 0.052, 0.2, matDark),
      this.makeFallbackBox("vm-sg-pump", 0.078, 0.055, 0.19, 0, 0.018, 0.28, matYellow),
      this.makeFallbackBox("vm-sg-holo-l", 0.008, 0.054, 0.08, -0.028, 0.141, 0.07, matYellow),
      this.makeFallbackBox("vm-sg-holo-r", 0.008, 0.054, 0.08, 0.028, 0.141, 0.07, matYellow),
      this.makeFallbackBox("vm-sg-holo-t", 0.064, 0.01, 0.08, 0, 0.172, 0.07, matYellow),
    ]);

    const smgSlot = this.createWeaponSlot("keris-smg", this.gunRigPivot, [
      this.makeFallbackBox("vm-smg-body", 0.054, 0.085, 0.34, 0, 0.05, 0.12, matDark),
      this.makeFallbackBox("vm-smg-mag", 0.032, 0.18, 0.045, 0, -0.06, 0.14, matDark),
      this.makeFallbackBox("vm-smg-barrel", 0.026, 0.026, 0.14, 0, 0.056, 0.32, matSteel),
    ]);

    const sniperSlot = this.createWeaponSlot("mk110-sniper", this.gunRigPivot, [
      this.makeFallbackBox("vm-sniper-body", 0.058, 0.082, 0.52, 0, 0.052, 0.18, matDark),
      this.makeFallbackBox("vm-sniper-barrel", 0.026, 0.026, 0.38, 0, 0.064, 0.52, matSteel),
      this.makeFallbackCylinder("vm-sniper-scope", 0.28, 0.048, 0.044, 0, 0.14, 0.08, matDark),
    ]);

    const revolverSlot = this.createWeaponSlot("casull-revolver", this.gunRigPivot, [
      this.makeFallbackBox("vm-rev-frame", 0.036, 0.065, 0.14, 0, 0.05, 0.04, matSteel),
      this.makeFallbackCylinder("vm-rev-cyl", 0.065, 0.052, 0.052, 0, 0.058, 0.04, matDark),
      this.makeFallbackBox("vm-rev-barrel", 0.03, 0.044, 0.17, 0, 0.066, 0.18, matSteel),
    ]);

    const flSlot = this.createWeaponSlot("flamethrower", this.gunRigPivot, [
      this.makeFallbackBox("vm-fl-body", 0.09, 0.11, 0.52, 0, 0.055, 0.2, matDark),
      this.makeFallbackBox("vm-fl-tank-l", 0.065, 0.085, 0.28, -0.075, 0.045, 0.16, matAcid),
      this.makeFallbackBox("vm-fl-tank-r", 0.065, 0.085, 0.28, 0.075, 0.045, 0.16, matAcid),
      this.makeFallbackBox("vm-fl-nozzle", 0.042, 0.042, 0.2, 0, 0.065, 0.5, matOrange),
    ]);

    // Thumper Break-Action 40mm Grenade Launcher (crisp permanent procedural weapon on ownedMaterials, merged by material)
    const matGlStock = this.makeMat("vm-gl-stock", "#5A3822", 0.18, 4, this.ownedMaterials);
    const matGlSteel = this.makeMat("vm-gl-steel", "#343C44", 0.52, 4, this.ownedMaterials);
    const matGlBrass = this.makeMat("vm-gl-brass", "#D6A63E", 0.68, 4, this.ownedMaterials);
    const glBreech = this.makeFallbackBox(
      "vm-gl-breech",
      0.068,
      0.085,
      0.14,
      0,
      0.055,
      0.08,
      matGlSteel,
    );
    glBreech.computeWorldMatrix(true);
    const glBarrel = CreateCylinder(
      "vm-gl-barrel",
      { height: 0.42, diameter: 0.068, tessellation: 12 },
      scene,
    );
    glBarrel.position.set(0, 0.068, 0.26);
    glBarrel.rotation.x = Math.PI * 0.5;
    glBarrel.material = matGlSteel;
    glBarrel.isPickable = false;
    glBarrel.renderingGroupId = VIEWMODEL_RENDERING_GROUP;
    glBarrel.computeWorldMatrix(true);
    const glSteelMerged = Mesh.MergeMeshes([glBreech, glBarrel], true, true) ?? glBarrel;
    glSteelMerged.name = "vm-gl-steel-merged";
    glSteelMerged.material = matGlSteel;
    glSteelMerged.isPickable = false;
    glSteelMerged.renderingGroupId = VIEWMODEL_RENDERING_GROUP;
    const thumperSlot = this.createWeaponSlot("thumper-gl", this.gunRigPivot, [
      this.makeFallbackBox("vm-gl-stock", 0.056, 0.082, 0.28, 0, 0.025, -0.02, matGlStock),
      glSteelMerged,
      this.makeFallbackBox("vm-gl-sight", 0.046, 0.068, 0.012, 0, 0.125, 0.22, matGlBrass),
    ]);

    this.speedloader = this.buildSpeedloader(revolverSlot.root);

    const batSlot = this.createWeaponSlot("wonderboy-bat", this.batRigPivot, [
      this.makeFallbackCylinder("vm-bat-barrel", 0.68, 0.082, 0.036, 0, 0.34, 0.06, matDark),
      this.makeFallbackCylinder("vm-bat-crown", 0.12, 0.048, 0.084, 0, 0.68, 0.11, matCrimson),
      this.makeFallbackBox("vm-bat-bolt", 0.13, 0.025, 0.025, 0, 0.56, 0.09, matSteel),
    ]);

    const katanaSlot = this.createWeaponSlot("katana", this.batRigPivot, [
      this.makeFallbackBox("vm-katana-hilt", 0.032, 0.24, 0.036, 0, 0.02, 0, matDark),
      this.makeFallbackBox("vm-katana-tsuba", 0.078, 0.014, 0.078, 0, 0.15, 0.03, matYellow),
      this.makeFallbackBox("vm-katana-blade", 0.012, 0.7, 0.036, 0, 0.5, 0.11, matSteel),
    ]);

    const fireAxeSlot = this.createWeaponSlot("fire-axe", this.batRigPivot, [
      this.makeFallbackCylinder("vm-axe-haft", 0.72, 0.036, 0.034, 0, 0.32, 0.06, matOrange),
      this.makeFallbackBox("vm-axe-head", 0.03, 0.16, 0.22, 0, 0.64, 0.16, matCrimson),
      this.makeFallbackBox("vm-axe-edge", 0.014, 0.17, 0.055, 0, 0.64, 0.28, matSteel),
    ]);

    this.slots = {
      "assault-rifle": arSlot,
      "holo-shotgun": sgSlot,
      "keris-smg": smgSlot,
      "mk110-sniper": sniperSlot,
      "casull-revolver": revolverSlot,
      flamethrower: flSlot,
      "thumper-gl": thumperSlot,
      "wonderboy-bat": batSlot,
      katana: katanaSlot,
      "fire-axe": fireAxeSlot,
    };

    for (const gunId of FIREARM_SLOT_IDS) {
      this.slots[gunId].root.setEnabled(gunId === "assault-rifle");
    }
    for (const meleeId of MELEE_SLOT_IDS) {
      this.slots[meleeId].root.setEnabled(meleeId === "wonderboy-bat");
    }

    // Lightweight 128x128 procedural Canvas 2D billowing world-space fire, optic & cast textures (headless-safe)
    const hasFlashTextures = canCreateFlashTexture(scene);
    const flamePuffTex = hasFlashTextures ? createFlamePuffTexture(scene) : null;
    const smokeWispTex = hasFlashTextures ? createSmokeWispTexture(scene) : null;
    const emberSparkTex = hasFlashTextures ? createEmberSparkTexture(scene) : null;
    const skillFlareTex = hasFlashTextures ? createSkillFlareTexture(scene) : null;
    const opticGlassTex = hasFlashTextures ? createOpticGlassTexture(scene) : null;
    const arHoloReticleTex = hasFlashTextures ? createArHoloReticleTexture(scene) : null;
    const sgHoloReticleTex = hasFlashTextures ? createShotgunHoloReticleTexture(scene) : null;
    const batSlashTex = hasFlashTextures ? createMeleeTrailTexture(scene) : null;
    const dotReticleTex = hasFlashTextures ? createDotReticleTexture(scene) : null;
    const thumperLadderTex = hasFlashTextures ? createThumperLadderTexture(scene) : null;
    const softMuzzleGlowTex = hasFlashTextures ? createSoftMuzzleGlowTexture(scene) : null;
    const softMuzzlePlumeTex = hasFlashTextures ? createSoftMuzzleGasPlumeTexture(scene) : null;
    const softMuzzleEmberTex = hasFlashTextures ? createSoftMuzzleEmberTexture(scene) : null;
    if (flamePuffTex) this.ownedTextures.push(flamePuffTex);
    if (smokeWispTex) this.ownedTextures.push(smokeWispTex);
    if (emberSparkTex) this.ownedTextures.push(emberSparkTex);
    if (skillFlareTex) this.ownedTextures.push(skillFlareTex);
    if (opticGlassTex) this.ownedTextures.push(opticGlassTex);
    if (arHoloReticleTex) this.ownedTextures.push(arHoloReticleTex);
    if (sgHoloReticleTex) this.ownedTextures.push(sgHoloReticleTex);
    if (batSlashTex) this.ownedTextures.push(batSlashTex);
    if (dotReticleTex) this.ownedTextures.push(dotReticleTex);
    if (thumperLadderTex) this.ownedTextures.push(thumperLadderTex);
    if (softMuzzleGlowTex) this.ownedTextures.push(softMuzzleGlowTex);
    if (softMuzzlePlumeTex) this.ownedTextures.push(softMuzzlePlumeTex);
    if (softMuzzleEmberTex) this.ownedTextures.push(softMuzzleEmberTex);

    // Per-class frozen additive materials for offhand skill cast palm energy flares (zero per-frame alloc)
    this.skillFlareMats = {
      strike: {
        outer: this.makeAdditiveFlashMat("vm-skill-strike-outer", "#4FE6FF", 0.92, skillFlareTex),
        core: this.makeAdditiveFlashMat("vm-skill-strike-core", "#FFB84D", 0.96, skillFlareTex),
      },
      medic: {
        outer: this.makeAdditiveFlashMat("vm-skill-medic-outer", "#FFD03B", 0.9, skillFlareTex),
        core: this.makeAdditiveFlashMat("vm-skill-medic-core", "#52FF9A", 0.94, skillFlareTex),
      },
      defender: {
        outer: this.makeAdditiveFlashMat("vm-skill-defender-outer", "#24B8FF", 0.92, skillFlareTex),
        core: this.makeAdditiveFlashMat("vm-skill-defender-core", "#B8F6FF", 0.96, skillFlareTex),
      },
      operator: {
        outer: this.makeAdditiveFlashMat("vm-skill-operator-outer", "#32F5C8", 0.9, skillFlareTex),
        core: this.makeAdditiveFlashMat("vm-skill-operator-core", "#D4FFF5", 0.95, skillFlareTex),
      },
    };

    this.skillCastFlareMesh = CreatePlane("vm-skill-cast-flare", { size: 0.24 }, scene);
    this.skillCastFlareMesh.parent = this.offhandThrowRoot;
    this.skillCastFlareMesh.position.set(0.014, 0.024, 0.068);
    this.skillCastFlareMesh.material = this.skillFlareMats.strike.outer;
    this.skillCastFlareMesh.isPickable = false;
    this.skillCastFlareMesh.renderingGroupId = VIEWMODEL_RENDERING_GROUP;
    this.skillCastFlareMesh.setEnabled(false);
    this.ownedMeshes.push(this.skillCastFlareMesh);

    this.skillCastCoreMesh = CreatePlane("vm-skill-cast-core", { size: 0.13 }, scene);
    this.skillCastCoreMesh.parent = this.offhandThrowRoot;
    this.skillCastCoreMesh.position.set(0.014, 0.024, 0.072);
    this.skillCastCoreMesh.material = this.skillFlareMats.strike.core;
    this.skillCastCoreMesh.isPickable = false;
    this.skillCastCoreMesh.renderingGroupId = VIEWMODEL_RENDERING_GROUP;
    this.skillCastCoreMesh.setEnabled(false);
    this.ownedMeshes.push(this.skillCastCoreMesh);

    // Translucent optical glass lens + glowing red EOTech holographic reticles & shotgun tritium sights
    const opticGlassMat = new StandardMaterial("vm-optic-glass-mat", scene);
    opticGlassMat.disableLighting = true;
    opticGlassMat.needDepthPrePass = false;
    opticGlassMat.maxSimultaneousLights = 0;
    opticGlassMat.fogEnabled = false;
    opticGlassMat.alphaMode = Constants.ALPHA_COMBINE;
    opticGlassMat.disableDepthWrite = true;
    opticGlassMat.backFaceCulling = false;
    opticGlassMat.alpha = 0.14;
    opticGlassMat.emissiveColor = Color3.FromHexString("#4CC4DF");
    if (opticGlassTex) {
      opticGlassMat.opacityTexture = opticGlassTex;
    }
    opticGlassMat.freeze();
    this.ownedMaterials.push(opticGlassMat);

    const arHoloMat = this.makeAdditiveFlashMat(
      "vm-ar-holo-mat",
      "#FF3030",
      0.96,
      arHoloReticleTex,
    );
    const sgHoloMat = this.makeAdditiveFlashMat(
      "vm-sg-holo-mat",
      "#FF3030",
      0.96,
      sgHoloReticleTex,
    );
    const tritiumMat = this.makeAdditiveFlashMat(
      "vm-sg-tritium-mat",
      "#38F5C8",
      0.92,
      skillFlareTex,
    );
    const batSlashMat = this.makeAdditiveFlashMat("vm-bat-slash-mat", "#FFF2EA", 0.9, batSlashTex);

    // AR optic lens & holographic ring-and-dot reticle strictly inside hollow AROpticHood (0.044 x 0.036 at (0, 0.120, 0.060))
    this.arOpticGlassMesh = CreatePlane(
      "vm-ar-optic-glass",
      { width: 0.042, height: 0.034 },
      scene,
    );
    this.arOpticGlassMesh.parent = arSlot.root;
    this.arOpticGlassMesh.position.set(0, 0.12, 0.059);
    this.arOpticGlassMesh.material = opticGlassMat;
    this.arOpticGlassMesh.isPickable = false;
    this.arOpticGlassMesh.renderingGroupId = VIEWMODEL_RENDERING_GROUP;
    this.arOpticGlassMesh.visibility = 0.55;
    this.ownedMeshes.push(this.arOpticGlassMesh);

    this.arHoloReticleMesh = CreatePlane(
      "vm-ar-holo-reticle",
      { width: 0.03, height: 0.03 },
      scene,
    );
    this.arHoloReticleMesh.parent = arSlot.root;
    this.arHoloReticleMesh.position.set(0, 0.12, 0.061);
    this.arHoloReticleMesh.material = arHoloMat;
    this.arHoloReticleMesh.isPickable = false;
    this.arHoloReticleMesh.renderingGroupId = VIEWMODEL_RENDERING_GROUP;
    this.arHoloReticleMesh.visibility = 0.35;
    this.ownedMeshes.push(this.arHoloReticleMesh);

    // Shotgun EOTech holo lens & reticle strictly inside hollow ShotgunOpticHood (0.046 x 0.038 at (0, 0.141, 0.070))
    this.sgOpticGlassMesh = CreatePlane(
      "vm-sg-optic-glass",
      { width: 0.044, height: 0.036 },
      scene,
    );
    this.sgOpticGlassMesh.parent = sgSlot.root;
    this.sgOpticGlassMesh.position.set(0, 0.141, 0.069);
    this.sgOpticGlassMesh.material = opticGlassMat;
    this.sgOpticGlassMesh.isPickable = false;
    this.sgOpticGlassMesh.renderingGroupId = VIEWMODEL_RENDERING_GROUP;
    this.sgOpticGlassMesh.visibility = 0.55;
    this.ownedMeshes.push(this.sgOpticGlassMesh);

    this.sgHoloReticleMesh = CreatePlane(
      "vm-sg-holo-reticle",
      { width: 0.032, height: 0.032 },
      scene,
    );
    this.sgHoloReticleMesh.parent = sgSlot.root;
    this.sgHoloReticleMesh.position.set(0, 0.141, 0.071);
    this.sgHoloReticleMesh.material = sgHoloMat;
    this.sgHoloReticleMesh.isPickable = false;
    this.sgHoloReticleMesh.renderingGroupId = VIEWMODEL_RENDERING_GROUP;
    this.sgHoloReticleMesh.visibility = 0.35;
    this.ownedMeshes.push(this.sgHoloReticleMesh);

    // Keris SMG: ring-and-dot projected into the model's own open reflex window
    const smgReticle = this.createSightPlane("vm-smg-holo-reticle", 0.026, 0.026, arHoloMat);
    const smgGlass = this.createSightPlane("vm-smg-optic-glass", 0.04, 0.032, opticGlassMat);
    // Flamethrower: ring-and-dot inside the model's rear ring sight
    const flameReticle = this.createSightPlane("vm-fl-holo-reticle", 0.02, 0.02, sgHoloMat);
    const revolverDotMat = this.makeAdditiveFlashMat(
      "vm-rev-dot-mat",
      "#FF4030",
      0.98,
      dotReticleTex,
    );
    const revolverReticle = this.createSightPlane(
      "vm-rev-dot-reticle",
      0.006,
      0.006,
      revolverDotMat,
    );
    const ladderMat = this.makeAdditiveFlashMat(
      "vm-gl-ladder-mat",
      "#FFB04A",
      0.95,
      thumperLadderTex,
    );
    const ladderSize =
      2 *
      Math.tan(THUMPER_LADDER_HALF_ANGLE_RAD) *
      (WEAPON_POSE_CONFIGS["thumper-gl"].adsZ + THUMPER_SIGHT_Z);
    const thumperReticle = this.createSightPlane(
      "vm-gl-ladder-reticle",
      ladderSize,
      ladderSize,
      ladderMat,
    );

    this.registerSight("assault-rifle", {
      reticle: this.arHoloReticleMesh,
      glass: this.arOpticGlassMesh,
      centerY: 0.12,
      centerZ: 0.061,
      halfWidth: 0.0205,
      halfHeight: 0.0165,
    });
    this.registerSight("holo-shotgun", {
      reticle: this.sgHoloReticleMesh,
      glass: this.sgOpticGlassMesh,
      centerY: 0.141,
      centerZ: 0.071,
      halfWidth: 0.0215,
      halfHeight: 0.0175,
    });
    this.registerSight("keris-smg", {
      reticle: smgReticle,
      glass: smgGlass,
      centerY: SMG_SIGHT_Y,
      centerZ: SMG_SIGHT_Z,
      halfWidth: 0.0185,
      halfHeight: 0.015,
    });
    this.registerSight("flamethrower", {
      reticle: flameReticle,
      glass: null,
      centerY: FLAMER_SIGHT_Y,
      centerZ: FLAMER_SIGHT_Z,
      halfWidth: 0.0135,
      halfHeight: 0.0135,
    });
    this.registerSight("casull-revolver", {
      reticle: revolverReticle,
      glass: null,
      centerY: REVOLVER_SIGHT_Y,
      centerZ: REVOLVER_SIGHT_Z,
      halfWidth: 0.009,
      halfHeight: 0.0075,
    });
    this.registerSight("thumper-gl", {
      reticle: thumperReticle,
      glass: null,
      centerY: THUMPER_SIGHT_Y,
      centerZ: THUMPER_SIGHT_Z,
      halfWidth: 0.03,
      halfHeight: 0.03,
    });

    this.sgTritiumFrontMesh = CreatePlane("vm-sg-tritium-front", { size: 0.011 }, scene);
    this.sgTritiumFrontMesh.parent = sgSlot.root;
    this.sgTritiumFrontMesh.position.set(0, 0.109, 0.449);
    this.sgTritiumFrontMesh.material = tritiumMat;
    this.sgTritiumFrontMesh.isPickable = false;
    this.sgTritiumFrontMesh.renderingGroupId = VIEWMODEL_RENDERING_GROUP;
    this.sgTritiumFrontMesh.visibility = 0.45;
    this.ownedMeshes.push(this.sgTritiumFrontMesh);

    this.sgTritiumRearLMesh = CreatePlane("vm-sg-tritium-rear-l", { size: 0.0085 }, scene);
    this.sgTritiumRearLMesh.parent = sgSlot.root;
    this.sgTritiumRearLMesh.position.set(-0.0134, 0.1155, -0.016);
    this.sgTritiumRearLMesh.material = tritiumMat;
    this.sgTritiumRearLMesh.isPickable = false;
    this.sgTritiumRearLMesh.renderingGroupId = VIEWMODEL_RENDERING_GROUP;
    this.sgTritiumRearLMesh.visibility = 0.45;
    this.ownedMeshes.push(this.sgTritiumRearLMesh);

    this.sgTritiumRearRMesh = CreatePlane("vm-sg-tritium-rear-r", { size: 0.0085 }, scene);
    this.sgTritiumRearRMesh.parent = sgSlot.root;
    this.sgTritiumRearRMesh.position.set(0.0134, 0.1155, -0.016);
    this.sgTritiumRearRMesh.material = tritiumMat;
    this.sgTritiumRearRMesh.isPickable = false;
    this.sgTritiumRearRMesh.renderingGroupId = VIEWMODEL_RENDERING_GROUP;
    this.sgTritiumRearRMesh.visibility = 0.45;
    this.ownedMeshes.push(this.sgTritiumRearRMesh);

    // Motion trail swept by the actual weapon edge (vertices rewritten in place during a swing)
    this.batSlashArcMesh = new Mesh("vm-bat-slash-arc", scene);
    const trailData = new VertexData();
    trailData.positions = this.meleeTrailPositions;
    const trailUvs: number[] = [];
    const trailIndices: number[] = [];
    for (let i = 0; i <= MELEE_TRAIL_SEGMENTS; i += 1) {
      const u = i / MELEE_TRAIL_SEGMENTS;
      trailUvs.push(u, 0, u, 1);
      if (i < MELEE_TRAIL_SEGMENTS) {
        const a = i * 2;
        trailIndices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
      }
    }
    trailData.uvs = trailUvs;
    trailData.indices = trailIndices;
    trailData.applyToMesh(this.batSlashArcMesh, true);
    this.batSlashArcMesh.parent = this.viewmodelRoot;
    this.batSlashArcMesh.material = batSlashMat;
    this.batSlashArcMesh.isPickable = false;
    this.batSlashArcMesh.alwaysSelectAsActiveMesh = true;
    this.batSlashArcMesh.renderingGroupId = VIEWMODEL_RENDERING_GROUP;
    this.batSlashArcMesh.setEnabled(false);
    this.ownedMeshes.push(this.batSlashArcMesh);

    // Compact photographic radial muzzle glow core + subtle gas bloom (zero jagged cartoon starburst spikes)
    this.muzzleFlashRig = createMuzzleFlashRig(scene, {
      namePrefix: "vm-muzzle",
      rootNodeName: "vm-muzzle-node",
      starMeshName: "vm-muzzle-star",
      plumeHMeshName: "vm-muzzle-plume-h",
      plumeVMeshName: "vm-muzzle-plume-v",
      ventMeshName: "vm-muzzle-vent",
      coreMeshName: "vm-muzzle-core-glow",
      sparkMeshName: "vm-muzzle-spark",
      parent: this.gunRigPivot,
      renderingGroupId: VIEWMODEL_RENDERING_GROUP,
      starSize: 0.15,
      plumeLength: 0.17,
      plumeWidth: 0.085,
      sideVentWidth: 0.14,
      sideVentHeight: 0.055,
      coreSize: 0.095,
      sparkSize: 0.17,
      excludeFromGlow: true,
    });
    this.muzzleFlashNode = this.muzzleFlashRig.root;
    this.gunFlashMeshes = this.muzzleFlashRig.getMeshes();

    // Swap jagged spiky starburst textures on viewmodel flash planes for smooth Gaussian radial glow & fine powder embers
    const overrideFlashMat = (
      mat: Material | null,
      tex: DynamicTexture | null,
      alpha: number,
    ): void => {
      if (!(mat instanceof StandardMaterial)) {
        return;
      }
      const wasFrozen = mat.isFrozen;
      if (wasFrozen) mat.unfreeze();
      mat.alpha = alpha;
      if (tex) {
        mat.emissiveTexture = tex;
        mat.opacityTexture = tex;
      }
      if (wasFrozen) mat.freeze();
    };
    overrideFlashMat(this.muzzleFlashRig.starPlane.material, softMuzzleGlowTex, 0.78);
    overrideFlashMat(this.muzzleFlashRig.coreGlow.material, softMuzzleGlowTex, 0.92);
    overrideFlashMat(this.muzzleFlashRig.plumeH.material, softMuzzlePlumeTex, 0.62);
    overrideFlashMat(this.muzzleFlashRig.sideVentPlane.material, softMuzzleGlowTex, 0.42);
    overrideFlashMat(this.muzzleFlashRig.sparkCross.material, softMuzzleEmberTex, 0.66);

    // Consolidate crossed horizontal + vertical muzzle flash plumes into 1 draw call on plumeH
    // while keeping plumeV in-scene (isVisible = false) to preserve rig lifecycle & test contracts.
    const plumePlaneA = CreatePlane(
      "vm-muzzle-plume-merge-a",
      { width: 0.17, height: 0.085 },
      scene,
    );
    plumePlaneA.computeWorldMatrix(true);
    const plumePlaneB = CreatePlane(
      "vm-muzzle-plume-merge-b",
      { width: 0.17, height: 0.085 },
      scene,
    );
    plumePlaneB.rotation.x = Math.PI * 0.5;
    plumePlaneB.computeWorldMatrix(true);
    const mergedPlume = Mesh.MergeMeshes([plumePlaneA, plumePlaneB], true, true);
    if (mergedPlume) {
      VertexData.ExtractFromMesh(mergedPlume, false, false).applyToMesh(
        this.muzzleFlashRig.plumeH,
        false,
      );
      mergedPlume.dispose();
      this.muzzleFlashRig.plumeV.isVisible = false;
    }

    this.flameNozzleMat = this.makeAdditiveFlashMat(
      "vm-flame-nozzle-mat",
      flamePuffTex ? "#FFF4B0" : "#FFD464",
      0.86,
      flamePuffTex,
    );

    // 3 frozen ThinInstance batch materials for world-space billowing fire, sparks, and curling smoke (per-instance RGBA color buffers)
    this.flamePuffMat = this.makeThinInstanceAdditiveMat(
      "vm-flame-puff-mat-0",
      FLAME_PUFF_BASE_ALPHA,
      flamePuffTex,
    );
    this.flameSparkMat = this.makeThinInstanceAdditiveMat(
      "vm-flame-spark-mat",
      FLAME_SPARK_BASE_ALPHA,
      emberSparkTex,
    );
    this.flameSmokeMat = this.makeAlphaSmokeMat(
      "vm-flame-smoke-mat",
      FLAME_SMOKE_BASE_ALPHA,
      smokeWispTex,
    );

    // Tight glowing flamethrower pilot/ignition flash strictly at nozzle tip (NO geometric cones!)
    this.flameNozzleFlare = CreatePlane(
      "vm-flame-nozzle-flare",
      { width: 0.15, height: 0.15 },
      scene,
    );
    this.flameNozzleFlare.parent = this.muzzleFlashNode;
    this.flameNozzleFlare.position.set(0, 0, 0.032);
    this.flameNozzleFlare.material = this.flameNozzleMat;
    this.flameNozzleFlare.isPickable = false;
    this.flameNozzleFlare.renderingGroupId = VIEWMODEL_RENDERING_GROUP;
    this.flameNozzleFlare.setEnabled(false);
    this.ownedMeshes.push(this.flameNozzleFlare);

    this.flameNozzleJet = CreatePlane("vm-flame-nozzle-jet", { width: 0.18, height: 0.11 }, scene);
    this.flameNozzleJet.parent = this.muzzleFlashNode;
    this.flameNozzleJet.position.set(0, 0, 0.095);
    this.flameNozzleJet.rotation.set(0, -Math.PI * 0.5, 0);
    this.flameNozzleJet.material = this.muzzleFlashRig.plumeH.material;
    this.flameNozzleJet.isPickable = false;
    this.flameNozzleJet.renderingGroupId = VIEWMODEL_RENDERING_GROUP;
    this.flameNozzleJet.setEnabled(false);
    this.ownedMeshes.push(this.flameNozzleJet);

    this.flameNozzleMeshes = [this.flameNozzleFlare, this.flameNozzleJet];

    this.buildFlameStreamPools();
    this.buildBallisticPools();
    this.rebuildFromModels();
  }

  /** Six cartridges in a knobbed holder, lined up along +Z for the cylinder. */
  private buildSpeedloader(parent: TransformNode): TransformNode {
    const root = new TransformNode("vm-rev-speedloader", this.scene);
    root.parent = parent;
    const brassMat = this.makeMat("vm-speedloader-brass", "#8C6426", 0.62, 4, this.ownedMaterials);
    const holderMat = this.makeMat("vm-speedloader-holder", "#191C20", 0.3, 4, this.ownedMaterials);
    const rounds: Mesh[] = [];
    for (let i = 0; i < REVOLVER_CHAMBERS; i += 1) {
      const angle = (i / REVOLVER_CHAMBERS) * Math.PI * 2;
      const round = CreateCylinder(
        "vm-speedloader-round",
        { height: 0.036, diameterTop: 0.0085, diameterBottom: 0.011, tessellation: 8 },
        this.scene,
      );
      round.rotation.x = Math.PI * 0.5;
      round.position.set(Math.cos(angle) * 0.0165, Math.sin(angle) * 0.0165, 0.006);
      round.computeWorldMatrix(true);
      rounds.push(round);
    }
    const holderParts: Mesh[] = [];
    for (const [height, diameter, z] of [
      [0.012, 0.045, -0.018],
      [0.018, 0.018, -0.032],
    ] as const) {
      const part = CreateCylinder(
        "vm-speedloader-holder",
        { height, diameter, tessellation: 14 },
        this.scene,
      );
      part.rotation.x = Math.PI * 0.5;
      part.position.z = z;
      part.computeWorldMatrix(true);
      holderParts.push(part);
    }
    for (const [parts, mat] of [
      [rounds, brassMat],
      [holderParts, holderMat],
    ] as const) {
      const merged = Mesh.MergeMeshes([...parts], true, true);
      if (merged) {
        merged.parent = root;
        merged.material = mat;
        merged.isPickable = false;
        merged.renderingGroupId = VIEWMODEL_RENDERING_GROUP;
        this.ownedMeshes.push(merged);
      }
    }
    root.setEnabled(false);
    return root;
  }

  /** Shows one pooled body of each kind in front of the camera so its shader compiles at load. */
  private setPoolWarmup(active: boolean): void {
    const show = (slot: BallisticBodySlot | undefined): void => {
      if (!slot) {
        return;
      }
      if (active) {
        this.refreshCameraBasis();
        const fwd = this.camForwardScratch;
        const pos = this.camera.position;
        slot.node.position.set(pos.x + fwd.x * 2, pos.y + fwd.y * 2, pos.z + fwd.z * 2);
      }
      slot.node.setEnabled(active);
    };
    show(this.arShellPool[0]);
    show(this.sgShellPool[0]);
    for (const parts of this.droppables.values()) {
      for (const droppable of parts) {
        show(droppable.slots[0]);
      }
    }
  }

  private createSightPlane(name: string, width: number, height: number, mat: Material): Mesh {
    const mesh = CreatePlane(name, { width, height }, this.scene);
    mesh.material = mat;
    mesh.isPickable = false;
    mesh.renderingGroupId = VIEWMODEL_RENDERING_GROUP;
    this.ownedMeshes.push(mesh);
    return mesh;
  }

  private registerSight(weapon: WeaponId, sight: HoloSight): void {
    const root = this.slots[weapon].root;
    sight.reticle.parent = root;
    sight.reticle.position.set(0, sight.centerY, sight.centerZ);
    sight.reticle.visibility = 0;
    if (sight.glass) {
      sight.glass.parent = root;
      sight.glass.position.set(0, sight.centerY, sight.centerZ - 0.002);
      sight.glass.visibility = 0.55;
    }
    this.holoSights.set(weapon, sight);
  }

  /**
   * Collimated reticle: drawn where the player's true line of fire crosses the sight window, so it
   * marks the point of impact at any distance and stays on it while the gun kicks and sways. It
   * fades out when that line leaves the window, as in a real reflex sight.
   */
  private updateHoloSight(weapon: WeaponId, player: PlayerSimState): void {
    const sight = this.holoSights.get(weapon);
    if (!sight) {
      return;
    }
    const ads = this.smoothAds;
    if (sight.glass) {
      sight.glass.visibility = 0.55 + 0.45 * ads;
    }

    let yaw = 0;
    let pitch = 0;
    if (this.aimCamera) {
      yaw = player.yaw - this.aimCamera.rotation.y;
      pitch = player.pitch - this.aimCamera.rotation.x;
      // A detached debug camera does not look along the player's aim
      if (Math.abs(yaw) > 0.25 || Math.abs(pitch) > 0.25) {
        yaw = 0;
        pitch = 0;
      }
    }

    const pivot = this.gunRigPivot;
    Quaternion.RotationYawPitchRollToRef(
      pivot.rotation.y,
      pivot.rotation.x,
      pivot.rotation.z,
      this.sightQuatScratch,
    );
    this.sightQuatScratch.conjugateInPlace();
    const origin = this.sightOriginScratch;
    const dir = this.sightDirScratch;
    origin.set(-pivot.position.x, -pivot.position.y, -pivot.position.z);
    origin.rotateByQuaternionToRef(this.sightQuatScratch, origin);
    dir.set(Math.tan(yaw), -Math.tan(pitch), 1);
    dir.rotateByQuaternionToRef(this.sightQuatScratch, dir);
    const reach = dir.z > 0.2 ? (sight.centerZ - origin.z) / dir.z : 0;
    const dx = (origin.x + dir.x * reach) * ads;
    const dy = (origin.y + dir.y * reach - sight.centerY) * ads;
    const outside = Math.max(Math.abs(dx) / sight.halfWidth, Math.abs(dy) / sight.halfHeight);
    const inWindow = clamp01(1 - (outside - 0.85) / 0.35);
    sight.reticle.position.x = clamp(dx, -sight.halfWidth, sight.halfWidth);
    sight.reticle.position.y = sight.centerY + clamp(dy, -sight.halfHeight, sight.halfHeight);
    sight.reticle.visibility = ads * inWindow;
  }

  private createFlameCrossedQuadProto(
    name: string,
    mat: StandardMaterial,
    matrixBuf: Float32Array,
    colorBuf: Float32Array,
  ): Mesh {
    const planeA = CreatePlane(`${name}-a`, { size: 1 }, this.scene);
    planeA.computeWorldMatrix(true);
    const planeB = CreatePlane(`${name}-b`, { size: 1 }, this.scene);
    planeB.rotation.y = Math.PI * 0.5;
    planeB.computeWorldMatrix(true);
    const planeC = CreatePlane(`${name}-c`, { size: 1 }, this.scene);
    planeC.rotation.x = Math.PI * 0.5;
    planeC.computeWorldMatrix(true);
    const merged =
      Mesh.MergeMeshes([planeA, planeB, planeC], true, true, undefined, false, false) ?? planeA;
    merged.name = name;
    merged.parent = this.flameStreamRoot;
    merged.material = mat;
    merged.billboardMode = AbstractMesh.BILLBOARDMODE_NONE;
    merged.isVisible = true;
    merged.isPickable = false;
    merged.renderingGroupId = WORLD_RENDERING_GROUP;
    merged.useVertexColors = true;
    merged.thinInstanceEnablePicking = false;
    merged.thinInstanceSetBuffer("matrix", matrixBuf, 16, false);
    merged.thinInstanceSetBuffer("color", colorBuf, 4, false);
    merged.thinInstanceCount = 0;
    merged.alwaysSelectAsActiveMesh = false;
    merged.setEnabled(false);
    return merged;
  }

  private writeFlameThinMatrix(
    buf: Float32Array,
    index: number,
    sx: number,
    sy: number,
    sz: number,
    rot: Quaternion,
    px: number,
    py: number,
    pz: number,
  ): void {
    this.flameScaleScratch.set(sx, sy, sz);
    this.flamePosScratch.set(px, py, pz);
    Matrix.ComposeToRef(this.flameScaleScratch, rot, this.flamePosScratch, this.flameMatScratch);
    this.flameMatScratch.copyToArray(buf, index * 16);
  }

  private clearFlameThinBatch(mesh: Mesh): void {
    mesh.thinInstanceCount = 0;
    mesh.alwaysSelectAsActiveMesh = false;
    if (mesh.isEnabled()) {
      mesh.setEnabled(false);
    }
  }

  private buildFlameStreamPools(): void {
    // 3 volumetric 3-crossed-quad ThinInstance batches replace 84 individual CreatePlane meshes (84 -> 3 draw calls & VBOs)
    this.flamePuffBatchMesh = this.createFlameCrossedQuadProto(
      "vm-flame-puff-proto",
      this.flamePuffMat,
      this.flamePuffMatrices,
      this.flamePuffColors,
    );
    this.flameSparkBatchMesh = this.createFlameCrossedQuadProto(
      "vm-flame-spark-proto",
      this.flameSparkMat,
      this.flameSparkMatrices,
      this.flameSparkColors,
    );
    this.flameSmokeBatchMesh = this.createFlameCrossedQuadProto(
      "vm-flame-smoke-proto",
      this.flameSmokeMat,
      this.flameSmokeMatrices,
      this.flameSmokeColors,
    );

    for (let i = 0; i < FLAME_PUFF_POOL_SIZE; i += 1) {
      this.flamePuffPool.push({
        active: false,
        x: 0,
        y: 0,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        ageSec: 0,
        maxAgeSec: 0.5,
        yaw: 0,
        pitch: 0,
        roll: 0,
        spin: 0,
        sizeScale: 1,
        scale: 0.18,
        alpha: 0.85,
        turbPhase: 0,
        turbAxisX: 1,
        turbAxisZ: 0,
        matTier: 0,
      });
    }

    for (let i = 0; i < FLAME_SPARK_POOL_SIZE; i += 1) {
      this.flameSparkPool.push({
        active: false,
        x: 0,
        y: 0,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        ageSec: 0,
        maxAgeSec: 0.45,
        yaw: 0,
        pitch: 0,
        roll: 0,
        width: 0.12,
        height: 0.3,
        scaleX: 0.12,
        scaleY: 0.3,
        alpha: 1,
      });
    }

    for (let i = 0; i < FLAME_SMOKE_POOL_SIZE; i += 1) {
      this.flameSmokePool.push({
        active: false,
        x: 0,
        y: 0,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        ageSec: 0,
        maxAgeSec: 0.7,
        yaw: 0,
        pitch: 0,
        roll: 0,
        spin: 0,
        sizeScale: 1,
        scale: 0.48,
        alpha: 0.18,
      });
    }
  }

  private buildBallisticPools(): void {
    const brassMat = this.makeMat(
      "vm-ballistic-brass-mat",
      "#8C6426",
      0.62,
      2,
      this.ownedMaterials,
    );
    const hullMat = this.makeMat("vm-ballistic-hull-mat", "#8E1D18", 0.3, 2, this.ownedMaterials);

    const arProto = CreateCylinder(
      "vm-shell-ar-proto",
      { diameter: 0.011, height: 0.036, tessellation: 6 },
      this.scene,
    );
    arProto.parent = this.ballisticsRoot;
    arProto.material = brassMat;
    arProto.isVisible = false;
    arProto.isPickable = false;
    arProto.renderingGroupId = WORLD_RENDERING_GROUP;
    this.ballisticPrototypes.push(arProto);

    const sgProto = CreateCylinder(
      "vm-shell-sg-proto",
      { diameter: 0.018, height: 0.055, tessellation: 6 },
      this.scene,
    );
    sgProto.parent = this.ballisticsRoot;
    sgProto.material = hullMat;
    sgProto.isVisible = false;
    sgProto.isPickable = false;
    sgProto.renderingGroupId = WORLD_RENDERING_GROUP;
    this.ballisticPrototypes.push(sgProto);

    for (let i = 0; i < AR_SHELL_POOL_SIZE; i += 1) {
      this.arShellPool.push(this.createShellSlot(arProto, `vm-shell-ar-${String(i)}`));
    }
    for (let i = 0; i < SG_SHELL_POOL_SIZE; i += 1) {
      this.sgShellPool.push(this.createShellSlot(sgProto, `vm-shell-sg-${String(i)}`));
    }
  }

  private createShellSlot(proto: Mesh, name: string): BallisticBodySlot {
    const mesh = proto.createInstance(name);
    mesh.parent = this.ballisticsRoot;
    mesh.isPickable = false;
    mesh.renderingGroupId = WORLD_RENDERING_GROUP;
    mesh.setEnabled(false);
    return createBallisticSlot(mesh, null, null, 0.01);
  }

  /**
   * Pools world-space copies of a real weapon part. Copies share geometry and material with the
   * weapon, so what falls to the ground is exactly what was in the gun.
   */
  private registerDroppablePart(weapon: WeaponId, part: AnimatedSubPart | null): void {
    if (!part) {
      return;
    }
    const node = part.node;
    const toPartSpace = node.computeWorldMatrix(true).clone().invert();
    const sources: Mesh[] = [];
    if (node instanceof Mesh && node.getTotalVertices() > 0) {
      sources.push(node);
    }
    for (const child of node.getChildMeshes(false)) {
      if (child instanceof Mesh && child.getTotalVertices() > 0) {
        sources.push(child);
      }
    }
    if (sources.length === 0) {
      return;
    }

    const min = new Vector3(Infinity, Infinity, Infinity);
    const max = new Vector3(-Infinity, -Infinity, -Infinity);
    for (const src of sources) {
      const rel = src.computeWorldMatrix(true).multiply(toPartSpace);
      for (const corner of src.getBoundingInfo().boundingBox.vectors) {
        const local = Vector3.TransformCoordinates(corner, rel);
        min.minimizeInPlace(local);
        max.maximizeInPlace(local);
      }
    }
    const size = max.subtract(min);
    const thinAxis =
      size.x <= size.y && size.x <= size.z
        ? LOCAL_RIGHT
        : size.y <= size.z
          ? LOCAL_UP
          : LOCAL_FORWARD;
    const halfThickness = Math.max(0.004, Math.min(size.x, size.y, size.z) * 0.5);

    const slots: BallisticBodySlot[] = [];
    for (let i = 0; i < DROPPED_PART_POOL_SIZE; i += 1) {
      const root = new TransformNode(`vm-dropped-${node.name}-${String(i)}`, this.scene);
      root.parent = this.ballisticsRoot;
      const quat = Quaternion.Identity();
      root.rotationQuaternion = quat;
      for (const src of sources) {
        const copy = src.clone(`vm-dropped-mesh-${src.name}-${String(i)}`, root, true, false);
        const rel = src.computeWorldMatrix(true).multiply(toPartSpace);
        const copyQuat = new Quaternion();
        rel.decompose(copy.scaling, copyQuat, copy.position);
        copy.rotationQuaternion = copyQuat;
        copy.isPickable = false;
        copy.isVisible = true;
        copy.renderingGroupId = WORLD_RENDERING_GROUP;
        copy.setEnabled(true);
      }
      root.setEnabled(false);
      slots.push(createBallisticSlot(root, quat, thinAxis, halfThickness));
    }
    const parts = this.droppables.get(weapon);
    if (parts) {
      parts.push({ part, slots, cursor: 0 });
    } else {
      this.droppables.set(weapon, [{ part, slots, cursor: 0 }]);
    }
  }

  private nextBallisticRandom(): number {
    let x = this.ballisticRngState | 0;
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    this.ballisticRngState = x >>> 0 || 1;
    return (this.ballisticRngState & 0x00ffffff) / 0x01000000;
  }

  private nextBallisticSigned(): number {
    return this.nextBallisticRandom() * 2 - 1;
  }

  private refreshCameraBasis(): void {
    this.camera.getViewMatrix(true);
    this.camera.getDirectionToRef(LOCAL_RIGHT, this.camRightScratch);
    this.camera.getDirectionToRef(LOCAL_UP, this.camUpScratch);
    this.camera.getDirectionToRef(LOCAL_FORWARD, this.camForwardScratch);
  }

  private resetAllSprings(): void {
    resetSpring(this.swayYawSpring);
    resetSpring(this.swayPitchSpring);
    resetSpring(this.strafeRollSpring);
    resetSpring(this.sprintCantSpring);
    resetSpring(this.verticalSpring);
    resetSpring(this.recoilKickSpring);
    resetSpring(this.recoilClimbSpring);
    resetSpring(this.recoilRattleSpring);
  }

  private clearBallisticPool(pool: BallisticBodySlot[]): void {
    for (let i = 0; i < pool.length; i += 1) {
      const slot = pool[i];
      if (!slot) {
        continue;
      }
      if (slot.active) {
        slot.active = false;
        slot.settled = false;
        slot.node.setEnabled(false);
      }
    }
  }

  private clearAllBallistics(): void {
    this.clearBallisticPool(this.arShellPool);
    this.clearBallisticPool(this.sgShellPool);
    for (const parts of this.droppables.values()) {
      for (const droppable of parts) {
        this.clearBallisticPool(droppable.slots);
        droppable.cursor = 0;
      }
    }
    this.arShellCursor = 0;
    this.sgShellCursor = 0;
    this.pendingCasing = null;
    this.activeBallisticCount = 0;
    this.ballisticRngState = BALLISTIC_RNG_SEED;
  }

  /**
   * Called once per shot. Automatic weapons eject immediately; the pump shotgun and the bolt-action
   * sniper keep the spent case chambered until the action is worked; the revolver and the Thumper
   * hold theirs until the reload.
   */
  spawnShellCasing(weapon: WeaponId): void {
    if (
      this.disposed ||
      weapon === "flamethrower" ||
      weapon === "thumper-gl" ||
      weapon === "casull-revolver"
    ) {
      return;
    }
    if (weapon === "holo-shotgun" || weapon === "mk110-sniper") {
      this.pendingCasing = weapon;
      return;
    }
    this.ejectCasing(weapon);
  }

  private flushPendingCasing(): void {
    if (this.pendingCasing !== null) {
      this.ejectCasing(this.pendingCasing);
      this.pendingCasing = null;
    }
  }

  private acquireShellSlot(isShotgun: boolean): BallisticBodySlot | null {
    const pool = isShotgun ? this.sgShellPool : this.arShellPool;
    const idx = isShotgun ? this.sgShellCursor : this.arShellCursor;
    if (isShotgun) {
      this.sgShellCursor = (this.sgShellCursor + 1) % pool.length;
    } else {
      this.arShellCursor = (this.arShellCursor + 1) % pool.length;
    }
    return pool[idx] ?? null;
  }

  private launchSlot(
    slot: BallisticBodySlot,
    localR: number,
    localU: number,
    localF: number,
    speedR: number,
    speedU: number,
    speedF: number,
  ): void {
    const camPos = this.camera.position;
    const right = this.camRightScratch;
    const up = this.camUpScratch;
    const fwd = this.camForwardScratch;
    slot.x = camPos.x + right.x * localR + up.x * localU + fwd.x * localF;
    slot.y = camPos.y + right.y * localR + up.y * localU + fwd.y * localF;
    slot.z = camPos.z + right.z * localR + up.z * localU + fwd.z * localF;
    this.setSlotVelocity(slot, speedR, speedU, speedF);
  }

  /** Launch velocity in camera axes plus the player's own ground velocity. */
  private setSlotVelocity(
    slot: BallisticBodySlot,
    speedR: number,
    speedU: number,
    speedF: number,
  ): void {
    const right = this.camRightScratch;
    const up = this.camUpScratch;
    const fwd = this.camForwardScratch;
    slot.vx = right.x * speedR + up.x * speedU + fwd.x * speedF;
    slot.vy = right.y * speedR + up.y * speedU + fwd.y * speedF;
    slot.vz = right.z * speedR + up.z * speedU + fwd.z * speedF;
    const flat = Math.hypot(fwd.x, fwd.z);
    if (flat > 1e-3) {
      slot.vx += right.x * this.carriedStrafeVel + (fwd.x / flat) * this.carriedForwardVel;
      slot.vz += right.z * this.carriedStrafeVel + (fwd.z / flat) * this.carriedForwardVel;
    }
  }

  private activateSlot(slot: BallisticBodySlot): void {
    slot.restitution = BALLISTIC_RESTITUTION;
    slot.restTimerSec = BALLISTIC_REST_DURATION_SEC;
    slot.lifeRemainingSec = BALLISTIC_MAX_LIFE_SEC;
    slot.settled = false;
    if (!slot.active) {
      slot.active = true;
      this.activeBallisticCount += 1;
    }
    slot.node.position.set(slot.x, slot.y, slot.z);
    if (!slot.quat) {
      slot.node.rotation.set(slot.rx, slot.ry, slot.rz);
    }
    slot.node.setEnabled(true);
  }

  private ejectCasing(weapon: WeaponId): void {
    const isShotgun = weapon === "holo-shotgun";
    const slot = this.acquireShellSlot(isShotgun);
    if (!slot) {
      return;
    }
    this.refreshCameraBasis();

    const ads = this.smoothAds;
    // The rifle's ejection port is on its left, by the bolt knob
    const side = weapon === "mk110-sniper" ? -1 : 1;
    const hipR = isShotgun ? 0.31 : side < 0 ? 0.15 : 0.29;
    // Down the sights the port sits almost on the lens, so cases leave further out and smaller
    this.launchSlot(
      slot,
      lerp(hipR, (isShotgun ? 0.085 : 0.075) * side, ads),
      lerp(isShotgun ? -0.16 : -0.15, isShotgun ? -0.095 : -0.085, ads),
      lerp(isShotgun ? 0.54 : 0.52, 0.46, ads),
      ((isShotgun ? 2.45 : 2.2) + this.nextBallisticRandom() * 1.1 + ads * 0.8) * side,
      (isShotgun ? 1.55 : side < 0 ? 0.7 : 1.35) + this.nextBallisticRandom() * 0.75 - ads * 0.5,
      (isShotgun ? -0.45 : -0.35) + this.nextBallisticSigned() * 0.42 + ads * 0.5,
    );

    const calibre = CASING_SCALES[weapon] ?? CASING_SCALE_DEFAULT;
    const viewScale = lerp(1, 0.58, ads);
    slot.node.scaling.set(calibre[0] * viewScale, calibre[1] * viewScale, calibre[0] * viewScale);

    slot.rx = Math.PI * 0.5 + this.nextBallisticSigned() * 0.4;
    slot.ry = this.nextBallisticSigned() * Math.PI;
    slot.rz = this.nextBallisticSigned() * 0.5;

    const spinScale = isShotgun ? 0.8 : 1.0;
    slot.avx = (18 + this.nextBallisticSigned() * 12) * spinScale;
    slot.avy = this.nextBallisticSigned() * 16 * spinScale;
    slot.avz = (-14 + this.nextBallisticSigned() * 14) * spinScale;

    slot.restHalfHeight = isShotgun ? 0.012 : 0.008;
    slot.groundFriction = isShotgun ? 0.6 : 0.62;
    this.activateSlot(slot);
  }

  /** Six spent cases tipped out of the open cylinder. */
  private dumpRevolverCases(): void {
    const cylinder = this.revolverCylinder;
    this.refreshCameraBasis();
    for (let i = 0; i < REVOLVER_CHAMBERS; i += 1) {
      const slot = this.acquireShellSlot(false);
      if (!slot) {
        return;
      }
      if (cylinder) {
        const origin = cylinder.node.getAbsolutePosition();
        slot.x = origin.x;
        slot.y = origin.y;
        slot.z = origin.z;
        this.setSlotVelocity(slot, 0, 0, 0);
      } else {
        this.launchSlot(slot, 0.05, -0.1, 0.42, 0, 0, 0);
      }
      const jitterR = this.nextBallisticSigned();
      const jitterF = this.nextBallisticSigned();
      slot.x += (this.camRightScratch.x * jitterR + this.camForwardScratch.x * jitterF) * 0.016;
      slot.z += (this.camRightScratch.z * jitterR + this.camForwardScratch.z * jitterF) * 0.016;
      slot.vx += this.camRightScratch.x * jitterR * 0.32 - this.camForwardScratch.x * 0.22;
      slot.vz += this.camRightScratch.z * jitterR * 0.32 - this.camForwardScratch.z * 0.22;
      slot.vy -= 0.35 + this.nextBallisticRandom() * 0.5;
      slot.node.scaling.set(0.95, 0.95, 0.95);
      slot.rx = this.nextBallisticSigned() * 0.5;
      slot.ry = this.nextBallisticSigned() * Math.PI;
      slot.rz = this.nextBallisticSigned() * 0.5;
      slot.avx = this.nextBallisticSigned() * 9;
      slot.avy = this.nextBallisticSigned() * 5;
      slot.avz = this.nextBallisticSigned() * 9;
      slot.restHalfHeight = 0.008;
      slot.groundFriction = 0.6;
      this.activateSlot(slot);
    }
  }

  /**
   * Lets the emptied magazine, fuel tanks or spent 40 mm case fall from exactly where the weapon
   * holds them. Weapons whose model has no separate part drop nothing.
   */
  spawnDroppedMag(weapon: WeaponId): void {
    // The flamethrower cues its hiss again when the fresh tanks lock; only the first one drops tanks
    if (this.disposed || this.lastReloadProgress > 0.5) {
      return;
    }
    if (weapon === "casull-revolver") {
      this.dumpRevolverCases();
      return;
    }
    const parts = this.droppables.get(weapon);
    if (!parts) {
      return;
    }
    this.refreshCameraBasis();
    for (const droppable of parts) {
      const slot = droppable.slots[droppable.cursor];
      droppable.cursor = (droppable.cursor + 1) % droppable.slots.length;
      if (!slot?.quat) {
        continue;
      }
      droppable.part.node
        .computeWorldMatrix(true)
        .decompose(slot.node.scaling, slot.quat, slot.node.position);
      slot.x = slot.node.position.x;
      slot.y = slot.node.position.y;
      slot.z = slot.node.position.z;
      const isSpentRound = weapon === "thumper-gl";
      this.setSlotVelocity(
        slot,
        -0.12 + this.nextBallisticSigned() * 0.14,
        isSpentRound ? 0.5 : -0.35,
        isSpentRound ? -0.9 : 0.12 + this.nextBallisticRandom() * 0.18,
      );
      slot.avx = this.nextBallisticSigned() * 2.6;
      slot.avy = this.nextBallisticSigned() * 1.8;
      slot.avz = this.nextBallisticSigned() * 2.6;
      slot.groundFriction = 0.54;
      this.activateSlot(slot);
    }
  }

  /** World-space spin plus, once on the ground, a turn that lays the part on its broad side. */
  private integrateSlotOrientation(
    slot: BallisticBodySlot,
    quat: Quaternion,
    dt: number,
    grounded: boolean,
  ): void {
    const spin = Math.hypot(slot.avx, slot.avy, slot.avz);
    if (spin > 1e-3) {
      this.slotAxisScratch.set(slot.avx / spin, slot.avy / spin, slot.avz / spin);
      Quaternion.RotationAxisToRef(this.slotAxisScratch, spin * dt, this.slotQuatScratch);
      this.slotQuatScratch.multiplyToRef(quat, quat);
    }
    if (grounded && slot.thinAxis) {
      slot.thinAxis.rotateByQuaternionToRef(quat, this.slotThinScratch);
      if (this.slotThinScratch.y < 0) {
        this.slotThinScratch.scaleInPlace(-1);
      }
      Vector3.CrossToRef(this.slotThinScratch, LOCAL_UP, this.slotAxisScratch);
      const sin = this.slotAxisScratch.length();
      if (sin > 1e-3) {
        const angle = Math.atan2(sin, this.slotThinScratch.y) * Math.min(1, dt * 14);
        this.slotAxisScratch.scaleInPlace(1 / sin);
        Quaternion.RotationAxisToRef(this.slotAxisScratch, angle, this.slotQuatScratch);
        this.slotQuatScratch.multiplyToRef(quat, quat);
      }
    }
    quat.normalize();
  }

  private stepBallisticPool(pool: BallisticBodySlot[], dt: number): void {
    for (let i = 0; i < pool.length; i += 1) {
      const slot = pool[i];
      if (!slot || !slot.active) {
        continue;
      }

      slot.lifeRemainingSec -= dt;
      if (slot.lifeRemainingSec <= 0) {
        slot.active = false;
        slot.settled = false;
        this.activeBallisticCount = Math.max(0, this.activeBallisticCount - 1);
        slot.node.setEnabled(false);
        continue;
      }

      if (slot.settled) {
        slot.restTimerSec -= dt;
        if (slot.restTimerSec <= 0) {
          slot.active = false;
          slot.settled = false;
          this.activeBallisticCount = Math.max(0, this.activeBallisticCount - 1);
          slot.node.setEnabled(false);
        }
        continue;
      }

      slot.vy -= BALLISTIC_GRAVITY * dt;
      slot.x += slot.vx * dt;
      slot.y += slot.vy * dt;
      slot.z += slot.vz * dt;
      slot.rx += slot.avx * dt;
      slot.ry += slot.avy * dt;
      slot.rz += slot.avz * dt;

      const floorY = sampleTerrainHeight(slot.x, slot.z) + slot.restHalfHeight;
      if (slot.y <= floorY) {
        slot.y = floorY;
        if (slot.vy < -0.55) {
          slot.vy = -slot.vy * slot.restitution;
          slot.vx *= slot.groundFriction;
          slot.vz *= slot.groundFriction;
          slot.avx *= 0.55;
          slot.avy *= 0.55;
          slot.avz *= 0.55;
        } else {
          slot.vy = 0;
          const drag = Math.max(0, 1 - 10 * dt);
          slot.vx *= drag;
          slot.vz *= drag;
          const spinDrag = Math.max(0, 1 - 12 * dt);
          slot.avx *= spinDrag;
          slot.avy *= spinDrag;
          slot.avz *= spinDrag;

          const horizSpeedSq = slot.vx * slot.vx + slot.vz * slot.vz;
          if (horizSpeedSq < 0.0225) {
            slot.vx = 0;
            slot.vz = 0;
            slot.avx = 0;
            slot.avy = 0;
            slot.avz = 0;
            slot.settled = true;
          }
        }
      }

      slot.node.position.set(slot.x, slot.y, slot.z);
      if (slot.quat) {
        this.integrateSlotOrientation(slot, slot.quat, dt, slot.y <= floorY + 1e-4);
      } else {
        slot.node.rotation.set(slot.rx, slot.ry, slot.rz);
      }
    }
  }

  private stepBallistics(dt: number): void {
    if (dt <= 0 || this.activeBallisticCount === 0) {
      return;
    }
    this.stepBallisticPool(this.arShellPool, dt);
    this.stepBallisticPool(this.sgShellPool, dt);
    for (let i = 0; i < FIREARM_SLOT_IDS.length; i += 1) {
      const weapon = FIREARM_SLOT_IDS[i];
      const parts = weapon ? this.droppables.get(weapon) : undefined;
      if (parts) {
        for (let j = 0; j < parts.length; j += 1) {
          const droppable = parts[j];
          if (droppable) {
            this.stepBallisticPool(droppable.slots, dt);
          }
        }
      }
    }
  }

  private makeMat(
    name: string,
    hex: string,
    spec: number,
    maxLights: number,
    bucket: Material[],
  ): StandardMaterial {
    const mat = new StandardMaterial(name, this.scene);
    mat.diffuseColor = Color3.FromHexString(hex);
    mat.specularColor = new Color3(spec, spec, spec);
    mat.specularPower = 32;
    mat.maxSimultaneousLights = maxLights;
    mat.freeze();
    bucket.push(mat);
    return mat;
  }

  private makeAdditiveFlashMat(
    name: string,
    emissiveHex: string,
    alpha: number,
    tex: DynamicTexture | null,
  ): StandardMaterial {
    const mat = new StandardMaterial(name, this.scene);
    mat.disableLighting = true;
    mat.needDepthPrePass = false;
    mat.maxSimultaneousLights = 0;
    mat.fogEnabled = false;
    mat.alphaMode = Constants.ALPHA_ADD;
    mat.disableDepthWrite = true;
    mat.backFaceCulling = false;
    mat.alpha = alpha;
    if (tex) {
      // StandardMaterial adds emissiveColor + emissiveTexture; link emissive with diffuseColor
      // so the warm tint multiplies the painted flame gradient rather than blowing out to white
      mat.emissiveColor = Color3.Black();
      mat.diffuseColor = Color3.FromHexString(emissiveHex);
      mat.linkEmissiveWithDiffuse = true;
      mat.emissiveTexture = tex;
      mat.opacityTexture = tex;
    } else {
      mat.emissiveColor = Color3.FromHexString(emissiveHex);
    }
    mat.freeze();
    this.ownedMaterials.push(mat);
    return mat;
  }

  private makeThinInstanceAdditiveMat(
    name: string,
    alpha: number,
    tex: DynamicTexture | null,
  ): StandardMaterial {
    const mat = new StandardMaterial(name, this.scene);
    mat.disableLighting = true;
    mat.needDepthPrePass = false;
    mat.maxSimultaneousLights = 0;
    mat.fogEnabled = false;
    mat.alphaMode = Constants.ALPHA_ADD;
    mat.disableDepthWrite = true;
    mat.backFaceCulling = false;
    mat.alpha = alpha;
    if (tex) {
      // StandardMaterial multiplies finalDiffuse by instanceColor (vColor.rgb) and opacity by vColor.a
      mat.emissiveColor = Color3.Black();
      mat.emissiveTexture = tex;
      mat.opacityTexture = tex;
    } else {
      mat.emissiveColor = Color3.White();
    }
    mat.freeze();
    this.ownedMaterials.push(mat);
    return mat;
  }

  private makeAlphaSmokeMat(
    name: string,
    alpha: number,
    tex: DynamicTexture | null,
  ): StandardMaterial {
    const mat = new StandardMaterial(name, this.scene);
    mat.disableLighting = true;
    mat.needDepthPrePass = false;
    mat.maxSimultaneousLights = 0;
    mat.fogEnabled = true;
    mat.alphaMode = Constants.ALPHA_COMBINE;
    mat.disableDepthWrite = true;
    mat.backFaceCulling = false;
    mat.alpha = alpha;
    mat.emissiveColor = Color3.White();
    if (tex) {
      mat.opacityTexture = tex;
    }
    mat.freeze();
    this.ownedMaterials.push(mat);
    return mat;
  }

  private setMuzzleFlashEnabled(enabled: boolean): void {
    if (this.muzzleFlashEnabledCached !== enabled) {
      this.muzzleFlashEnabledCached = enabled;
      this.muzzleFlashRig.setEnabled(enabled);
    }
  }

  private setOffhandThrowEnabled(enabled: boolean): void {
    if (this.offhandThrowEnabledCached !== enabled) {
      this.offhandThrowEnabledCached = enabled;
      this.offhandThrowRoot.setEnabled(enabled);
    }
  }

  private setOffhandGrenadeEnabled(enabled: boolean, throwable: ThrowableKind = "frag"): void {
    if (this.offhandGrenadeEnabledCached !== enabled || this.offhandThrowableCached !== throwable) {
      this.offhandGrenadeEnabledCached = enabled;
      this.offhandThrowableCached = throwable;
      this.offhandGrenadeRoot.setEnabled(enabled && throwable === "frag");
      this.offhandMolotovRoot.setEnabled(enabled && throwable === "molotov");
      this.offhandBaitRoot.setEnabled(enabled && throwable === "bait-grenade");
    }
  }

  private setSkillFlareEnabled(enabled: boolean): void {
    if (this.skillFlareEnabledCached !== enabled) {
      this.skillFlareEnabledCached = enabled;
      this.skillCastFlareMesh.setEnabled(enabled);
      this.skillCastCoreMesh.setEnabled(enabled);
    }
  }

  private setBatSlashEnabled(enabled: boolean): void {
    if (this.batSlashEnabledCached !== enabled) {
      this.batSlashEnabledCached = enabled;
      this.batSlashArcMesh.setEnabled(enabled);
    }
  }

  private spawnBarrelSmokeWisp(localX: number, localY: number, localZ: number): void {
    const slot = this.flameSmokePool[this.flameSmokeCursor];
    this.flameSmokeCursor = (this.flameSmokeCursor + 1) % this.flameSmokePool.length;
    if (!slot) {
      return;
    }

    this.refreshCameraBasis();
    const camPos = this.camera.position;
    const right = this.camRightScratch;
    const up = this.camUpScratch;
    const fwd = this.camForwardScratch;

    slot.x = camPos.x + right.x * localX + up.x * localY + fwd.x * localZ;
    slot.y = camPos.y + right.y * localX + up.y * localY + fwd.y * localZ;
    slot.z = camPos.z + right.z * localX + up.z * localY + fwd.z * localZ;

    slot.vx = fwd.x * 1.4 + right.x * this.nextBallisticSigned() * 0.35;
    slot.vy = fwd.y * 1.4 + 0.85 + this.nextBallisticRandom() * 0.45;
    slot.vz = fwd.z * 1.4 + right.z * this.nextBallisticSigned() * 0.35;

    slot.ageSec = 0;
    slot.maxAgeSec = 0.48 + this.nextBallisticRandom() * 0.18;
    slot.roll = this.nextBallisticRandom() * Math.PI * 2;
    slot.yaw = (slot.roll * 1.37) % (Math.PI * 2);
    slot.pitch = Math.sin(slot.roll * 2.13) * 0.35;
    slot.spin = this.nextBallisticSigned() * 1.2;
    slot.sizeScale = 0.24 + this.nextBallisticRandom() * 0.12;
    slot.scale = 0.14 * slot.sizeScale;
    slot.alpha = 0.14;

    if (!slot.active) {
      slot.active = true;
      this.activeFlameParticleCount += 1;
    }
    this.flameStreamDirty = true;
  }

  private setFlameMode(isFlamer: boolean): void {
    if (this.flameModeCached !== isFlamer) {
      this.flameModeCached = isFlamer;
      for (const mesh of this.flameNozzleMeshes) {
        mesh.setEnabled(isFlamer);
      }
      for (const mesh of this.gunFlashMeshes) {
        mesh.setEnabled(!isFlamer);
      }
    }
  }

  private clearFlameStream(): void {
    for (let i = 0; i < this.flamePuffPool.length; i += 1) {
      const slot = this.flamePuffPool[i];
      if (slot && slot.active) {
        slot.active = false;
      }
    }
    for (let i = 0; i < this.flameSparkPool.length; i += 1) {
      const slot = this.flameSparkPool[i];
      if (slot && slot.active) {
        slot.active = false;
      }
    }
    for (let i = 0; i < this.flameSmokePool.length; i += 1) {
      const slot = this.flameSmokePool[i];
      if (slot && slot.active) {
        slot.active = false;
      }
    }
    this.clearFlameThinBatch(this.flamePuffBatchMesh);
    this.clearFlameThinBatch(this.flameSparkBatchMesh);
    this.clearFlameThinBatch(this.flameSmokeBatchMesh);
    this.flamePuffCursor = 0;
    this.flameSparkCursor = 0;
    this.flameSmokeCursor = 0;
    this.activeFlameParticleCount = 0;
    this.flamePuffActiveCount = 0;
    this.flameSparkActiveCount = 0;
    this.flameSmokeActiveCount = 0;
    this.flameStreamDirty = false;
    this.flamePuffEmitAccum = 0;
    this.flameSparkEmitAccum = 0;
    this.flameSmokeEmitAccum = 0;
    this.wasFlamingThisStream = false;
  }

  /** `headStartSec` spreads puffs born in the same frame along the stream instead of stacking them. */
  private spawnFlamePuff(
    nozzleX: number,
    nozzleY: number,
    nozzleZ: number,
    headStartSec = 0,
  ): void {
    const slot = this.flamePuffPool[this.flamePuffCursor];
    this.flamePuffCursor = (this.flamePuffCursor + 1) % this.flamePuffPool.length;
    if (!slot) {
      return;
    }

    const right = this.camRightScratch;
    const up = this.camUpScratch;
    const fwd = this.camForwardScratch;

    const jitterR = this.nextBallisticSigned() * 0.035;
    const jitterU = this.nextBallisticSigned() * 0.035;
    const jitterF = this.nextBallisticRandom() * 0.09;
    slot.x = nozzleX + right.x * jitterR + up.x * jitterU + fwd.x * jitterF;
    slot.y = nozzleY + right.y * jitterR + up.y * jitterU + fwd.y * jitterF;
    slot.z = nozzleZ + right.z * jitterR + up.z * jitterU + fwd.z * jitterF;

    const speed = FLAME_PUFF_SPEED * (0.94 + this.nextBallisticRandom() * 0.12);
    const spreadR = this.flameConvergeR + this.nextBallisticSigned() * 0.055;
    const spreadU = this.flameConvergeU + this.nextBallisticSigned() * 0.05;
    slot.vx = (fwd.x + right.x * spreadR + up.x * spreadU) * speed;
    slot.vy = (fwd.y + right.y * spreadR + up.y * spreadU) * speed;
    slot.vz = (fwd.z + right.z * spreadR + up.z * spreadU) * speed;
    slot.x += slot.vx * headStartSec;
    slot.y += slot.vy * headStartSec;
    slot.z += slot.vz * headStartSec;

    slot.ageSec = headStartSec;
    slot.maxAgeSec = FLAME_PUFF_LIFE_SEC * (0.9 + this.nextBallisticRandom() * 0.2);
    slot.roll = this.nextBallisticRandom() * Math.PI * 2;
    slot.yaw = (slot.roll * 1.37) % (Math.PI * 2);
    slot.pitch = Math.sin(slot.roll * 2.13) * 0.42;
    slot.spin = this.nextBallisticSigned() * 3.4;
    slot.sizeScale = 0.85 + this.nextBallisticRandom() * 0.34;
    slot.scale = 0.18 * slot.sizeScale;
    slot.alpha = 0.85;
    slot.turbPhase = this.nextBallisticRandom() * Math.PI * 2;
    slot.turbAxisX = right.x;
    slot.turbAxisZ = right.z;
    slot.matTier = 0;

    if (!slot.active) {
      slot.active = true;
      this.activeFlameParticleCount += 1;
    }
    this.flameStreamDirty = true;
  }

  private spawnFlameSpark(nozzleX: number, nozzleY: number, nozzleZ: number): void {
    const slot = this.flameSparkPool[this.flameSparkCursor];
    this.flameSparkCursor = (this.flameSparkCursor + 1) % this.flameSparkPool.length;
    if (!slot) {
      return;
    }

    const right = this.camRightScratch;
    const up = this.camUpScratch;
    const fwd = this.camForwardScratch;

    const jitterF = 0.08 + this.nextBallisticRandom() * 0.18;
    slot.x = nozzleX + fwd.x * jitterF;
    slot.y = nozzleY + fwd.y * jitterF;
    slot.z = nozzleZ + fwd.z * jitterF;

    const speed = 30.0 + this.nextBallisticRandom() * 8.0;
    const spreadR = this.flameConvergeR + this.nextBallisticSigned() * 0.2;
    const spreadU = this.nextBallisticSigned() * 0.18 + 0.04;
    slot.vx = (fwd.x + right.x * spreadR + up.x * spreadU) * speed;
    slot.vy = (fwd.y + right.y * spreadR + up.y * spreadU) * speed;
    slot.vz = (fwd.z + right.z * spreadR + up.z * spreadU) * speed;

    slot.ageSec = 0;
    slot.maxAgeSec = 0.36 + this.nextBallisticRandom() * 0.24;
    slot.roll = this.nextBallisticSigned() * 0.85;
    slot.yaw = Math.atan2(slot.vx, slot.vz);
    slot.pitch = Math.sin(slot.roll * 2.7) * 0.35;
    slot.width = 0.09 + this.nextBallisticRandom() * 0.06;
    slot.height = 0.24 + this.nextBallisticRandom() * 0.18;
    slot.scaleX = slot.width;
    slot.scaleY = slot.height;
    slot.alpha = 1;

    if (!slot.active) {
      slot.active = true;
      this.activeFlameParticleCount += 1;
    }
    this.flameStreamDirty = true;
  }

  private spawnFlameSmoke(nozzleX: number, nozzleY: number, nozzleZ: number): void {
    const slot = this.flameSmokePool[this.flameSmokeCursor];
    this.flameSmokeCursor = (this.flameSmokeCursor + 1) % this.flameSmokePool.length;
    if (!slot) {
      return;
    }

    const right = this.camRightScratch;
    const up = this.camUpScratch;
    const fwd = this.camForwardScratch;

    // Seed curling dark smoke slightly ahead along the cooling tail of the fire stream
    const ahead = 1.6 + this.nextBallisticRandom() * 4.0;
    const offR = this.nextBallisticSigned() * 0.28;
    const offU = 0.1 + this.nextBallisticRandom() * 0.24;
    slot.x = nozzleX + fwd.x * ahead + right.x * offR + up.x * offU;
    slot.y = nozzleY + fwd.y * ahead + right.y * offR + up.y * offU;
    slot.z = nozzleZ + fwd.z * ahead + right.z * offR + up.z * offU;

    const speed = 20.0 + this.nextBallisticRandom() * 6.0;
    const spreadR = this.flameConvergeR + this.nextBallisticSigned() * 0.18;
    const spreadU = 0.08 + this.nextBallisticRandom() * 0.12;
    slot.vx = (fwd.x + right.x * spreadR + up.x * spreadU) * speed;
    slot.vy = (fwd.y + right.y * spreadR + up.y * spreadU) * speed;
    slot.vz = (fwd.z + right.z * spreadR + up.z * spreadU) * speed;

    slot.ageSec = 0;
    slot.maxAgeSec = 0.55 + this.nextBallisticRandom() * 0.3;
    slot.roll = this.nextBallisticRandom() * Math.PI * 2;
    slot.yaw = (slot.roll * 1.37) % (Math.PI * 2);
    slot.pitch = Math.sin(slot.roll * 2.13) * 0.32;
    slot.spin = this.nextBallisticSigned() * 1.4;
    slot.sizeScale = 0.85 + this.nextBallisticRandom() * 0.4;
    slot.scale = 0.48 * slot.sizeScale;
    slot.alpha = 0.18;

    if (!slot.active) {
      slot.active = true;
      this.activeFlameParticleCount += 1;
    }
    this.flameStreamDirty = true;
  }

  private emitFlameStream(
    dt: number,
    localNozzleX: number,
    localNozzleY: number,
    localNozzleZ: number,
  ): void {
    this.refreshCameraBasis();
    const camPos = this.camera.position;
    const right = this.camRightScratch;
    const up = this.camUpScratch;
    const fwd = this.camForwardScratch;

    this.flameConvergeR = -localNozzleX / FLAME_CONVERGE_M;
    this.flameConvergeU = -localNozzleY / FLAME_CONVERGE_M;
    const nozzleX = camPos.x + right.x * localNozzleX + up.x * localNozzleY + fwd.x * localNozzleZ;
    const nozzleY = camPos.y + right.y * localNozzleX + up.y * localNozzleY + fwd.y * localNozzleZ;
    const nozzleZ = camPos.z + right.z * localNozzleX + up.z * localNozzleY + fwd.z * localNozzleZ;

    if (!this.wasFlamingThisStream) {
      this.wasFlamingThisStream = true;
      this.spawnFlamePuff(nozzleX, nozzleY, nozzleZ);
      this.spawnFlameSpark(nozzleX, nozzleY, nozzleZ);
      if (dt <= 0) {
        this.spawnFlameSmoke(nozzleX, nozzleY, nozzleZ);
      }
    }

    if (dt <= 0) {
      return;
    }

    this.flamePuffEmitAccum += dt;
    let puffEmits = 0;
    while (this.flamePuffEmitAccum >= FLAME_PUFF_EMIT_INTERVAL_SEC && puffEmits < 4) {
      this.flamePuffEmitAccum -= FLAME_PUFF_EMIT_INTERVAL_SEC;
      this.spawnFlamePuff(nozzleX, nozzleY, nozzleZ, Math.min(this.flamePuffEmitAccum, 0.05));
      puffEmits += 1;
    }

    this.flameSparkEmitAccum += dt;
    let sparkEmits = 0;
    while (this.flameSparkEmitAccum >= FLAME_SPARK_EMIT_INTERVAL_SEC && sparkEmits < 3) {
      this.flameSparkEmitAccum -= FLAME_SPARK_EMIT_INTERVAL_SEC;
      this.spawnFlameSpark(nozzleX, nozzleY, nozzleZ);
      sparkEmits += 1;
    }

    this.flameSmokeEmitAccum += dt;
    let smokeEmits = 0;
    while (this.flameSmokeEmitAccum >= FLAME_SMOKE_EMIT_INTERVAL_SEC && smokeEmits < 2) {
      this.flameSmokeEmitAccum -= FLAME_SMOKE_EMIT_INTERVAL_SEC;
      this.spawnFlameSmoke(nozzleX, nozzleY, nozzleZ);
      smokeEmits += 1;
    }
  }

  private stepFlameStream(dt: number): void {
    if (dt <= 0 || this.activeFlameParticleCount === 0) {
      return;
    }

    this.flameStreamDirty = true;

    const puffDrag = Math.exp(-FLAME_AIR_DRAG * dt);
    for (let i = 0; i < this.flamePuffPool.length; i += 1) {
      const slot = this.flamePuffPool[i];
      if (!slot || !slot.active) {
        continue;
      }

      slot.ageSec += dt;
      if (slot.ageSec >= slot.maxAgeSec) {
        slot.active = false;
        this.activeFlameParticleCount = Math.max(0, this.activeFlameParticleCount - 1);
        continue;
      }

      const ageRatio = slot.ageSec / slot.maxAgeSec;
      slot.vx *= puffDrag;
      slot.vy = slot.vy * puffDrag + FLAME_BUOYANCY * dt;
      slot.vz *= puffDrag;

      // Lateral turbulent billow swirl so the stream boils organically in world space
      slot.turbPhase += dt * 7.8;
      const swirl = Math.sin(slot.turbPhase) * (0.65 + ageRatio * 1.45) * dt;
      slot.x += slot.vx * dt + slot.turbAxisX * swirl;
      slot.y += slot.vy * dt;
      slot.z += slot.vz * dt + slot.turbAxisZ * swirl;

      // Skim/roll across mud & terrain surfaces when aiming low
      const groundY = sampleTerrainHeight(slot.x, slot.z) + FLAME_GROUND_CLEARANCE;
      if (slot.y < groundY) {
        slot.y = groundY;
        slot.vy = Math.max(0.45, Math.abs(slot.vy) * 0.28);
        slot.vx *= 0.92;
        slot.vz *= 0.92;
      }

      slot.roll += slot.spin * dt;
      slot.yaw += slot.spin * 0.32 * dt;
      const expand = Math.pow(ageRatio, 0.64);
      slot.scale = lerp(0.18, 1.6, expand) * slot.sizeScale;
      const fadeIn = smoothstep(0, 0.08, ageRatio);
      const fadeOut = 1 - smoothstep(0.64, 1.0, ageRatio);
      slot.alpha = fadeIn * fadeOut;
      slot.matTier = ageRatio < 0.18 ? 0 : ageRatio < 0.48 ? 1 : ageRatio < 0.76 ? 2 : 3;
    }

    const sparkDrag = Math.exp(-FLAME_SPARK_DRAG * dt);
    for (let i = 0; i < this.flameSparkPool.length; i += 1) {
      const slot = this.flameSparkPool[i];
      if (!slot || !slot.active) {
        continue;
      }

      slot.ageSec += dt;
      if (slot.ageSec >= slot.maxAgeSec) {
        slot.active = false;
        this.activeFlameParticleCount = Math.max(0, this.activeFlameParticleCount - 1);
        continue;
      }

      const ageRatio = slot.ageSec / slot.maxAgeSec;
      slot.vx *= sparkDrag;
      slot.vy = slot.vy * sparkDrag + (1.8 - 5.2 * ageRatio) * dt;
      slot.vz *= sparkDrag;
      slot.x += slot.vx * dt;
      slot.y += slot.vy * dt;
      slot.z += slot.vz * dt;

      const groundY = sampleTerrainHeight(slot.x, slot.z) + 0.08;
      if (slot.y < groundY) {
        slot.y = groundY;
        slot.vy = Math.abs(slot.vy) * 0.42 + 0.8;
        slot.vx *= 0.72;
        slot.vz *= 0.72;
      }

      const scaleDecay = lerp(1.0, 0.45, ageRatio);
      slot.scaleX = slot.width * scaleDecay;
      slot.scaleY = slot.height * scaleDecay;
      slot.alpha = 1 - smoothstep(0.58, 1.0, ageRatio);
    }

    const smokeDrag = Math.exp(-FLAME_SMOKE_DRAG * dt);
    for (let i = 0; i < this.flameSmokePool.length; i += 1) {
      const slot = this.flameSmokePool[i];
      if (!slot || !slot.active) {
        continue;
      }

      slot.ageSec += dt;
      if (slot.ageSec >= slot.maxAgeSec) {
        slot.active = false;
        this.activeFlameParticleCount = Math.max(0, this.activeFlameParticleCount - 1);
        continue;
      }

      const ageRatio = slot.ageSec / slot.maxAgeSec;
      slot.vx *= smokeDrag;
      slot.vy = slot.vy * smokeDrag + 2.35 * dt;
      slot.vz *= smokeDrag;
      slot.x += slot.vx * dt;
      slot.y += slot.vy * dt;
      slot.z += slot.vz * dt;

      const groundY = sampleTerrainHeight(slot.x, slot.z) + 0.3;
      if (slot.y < groundY) {
        slot.y = groundY;
        slot.vy = Math.max(0.6, slot.vy);
      }

      slot.roll += slot.spin * dt;
      slot.yaw += slot.spin * 0.28 * dt;
      slot.scale = lerp(0.48, 1.65, Math.pow(ageRatio, 0.75)) * slot.sizeScale;
      const fadeIn = smoothstep(0, 0.22, ageRatio);
      const fadeOut = 1 - smoothstep(0.52, 1.0, ageRatio);
      slot.alpha = fadeIn * fadeOut;
    }
  }

  private updateFlameStream(): void {
    if (!this.flameStreamDirty) {
      return;
    }
    this.flameStreamDirty = false;

    let puffCount = 0;
    for (let i = 0; i < this.flamePuffPool.length; i += 1) {
      const slot = this.flamePuffPool[i];
      if (!slot || !slot.active) {
        continue;
      }
      Quaternion.RotationYawPitchRollToRef(slot.yaw, slot.pitch, slot.roll, this.flameRotScratch);
      this.writeFlameThinMatrix(
        this.flamePuffMatrices,
        puffCount,
        slot.scale,
        slot.scale,
        slot.scale,
        this.flameRotScratch,
        slot.x,
        slot.y,
        slot.z,
      );
      const tier = FLAME_PUFF_TIERS[slot.matTier] ?? FLAME_PUFF_TIERS[0];
      const ci = puffCount * 4;
      if (tier) {
        this.flamePuffColors[ci] = tier[0];
        this.flamePuffColors[ci + 1] = tier[1];
        this.flamePuffColors[ci + 2] = tier[2];
        this.flamePuffColors[ci + 3] = tier[3] * slot.alpha;
      }
      puffCount += 1;
    }

    if (puffCount > 0) {
      this.flamePuffBatchMesh.thinInstanceCount = puffCount;
      this.flamePuffBatchMesh.alwaysSelectAsActiveMesh = true;
      if (!this.flamePuffBatchMesh.isEnabled()) {
        this.flamePuffBatchMesh.setEnabled(true);
      }
      this.flamePuffBatchMesh.thinInstanceBufferUpdated("matrix");
      this.flamePuffBatchMesh.thinInstanceBufferUpdated("color");
    } else if (this.flamePuffActiveCount > 0 || this.flamePuffBatchMesh.isEnabled()) {
      this.clearFlameThinBatch(this.flamePuffBatchMesh);
    }
    this.flamePuffActiveCount = puffCount;

    let sparkCount = 0;
    for (let i = 0; i < this.flameSparkPool.length; i += 1) {
      const slot = this.flameSparkPool[i];
      if (!slot || !slot.active) {
        continue;
      }
      const ageRatio = slot.maxAgeSec > 0 ? slot.ageSec / slot.maxAgeSec : 0;
      Quaternion.RotationYawPitchRollToRef(
        slot.yaw,
        slot.pitch,
        slot.roll + ageRatio * 0.4,
        this.flameRotScratch,
      );
      this.writeFlameThinMatrix(
        this.flameSparkMatrices,
        sparkCount,
        slot.scaleX,
        slot.scaleY,
        slot.scaleX,
        this.flameRotScratch,
        slot.x,
        slot.y,
        slot.z,
      );
      const ci = sparkCount * 4;
      this.flameSparkColors[ci] = FLAME_SPARK_RGB[0];
      this.flameSparkColors[ci + 1] = FLAME_SPARK_RGB[1];
      this.flameSparkColors[ci + 2] = FLAME_SPARK_RGB[2];
      this.flameSparkColors[ci + 3] = slot.alpha;
      sparkCount += 1;
    }

    if (sparkCount > 0) {
      this.flameSparkBatchMesh.thinInstanceCount = sparkCount;
      this.flameSparkBatchMesh.alwaysSelectAsActiveMesh = true;
      if (!this.flameSparkBatchMesh.isEnabled()) {
        this.flameSparkBatchMesh.setEnabled(true);
      }
      this.flameSparkBatchMesh.thinInstanceBufferUpdated("matrix");
      this.flameSparkBatchMesh.thinInstanceBufferUpdated("color");
    } else if (this.flameSparkActiveCount > 0 || this.flameSparkBatchMesh.isEnabled()) {
      this.clearFlameThinBatch(this.flameSparkBatchMesh);
    }
    this.flameSparkActiveCount = sparkCount;

    let smokeCount = 0;
    for (let i = 0; i < this.flameSmokePool.length; i += 1) {
      const slot = this.flameSmokePool[i];
      if (!slot || !slot.active) {
        continue;
      }
      Quaternion.RotationYawPitchRollToRef(slot.yaw, slot.pitch, slot.roll, this.flameRotScratch);
      this.writeFlameThinMatrix(
        this.flameSmokeMatrices,
        smokeCount,
        slot.scale,
        slot.scale,
        slot.scale,
        this.flameRotScratch,
        slot.x,
        slot.y,
        slot.z,
      );
      const ci = smokeCount * 4;
      this.flameSmokeColors[ci] = FLAME_SMOKE_RGB[0];
      this.flameSmokeColors[ci + 1] = FLAME_SMOKE_RGB[1];
      this.flameSmokeColors[ci + 2] = FLAME_SMOKE_RGB[2];
      this.flameSmokeColors[ci + 3] = slot.alpha;
      smokeCount += 1;
    }

    if (smokeCount > 0) {
      this.flameSmokeBatchMesh.thinInstanceCount = smokeCount;
      this.flameSmokeBatchMesh.alwaysSelectAsActiveMesh = true;
      if (!this.flameSmokeBatchMesh.isEnabled()) {
        this.flameSmokeBatchMesh.setEnabled(true);
      }
      this.flameSmokeBatchMesh.thinInstanceBufferUpdated("matrix");
      this.flameSmokeBatchMesh.thinInstanceBufferUpdated("color");
    } else if (this.flameSmokeActiveCount > 0 || this.flameSmokeBatchMesh.isEnabled()) {
      this.clearFlameThinBatch(this.flameSmokeBatchMesh);
    }
    this.flameSmokeActiveCount = smokeCount;
  }

  private makeFallbackBox(
    name: string,
    width: number,
    height: number,
    depth: number,
    x: number,
    y: number,
    z: number,
    mat: StandardMaterial,
  ): Mesh {
    const mesh = CreateBox(name, { width, height, depth }, this.scene);
    mesh.position.set(x, y, z);
    mesh.material = mat;
    mesh.isPickable = false;
    mesh.renderingGroupId = VIEWMODEL_RENDERING_GROUP;
    return mesh;
  }

  private makeFallbackCylinder(
    name: string,
    height: number,
    diameterTop: number,
    diameterBottom: number,
    x: number,
    y: number,
    z: number,
    mat: StandardMaterial,
  ): Mesh {
    const mesh = CreateCylinder(
      name,
      { height, diameterTop, diameterBottom, tessellation: 8 },
      this.scene,
    );
    mesh.position.set(x, y, z);
    mesh.rotation.x = 0.24;
    mesh.material = mat;
    mesh.isPickable = false;
    mesh.renderingGroupId = VIEWMODEL_RENDERING_GROUP;
    return mesh;
  }

  private createWeaponSlot(
    id: ViewmodelSlotId,
    parent: TransformNode,
    fallbacks: Mesh[],
  ): ViewmodelSlotRig {
    const root = new TransformNode(`vm-slot-${id}`, this.scene);
    root.parent = parent;
    for (const fb of fallbacks) {
      fb.parent = root;
    }
    return {
      id,
      root,
      fallbacks,
      instance: null,
      idleMergedGroup: null,
      usingModel: false,
    };
  }

  private disposeShotgunFallbackShell(): void {
    for (const mesh of this.shotgunFallbackShellMeshes) {
      mesh.dispose();
    }
    this.shotgunFallbackShellMeshes.length = 0;
    if (this.shotgunFallbackShell) {
      this.shotgunFallbackShell.node.dispose();
      this.shotgunFallbackShell = null;
    }
    for (const mat of this.shotgunFallbackShellMaterials) {
      mat.dispose();
    }
    this.shotgunFallbackShellMaterials.length = 0;
  }

  private ensureShotgunFallbackShell(): AnimatedSubPart {
    if (this.shotgunFallbackShell) {
      return this.shotgunFallbackShell;
    }
    const shellRoot = new TransformNode("vm-sg-fallback-shell-root", this.scene);
    shellRoot.parent = this.slots["holo-shotgun"].root;
    // Matches exact holo-shotgun.glb ShotgunReloadShell underside loading-port pivot (0, 0.020, 0.065)
    shellRoot.position.set(0, 0.02, 0.065);

    const hullMat = this.makeMat(
      "vm-sg-fallback-shell-hull-mat",
      "#C9241E",
      0.42,
      4,
      this.shotgunFallbackShellMaterials,
    );
    const brassMat = this.makeMat(
      "vm-sg-fallback-shell-brass-mat",
      "#D8A842",
      0.78,
      4,
      this.shotgunFallbackShellMaterials,
    );

    const hullMesh = CreateCylinder(
      "vm-sg-fallback-shell-hull",
      { height: 0.044, diameter: 0.02, tessellation: 10 },
      this.scene,
    );
    hullMesh.parent = shellRoot;
    hullMesh.position.set(0, 0, 0.008);
    hullMesh.rotation.x = Math.PI * 0.5;
    hullMesh.material = hullMat;
    hullMesh.isPickable = false;
    hullMesh.renderingGroupId = VIEWMODEL_RENDERING_GROUP;
    this.shotgunFallbackShellMeshes.push(hullMesh);

    const brassMesh = CreateCylinder(
      "vm-sg-fallback-shell-brass",
      { height: 0.016, diameter: 0.0216, tessellation: 10 },
      this.scene,
    );
    brassMesh.parent = shellRoot;
    brassMesh.position.set(0, 0, -0.022);
    brassMesh.rotation.x = Math.PI * 0.5;
    brassMesh.material = brassMat;
    brassMesh.isPickable = false;
    brassMesh.renderingGroupId = VIEWMODEL_RENDERING_GROUP;
    this.shotgunFallbackShellMeshes.push(brassMesh);

    const subPart = createAnimatedSubPart(shellRoot, false);
    resetSubPart(subPart, false);
    this.shotgunFallbackShell = subPart;
    return subPart;
  }

  private getActiveShotgunReloadShell(): AnimatedSubPart {
    return this.shotgunReloadShell ?? this.ensureShotgunFallbackShell();
  }

  private captureWeaponSubParts(id: ViewmodelSlotId, root: TransformNode): void {
    if (id === "assault-rifle") {
      this.arMagazine = captureSubPart(root, "ARMagazine");
      this.arChargingHandle = captureSubPart(root, "ARChargingHandle");
      this.arBoltCarrier = captureSubPart(root, "ARBoltCarrier");
      this.registerDroppablePart(id, this.arMagazine);
    } else if (id === "keris-smg") {
      this.smgMagazine = captureSubPart(root, "SmgMagazine");
      this.registerDroppablePart(id, this.smgMagazine);
    } else if (id === "mk110-sniper") {
      this.sniperMagazine = captureSubPart(root, "Mk110Magazine");
      this.sniperBolt = captureSubPart(root, "Mk110Bolt");
      this.registerDroppablePart(id, this.sniperMagazine);
      this.applyScopeLensMaterial(root);
    } else if (id === "casull-revolver") {
      this.revolverCylinder = captureSubPart(root, "CasullCylinder");
      // The baked dot is glued to the gun; the projected reticle replaces it
      setSubPartEnabled(captureSubPart(root, "CasullOpticReticle"), false);
    } else if (id === "thumper-gl") {
      this.thumperBarrel = captureSubPart(root, "ThumperBarrel");
      this.thumperShell = captureSubPart(root, "ThumperShell");
      this.registerDroppablePart(id, this.thumperShell);
    } else if (id === "holo-shotgun") {
      this.shotgunPumpForend = captureSubPart(root, "ShotgunPumpForend");
      this.shotgunReloadShell = captureSubPart(root, "ShotgunReloadShell");
      // Reload shell must remain hidden at rest until shell-loading strokes begin
      resetSubPart(this.shotgunReloadShell, false);
      if (this.shotgunReloadShell) {
        this.disposeShotgunFallbackShell();
      }
      // Disable legacy floating tritium dots once the hollow GLB EOTech optic is mounted
      this.sgTritiumFrontMesh.setEnabled(false);
      this.sgTritiumRearLMesh.setEnabled(false);
      this.sgTritiumRearRMesh.setEnabled(false);
    } else if (id === "flamethrower") {
      this.flamerTankL = captureSubPart(root, "FlamerFuelTankL");
      this.flamerTankR = captureSubPart(root, "FlamerFuelTankR");
      this.registerDroppablePart(id, this.flamerTankL);
      this.registerDroppablePart(id, this.flamerTankR);
    }
  }

  private resetWeaponSubParts(): void {
    resetSubPart(this.arMagazine, true);
    resetSubPart(this.arChargingHandle, true);
    resetSubPart(this.arBoltCarrier, true);
    resetSubPart(this.smgMagazine, true);
    resetSubPart(this.sniperMagazine, true);
    resetSubPart(this.sniperBolt, true);
    resetSubPart(this.revolverCylinder, true);
    resetSubPart(this.thumperBarrel, true);
    resetSubPart(this.thumperShell, true);
    resetSubPart(this.shotgunPumpForend, true);
    // Unconditionally hide & unscale the shotgun reload shells, whatever interrupted the reload
    resetSubPart(this.shotgunReloadShell, false);
    resetSubPart(this.shotgunFallbackShell, false);
    resetSubPart(this.flamerTankL, true);
    resetSubPart(this.flamerTankR, true);
    resetSubPart(this.handRight, true);
    this.setSpeedloaderEnabled(false);
  }

  private resetAllSubParts(): void {
    this.resetWeaponSubParts();
    resetSubPart(this.handLeft, true);
    this.subPartsDirty = false;
  }

  private setSpeedloaderEnabled(enabled: boolean): void {
    if (this.speedloaderEnabledCached !== enabled) {
      this.speedloaderEnabledCached = enabled;
      this.speedloader.setEnabled(enabled);
    }
  }

  /** Blends a hand from its rest grip towards a weapon-space target; `weight` 0 leaves it at rest. */
  private poseHand(
    hand: AnimatedSubPart | null,
    rest: { readonly x: number; readonly y: number; readonly z: number },
    target: RigPoseOffset,
    weight: number,
  ): void {
    applySubPartOffset(
      hand,
      (target.posX - rest.x) * weight,
      (target.posY - rest.y) * weight,
      (target.posZ - rest.z) * weight,
      target.rotX * weight,
      -target.rotY * weight,
      -target.rotZ * weight,
    );
  }

  /**
   * Box-magazine reload, timed to the `mag-out`, `mag-in` and `bolt-rack` cues. The left hand strips
   * the old magazine, which then falls as a real object, fetches a fresh one from below the frame
   * and seats it, then works the action.
   */
  private animateMagazineReload(
    weapon: "assault-rifle" | "keris-smg" | "mk110-sniper",
    p: number,
    rig: RigPoseOffset,
  ): void {
    const spec = MAGAZINE_RELOADS[weapon];
    const magazine =
      weapon === "assault-rifle"
        ? this.arMagazine
        : weapon === "keris-smg"
          ? this.smgMagazine
          : this.sniperMagazine;

    const cantIn = p < 0.12 ? overshootEase(p / 0.12, 0.85) : 1;
    const cantOut = p > 0.86 ? 1 - easeInOutCubic((p - 0.86) / 0.14) : 1;
    const cant = cantIn * cantOut;
    const tug = bellCurve(spec.releaseP - 0.16, spec.releaseP + 0.02, p);
    const seat = snapCurve(RELOAD_MAG_IN_P - 0.025, RELOAD_MAG_IN_P + 0.01, 0.68, p);
    const pull =
      p < RELOAD_ACTION_P
        ? easeInOutCubic(clamp01((p - 0.7) / (RELOAD_ACTION_P - 0.7)))
        : 1 - smoothstep(RELOAD_ACTION_P, 0.835, p);
    const slam = snapCurve(0.815, 0.84, 0.93, p);

    // Lift the receiver above the weapon panel and roll it so the magazine well faces the player
    rig.posX = -0.115 * cant;
    rig.posY = 0.152 * cant + 0.022 * seat - 0.008 * tug;
    rig.posZ = 0.055 * cant - 0.016 * pull + 0.014 * slam;
    rig.rotX = -0.15 * cant - 0.06 * seat + 0.05 * slam + 0.03 * tug;
    rig.rotY = -0.2 * cant + 0.02 * slam;
    rig.rotZ = -0.36 * cant - 0.04 * seat + 0.04 * slam;

    const mag = this.partPoseScratch;
    samplePoseTrack(spec.magTrack, p, mag);
    setSubPartEnabled(magazine, p <= spec.releaseP || p >= spec.freshP);
    applySubPartOffset(magazine, mag.posX, mag.posY, mag.posZ, mag.rotX, -mag.rotY, -mag.rotZ);

    const hand = this.handPoseScratch;
    const onMag = trapezoid(0.02, spec.releaseP - 0.12, 0.6, 0.69, p);
    const onHandle = trapezoid(0.61, 0.7, 0.84, 0.95, p);
    const travel = (weapon === "mk110-sniper" ? SNIPER_BOLT_TRAVEL : 0.065) * pull;
    const total = onMag + onHandle;
    if (total > 1e-4) {
      const toHandle = onHandle / total;
      const grip = spec.grip;
      const charge =
        weapon === "keris-smg"
          ? CHARGE_HAND_SMG
          : weapon === "mk110-sniper"
            ? CHARGE_HAND_SNIPER
            : CHARGE_HAND_AR;
      hand.posX = lerp(grip[1] + mag.posX, charge[1], toHandle);
      hand.posY = lerp(grip[2] + mag.posY, charge[2], toHandle);
      hand.posZ = lerp(grip[3] + mag.posZ, charge[3] - travel, toHandle);
      hand.rotX = lerp(grip[4] + mag.rotX, charge[4], toHandle);
      hand.rotY = lerp(grip[5] + mag.rotY, charge[5], toHandle);
      hand.rotZ = lerp(grip[6] + mag.rotZ, charge[6], toHandle);
    }
    this.poseHand(this.handLeft, HAND_LEFT_REST, hand, Math.min(1, total));

    if (weapon === "assault-rifle") {
      applySubPartOffset(this.arChargingHandle, 0, 0, -travel);
      applySubPartOffset(this.arBoltCarrier, 0, 0, -travel);
    } else if (weapon === "mk110-sniper") {
      applySubPartOffset(this.sniperBolt, 0, 0, -travel);
      if (p >= RELOAD_ACTION_P) {
        this.flushPendingCasing();
      }
    }
  }

  /**
   * Turns a hand about its grip so the forearm points at the shoulder. A raised weapon would
   * otherwise carry the whole sleeve across the middle of the screen.
   */
  private aimForearm(
    hand: AnimatedSubPart | null,
    restDir: Vector3,
    shoulderCam: Vector3,
    weight: number,
  ): void {
    if (!hand || weight <= 1e-3) {
      return;
    }
    const pivot = this.gunRigPivot;
    const scratch = this.forearmScratch;
    Quaternion.RotationYawPitchRollToRef(
      pivot.rotation.y,
      pivot.rotation.x,
      pivot.rotation.z,
      scratch.pivotQuat,
    );
    scratch.pivotQuat.conjugateInPlace();
    shoulderCam.subtractToRef(pivot.position, scratch.target);
    scratch.target.applyRotationQuaternionInPlace(scratch.pivotQuat);
    if (hand.invertX) {
      scratch.target.x = -scratch.target.x;
    }
    scratch.target.subtractInPlace(hand.node.position).normalize();
    const rot = hand.node.rotation;
    Quaternion.RotationYawPitchRollToRef(rot.y, rot.x, rot.z, scratch.handQuat);
    restDir.applyRotationQuaternionToRef(scratch.handQuat, scratch.current);
    Quaternion.FromUnitVectorsToRef(scratch.current, scratch.target, scratch.arc);
    Quaternion.SlerpToRef(IDENTITY_QUAT, scratch.arc, weight, scratch.arc);
    scratch.arc.multiplyToRef(scratch.handQuat, scratch.handQuat);
    scratch.handQuat.toEulerAnglesToRef(rot);
  }

  private animateRevolverReload(p: number, rig: RigPoseOffset): void {
    const cantIn = p < 0.16 ? overshootEase(p / 0.16, 0.75) : 1;
    const cantOut = p > 0.84 ? 1 - easeInOutCubic((p - 0.84) / 0.16) : 1;
    const cant = cantIn * cantOut;
    const open = trapezoid(0.08, 0.17, 0.68, RELOAD_ACTION_P, p);
    // Muzzle up while the cases fall, then level again for the speedloader
    const dump = trapezoid(0.12, 0.2, 0.3, 0.42, p);
    const seat = snapCurve(RELOAD_MAG_IN_P - 0.025, RELOAD_MAG_IN_P + 0.01, 0.68, p);
    const slam = snapCurve(RELOAD_ACTION_P - 0.02, RELOAD_ACTION_P + 0.02, 0.9, p);

    rig.posX = -0.11 * cant;
    rig.posY = 0.1 * cant - 0.012 * seat;
    rig.posZ = 0.05 * cant;
    rig.rotX = -0.2 * cant - 0.62 * dump + 0.05 * seat - 0.03 * slam;
    rig.rotY = 0.16 * cant;
    rig.rotZ = 0.12 * cant + 0.18 * slam;

    applySubPartOffset(this.revolverCylinder, 0, 0, 0, 0, 0, -REVOLVER_SWING_RAD * open);

    const loader = this.partPoseScratch;
    samplePoseTrack(SPEEDLOADER_TRACK, p, loader);
    const loaderVisible = p >= 0.34 && p < 0.66 && this.revolverCylinder !== null;
    this.setSpeedloaderEnabled(loaderVisible);
    const cylinder = this.revolverCylinder;
    const chamberX = cylinder ? REVOLVER_OPEN_CHAMBER.x : -0.05;
    const chamberY = cylinder ? REVOLVER_OPEN_CHAMBER.y : 0.03;
    const chamberZ = cylinder ? REVOLVER_OPEN_CHAMBER.z : 0;
    // Once the rounds are in, the empty loader is pulled away and dropped with the hand
    const away = smoothstep(0.6, 0.66, p);
    if (loaderVisible) {
      this.speedloader.position.set(
        chamberX + loader.posX - 0.03 * away,
        chamberY + loader.posY - 0.05 * away,
        chamberZ + loader.posZ - 0.05 * away,
      );
      this.speedloader.rotation.set(loader.rotX, loader.rotY, loader.rotZ);
    }

    const hand = this.handPoseScratch;
    // Hand opens the cylinder, fetches the loader, then rolls the cylinder shut with the palm
    const fetch = smoothstep(0.2, 0.34, p) * (1 - smoothstep(0.64, 0.7, p));
    hand.posX = lerp(chamberX - 0.035, chamberX + loader.posX - 0.012, fetch) - 0.03 * away * fetch;
    hand.posY = lerp(chamberY - 0.02, chamberY + loader.posY - 0.03, fetch) - 0.05 * away * fetch;
    hand.posZ = lerp(chamberZ + 0.01, chamberZ + loader.posZ - 0.05, fetch);
    hand.rotX = lerp(0, loader.rotX * 0.5, fetch);
    hand.rotY = lerp(0.55, 0.35, fetch);
    hand.rotZ = lerp(0.1, loader.rotZ * 0.5, fetch);
    this.poseHand(this.handLeft, HAND_LEFT_REST, hand, trapezoid(0.02, 0.12, 0.8, 0.94, p));
  }

  private animateThumperReload(p: number, rig: RigPoseOffset): void {
    const cantIn = p < 0.14 ? overshootEase(p / 0.14, 0.75) : 1;
    const cantOut = p > 0.84 ? 1 - easeInOutCubic((p - 0.84) / 0.16) : 1;
    const cant = cantIn * cantOut;
    const open = p < 0.4 ? overshootEase(clamp01((p - 0.1) / 0.11), 0.6) : 1 - closeEase(p);
    const angle = THUMPER_BREAK_RAD * open;
    const seat = snapCurve(RELOAD_MAG_IN_P - 0.025, RELOAD_MAG_IN_P + 0.01, 0.68, p);
    const slam = snapCurve(RELOAD_ACTION_P - 0.015, RELOAD_ACTION_P + 0.02, 0.92, p);

    // Receiver tipped up: the stock drops out of view and the opened breech faces the player
    rig.posX = -0.15 * cant;
    rig.posY = 0.06 * cant - 0.014 * seat + 0.016 * slam;
    rig.posZ = 0.08 * cant;
    rig.rotX = -0.62 * cant + 0.04 * seat - 0.06 * slam;
    rig.rotY = -0.2 * cant;
    rig.rotZ = -0.16 * cant + 0.05 * slam;

    applySubPartOffset(this.thumperBarrel, 0, 0, 0, angle, 0, 0);

    const round = this.partPoseScratch;
    samplePoseTrack(THUMPER_SHELL_TRACK, p, round);
    setSubPartEnabled(this.thumperShell, p <= 0.205 || p >= 0.34);
    if (p >= 0.34) {
      applySubPartOffset(
        this.thumperShell,
        round.posX,
        round.posY,
        round.posZ,
        round.rotX,
        -round.rotY,
        -round.rotZ,
      );
    } else {
      applySubPartOffset(this.thumperShell, 0, 0, -0.03 * smoothstep(0.17, 0.205, p));
    }

    // Barrel hinge and shell seat in weapon space, so the hand rides whichever part it holds
    const hingeY = this.thumperBarrel?.baseY ?? 0.04;
    const hingeZ = this.thumperBarrel?.baseZ ?? 0.1;
    const cosA = Math.cos(angle);
    const sinA = Math.sin(angle);
    const foreY = HAND_LEFT_REST.y - hingeY;
    const foreZ = HAND_LEFT_REST.z - hingeZ;
    const shellY = (this.thumperShell?.baseY ?? 0.03) + round.posY;
    const shellZ = (this.thumperShell?.baseZ ?? -0.04) + round.posZ;

    const hand = this.handPoseScratch;
    const fetch = smoothstep(0.2, 0.34, p) * (1 - smoothstep(0.6, 0.67, p));
    hand.posX = lerp(HAND_LEFT_REST.x, round.posX - 0.055, fetch);
    hand.posY =
      hingeY + lerp(foreY * cosA - foreZ * sinA, shellY * cosA - shellZ * sinA - 0.06, fetch);
    hand.posZ =
      hingeZ + lerp(foreY * sinA + foreZ * cosA, shellY * sinA + shellZ * cosA - 0.05, fetch);
    hand.rotX = lerp(angle, angle * 0.5 + round.rotX * 0.5, fetch);
    hand.rotY = 0.45 * fetch;
    hand.rotZ = round.rotZ * 0.5 * fetch;
    this.poseHand(this.handLeft, HAND_LEFT_REST, hand, 1);
  }

  private animateShotgunReload(
    player: PlayerSimState,
    fallbackProgress: number,
    rig: RigPoseOffset,
  ): void {
    // Phase-driven exact 1:1 shell-by-shell choreography: "enter" -> N × "shell" -> "pump"
    let phase = player.shotgunReloadPhase;
    let phaseT = clamp01(
      player.shotgunPhaseElapsedSec / Math.max(0.01, player.shotgunPhaseDurationSec),
    );

    // Fallback safety if a synthetic test fixture sets reloadingSec > 0 without shotgunReloadPhase
    if (phase === "none") {
      if (fallbackProgress < 0.18) {
        phase = "enter";
        phaseT = clamp01(fallbackProgress / 0.18);
      } else if (fallbackProgress < 0.72) {
        phase = "shell";
        phaseT = clamp01((fallbackProgress - 0.18) / 0.54);
      } else {
        phase = "pump";
        phaseT = clamp01((fallbackProgress - 0.72) / 0.28);
      }
    }

    let loadCant: number;
    let pumpPose = 0;
    let shellJolt = 0;
    let rackBack = 0;
    let pumpSlam = 0;
    let toBreech: number;
    let toPump = 0;
    let strokeT = 0;

    if (phase === "enter") {
      loadCant = overshootEase(phaseT, 0.72);
      toBreech = easeInOutCubic(clamp01((phaseT - 0.12) / 0.82));
      resetSubPart(this.shotgunReloadShell, false);
      resetSubPart(this.shotgunFallbackShell, false);
    } else if (phase === "shell") {
      loadCant = 1;
      toBreech = 1;
      const shellVisible = phaseT >= 0.05 && phaseT <= 0.88;
      const feedT = easeInOutCubic(clamp01((phaseT - 0.05) / 0.75));
      if (shellVisible) {
        const activeShell = this.getActiveShotgunReloadShell();
        const arcLift = Math.sin(feedT * Math.PI) * 0.015;
        const shellDx = lerp(-0.04, 0.0, feedT);
        const shellDy = lerp(-0.135, 0.004, feedT) + arcLift;
        const shellDz = lerp(-0.025, 0.048, feedT);
        setSubPartEnabled(activeShell, true);
        applySubPartOffset(
          activeShell,
          shellDx,
          shellDy,
          shellDz,
          lerp(-0.46, -0.04, feedT),
          lerp(-0.14, 0.0, feedT),
          0,
        );
        activeShell.node.scaling.set(
          activeShell.baseScaleX * 1.15,
          activeShell.baseScaleY * 1.15,
          activeShell.baseScaleZ * 1.15,
        );
      } else {
        resetSubPart(this.shotgunReloadShell, false);
        resetSubPart(this.shotgunFallbackShell, false);
      }
      shellJolt = snapCurve(0.64, 0.75, 0.96, phaseT);
      strokeT = phaseT < 0.8 ? feedT : 1 - easeInOutCubic((phaseT - 0.8) / 0.2);
    } else {
      // "pump": unwind cant, sweep HandLeft onto forend, snappy rack -0.095m + forward slam settle
      resetSubPart(this.shotgunReloadShell, false);
      resetSubPart(this.shotgunFallbackShell, false);
      loadCant = 1 - easeInOutCubic(clamp01(phaseT / 0.28));
      pumpPose = bellCurve(0.05, 0.95, phaseT);
      rackBack =
        phaseT < 0.5
          ? easeInOutCubic(clamp01((phaseT - 0.22) / 0.28))
          : 1 - smoothstep(0.5, 0.76, phaseT);
      if (phaseT > 0.46) {
        this.flushPendingCasing();
      }
      pumpSlam = snapCurve(0.54, 0.67, 0.94, phaseT);
      toBreech = 1 - easeInOutCubic(clamp01(phaseT / 0.24));
      toPump = trapezoid(0.14, 0.24, 0.76, 0.92, phaseT);
    }

    applySubPartOffset(this.shotgunPumpForend, 0, 0, -0.095 * rackBack);
    // When holo-shotgun is a single-mesh fallback (no separate forend sub-mesh), amplify whole-rig
    // pump-rack & shell-seat mechanical kick slightly so recoil/pump/reload choreography reads with tactile weight
    const singleMeshPumpBoost = this.shotgunPumpForend === null ? 1.38 : 1.0;

    // Lift into center-left open frame; clockwise roll (-Z) & left yaw (-Y) open the underside loading port toward camera
    rig.posX = -0.15 * loadCant - 0.09 * pumpPose;
    rig.posY =
      0.13 * loadCant +
      0.085 * pumpPose +
      0.024 * shellJolt * singleMeshPumpBoost -
      0.008 * pumpSlam * singleMeshPumpBoost;
    rig.posZ =
      0.06 * loadCant +
      0.03 * pumpPose -
      0.022 * rackBack * singleMeshPumpBoost +
      0.015 * pumpSlam * singleMeshPumpBoost;
    rig.rotX =
      -0.18 * loadCant -
      0.07 * pumpPose -
      0.068 * shellJolt * singleMeshPumpBoost +
      0.065 * rackBack * singleMeshPumpBoost +
      0.04 * pumpSlam * singleMeshPumpBoost;
    rig.rotY = -0.38 * loadCant - 0.1 * pumpPose;
    rig.rotZ =
      -0.95 * loadCant -
      0.14 * pumpPose -
      0.045 * shellJolt * singleMeshPumpBoost +
      0.05 * pumpSlam * singleMeshPumpBoost;

    const arcHandLift = Math.sin(strokeT * Math.PI) * 0.015;
    const pathDx = lerp(-0.04, 0.0, strokeT);
    const pathDy = lerp(-0.135, 0.004, strokeT) + arcHandLift;
    const pathDz = lerp(-0.025, 0.048, strokeT);

    // Keep HandLeft thumb/fingers aligned directly behind & beneath the 12ga shell as it feeds into the port
    const breechHandX = pathDx - 0.004;
    const breechHandY = pathDy - 0.064;
    const breechHandZ = pathDz - 0.195;

    // Seat HandRight firmly around holo-shotgun's rearward/higher pistol grip throughout "enter", "shell", and "pump"
    applySubPartOffset(
      this.handRight,
      SHOTGUN_HAND_RIGHT_OFFSET_X,
      SHOTGUN_HAND_RIGHT_OFFSET_Y,
      SHOTGUN_HAND_RIGHT_OFFSET_Z,
    );

    applySubPartOffset(
      this.handLeft,
      breechHandX * toBreech,
      breechHandY * toBreech - 0.01 * rackBack * toPump,
      breechHandZ * toBreech - 0.095 * rackBack * toPump,
      -0.22 * toBreech + (0.08 * rackBack + 0.04 * pumpSlam) * toPump,
      0,
      -0.18 * toBreech,
    );
  }

  private animateFlamethrowerReload(p: number, rig: RigPoseOffset): void {
    // 0.00-0.14 lift & cant, 0.14-0.22 unlatch: on the first hiss the empty tanks fall away.
    // 0.42-0.68 fresh pair comes up and locks on the second hiss, then recover.
    const cantIn = p < 0.14 ? overshootEase(p / 0.14, 0.78) : 1;
    const cantOut = p > 0.84 ? 1 - easeInOutCubic((p - 0.84) / 0.16) : 1;
    const cant = cantIn * cantOut;

    const unlatchTwist = snapCurve(0.12, 0.18, 0.28, p);
    const lockTwist = bellCurve(0.6, 0.76, p);
    const lockBump = snapCurve(0.655, 0.69, 0.82, p);

    const fresh = p >= 0.4;
    const dropAmount = fresh
      ? 1.7 * (1 - easeInOutCubic(clamp01((p - 0.4) / 0.26)))
      : 0.12 * smoothstep(0.15, 0.22, p) + 1.58 * easeInOutCubic(clamp01((p - 0.22) / 0.16));
    const twistHold = fresh
      ? 0.42 * (1 - easeInOutCubic(clamp01((p - 0.62) / 0.07)))
      : 0.42 * easeInOutCubic(clamp01((p - 0.14) / 0.08));
    const tanksVisible = p <= 0.225 || fresh;
    const outward = 0.055 * dropAmount;
    const tankTwist = twistHold + 0.18 * unlatchTwist;

    setSubPartEnabled(this.flamerTankL, tanksVisible);
    setSubPartEnabled(this.flamerTankR, tanksVisible);
    // FlamerFuelTankL sits on screen-RIGHT (+X) and FlamerFuelTankR on screen-LEFT (-X) after glTF X-reflection
    applySubPartOffset(
      this.flamerTankL,
      outward,
      -0.16 * dropAmount,
      -0.015 * dropAmount,
      0,
      0,
      -tankTwist,
    );
    applySubPartOffset(
      this.flamerTankR,
      -outward,
      -0.16 * dropAmount,
      -0.015 * dropAmount,
      0,
      0,
      tankTwist,
    );

    // Lift & pull inward above/left of Weapon HUD so both acid-green pressurized tanks showcase clearly
    rig.posX = -0.135 * cant;
    rig.posY = 0.115 * cant + 0.032 * lockBump + 0.01 * unlatchTwist;
    rig.posZ = 0.05 * cant + 0.012 * lockBump;
    rig.rotX = -0.14 * cant - 0.105 * lockBump + 0.035 * unlatchTwist;
    rig.rotY = -0.22 * cant;
    rig.rotZ = -0.26 * cant - 0.09 * lockBump + 0.055 * unlatchTwist;

    const toTanks = trapezoid(0.1, 0.18, 0.82, 0.94, p);
    applySubPartOffset(
      this.handLeft,
      (-0.045 - 0.045 * dropAmount) * toTanks,
      (-0.03 - 0.15 * dropAmount) * toTanks,
      (-0.11 - 0.015 * dropAmount) * toTanks,
      -0.14 * toTanks,
      0,
      (-0.24 - 0.35 * lockTwist + 0.25 * unlatchTwist) * toTanks,
    );
  }

  /** Pump stroke after a shot, driven by `weaponCycleRatio` so it moves with the rack sound. */
  private animateShotgunPump(cycle: number, rig: RigPoseOffset): void {
    // Ensure reload shell stays hidden & unscaled even when fire-interrupting straight into post-shot pump
    resetSubPart(this.shotgunReloadShell, false);
    resetSubPart(this.shotgunFallbackShell, false);
    const rack =
      cycle < 0.42
        ? easeInOutCubic(cycle / 0.42)
        : 1 - easeInOutCubic(clamp01((cycle - 0.48) / 0.36));
    const lockSnap = snapCurve(0.78, 0.86, 1, cycle);
    const adsDamp = 1 - this.smoothAds * 0.55;
    if (cycle > 0.4) {
      this.flushPendingCasing();
    }

    applySubPartOffset(this.shotgunPumpForend, 0, 0, -0.095 * rack);
    applySubPartOffset(
      this.handRight,
      SHOTGUN_HAND_RIGHT_OFFSET_X,
      SHOTGUN_HAND_RIGHT_OFFSET_Y,
      SHOTGUN_HAND_RIGHT_OFFSET_Z,
    );
    applySubPartOffset(this.handLeft, 0, -0.008 * rack, -0.095 * rack, 0.06 * rack, 0, 0);

    const singleMeshPumpBoost = this.shotgunPumpForend === null ? 1.38 : 1.0;
    rig.posX = -0.03 * rack * (1 - this.smoothAds);
    rig.posY = 0.03 * rack * (1 - this.smoothAds);
    rig.posZ = (-0.018 * rack + 0.014 * lockSnap) * adsDamp * singleMeshPumpBoost;
    rig.rotX = (0.058 * rack - 0.032 * lockSnap) * adsDamp * singleMeshPumpBoost;
    rig.rotZ = (0.085 * rack - 0.032 * lockSnap) * adsDamp * singleMeshPumpBoost;
  }

  /** Bolt stroke after a shot, driven by `weaponCycleRatio`. */
  private animateSniperCycle(cycle: number, rig: RigPoseOffset): void {
    const work = trapezoid(0, 0.2, 0.8, 1, cycle);
    const back = bellCurve(0.2, 0.85, cycle);
    if (cycle > 0.42) {
      this.flushPendingCasing();
    }
    const pull = cycle < 0.5 ? smoothstep(0.22, 0.46, cycle) : 1 - smoothstep(0.54, 0.76, cycle);
    const travel = SNIPER_BOLT_TRAVEL * pull;
    applySubPartOffset(this.sniperBolt, 0, 0, -travel);

    // Roll the rifle right so the knob on its left side faces the player
    rig.posX = -0.05 * work;
    rig.posY = 0.05 * work;
    rig.posZ = -0.016 * back;
    rig.rotX = -0.05 * work + 0.03 * back;
    rig.rotY = -0.1 * work;
    rig.rotZ = -0.2 * work;

    const hand = this.handPoseScratch;
    hand.posX = CHARGE_HAND_SNIPER[1];
    hand.posY = CHARGE_HAND_SNIPER[2];
    hand.posZ = CHARGE_HAND_SNIPER[3] - travel;
    hand.rotX = CHARGE_HAND_SNIPER[4];
    hand.rotY = CHARGE_HAND_SNIPER[5];
    hand.rotZ = CHARGE_HAND_SNIPER[6];
    this.poseHand(this.handLeft, HAND_LEFT_REST, hand, work);
    this.forearmLeftWeight = 0.85 * work;
  }

  private animateWeaponSwap(swapProgress: number, rig: RigPoseOffset): void {
    if (swapProgress < WEAPON_SWAP_CUTOVER) {
      // Phase 1 — Holster drop (t^2 accelerate-out cleanly below the bottom viewport edge)
      const u = clamp01(swapProgress / WEAPON_SWAP_CUTOVER);
      const ease = u * u;
      rig.posX += 0.08 * ease;
      rig.posY -= 0.36 * ease;
      rig.posZ -= 0.09 * ease;
      rig.rotX += 0.58 * ease;
      rig.rotY += 0.16 * ease;
      rig.rotZ -= 0.28 * ease;
      return;
    }

    // Phase 2 — Draw rise from below with crisp mechanical overshoot settle (+0.014 snap)
    const v = clamp01((swapProgress - WEAPON_SWAP_CUTOVER) / (1 - WEAPON_SWAP_CUTOVER));
    const rise = overshootEase(v, 1.05);
    const inv = 1 - rise;
    rig.posX += 0.08 * inv;
    rig.posY -= 0.36 * inv;
    rig.posZ -= 0.09 * inv;
    rig.rotX += 0.48 * inv;
    rig.rotY -= 0.22 * inv;
    rig.rotZ += 0.22 * inv;
  }

  private animateGrenadeThrow(
    throwT: number,
    throwable: ThrowableKind,
    visualTimeSec: number,
    rig: RigPoseOffset,
  ): void {
    // Dip right-hand firearm down-right while offhand tactical glove whips the frag/molotov/bait forward
    const dipIn = throwT < 0.24 ? easeInOutCubic(throwT / 0.24) : 1;
    const dipOut = throwT > 0.56 ? 1 - overshootEase((throwT - 0.56) / 0.44, 0.7) : 1;
    const dipArc = Math.max(0, dipIn * dipOut);

    rig.posX += 0.07 * dipArc;
    rig.posY -= 0.16 * dipArc;
    rig.posZ -= 0.03 * dipArc;
    rig.rotX += 0.22 * dipArc;
    rig.rotZ -= 0.25 * dipArc;

    // Hide the gun-attached left hand while the slim offhand throw rig follows through in lower-left
    setSubPartEnabled(this.handLeft, false);
    this.setOffhandThrowEnabled(true);
    // The held prop disappears on the frame the simulation spawns the live projectile
    const heldVisible = throwT < OFFHAND_GRENADE_RELEASE_T;
    this.setOffhandGrenadeEnabled(heldVisible, throwable);
    if (heldVisible && throwable === "molotov") {
      const flick = 0.85 + Math.sin(visualTimeSec * 42) * 0.22;
      this.offhandMolotovWick.scaling.set(flick, 1 + Math.cos(visualTimeSec * 36) * 0.25, flick);
    } else if (heldVisible && throwable === "bait-grenade") {
      const pulse = 0.9 + Math.sin(visualTimeSec * 28) * 0.18;
      this.offhandBaitBeacon.scaling.set(pulse, 1, pulse);
    }

    let ox: number;
    let oy: number;
    let oz: number;
    let orx: number;
    let ory: number;
    let orz: number;

    // Cocked and in view on the first frame, whipped forward to arm's length at the release
    if (throwT < OFFHAND_GRENADE_RELEASE_T) {
      const u = throwT / OFFHAND_GRENADE_RELEASE_T;
      const whip = u * u;
      ox = lerp(-0.265, -0.215, whip);
      oy = lerp(-0.165, -0.145, u);
      oz = lerp(0.4, 0.56, whip);
      orx = lerp(-0.62, -0.12, whip);
      ory = lerp(0.24, 0.06, u);
      orz = lerp(-0.16, 0.04, u);
    } else if (throwT < 0.56) {
      // Open-hand follow-through: the wrist folds down and the arm drifts left
      const u = easeInOutCubic(
        (throwT - OFFHAND_GRENADE_RELEASE_T) / (0.56 - OFFHAND_GRENADE_RELEASE_T),
      );
      ox = lerp(-0.215, -0.24, u);
      oy = lerp(-0.145, -0.2, u);
      oz = lerp(0.56, 0.52, u);
      orx = lerp(-0.12, 0.3, u);
      ory = lerp(0.06, -0.08, u);
      orz = lerp(0.04, 0.14, u);
    } else {
      // Clean retract back down-left below viewport
      const u = easeInOutCubic((throwT - 0.56) / 0.44);
      ox = lerp(-0.24, -0.42, u);
      oy = lerp(-0.2, -0.46, u);
      oz = lerp(0.52, 0.28, u);
      orx = lerp(0.3, 0.45, u);
      ory = lerp(-0.08, 0.3, u);
      orz = lerp(0.14, -0.24, u);
    }

    this.offhandThrowRoot.position.set(ox, oy, oz);
    this.offhandThrowRoot.rotation.set(orx, ory, orz);
  }

  private animateSkillCast(
    classId: CommandoClassId,
    castT: number,
    visualTimeSec: number,
    rig: RigPoseOffset,
  ): void {
    // Tactile right-hand weapon dip during offhand skill cast (never obstructs center crosshair)
    const dipIn = castT < 0.2 ? easeInOutCubic(castT / 0.2) : 1;
    const dipOut = castT > 0.68 ? 1 - easeInOutCubic((castT - 0.68) / 0.32) : 1;
    const dipArc = Math.max(0, dipIn * dipOut);

    rig.posX += 0.055 * dipArc;
    rig.posY -= 0.115 * dipArc;
    rig.posZ -= 0.025 * dipArc;
    rig.rotX += 0.15 * dipArc;
    rig.rotZ -= 0.16 * dipArc;

    // Hide gun-mounted HandLeft and show real tactical-hands HandLeft on offhandThrowRoot with class palm flare
    setSubPartEnabled(this.handLeft, false);
    this.setOffhandThrowEnabled(true);
    this.setOffhandGrenadeEnabled(false);

    if (this.skillFlareClassCached !== classId) {
      this.skillFlareClassCached = classId;
      const classMats = this.skillFlareMats[classId];
      this.skillCastFlareMesh.material = classMats.outer;
      this.skillCastCoreMesh.material = classMats.core;
    }

    let ox: number;
    let oy: number;
    let oz: number;
    let orx: number;
    let ory: number;
    let orz: number;
    let flarePulse: number;
    let flareScale: number;

    if (classId === "strike") {
      // Strike: open-palm cyber-gauntlet kinetic thrust forward with bright cyan-amber plasma flare
      if (castT < 0.26) {
        const u = easeInOutCubic(castT / 0.26);
        ox = lerp(-0.34, -0.18, u);
        oy = lerp(-0.3, -0.13, u);
        oz = lerp(0.3, 0.48, u);
        orx = lerp(0.28, -0.22, u);
        ory = lerp(0.26, 0.06, u);
        orz = lerp(-0.2, 0.12, u);
      } else if (castT < 0.62) {
        const u = easeInOutCubic((castT - 0.26) / 0.36);
        const kick = snapCurve(0.26, 0.36, 0.62, castT);
        ox = lerp(-0.18, -0.2, u);
        oy = lerp(-0.13, -0.15, u) + kick * 0.028;
        oz = lerp(0.48, 0.52, u) - kick * 0.04;
        orx = lerp(-0.22, -0.44, u) - kick * 0.14;
        ory = lerp(0.06, -0.06, u);
        orz = lerp(0.12, 0.2, u);
      } else {
        const u = easeInOutCubic((castT - 0.62) / 0.38);
        ox = lerp(-0.2, -0.38, u);
        oy = lerp(-0.15, -0.42, u);
        oz = lerp(0.52, 0.28, u);
        orx = lerp(-0.44, 0.3, u);
        ory = lerp(-0.06, 0.26, u);
        orz = lerp(0.2, -0.22, u);
      }
      flarePulse = trapezoid(0.08, 0.22, 0.52, 0.78, castT);
      flareScale = 1.05 + flarePulse * 0.45 + Math.sin(visualTimeSec * 46) * 0.08;
      this.skillCastFlareMesh.position.set(0.016, 0.024, 0.075);
      this.skillCastCoreMesh.position.set(0.016, 0.024, 0.08);
    } else if (classId === "medic") {
      // Medic: palm-up bio-emitter raise pulsing a warm golden-amber healing beacon
      if (castT < 0.3) {
        const u = easeInOutCubic(castT / 0.3);
        ox = lerp(-0.36, -0.17, u);
        oy = lerp(-0.32, -0.12, u);
        oz = lerp(0.3, 0.45, u);
        orx = lerp(0.24, -0.08, u);
        ory = lerp(0.22, -0.14, u);
        orz = lerp(-0.16, 0.44, u);
      } else if (castT < 0.68) {
        const u = easeInOutCubic((castT - 0.3) / 0.38);
        const swell = Math.sin(u * Math.PI);
        ox = lerp(-0.17, -0.19, u);
        oy = lerp(-0.12, -0.1, u) + swell * 0.025;
        oz = lerp(0.45, 0.47, u);
        orx = lerp(-0.08, -0.2, u);
        ory = lerp(-0.14, -0.2, u);
        orz = lerp(0.44, 0.52, u);
      } else {
        const u = easeInOutCubic((castT - 0.68) / 0.32);
        ox = lerp(-0.19, -0.38, u);
        oy = lerp(-0.1, -0.42, u);
        oz = lerp(0.47, 0.28, u);
        orx = lerp(-0.2, 0.28, u);
        ory = lerp(-0.2, 0.24, u);
        orz = lerp(0.52, -0.2, u);
      }
      flarePulse = trapezoid(0.1, 0.28, 0.6, 0.86, castT);
      flareScale = 0.95 + flarePulse * 0.5 + Math.sin(visualTimeSec * 28) * 0.07;
      this.skillCastFlareMesh.position.set(0.012, 0.042, 0.056);
      this.skillCastCoreMesh.position.set(0.012, 0.042, 0.06);
    } else if (classId === "defender") {
      // Defender: heavy forward-downward forearm sweep projecting a cyan-cobalt shield pulse
      if (castT < 0.24) {
        const u = easeInOutCubic(castT / 0.24);
        ox = lerp(-0.34, -0.22, u);
        oy = lerp(-0.26, -0.08, u);
        oz = lerp(0.3, 0.42, u);
        orx = lerp(0.22, -0.34, u);
        ory = lerp(0.24, -0.06, u);
        orz = lerp(-0.18, -0.32, u);
      } else if (castT < 0.6) {
        const u = easeInOutCubic((castT - 0.24) / 0.36);
        const slam = snapCurve(0.24, 0.38, 0.6, castT);
        ox = lerp(-0.22, -0.18, u);
        oy = lerp(-0.08, -0.22, u) - slam * 0.025;
        oz = lerp(0.42, 0.51, u) + slam * 0.02;
        orx = lerp(-0.34, 0.16, u) + slam * 0.12;
        ory = lerp(-0.06, -0.18, u);
        orz = lerp(-0.32, 0.08, u);
      } else {
        const u = easeInOutCubic((castT - 0.6) / 0.4);
        ox = lerp(-0.18, -0.38, u);
        oy = lerp(-0.22, -0.44, u);
        oz = lerp(0.51, 0.28, u);
        orx = lerp(0.16, 0.3, u);
        ory = lerp(-0.18, 0.26, u);
        orz = lerp(0.08, -0.22, u);
      }
      flarePulse = trapezoid(0.14, 0.3, 0.58, 0.84, castT);
      flareScale = 1.1 + flarePulse * 0.52 + Math.cos(visualTimeSec * 40) * 0.08;
      this.skillCastFlareMesh.position.set(0.018, 0.016, 0.078);
      this.skillCastCoreMesh.position.set(0.018, 0.016, 0.082);
    } else {
      // Operator: tactical wrist-comm raise & crisp trigger tap emitting a #32F5C8 drone launch pulse
      const tapFlick = snapCurve(0.32, 0.4, 0.56, castT);
      if (castT < 0.26) {
        const u = easeInOutCubic(castT / 0.26);
        ox = lerp(-0.35, -0.21, u);
        oy = lerp(-0.32, -0.14, u);
        oz = lerp(0.28, 0.4, u);
        orx = lerp(0.28, -0.16, u);
        ory = lerp(0.24, 0.34, u);
        orz = lerp(-0.18, 0.24, u);
      } else if (castT < 0.68) {
        const u = easeInOutCubic((castT - 0.26) / 0.42);
        ox = lerp(-0.21, -0.22, u);
        oy = lerp(-0.14, -0.15, u) - tapFlick * 0.018;
        oz = lerp(0.4, 0.42, u) + tapFlick * 0.014;
        orx = lerp(-0.16, -0.18, u) + tapFlick * 0.18;
        ory = lerp(0.34, 0.3, u);
        orz = lerp(0.24, 0.28, u) - tapFlick * 0.14;
      } else {
        const u = easeInOutCubic((castT - 0.68) / 0.32);
        ox = lerp(-0.22, -0.38, u);
        oy = lerp(-0.15, -0.42, u);
        oz = lerp(0.42, 0.28, u);
        orx = lerp(-0.18, 0.3, u);
        ory = lerp(0.3, 0.24, u);
        orz = lerp(0.28, -0.2, u);
      }
      flarePulse = trapezoid(0.18, 0.34, 0.6, 0.84, castT);
      flareScale = 0.88 + flarePulse * 0.42 + tapFlick * 0.24;
      this.skillCastFlareMesh.position.set(0.008, 0.028, 0.032);
      this.skillCastCoreMesh.position.set(0.008, 0.028, 0.036);
    }

    this.offhandThrowRoot.position.set(ox, oy, oz);
    this.offhandThrowRoot.rotation.set(orx, ory, orz);

    const showFlare = flarePulse > 0.01;
    this.setSkillFlareEnabled(showFlare);
    if (showFlare) {
      const spin = visualTimeSec * (classId === "strike" ? 9.5 : 5.5);
      this.skillCastFlareMesh.rotation.z = spin;
      this.skillCastCoreMesh.rotation.z = -spin * 1.3;
      this.skillCastFlareMesh.scaling.set(flareScale, flareScale, 1);
      const coreScale = flareScale * 0.72;
      this.skillCastCoreMesh.scaling.set(coreScale, coreScale, 1);
      this.skillCastFlareMesh.visibility = flarePulse * 0.95;
      this.skillCastCoreMesh.visibility = flarePulse;
    }
  }

  rebuildFromModels(): void {
    if (this.disposed) {
      return;
    }

    for (const id of GLB_VIEWMODEL_SLOT_IDS) {
      const slot = this.slots[id];
      if (slot.usingModel) {
        continue;
      }
      const modelId = VIEWMODEL_MODEL_IDS[id];
      if (!modelId || !this.catalog.isLoaded(modelId)) {
        continue;
      }
      const inst = this.catalog.instantiate(modelId, {
        namePrefix: `vm-${id}`,
        freezeWorldMatrix: false,
        doNotInstantiate: true,
      });
      if (!inst) {
        continue;
      }
      inst.root.parent = slot.root;
      inst.root.position.set(0, 0, 0);
      inst.root.rotation.set(0, 0, 0);
      assignViewmodelRenderingGroup(inst.root);
      this.captureWeaponSubParts(id, inst.root);
      const excludeSuffixes = id === "holo-shotgun" ? ["ShotgunReloadShell"] : undefined;
      slot.idleMergedGroup = buildIdleMergedGroup(inst.root, `vm-${id}-idle`, excludeSuffixes);
      setIdleMergedGroupActive(slot.idleMergedGroup, !this.shaderWarmupActive);
      slot.instance = inst;
      slot.usingModel = true;

      for (const fb of slot.fallbacks) {
        fb.dispose();
      }
      slot.fallbacks.length = 0;
    }

    if (
      this.fallbackMaterials.length > 0 &&
      GLB_VIEWMODEL_SLOT_IDS.every((id) => this.slots[id].usingModel)
    ) {
      for (const mat of this.fallbackMaterials) {
        mat.dispose();
      }
      this.fallbackMaterials.length = 0;
    }

    // Swap blocky fallback glove & forearm boxes for the sculpted tactical-hands .glb model
    if (!this.handsUsingModel && this.catalog.isLoaded("tactical-hands")) {
      const inst = this.catalog.instantiate("tactical-hands", {
        namePrefix: "vm-tactical-hands",
        freezeWorldMatrix: false,
        doNotInstantiate: true,
      });
      if (inst) {
        inst.root.parent = this.handsRoot;
        inst.root.position.set(0, 0, 0);
        inst.root.rotation.set(0, 0, 0);
        assignViewmodelRenderingGroup(inst.root);
        this.handRight = captureSubPart(inst.root, "HandRight");
        this.handLeft = captureSubPart(inst.root, "HandLeft");
        this.handsMergedGroup = buildIdleMergedGroup(inst.root, "vm-tactical-hands-idle");
        setIdleMergedGroupActive(this.handsMergedGroup, !this.shaderWarmupActive);
        this.handsInstance = inst;
        this.handsUsingModel = true;

        for (const fb of this.handsFallbacks) {
          fb.dispose();
        }
        this.handsFallbacks.length = 0;

        for (const mat of this.handsFallbackMaterials) {
          mat.dispose();
        }
        this.handsFallbackMaterials.length = 0;
      }
    }

    // Swap blocky fallback bat glove box for real tactical-hands.glb HandRight gripping the Wonderboy handle
    if (!this.batHandUsingModel && this.catalog.isLoaded("tactical-hands")) {
      const inst = this.catalog.instantiate("tactical-hands", {
        namePrefix: "vm-bat-hands",
        freezeWorldMatrix: false,
        doNotInstantiate: true,
      });
      if (inst) {
        inst.root.parent = this.batHandAnchor;
        inst.root.position.set(0, 0, 0);
        inst.root.rotation.set(0, 0, 0);
        assignViewmodelRenderingGroup(inst.root);

        // Permanently dispose HandLeft so ONLY the tattooed gloved HandRight grips the bat (even during shader warmup)
        const handL = findModelNode(inst.root, "HandLeft");
        if (handL) {
          const leftMeshes = handL.getChildMeshes(false);
          for (let i = 0; i < leftMeshes.length; i += 1) {
            leftMeshes[i]?.dispose(false, false);
          }
          if (handL instanceof AbstractMesh) {
            handL.dispose(false, false);
          } else {
            handL.setEnabled(false);
            handL.dispose();
          }
        }

        // Zero HandRight local pivot onto batHandAnchor and orient forearm cleanly toward player's lower-right shoulder
        const handR = findModelNode(inst.root, "HandRight");
        if (handR) {
          detachQuaternion(handR);
          handR.position.set(0, 0, 0);
        }
        this.batHandAnchor.scaling.setAll(BAT_HAND_SCALE);

        this.batHandInstance = inst;
        this.batHandUsingModel = true;
        this.updateBatHandPose(0.38, 0.1 + BAT_SWING_Y_OFFSET, 0.42, 0.18, -0.48, -0.42);

        for (const fb of this.batHandFallbacks) {
          fb.dispose();
        }
        this.batHandFallbacks.length = 0;
      }
    }

    if (
      this.sharedGloveFallbackMaterials.length > 0 &&
      this.handsUsingModel &&
      this.batHandUsingModel
    ) {
      for (const mat of this.sharedGloveFallbackMaterials) {
        mat.dispose();
      }
      this.sharedGloveFallbackMaterials.length = 0;
    }

    // Swap primitive offhand throw arm/glove boxes for real tactical-hands.glb HandLeft (matching gun hands 100%)
    if (!this.offhandHandUsingModel && this.catalog.isLoaded("tactical-hands")) {
      const inst = this.catalog.instantiate("tactical-hands", {
        namePrefix: "vm-offhand-hands",
        freezeWorldMatrix: false,
        doNotInstantiate: true,
      });
      if (inst) {
        inst.root.parent = this.offhandHandAnchor;
        inst.root.position.set(0, 0, 0);
        inst.root.rotation.set(0, 0, 0);
        assignViewmodelRenderingGroup(inst.root);

        // Permanently dispose HandRight so ONLY the tattooed gloved HandLeft renders (even during shader warmup)
        const handR = findModelNode(inst.root, "HandRight");
        if (handR) {
          const rightMeshes = handR.getChildMeshes(false);
          for (let i = 0; i < rightMeshes.length; i += 1) {
            rightMeshes[i]?.dispose(false, false);
          }
          if (handR instanceof AbstractMesh) {
            handR.dispose(false, false);
          } else {
            handR.setEnabled(false);
            handR.dispose();
          }
        }

        // Zero HandLeft local offset onto the offhandHandAnchor palm pivot
        const handL = findModelNode(inst.root, "HandLeft");
        if (handL) {
          detachQuaternion(handL);
          handL.position.set(0, 0, 0);
        }

        // Calibrate anchor so HandLeft fingers cradle offhandGrenadeRoot cleanly in lower-left periphery
        this.offhandHandAnchor.position.set(-0.012, -0.014, -0.008);
        this.offhandHandAnchor.rotation.set(-0.1, 0.14, 0.18);

        this.offhandHandInstance = inst;
        this.offhandHandUsingModel = true;

        for (const fb of this.offhandHandFallbacks) {
          fb.dispose();
        }
        this.offhandHandFallbacks.length = 0;

        for (const mat of this.offhandHandFallbackMaterials) {
          mat.dispose();
        }
        this.offhandHandFallbackMaterials.length = 0;
      }
    }

    this.mountOffhandThrowable("throwable-molotov", this.offhandMolotovRoot, 0.022);
    this.mountOffhandThrowable("throwable-bait", this.offhandBaitRoot, 0);

    // Swap procedural offhand grenade fallback for the real sculpted frag-grenade .glb when available
    if (!this.offhandGrenadeUsingModel && this.catalog.isLoaded("frag-grenade")) {
      const inst = this.catalog.instantiate("frag-grenade", {
        namePrefix: "vm-offhand-frag",
        freezeWorldMatrix: false,
        doNotInstantiate: true,
      });
      if (inst) {
        inst.root.parent = this.offhandGrenadeRoot;
        inst.root.position.set(0, 0, 0);
        inst.root.rotation.set(0, 0, 0);
        inst.root.scaling.setAll(0.32);
        assignViewmodelRenderingGroup(inst.root);
        this.offhandGrenadeInstance = inst;
        this.offhandGrenadeUsingModel = true;

        for (const fb of this.offhandGrenadeFallbacks) {
          fb.dispose();
        }
        this.offhandGrenadeFallbacks.length = 0;

        for (const mat of this.offhandGrenadeFallbackMaterials) {
          mat.dispose();
        }
        this.offhandGrenadeFallbackMaterials.length = 0;
      }
    }
  }

  /** Replaces a primitive bottle or canister with its real model; flame and beacon stay animated. */
  private mountOffhandThrowable(id: ToxicModelId, parent: TransformNode, offsetY: number): void {
    if (this.offhandThrowableInstances.has(id) || !this.catalog.isLoaded(id)) {
      return;
    }
    const inst = this.catalog.instantiate(id, {
      namePrefix: `vm-offhand-${id}`,
      freezeWorldMatrix: false,
      doNotInstantiate: true,
    });
    if (!inst) {
      return;
    }
    for (const primitive of parent.getChildMeshes(true)) {
      primitive.isVisible = primitive === this.offhandMolotovWick;
    }
    inst.root.parent = parent;
    inst.root.position.set(0, offsetY, 0);
    inst.root.rotation.set(0, 0, 0);
    inst.root.scaling.setAll(OFFHAND_THROWABLE_SCALE);
    assignViewmodelRenderingGroup(inst.root);
    this.offhandThrowableInstances.set(id, inst);
  }

  /** Rewrites the trail so its leading edge lies on the weapon and its tail where the weapon was. */
  private updateMeleeTrail(
    swing: readonly PoseKey[],
    progress: number,
    weapon: MeleeWeaponId,
    pose: RigPoseOffset,
  ): void {
    const edge = MELEE_EDGE[weapon];
    const out = this.meleeTrailPositions;
    for (let i = 0; i <= MELEE_TRAIL_SEGMENTS; i += 1) {
      const p = Math.max(0, progress - (i / MELEE_TRAIL_SEGMENTS) * MELEE_TRAIL_SPAN);
      samplePoseTrack(swing, p, pose);
      Quaternion.RotationYawPitchRollToRef(pose.rotY, pose.rotX, pose.rotZ, this.batQuatScratch);
      for (let end = 0; end < 2; end += 1) {
        const local = end === 0 ? edge[0] : edge[1];
        local.rotateByQuaternionToRef(this.batQuatScratch, this.batSideScratch);
        const o = (i * 2 + end) * 3;
        out[o] = this.batSideScratch.x + pose.posX;
        out[o + 1] = this.batSideScratch.y + pose.posY;
        out[o + 2] = this.batSideScratch.z + pose.posZ;
      }
    }
    this.batSlashArcMesh.updateVerticesData(VertexBuffer.PositionKind, out, false, false);
  }

  private updateBatHandPose(
    bx: number,
    by: number,
    bz: number,
    batRx: number,
    batRy: number,
    batRz: number,
  ): void {
    if (!this.batHandUsingModel) {
      return;
    }

    Quaternion.RotationYawPitchRollToRef(batRy, batRx, batRz, this.batQuatScratch);
    this.batQuatScratch.toRotationMatrix(this.batRotMatScratch);
    this.batRotMatScratch.transposeToRef(this.batInvRotMatScratch);

    // Camera-space position of the Wonderboy bat grip center
    Vector3.TransformNormalToRef(BAT_GRIP_LOCAL, this.batRotMatScratch, this.batPalmCamScratch);
    this.batPalmCamScratch.x += bx;
    this.batPalmCamScratch.y += by;
    this.batPalmCamScratch.z += bz;

    // Steer forearm from the gripped handle cleanly toward the player's lower-right shoulder so the sleeve cuff stays off-screen
    this.batForearmCamScratch.set(
      BAT_HAND_SHOULDER_CAM.x - this.batPalmCamScratch.x,
      BAT_HAND_SHOULDER_CAM.y - this.batPalmCamScratch.y,
      BAT_HAND_SHOULDER_CAM.z - this.batPalmCamScratch.z,
    );
    if (this.batForearmCamScratch.lengthSquared() < 1e-6) {
      this.batForearmCamScratch.set(0.5, -0.8, -0.3);
    }
    this.batForearmCamScratch.normalize();

    Vector3.TransformNormalToRef(
      this.batForearmCamScratch,
      this.batInvRotMatScratch,
      this.batForearmLocalScratch,
    );
    this.batForearmLocalScratch.normalize();

    Vector3.CrossToRef(this.batForearmLocalScratch, BAT_SHAFT_DIR, this.batSideScratch);
    if (this.batSideScratch.lengthSquared() < 1e-4) {
      Vector3.CrossToRef(this.batForearmLocalScratch, LOCAL_RIGHT, this.batSideScratch);
    }
    this.batSideScratch.normalize();
    Vector3.CrossToRef(this.batSideScratch, this.batForearmLocalScratch, this.batUpScratch);
    this.batUpScratch.normalize();

    Matrix.FromValuesToRef(
      this.batForearmLocalScratch.x,
      this.batForearmLocalScratch.y,
      this.batForearmLocalScratch.z,
      0,
      this.batSideScratch.x,
      this.batSideScratch.y,
      this.batSideScratch.z,
      0,
      this.batUpScratch.x,
      this.batUpScratch.y,
      this.batUpScratch.z,
      0,
      0,
      0,
      0,
      1,
      this.batHandTargetMatScratch,
    );

    BAT_HAND_BASIS_HT.multiplyToRef(this.batHandTargetMatScratch, this.batHandRotMatScratch);
    Quaternion.FromRotationMatrixToRef(this.batHandRotMatScratch, this.batHandQuatScratch);
    this.batHandAnchor.rotationQuaternion = this.batHandQuatScratch;

    // Lock HandRight's curled finger/thumb grip cavity dead-center onto BAT_GRIP_LOCAL
    Vector3.TransformNormalToRef(
      BAT_HAND_GRIP_CAVITY,
      this.batHandRotMatScratch,
      this.batCavityScratch,
    );
    this.batHandAnchor.position.set(
      BAT_GRIP_LOCAL.x - this.batCavityScratch.x * BAT_HAND_SCALE,
      BAT_GRIP_LOCAL.y - this.batCavityScratch.y * BAT_HAND_SCALE,
      BAT_GRIP_LOCAL.z - this.batCavityScratch.z * BAT_HAND_SCALE,
    );
  }

  /**
   * Temporarily enables all weapon viewmodels, muzzle flash planes, offhand throw rig, world-space
   * billowing fire stream materials, and 1 slot of each ballistic pool behind the loading overlay so
   * WebGL compiles their shaders during Stage 5.
   */
  public setShaderWarmupActive(active: boolean): void {
    if (this.disposed) {
      return;
    }
    this.shaderWarmupActive = active;
    if (active) {
      setIdleMergedGroupActive(this.handsMergedGroup, false);
      for (const slotId of GLB_VIEWMODEL_SLOT_IDS) {
        setIdleMergedGroupActive(this.slots[slotId].idleMergedGroup, false);
      }
      this.viewmodelRoot.setEnabled(true);
      this.gunRigPivot.setEnabled(true);
      this.batRigPivot.setEnabled(true);
      this.batHandAnchor.setEnabled(true);
      this.batSlashArcMesh.setEnabled(true);
      this.offhandThrowRoot.setEnabled(true);
      this.offhandGrenadeRoot.setEnabled(true);
      this.offhandMolotovRoot.setEnabled(true);
      this.offhandBaitRoot.setEnabled(true);
      this.skillCastFlareMesh.setEnabled(true);
      this.skillCastCoreMesh.setEnabled(true);
      for (const gunId of FIREARM_SLOT_IDS) {
        this.slots[gunId].root.setEnabled(true);
      }
      for (const meleeId of MELEE_SLOT_IDS) {
        this.slots[meleeId].root.setEnabled(true);
      }
      this.muzzleFlashRig.setEnabled(true);
      for (const m of this.flameNozzleMeshes) {
        m.setEnabled(true);
      }
      for (const m of this.gunFlashMeshes) {
        m.setEnabled(true);
      }
      const tier0 = FLAME_PUFF_TIERS[0];
      if (tier0) {
        this.flamePuffColors[0] = tier0[0];
        this.flamePuffColors[1] = tier0[1];
        this.flamePuffColors[2] = tier0[2];
        this.flamePuffColors[3] = tier0[3];
      }
      this.writeFlameThinMatrix(this.flamePuffMatrices, 0, 1, 1, 1, IDENTITY_QUAT, 0, 0, 0);
      this.flamePuffBatchMesh.thinInstanceCount = 1;
      this.flamePuffBatchMesh.alwaysSelectAsActiveMesh = true;
      this.flamePuffBatchMesh.setEnabled(true);
      this.flamePuffBatchMesh.thinInstanceBufferUpdated("matrix");
      this.flamePuffBatchMesh.thinInstanceBufferUpdated("color");
      this.flamePuffActiveCount = 1;

      this.flameSparkColors[0] = FLAME_SPARK_RGB[0];
      this.flameSparkColors[1] = FLAME_SPARK_RGB[1];
      this.flameSparkColors[2] = FLAME_SPARK_RGB[2];
      this.flameSparkColors[3] = 1;
      this.writeFlameThinMatrix(this.flameSparkMatrices, 0, 1, 1, 1, IDENTITY_QUAT, 0, 0, 0);
      this.flameSparkBatchMesh.thinInstanceCount = 1;
      this.flameSparkBatchMesh.alwaysSelectAsActiveMesh = true;
      this.flameSparkBatchMesh.setEnabled(true);
      this.flameSparkBatchMesh.thinInstanceBufferUpdated("matrix");
      this.flameSparkBatchMesh.thinInstanceBufferUpdated("color");
      this.flameSparkActiveCount = 1;

      this.flameSmokeColors[0] = FLAME_SMOKE_RGB[0];
      this.flameSmokeColors[1] = FLAME_SMOKE_RGB[1];
      this.flameSmokeColors[2] = FLAME_SMOKE_RGB[2];
      this.flameSmokeColors[3] = 0.5;
      this.writeFlameThinMatrix(this.flameSmokeMatrices, 0, 1, 1, 1, IDENTITY_QUAT, 0, 0, 0);
      this.flameSmokeBatchMesh.thinInstanceCount = 1;
      this.flameSmokeBatchMesh.alwaysSelectAsActiveMesh = true;
      this.flameSmokeBatchMesh.setEnabled(true);
      this.flameSmokeBatchMesh.thinInstanceBufferUpdated("matrix");
      this.flameSmokeBatchMesh.thinInstanceBufferUpdated("color");
      this.flameSmokeActiveCount = 1;

      this.setPoolWarmup(true);
      this.speedloader.setEnabled(true);
      this.sniperAdsScopeRoot.position.set(0, 0, 0.42);
      this.sniperAdsScopeRoot.scaling.setAll(0.1);
      this.sniperAdsScopeRoot.setEnabled(true);
      // Hidden sub-parts and faded reticles would otherwise skip compilation
      this.shotgunReloadShell?.node.setEnabled(true);
      for (const sight of this.holoSights.values()) {
        sight.reticle.visibility = 1;
      }
      return;
    }

    this.muzzleFlashEnabledCached = false;
    this.flameModeCached = false;
    this.offhandThrowEnabledCached = false;
    this.offhandGrenadeEnabledCached = false;
    this.offhandThrowableCached = "frag";
    this.skillFlareEnabledCached = false;
    this.skillFlareClassCached = null;
    this.batSlashEnabledCached = false;
    this.visibleCached = null;
    this.activeGunCached = null;
    this.activeMeleeCached = null;
    this.meleeActiveCached = null;
    this.sniperScopeHiddenCached = false;
    this.muzzleFlashRig.setEnabled(false);
    this.offhandThrowRoot.setEnabled(false);
    this.offhandGrenadeRoot.setEnabled(false);
    this.offhandMolotovRoot.setEnabled(false);
    this.offhandBaitRoot.setEnabled(false);
    this.skillCastFlareMesh.setEnabled(false);
    this.skillCastCoreMesh.setEnabled(false);
    this.batSlashArcMesh.setEnabled(false);
    for (const m of this.flameNozzleMeshes) {
      m.setEnabled(false);
    }
    for (const m of this.gunFlashMeshes) {
      m.setEnabled(true);
    }
    this.batRigPivot.setEnabled(false);
    setIdleMergedGroupActive(this.handsMergedGroup, true);
    for (const slotId of GLB_VIEWMODEL_SLOT_IDS) {
      setIdleMergedGroupActive(this.slots[slotId].idleMergedGroup, true);
    }
    this.clearFlameStream();
    this.clearAllBallistics();
    this.setPoolWarmup(false);
    this.speedloader.setEnabled(false);
    this.speedloaderEnabledCached = false;
    this.sniperAdsScopeRoot.setEnabled(false);
    this.shotgunReloadShell?.node.setEnabled(false);
    for (const sight of this.holoSights.values()) {
      sight.reticle.visibility = 0;
    }
  }

  sync(sim: ViewmodelSimState, dtSec: number, motion?: ViewmodelMotionInput): void {
    if (this.disposed || this.shaderWarmupActive) {
      return;
    }

    const dt = Number.isFinite(dtSec) ? Math.min(Math.max(0, dtSec), 0.05) : 0;

    if (sim.worldRevision !== this.lastWorldRevision) {
      this.lastWorldRevision = sim.worldRevision;
      this.smoothAds = sim.player.adsBlend;
      this.prevRecoilKick = 0;
      this.shotFlashSeed = 0;
      this.currentFlashRoll = 0;
      this.meleeFrozenProgress = null;
      this.barrelHeat = 0;
      this.shotFlashHoldSec = 0;
      this.resetAllSubParts();
      this.resetAllSprings();
      this.clearAllBallistics();
      this.clearFlameStream();
      this.setOffhandThrowEnabled(false);
      this.setSkillFlareEnabled(false);
      this.setBatSlashEnabled(false);
    }

    // Always advance active world-space ejected shells, dropped magazines, and billowing fire clouds
    this.stepBallistics(dt);
    this.stepFlameStream(dt);
    if (dt > 0 && this.barrelHeat > 0) {
      this.barrelHeat = Math.max(0, this.barrelHeat - dt * 0.65);
    }

    const hubModal = sim.hubModal ?? "none";
    const shouldShow =
      (sim.mode === "playing" || (sim.mode === "hub" && hubModal === "none")) &&
      !sim.player.inVehicle;
    if (this.visibleCached !== shouldShow) {
      this.visibleCached = shouldShow;
      this.viewmodelRoot.setEnabled(shouldShow);
    }
    if (!shouldShow) {
      this.wasFlamingThisStream = false;
      this.meleeFrozenProgress = null;
      this.setOffhandThrowEnabled(false);
      this.setSkillFlareEnabled(false);
      this.setBatSlashEnabled(false);
      this.updateFlameStream();
      return;
    }

    const player = sim.player;
    const meleeActive = player.meleeSwingSec > 0;
    if (this.meleeActiveCached !== meleeActive) {
      this.meleeActiveCached = meleeActive;
      this.batRigPivot.setEnabled(meleeActive);
      this.gunRigPivot.setEnabled(!meleeActive && !this.sniperScopeHiddenCached);
      if (meleeActive && this.subPartsDirty) {
        this.resetAllSubParts();
      }
      if (!meleeActive) {
        this.meleeFrozenProgress = null;
        this.setBatSlashEnabled(false);
      }
    }

    if (meleeActive) {
      const equippedMelee: MeleeWeaponId = player.equippedMelee;
      if (this.activeMeleeCached !== equippedMelee) {
        this.activeMeleeCached = equippedMelee;
        for (const meleeId of MELEE_SLOT_IDS) {
          this.slots[meleeId].root.setEnabled(meleeId === equippedMelee);
        }
      }

      this.wasFlamingThisStream = false;
      this.setMuzzleFlashEnabled(false);
      this.setOffhandThrowEnabled(false);
      this.setSkillFlareEnabled(false);

      // Alternating 2-angle melee cleave (0: high-right->low-left power cleave, 1: low-left->high-right backhand slash)
      // Honor meleeHitstopSec with a crisp ~35ms impact freeze & impact shudder on solid hits
      const rawProgress = clamp01(1 - player.meleeSwingSec / MELEE_TOTAL_DURATION_SEC);
      const hitstopActive = (player.meleeHitstopSec ?? 0) > 0;
      let progress: number;
      if (hitstopActive) {
        if (this.meleeFrozenProgress === null) {
          this.meleeFrozenProgress = clamp(rawProgress, 0.24, 0.64);
        }
        progress = this.meleeFrozenProgress;
      } else {
        this.meleeFrozenProgress = null;
        progress = rawProgress;
      }

      const shudder = hitstopActive ? Math.sin(sim.visualTimeSec * 240) * 0.012 : 0;
      const isBackhand = ((player.meleeSwingIndex ?? 0) & 1) === 1;
      const swing = isBackhand ? MELEE_BACKHAND : MELEE_FOREHAND;
      const pose = this.partPoseScratch;
      this.updateMeleeTrail(swing, progress, equippedMelee, pose);
      samplePoseTrack(swing, progress, pose);
      const bx = pose.posX + shudder;
      const by = pose.posY + shudder * 0.6;
      this.batRigPivot.position.set(bx, by, pose.posZ);
      this.batRigPivot.rotation.set(pose.rotX, pose.rotY, pose.rotZ);
      this.updateBatHandPose(bx, by, pose.posZ, pose.rotX, pose.rotY, pose.rotZ);

      const slashAlpha = trapezoid(0.16, 0.34, 0.6, 0.86, progress);
      const showSlash = slashAlpha > 0.02;
      this.setBatSlashEnabled(showSlash);
      if (showSlash) {
        this.batSlashArcMesh.visibility = slashAlpha;
      }
      this.updateFlameStream();
      return;
    }

    // Smooth 2-phase weapon swap: keep outgoing weapon visible during holster drop (< 0.44),
    // then switch displayed mesh slot cleanly at the off-screen nadir (>= 0.44)
    const swapActive = player.weaponSwapTimerSec > 0 && player.weaponSwapDurationSec > 0;
    const swapProgress = swapActive
      ? clamp01(1 - player.weaponSwapTimerSec / player.weaponSwapDurationSec)
      : 1;
    const displayWeapon: WeaponId =
      swapActive && swapProgress < WEAPON_SWAP_CUTOVER
        ? player.weaponSwapFrom
        : player.activeWeapon;

    // Active firearm slot visibility & static weapon pose scale
    const pose = WEAPON_POSE_CONFIGS[displayWeapon];
    if (this.activeGunCached !== displayWeapon) {
      if (this.activeGunCached !== null) {
        setIdleMergedGroupActive(this.slots[this.activeGunCached].idleMergedGroup, true);
      }
      this.activeGunCached = displayWeapon;
      for (const gunId of FIREARM_SLOT_IDS) {
        this.slots[gunId].root.setEnabled(gunId === displayWeapon);
      }
      this.gunRigPivot.scaling.set(pose.scale, pose.scale, pose.scale);
      this.resetAllSubParts();
      this.pendingCasing = null;
    }

    const grenadeActive = player.grenadeThrowTimerSec > 0;
    const skillCastActive = !grenadeActive && (player.skillCastTimerSec ?? 0) > 0;
    // Smooth ADS-to-reload/swap/grenade/skill-cast un-blend so transitions glide cleanly
    const adsTarget =
      player.reloadingSec > 0 || swapActive || grenadeActive || skillCastActive
        ? 0
        : player.adsBlend;
    const blendRate = Math.min(1, dt * 18);
    this.smoothAds = lerp(this.smoothAds, adsTarget, blendRate || 1);

    // Hide 1P MK110 Sniper mesh when zoomed into full circular glass scope overlay (adsBlend > 0.72)
    const sniperScopeActive =
      displayWeapon === "mk110-sniper" &&
      (player.adsBlend > 0.72 || this.smoothAds > 0.72) &&
      !swapActive &&
      player.reloadingSec <= 0 &&
      !grenadeActive &&
      !skillCastActive;
    if (this.sniperScopeHiddenCached !== sniperScopeActive) {
      this.sniperScopeHiddenCached = sniperScopeActive;
      this.gunRigPivot.setEnabled(!sniperScopeActive);
      this.sniperAdsScopeRoot.setEnabled(sniperScopeActive);
    }
    if (sniperScopeActive) {
      // Align 3D optical scope inner aperture (r=1.0 at zLocal=0) pixel-accurately with r=288/360=0.800 NDC
      const scopeDistZ = 0.42;
      const halfHeightAtZ = scopeDistZ * Math.tan(Math.max(0.18, this.camera.fov) * 0.5);
      const scopeScale = halfHeightAtZ * 0.8;
      // Subtle breathing + recoil kick so the physically lit 3D housing feels attached to the rifle
      const breathT = sim.visualTimeSec;
      const breathX = Math.cos(breathT * 1.45) * 0.0012 * halfHeightAtZ;
      const breathY = Math.sin(breathT * 2.15) * 0.0016 * halfHeightAtZ;
      const recoilZ = -player.recoilKick * 0.018;
      // Working the bolt shakes the housing slightly while the reticle stays on target
      const boltJolt = bellCurve(0.15, 0.9, player.weaponCycleRatio ?? 0) * halfHeightAtZ;
      this.sniperAdsScopeRoot.position.set(
        breathX - boltJolt * 0.022,
        breathY - boltJolt * 0.014,
        scopeDistZ + recoilZ,
      );
      this.sniperAdsScopeRoot.rotation.z = boltJolt * 0.12;
      if ((player.weaponCycleRatio ?? 0) > 0.42) {
        this.flushPendingCasing();
      }
      this.sniperAdsScopeRoot.scaling.set(scopeScale, scopeScale, scopeScale);
    }

    if (displayWeapon === "holo-shotgun" && !this.slots["holo-shotgun"].usingModel) {
      const tritiumVis = 0.45 + 0.55 * this.smoothAds;
      this.sgTritiumFrontMesh.visibility = tritiumVis;
      this.sgTritiumRearLMesh.visibility = tritiumVis;
      this.sgTritiumRearRMesh.visibility = tritiumVis;
    }

    // Multi-stage weapon reload, post-shot pump, 2-phase swap, offhand grenade throw & class skill cast choreography
    this.forearmLeftWeight = 0;
    const rig = this.rigOffsetScratch;
    rig.posX = 0;
    rig.posY = 0;
    rig.posZ = 0;
    rig.rotX = 0;
    rig.rotY = 0;
    rig.rotZ = 0;

    if (!grenadeActive && !skillCastActive) {
      this.setOffhandThrowEnabled(false);
      this.setOffhandGrenadeEnabled(false);
      this.setSkillFlareEnabled(false);
    }

    const reloadingWeapon = player.reloadingSec > 0 && !swapActive;
    if (!reloadingWeapon) {
      this.lastReloadProgress = 0;
    }
    const cycleRatio = player.weaponCycleRatio ?? 0;
    const actionCycling =
      !reloadingWeapon &&
      !swapActive &&
      cycleRatio > 0 &&
      cycleRatio < 1 &&
      (displayWeapon === "holo-shotgun" || displayWeapon === "mk110-sniper");
    const weaponNeedsSplit = reloadingWeapon || actionCycling;
    const handsNeedSplit = weaponNeedsSplit || grenadeActive || skillCastActive;
    setIdleMergedGroupActive(this.slots[displayWeapon].idleMergedGroup, !weaponNeedsSplit);
    setIdleMergedGroupActive(this.handsMergedGroup, !handsNeedSplit);

    if (reloadingWeapon) {
      const reloadProgress = clamp01(
        1 - player.reloadingSec / Math.max(0.01, player.reloadDurationSec),
      );
      this.lastReloadProgress = reloadProgress;
      this.subPartsDirty = true;
      this.forearmLeftWeight = 0.85 * trapezoid(0, 0.08, 0.88, 0.99, reloadProgress);
      if (
        displayWeapon === "assault-rifle" ||
        displayWeapon === "keris-smg" ||
        displayWeapon === "mk110-sniper"
      ) {
        this.animateMagazineReload(displayWeapon, reloadProgress, rig);
      } else if (displayWeapon === "holo-shotgun") {
        this.animateShotgunReload(player, reloadProgress, rig);
      } else if (displayWeapon === "casull-revolver") {
        this.animateRevolverReload(reloadProgress, rig);
      } else if (displayWeapon === "thumper-gl") {
        this.animateThumperReload(reloadProgress, rig);
      } else {
        this.animateFlamethrowerReload(reloadProgress, rig);
      }
    } else if (actionCycling) {
      this.subPartsDirty = true;
      if (displayWeapon === "mk110-sniper") {
        this.animateSniperCycle(cycleRatio, rig);
      } else {
        this.animateShotgunPump(cycleRatio, rig);
      }
    } else if (this.subPartsDirty) {
      if (!grenadeActive && !skillCastActive) {
        this.resetAllSubParts();
      } else {
        // Reload interrupted by a throw or skill cast: the weapon resets, the left hand stays with the offhand
        this.resetWeaponSubParts();
      }
    }

    if (swapActive) {
      this.animateWeaponSwap(swapProgress, rig);
    }

    if (grenadeActive) {
      this.subPartsDirty = true;
      this.setSkillFlareEnabled(false);
      const throwT = clamp01(1 - player.grenadeThrowTimerSec / GRENADE_THROW_ANIM_SEC);
      const throwable: ThrowableKind = player.equippedThrowable;
      this.animateGrenadeThrow(throwT, throwable, sim.visualTimeSec, rig);
    } else if (skillCastActive) {
      this.subPartsDirty = true;
      const castDuration = Math.max(0.05, player.skillCastDurationSec ?? SKILL_CAST_DURATION_SEC);
      const castT = clamp01(1 - (player.skillCastTimerSec ?? 0) / castDuration);
      this.animateSkillCast(sim.classId ?? "strike", castT, sim.visualTimeSec, rig);
    }

    // 2nd-order critically damped spring weapon feel (zero allocations)
    // Look inertia sway is dampened 90% during ADS so hollow EOTech optic aiming stays rock-solid
    const adsSwayDamp = 1 - this.smoothAds * 0.9;
    const adsWeightDamp = 1 - this.smoothAds * 0.8;
    const safeInvDt = dt > 1e-4 ? 1 / dt : 0;

    const yawRate = motion ? clamp(motion.lookDeltaYaw * safeInvDt, -5.0, 5.0) : 0;
    const pitchRate = motion ? clamp(motion.lookDeltaPitch * safeInvDt, -4.5, 4.5) : 0;
    const strafeNorm = motion ? clamp(motion.strafeVel / 8.0, -1.25, 1.25) : 0;
    const forwardVel = motion ? clamp(motion.forwardVel, -12, 14) : 0;
    const verticalVel = motion ? clamp(motion.verticalVel, -16, 12) : 0;
    const landedImpulse = motion ? clamp(motion.landedImpulse, 0, 2.0) : 0;

    this.carriedStrafeVel = motion ? clamp(motion.strafeVel, -12, 12) : 0;
    this.carriedForwardVel = forwardVel;

    if (landedImpulse > 0.01) {
      this.verticalSpring.velocity -= landedImpulse * 0.42 * adsWeightDamp;
    }

    const swayYawVal = stepSpring(
      this.swayYawSpring,
      clamp(-yawRate * 0.014, -0.048, 0.048) * adsSwayDamp,
      15.0,
      0.92,
      dt,
    );
    const swayPitchVal = stepSpring(
      this.swayPitchSpring,
      clamp(-pitchRate * 0.012, -0.04, 0.04) * adsSwayDamp,
      15.0,
      0.92,
      dt,
    );
    const strafeRollVal = stepSpring(
      this.strafeRollSpring,
      -strafeNorm * 0.056 * adsWeightDamp,
      12.0,
      0.95,
      dt,
    );

    const sprintAllow =
      player.sprinting &&
      player.adsBlend < 0.15 &&
      player.reloadingSec <= 0 &&
      !swapActive &&
      !grenadeActive &&
      !skillCastActive &&
      (!motion || forwardVel >= -0.5);
    const sprintCantVal = stepSpring(this.sprintCantSpring, sprintAllow ? 1 : 0, 10.5, 0.94, dt);

    const jumpTarget = clamp(verticalVel * 0.0038, -0.018, 0.028) * adsWeightDamp;
    const verticalVal = stepSpring(this.verticalSpring, jumpTarget, 13.0, 0.78, dt);

    const recoil = player.recoilKick;
    const isFlamer = displayWeapon === "flamethrower";
    const newShotSpike = recoil > this.prevRecoilKick + 0.05;
    if (newShotSpike) {
      const spikeDelta = Math.min(1.0, recoil - this.prevRecoilKick);
      const weaponKickMult =
        displayWeapon === "holo-shotgun" || displayWeapon === "thumper-gl"
          ? 1.5
          : displayWeapon === "mk110-sniper"
            ? 1.42
            : displayWeapon === "casull-revolver"
              ? 1.28
              : displayWeapon === "keris-smg"
                ? 0.68
                : displayWeapon === "flamethrower"
                  ? 0.32
                  : 0.95;
      const weaponClimbMult =
        displayWeapon === "holo-shotgun" || displayWeapon === "thumper-gl"
          ? 1.4
          : displayWeapon === "mk110-sniper"
            ? 1.35
            : displayWeapon === "casull-revolver"
              ? 1.22
              : displayWeapon === "keris-smg"
                ? 0.62
                : displayWeapon === "flamethrower"
                  ? 0.22
                  : 0.85;
      const rattleSign = this.nextBallisticSigned();
      this.recoilKickSpring.velocity += spikeDelta * 6.8 * weaponKickMult;
      this.recoilClimbSpring.velocity += spikeDelta * 6.0 * weaponClimbMult;
      this.recoilRattleSpring.velocity += rattleSign * spikeDelta * 4.4 * weaponKickMult;
      if (!isFlamer) {
        this.barrelHeat = Math.min(
          1.2,
          this.barrelHeat + (displayWeapon === "holo-shotgun" ? 0.55 : 0.25),
        );
      }
    }

    const recoilKickVal = stepSpring(this.recoilKickSpring, recoil * 0.35, 24.0, 0.78, dt);
    const recoilClimbVal = stepSpring(this.recoilClimbSpring, recoil * 0.3, 18.0, 0.84, dt);
    const recoilRattleVal = stepSpring(this.recoilRattleSpring, 0, 28.0, 0.72, dt);

    // Subtle idle breathing + sprint/walk bob dampened 90% while aiming down sights
    const bobScale = (1 - this.smoothAds * 0.9) * (player.sprinting ? 1.35 : 1);
    const walkSin = Math.sin(player.walkPhase);
    const walkCos = Math.cos(player.walkPhase * 2);
    const breathY = Math.sin(sim.visualTimeSec * 2.1) * 0.004 * (1 - this.smoothAds * 0.85);
    const bobX = walkSin * 0.012 * bobScale;
    const bobY = walkCos * 0.009 * bobScale + breathY;

    const kickZ = recoil * 0.048 + Math.max(0, recoilKickVal) * 0.042;
    const climbRotX =
      -(recoil * 0.115 + Math.max(0, recoilClimbVal) * 0.09) * (1 - this.smoothAds * 0.35);
    const rattleX = recoilRattleVal * 0.009 * (1 - this.smoothAds * 0.65);
    const rattleRotZ = recoilRattleVal * 0.048 * (1 - this.smoothAds * 0.58);

    const gx =
      lerp(pose.hipX, pose.adsX, this.smoothAds) +
      bobX +
      rig.posX +
      swayYawVal +
      strafeRollVal * 0.24 -
      sprintCantVal * 0.044 +
      rattleX;
    const gy =
      lerp(pose.hipY, pose.adsY, this.smoothAds) +
      bobY +
      rig.posY +
      recoil * 0.016 +
      swayPitchVal +
      verticalVal -
      sprintCantVal * 0.026;
    const gz =
      lerp(pose.hipZ, pose.adsZ, this.smoothAds) + rig.posZ - kickZ - sprintCantVal * 0.018;

    this.gunRigPivot.position.set(gx, gy, gz);
    this.gunRigPivot.rotation.set(
      climbRotX + rig.rotX + swayPitchVal * 1.45 - verticalVal * 1.35 + sprintCantVal * 0.11,
      lerp(-0.04, 0, this.smoothAds) -
        walkSin * 0.018 * bobScale +
        rig.rotY +
        swayYawVal * 1.6 -
        sprintCantVal * 0.22,
      lerp(0.02, 0, this.smoothAds) +
        rig.rotZ -
        swayYawVal * 0.95 +
        strafeRollVal +
        sprintCantVal * 0.25 +
        rattleRotZ,
    );

    this.aimForearm(this.handLeft, FOREARM_LEFT_DIR, SHOULDER_LEFT_CAM, this.forearmLeftWeight);

    this.updateHoloSight(displayWeapon, player);

    // Translucent additive muzzle flash (guns) / tight nozzle ignition + world-space billowing fire stream (flamethrower)
    const swapBlocksFire = swapActive && swapProgress < 0.82;
    if (newShotSpike) {
      this.shotFlashHoldSec = SHOT_FLASH_HOLD_SEC;
    }
    const flashHeld = this.shotFlashHoldSec > 0;
    this.shotFlashHoldSec = Math.max(0, this.shotFlashHoldSec - dt);
    const firingFlash =
      !sniperScopeActive &&
      !swapBlocksFire &&
      player.reloadingSec <= 0 &&
      (isFlamer
        ? player.fireCooldownSec > 0 || recoil > 0.04
        : flashHeld ||
          recoil > 0.42 ||
          (displayWeapon === "assault-rifle" && player.fireCooldownSec > 0.045 && recoil > 0.14) ||
          (displayWeapon === "keris-smg" && player.fireCooldownSec > 0.025 && recoil > 0.12) ||
          (displayWeapon === "holo-shotgun" && player.fireCooldownSec > 0.665 && recoil > 0.2) ||
          ((displayWeapon === "mk110-sniper" ||
            displayWeapon === "casull-revolver" ||
            displayWeapon === "thumper-gl") &&
            player.fireCooldownSec > 0.22 &&
            recoil > 0.2));

    if (firingFlash) {
      const wasOff = !this.muzzleFlashEnabledCached;
      if (!isFlamer && (wasOff || newShotSpike)) {
        this.shotFlashSeed = (this.shotFlashSeed + 1) | 0;
        this.currentFlashRoll = (this.shotFlashSeed * GOLDEN_ANGLE_RAD) % (Math.PI * 2);
      }

      this.setMuzzleFlashEnabled(true);
      this.muzzleFlashNode.position.set(pose.muzzleX, pose.muzzleY, pose.muzzleZ);
      this.setFlameMode(isFlamer);

      if (isFlamer) {
        // Compact glowing nozzle ignition pilot right at the tip + world-space billowing fire puffs/sparks/smoke
        const pulse = 0.88 + Math.sin(sim.visualTimeSec * 42) * 0.2;
        const jetPulse = 0.92 + Math.cos(sim.visualTimeSec * 53) * 0.22;
        this.muzzleFlashNode.rotation.z = sim.visualTimeSec * 11.5;
        this.flameNozzleFlare.scaling.set(pulse, pulse, 1);
        this.flameNozzleJet.scaling.set(jetPulse * (1 + recoil * 0.28), pulse, 1);

        this.emitFlameStream(dt, gx + pose.muzzleX, gy + pose.muzzleY, gz + pose.muzzleZ + 0.06);
      } else {
        this.wasFlamingThisStream = false;
        // Scale flash punchily while keeping optic sight picture legible during ADS
        const adsFlashScale = lerp(1.0, 0.52, this.smoothAds);
        const isHeavyBlast =
          displayWeapon === "holo-shotgun" ||
          displayWeapon === "mk110-sniper" ||
          displayWeapon === "thumper-gl";
        const weaponScale =
          displayWeapon === "holo-shotgun"
            ? 1.52
            : displayWeapon === "mk110-sniper"
              ? 1.46
              : displayWeapon === "thumper-gl"
                ? 1.44
                : displayWeapon === "casull-revolver"
                  ? 1.24
                  : displayWeapon === "keris-smg"
                    ? 0.92
                    : 1.12;
        const shotFlicker = 0.88 + ((this.shotFlashSeed * 37) % 10) * 0.044;
        const intensity = (0.82 + recoil * 0.34) * shotFlicker;
        const scale = weaponScale * adsFlashScale * intensity;
        const lengthScale =
          weaponScale *
          adsFlashScale *
          (isHeavyBlast ? 1.15 + recoil * 0.35 : 1.0 + recoil * 0.45) *
          (0.92 + ((this.shotFlashSeed * 19) % 7) * 0.03);
        const ventScale = isHeavyBlast ? 1.55 : 0.85;
        const sparkAlpha = isHeavyBlast ? 0.95 : 0.42;
        const roll = this.currentFlashRoll + Math.sin(sim.visualTimeSec * 58) * 0.08;

        this.muzzleFlashRig.updatePulse(scale, roll, lengthScale, ventScale, sparkAlpha);
        // Scale crossed vertical plume quad inside merged plumeH symmetrically with plumeWidthScale
        this.muzzleFlashRig.plumeH.scaling.z = this.muzzleFlashRig.plumeH.scaling.y;
        // Emit a subtle volumetric grey gun-smoke puff on every crisp shot (plus denser puffs when barrel is hot)
        if (wasOff || newShotSpike) {
          this.spawnBarrelSmokeWisp(
            gx + pose.muzzleX,
            gy + pose.muzzleY + 0.018,
            gz + pose.muzzleZ + 0.045,
          );
          if (this.barrelHeat >= 0.5) {
            this.spawnBarrelSmokeWisp(
              gx + pose.muzzleX + 0.012,
              gy + pose.muzzleY + 0.025,
              gz + pose.muzzleZ + 0.075,
            );
          }
        }
      }
    } else {
      this.wasFlamingThisStream = false;
      this.flamePuffEmitAccum = 0;
      this.flameSparkEmitAccum = 0;
      this.flameSmokeEmitAccum = 0;
      this.setMuzzleFlashEnabled(false);
    }

    this.updateFlameStream();
    this.prevRecoilKick = recoil;
  }

  dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;

    this.arMagazine = null;
    this.arChargingHandle = null;
    this.arBoltCarrier = null;
    this.smgMagazine = null;
    this.sniperMagazine = null;
    this.sniperBolt = null;
    this.revolverCylinder = null;
    this.thumperBarrel = null;
    this.thumperShell = null;
    this.shotgunPumpForend = null;
    this.shotgunReloadShell = null;
    this.disposeShotgunFallbackShell();
    this.flamerTankL = null;
    this.flamerTankR = null;
    this.handRight = null;
    this.handLeft = null;

    for (const mesh of this.ownedMeshes) {
      mesh.dispose();
    }
    this.ownedMeshes.length = 0;

    for (const slot of Object.values(this.slots)) {
      disposeIdleMergedGroup(slot.idleMergedGroup);
      slot.idleMergedGroup = null;
      slot.instance?.dispose();
      slot.instance = null;
      for (const fb of slot.fallbacks) {
        fb.dispose();
      }
      slot.fallbacks.length = 0;
      slot.root.dispose();
    }

    disposeIdleMergedGroup(this.handsMergedGroup);
    this.handsMergedGroup = null;
    this.handsInstance?.dispose();
    this.handsInstance = null;
    for (const fb of this.handsFallbacks) {
      fb.dispose();
    }
    this.handsFallbacks.length = 0;
    for (const mat of this.handsFallbackMaterials) {
      mat.dispose();
    }
    this.handsFallbackMaterials.length = 0;

    this.batHandInstance?.dispose();
    this.batHandInstance = null;
    for (const fb of this.batHandFallbacks) {
      fb.dispose();
    }
    this.batHandFallbacks.length = 0;
    for (const mat of this.sharedGloveFallbackMaterials) {
      mat.dispose();
    }
    this.sharedGloveFallbackMaterials.length = 0;

    this.offhandHandInstance?.dispose();
    this.offhandHandInstance = null;
    for (const fb of this.offhandHandFallbacks) {
      fb.dispose();
    }
    this.offhandHandFallbacks.length = 0;
    for (const mat of this.offhandHandFallbackMaterials) {
      mat.dispose();
    }
    this.offhandHandFallbackMaterials.length = 0;

    for (const inst of this.offhandThrowableInstances.values()) {
      inst.dispose();
    }
    this.offhandThrowableInstances.clear();
    this.offhandGrenadeInstance?.dispose();
    this.offhandGrenadeInstance = null;
    for (const fb of this.offhandGrenadeFallbacks) {
      fb.dispose();
    }
    this.offhandGrenadeFallbacks.length = 0;
    for (const mat of this.offhandGrenadeFallbackMaterials) {
      mat.dispose();
    }
    this.offhandGrenadeFallbackMaterials.length = 0;

    this.clearFlameThinBatch(this.flamePuffBatchMesh);
    this.clearFlameThinBatch(this.flameSparkBatchMesh);
    this.clearFlameThinBatch(this.flameSmokeBatchMesh);
    this.flamePuffBatchMesh.dispose();
    this.flameSparkBatchMesh.dispose();
    this.flameSmokeBatchMesh.dispose();
    this.flamePuffPool.length = 0;
    this.flameSparkPool.length = 0;
    this.flameSmokePool.length = 0;
    this.activeFlameParticleCount = 0;
    this.flamePuffActiveCount = 0;
    this.flameSparkActiveCount = 0;
    this.flameSmokeActiveCount = 0;
    this.flameStreamDirty = false;

    for (const pool of [this.arShellPool, this.sgShellPool]) {
      for (const slot of pool) {
        slot.node.dispose();
      }
      pool.length = 0;
    }
    for (const parts of this.droppables.values()) {
      for (const droppable of parts) {
        for (const slot of droppable.slots) {
          slot.node.dispose(false, false);
        }
      }
    }
    this.droppables.clear();
    for (const proto of this.ballisticPrototypes) {
      proto.dispose();
    }
    this.ballisticPrototypes.length = 0;

    this.muzzleFlashRig.dispose();

    for (const mat of this.fallbackMaterials) {
      mat.dispose();
    }
    this.fallbackMaterials.length = 0;

    for (const mat of this.ownedMaterials) {
      mat.dispose();
    }
    this.ownedMaterials.length = 0;

    for (const tex of this.ownedTextures) {
      tex.dispose();
    }
    this.ownedTextures.length = 0;

    this.flameStreamRoot.dispose();
    this.ballisticsRoot.dispose();
    this.handsRoot.dispose();
    this.offhandHandAnchor.dispose();
    this.offhandBaitRoot.dispose();
    this.offhandMolotovRoot.dispose();
    this.offhandGrenadeRoot.dispose();
    this.offhandThrowRoot.dispose();
    this.batHandAnchor.dispose();
    this.batRigPivot.dispose();
    this.sniperAdsScopeRoot.dispose();
    this.speedloader.dispose();
    this.gunRigPivot.dispose();
    this.viewmodelRoot.dispose();
  }

  /**
   * Physical PBRMaterial when scene IBL is active (live game), lit StandardMaterial in isolated
   * NullEngine unit tests so PBR doesn't lazily allocate an unowned environmentBRDFTexture.
   */
  private makePhysicalMat(
    matName: string,
    hex: string,
    metallic: number,
    roughness: number,
    envIntensity: number,
    backFaceCulling: boolean,
    alpha = 1,
  ): Material {
    if (this.scene.environmentTexture) {
      const pbr = new PBRMaterial(matName, this.scene);
      pbr.albedoColor = Color3.FromHexString(hex);
      pbr.metallic = metallic;
      pbr.roughness = roughness;
      pbr.environmentIntensity = envIntensity;
      pbr.backFaceCulling = backFaceCulling;
      pbr.maxSimultaneousLights = 4;
      pbr.alpha = alpha;
      pbr.freeze();
      this.ownedMaterials.push(pbr);
      return pbr;
    }
    const std = new StandardMaterial(matName, this.scene);
    std.diffuseColor = Color3.FromHexString(hex);
    const spec = Math.max(0.08, 1 - roughness) * (0.4 + metallic * 0.6);
    std.specularColor = new Color3(spec, spec, spec);
    std.specularPower = 18 + (1 - roughness) * 48;
    std.backFaceCulling = backFaceCulling;
    std.maxSimultaneousLights = 4;
    std.alpha = alpha;
    std.freeze();
    this.ownedMaterials.push(std);
    return std;
  }

  private applyScopeLensMaterial(root: TransformNode): void {
    const lens = findModelNode(root, "Mk110ScopeGlassMesh");
    if (lens instanceof AbstractMesh) {
      lens.material = this.scopeLensMat;
    }
  }

  /**
   * Builds a physically lit 3D PBR MK110 Sniper optical ocular housing mounted directly in front
   * of the ADS camera: stepped baffled gunmetal barrel, chamfered bevel rim, machined windage &
   * elevation turrets, upper-right cantilever strut, and lower-left crimson receiver lug.
   */
  private buildSniperAdsScopeHousing(scene: Scene): TransformNode {
    const root = new TransformNode("vm-sniper-ads-scope-root", scene);

    const barrelMat = this.makePhysicalMat(
      "vm-sniper-ads-barrel-pbr",
      "#242A34",
      0.8,
      0.28,
      1.0,
      false,
    );
    const rubberMat = this.makePhysicalMat(
      "vm-sniper-ads-rubber-pbr",
      "#101318",
      0.08,
      0.78,
      0.65,
      false,
    );
    const crimsonLugMat = this.makePhysicalMat(
      "vm-sniper-ads-crimson-pbr",
      "#6C181C",
      0.62,
      0.42,
      0.85,
      true,
    );

    // Helper: builds a 48-segment revolved hollow cylindrical tube section around Z axis
    // Profile points are [radius, z] ordered from inner aperture -> front rim -> outer casing -> rear rim -> inner aperture
    const buildRevolvedRing = (
      name: string,
      profile: readonly (readonly [number, number])[],
      segments: number,
    ): Mesh => {
      const positions: number[] = [];
      const normals: number[] = [];
      const uvs: number[] = [];
      const indices: number[] = [];
      const profLen = profile.length;
      for (let s = 0; s <= segments; s += 1) {
        const u = s / segments;
        const ang = u * Math.PI * 2;
        const ca = Math.cos(ang);
        const sa = Math.sin(ang);
        for (let p = 0; p < profLen; p += 1) {
          const cur = profile[p];
          if (!cur) continue;
          const prev = profile[(p - 1 + profLen) % profLen] ?? cur;
          const next = profile[(p + 1) % profLen] ?? cur;
          const [rad, z] = cur;
          positions.push(ca * rad, sa * rad, z);
          // Outward profile normal: points -Z on camera-facing rear bevel, -R on inner lens tunnel, +R on outer casing
          const dr = next[0] - prev[0];
          const dz = next[1] - prev[1];
          const len = Math.hypot(dr, dz) || 1;
          const nr = -dz / len;
          const nz = dr / len;
          normals.push(ca * nr, sa * nr, nz);
          uvs.push(u, p / Math.max(1, profLen - 1));
        }
      }
      for (let s = 0; s < segments; s += 1) {
        const ringA = s * profLen;
        const ringB = (s + 1) * profLen;
        for (let p = 0; p < profLen; p += 1) {
          const pNext = (p + 1) % profLen;
          const a0 = ringA + p;
          const a1 = ringA + pNext;
          const b0 = ringB + p;
          const b1 = ringB + pNext;
          indices.push(a0, a1, b0, a1, b1, b0);
        }
      }
      const mesh = new Mesh(name, scene);
      const vd = new VertexData();
      vd.positions = positions;
      vd.normals = normals;
      vd.uvs = uvs;
      vd.indices = indices;
      vd.applyToMesh(mesh, false);
      return mesh;
    };

    // 1. Main anodized gunmetal ocular housing & recessed stepped inner baffle barrel
    const barrelProfile: readonly (readonly [number, number])[] = [
      [1.0, 0.0],
      [1.01, 0.04],
      [1.03, 0.045],
      [1.03, 0.09],
      [1.05, 0.095],
      [1.05, 0.14],
      [1.09, 0.16],
      [1.19, 0.15],
      [1.21, 0.08],
      [1.21, -0.05],
      [1.17, -0.08],
      [1.08, -0.08],
      [1.03, -0.04],
    ];
    const barrelParts: Mesh[] = [buildRevolvedRing("vm-sniper-ads-barrel-ring", barrelProfile, 48)];

    // Machined 3 o'clock windage turret drum + collar
    const windCollar = CreateCylinder(
      "vm-sniper-ads-wind-collar",
      { height: 0.16, diameterTop: 0.3, diameterBottom: 0.34, tessellation: 14 },
      scene,
    );
    windCollar.rotation.z = Math.PI * 0.5;
    windCollar.position.set(1.24, 0, 0.03);
    windCollar.computeWorldMatrix(true);
    barrelParts.push(windCollar);

    const windDrum = CreateCylinder(
      "vm-sniper-ads-wind-drum",
      { height: 0.14, diameterTop: 0.25, diameterBottom: 0.27, tessellation: 16 },
      scene,
    );
    windDrum.rotation.z = Math.PI * 0.5;
    windDrum.position.set(1.36, 0, 0.03);
    windDrum.computeWorldMatrix(true);
    barrelParts.push(windDrum);

    // Top-left 11 o'clock elevation turret cap
    const elevTurret = CreateCylinder(
      "vm-sniper-ads-elev-turret",
      { height: 0.18, diameterTop: 0.24, diameterBottom: 0.28, tessellation: 14 },
      scene,
    );
    elevTurret.rotation.z = 0.48;
    elevTurret.position.set(-0.58, 1.14, 0.04);
    elevTurret.computeWorldMatrix(true);
    barrelParts.push(elevTurret);

    // Upper-right 1:30 angled cantilever scope-mount strut (matches reference 1:30 silhouette)
    const upperStrut = CreateBox(
      "vm-sniper-ads-upper-strut",
      { width: 0.28, height: 0.64, depth: 0.16 },
      scene,
    );
    upperStrut.position.set(0.96, 1.02, 0.02);
    upperStrut.rotation.z = -0.68;
    upperStrut.computeWorldMatrix(true);
    barrelParts.push(upperStrut);

    const mergedBarrel =
      Mesh.MergeMeshes(barrelParts, true, true, undefined, false, false) ?? barrelParts[0];
    if (mergedBarrel) {
      mergedBarrel.name = "vm-sniper-ads-housing-metal";
      mergedBarrel.parent = root;
      mergedBarrel.material = barrelMat;
      mergedBarrel.isPickable = false;
      mergedBarrel.renderingGroupId = VIEWMODEL_RENDERING_GROUP;
      this.ownedMeshes.push(mergedBarrel);
    }

    // 2. Matte rubberized outer diopter grip collar
    const rubberProfile: readonly (readonly [number, number])[] = [
      [1.205, 0.06],
      [1.235, 0.055],
      [1.235, -0.045],
      [1.205, -0.05],
    ];
    const rubberRing = buildRevolvedRing("vm-sniper-ads-rubber-collar", rubberProfile, 48);
    rubberRing.parent = root;
    rubberRing.material = rubberMat;
    rubberRing.isPickable = false;
    rubberRing.renderingGroupId = VIEWMODEL_RENDERING_GROUP;
    this.ownedMeshes.push(rubberRing);

    // 3. Lower-left 7:30 weathered crimson-anodized receiver lug (matches MK110 reference!)
    const lugParts: Mesh[] = [];
    const lugPlate = CreateBox(
      "vm-sniper-ads-crimson-lug",
      { width: 0.34, height: 0.62, depth: 0.18 },
      scene,
    );
    lugPlate.position.set(-0.92, -0.98, 0.02);
    lugPlate.rotation.z = -0.74;
    lugPlate.computeWorldMatrix(true);
    lugParts.push(lugPlate);

    const mergedLug =
      Mesh.MergeMeshes(lugParts, true, true, undefined, false, false) ?? lugParts[0];
    if (mergedLug) {
      mergedLug.name = "vm-sniper-ads-crimson-mount";
      mergedLug.parent = root;
      mergedLug.material = crimsonLugMat;
      mergedLug.isPickable = false;
      mergedLug.renderingGroupId = VIEWMODEL_RENDERING_GROUP;
      this.ownedMeshes.push(mergedLug);
    }

    return root;
  }
}
