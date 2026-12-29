import { VertexBuffer } from "@babylonjs/core/Buffers/buffer";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { DynamicTexture } from "@babylonjs/core/Materials/Textures/dynamicTexture";
import { Texture } from "@babylonjs/core/Materials/Textures/texture";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { CreateBox } from "@babylonjs/core/Meshes/Builders/boxBuilder";
import { CreatePlane } from "@babylonjs/core/Meshes/Builders/planeBuilder";
import type { AbstractMesh } from "@babylonjs/core/Meshes/abstractMesh";
import type { InstancedMesh } from "@babylonjs/core/Meshes/instancedMesh";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import type { Scene } from "@babylonjs/core/scene";
import type { ModelInstance } from "../../shared/modelAssets.ts";
import { BAR_PALETTE, type PickupWeaponId, type WeaponId } from "./config.ts";
import type { BarModelCatalog } from "./modelCatalog.ts";
import type { FaceExpression, PatronEntity } from "./simulation.ts";

const BLOOD_TINT_TARGET = new Color3(0.86, 0.22, 0.2);
const BLOOD_BRIGHT_COLOR = Color3.FromHexString(BAR_PALETTE.bloodBright);
const HIT_FLASH_EMISSIVE = new Color3(0.26, 0.04, 0.03);
const WINDUP_EMISSIVE = new Color3(0.34, 0.15, 0.03);
const BOSS_PHASE2_EMISSIVE = new Color3(0.16, 0.03, 0.02);
const WHITE_COLOR = new Color3(1, 1, 1);
const BLACK_COLOR = new Color3(0, 0, 0);
const VOXEL_SPECULAR = new Color3(0.1, 0.1, 0.1);
const WET_BLOOD_SPECULAR = new Color3(0.42, 0.3, 0.3);
const FLESH_SPECULAR = new Color3(0.24, 0.18, 0.18);
const BONE_SPECULAR = new Color3(0.07, 0.07, 0.065);

const FIGHTER_MAX_LIGHTS = 6;

const GORE_FLESH_HEX = "#F07882";
const GORE_FLESH_MID_HEX = "#D85A64";
const GORE_CRIMSON_DEPTH_HEX = "#8A0D12";
const GORE_CRIMSON_RIM_HEX = "#63080D";
const GORE_CAVITY_HEX = "#260104";
const GORE_BONE_HEX = "#ADA493";
const GORE_BONE_SHADED_HEX = "#887F70";
const GORE_WET_BLOOD_HEX = "#B81218";

const FACE_INK_PRIMARY = "#3D251C";
const FACE_INK_SECONDARY = "#4A3026";

const HEAD_W = 0.44;
const HEAD_H = 0.44;
const HEAD_D = 0.42;
const FACE_SPLIT_V = 0.41;
const JAW_STUB_W = HEAD_W * 0.3;
const JAW_CARVE_W = HEAD_W - JAW_STUB_W;
const DISTANT_WINCE_CULL_DIST_SQ = 64.0;

export interface FaceRepaintBudget {
  remaining: number;
}

export type FaceRepaintDecision = "paint" | "defer" | "skip";

/**
 * Decides whether a fighter's dynamic face texture should repaint this frame,
 * bounding peak combat multi-hit Canvas2D uploads while ensuring initial spawns
 * always paint immediately and distant transient `wince` blinks never thrash.
 */
export function evaluateFighterFaceRepaint(
  lastFace: FaceExpression | null,
  lastHeadBloodStage: number,
  nextFace: FaceExpression,
  nextHeadBloodStage: number,
  distSqToCamera: number,
  budget?: FaceRepaintBudget,
): FaceRepaintDecision {
  if (lastFace === nextFace && lastHeadBloodStage === nextHeadBloodStage) {
    return "skip";
  }
  if (lastFace === null) {
    return "paint";
  }
  if (
    nextFace === "wince" &&
    lastFace === "angry" &&
    nextHeadBloodStage === lastHeadBloodStage &&
    distSqToCamera > DISTANT_WINCE_CULL_DIST_SQ
  ) {
    return "skip";
  }
  if (budget) {
    if (budget.remaining <= 0) {
      return "defer";
    }
    budget.remaining -= 1;
  }
  return "paint";
}

interface WoundVoxelSlot {
  readonly mesh: InstancedMesh;
  readonly zone: "head" | "torso" | "leftArm" | "rightArm";
  readonly threshold: number;
}

/**
 * Structural view over `PatronEntity` covering Wave 1 combat-carving & posture fields
 * cleanly across parallel shards without type casts or `any`.
 */
interface FighterDamageContract {
  readonly jawCarved?: boolean;
  readonly torsoCarved?: boolean;
  readonly severedHead?: boolean;
  readonly severedLeftArm?: boolean;
  readonly severedRightArm?: boolean;
  readonly knockdownTimer?: number;
  readonly bossPhase?: 1 | 2;
  readonly knockoutFallStyle?: 0 | 1 | 2;
  readonly state: string;
  readonly zoneHits: Readonly<
    Partial<Record<"head" | "torso" | "leftArm" | "rightArm" | "legs", number>>
  >;
}

interface WeaponGripTransform {
  readonly posX: number;
  readonly posY: number;
  readonly posZ: number;
  readonly rotX: number;
  readonly rotY: number;
  readonly rotZ: number;
  readonly scale: number;
}

const ENEMY_WEAPON_GRIPS: Readonly<Record<PickupWeaponId, WeaponGripTransform>> = {
  "beer-bottle": { posX: 0, posY: -0.02, posZ: 0.06, rotX: 1.45, rotY: 0, rotZ: 0, scale: 1.0 },
  "broken-bottle": { posX: 0, posY: -0.02, posZ: 0.06, rotX: 1.45, rotY: 0, rotZ: 0, scale: 1.05 },
  "pool-cue": { posX: 0, posY: -0.2, posZ: 0.1, rotX: 1.25, rotY: 0, rotZ: 0, scale: 0.92 },
  "broken-cue": { posX: 0, posY: -0.1, posZ: 0.09, rotX: 1.32, rotY: 0, rotZ: 0, scale: 0.96 },
  "baseball-bat": { posX: 0, posY: -0.06, posZ: 0.08, rotX: 1.32, rotY: 0, rotZ: 0, scale: 0.96 },
  "wood-leg": { posX: 0, posY: -0.05, posZ: 0.08, rotX: 1.34, rotY: 0, rotZ: 0, scale: 0.96 },
  "kitchen-cleaver": { posX: 0, posY: -0.02, posZ: 0.1, rotX: 1.42, rotY: 0, rotZ: 0, scale: 1.05 },
  machete: { posX: 0, posY: -0.02, posZ: 0.1, rotX: 1.42, rotY: 0, rotZ: 0, scale: 1.0 },
  katana: { posX: 0, posY: -0.04, posZ: 0.12, rotX: 1.36, rotY: 0, rotZ: 0, scale: 1.05 },
  "bar-stool": { posX: 0.04, posY: -0.1, posZ: 0.24, rotX: 1.15, rotY: 0, rotZ: 0.2, scale: 0.84 },
  "wooden-chair": {
    posX: 0.04,
    posY: -0.12,
    posZ: 0.28,
    rotX: 1.1,
    rotY: 0,
    rotZ: 0.15,
    scale: 0.78,
  },
  "pimp-cane": { posX: 0, posY: -0.32, posZ: 0.08, rotX: 1.32, rotY: 0, rotZ: 0, scale: 0.96 },
  nunchucks: { posX: 0, posY: -0.02, posZ: 0.08, rotX: 1.35, rotY: 0.2, rotZ: 0.12, scale: 1.0 },
  "police-baton": { posX: 0, posY: -0.04, posZ: 0.08, rotX: 1.38, rotY: 0, rotZ: 0, scale: 1.0 },
  "cafeteria-tray": { posX: 0, posY: 0.02, posZ: 0.16, rotX: 1.48, rotY: 0, rotZ: 0, scale: 0.95 },
  dumbbell: {
    posX: 0,
    posY: -0.02,
    posZ: 0.08,
    rotX: 0.25,
    rotY: Math.PI * 0.5,
    rotZ: 0,
    scale: 1.0,
  },
  shotgun: { posX: -0.02, posY: -0.02, posZ: 0.16, rotX: 1.48, rotY: 0, rotZ: 0, scale: 0.98 },
  pistol: { posX: 0, posY: -0.01, posZ: 0.12, rotX: 1.52, rotY: 0, rotZ: 0, scale: 1.0 },
};

function canPaintCanvas2d(): boolean {
  if (typeof document === "undefined") {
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

let cachedCanvas2dSupport: boolean | null = null;
function supportsDynamicFaceTexture(scene: Scene): boolean {
  // Headless NullEngine has no rendering canvas
  if (!scene.getEngine().getRenderingCanvas()) {
    return false;
  }
  if (cachedCanvas2dSupport === null) {
    cachedCanvas2dSupport = canPaintCanvas2d();
  }
  return cachedCanvas2dSupport;
}

function createVoxelMaterial(
  scene: Scene,
  name: string,
  hex: string,
  bucket: StandardMaterial[],
  maxLights = FIGHTER_MAX_LIGHTS,
): StandardMaterial {
  const mat = new StandardMaterial(name, scene);
  mat.diffuseColor = Color3.FromHexString(hex);
  mat.specularColor = VOXEL_SPECULAR.clone();
  mat.emissiveColor = BLACK_COLOR.clone();
  mat.maxSimultaneousLights = maxLights;
  bucket.push(mat);
  return mat;
}

function applyVertexColorHex(mesh: Mesh, hex: string): void {
  const c = Color3.FromHexString(hex);
  const vertCount = mesh.getTotalVertices();
  const colors = new Float32Array(vertCount * 4);
  for (let i = 0; i < vertCount; i += 1) {
    const base = i * 4;
    colors[base] = c.r;
    colors[base + 1] = c.g;
    colors[base + 2] = c.b;
    colors[base + 3] = 1;
  }
  mesh.setVerticesData(VertexBuffer.ColorKind, colors, false);
  mesh.hasVertexAlpha = false;
}

function remapPlaneUV(plane: Mesh, uMin: number, uMax: number, vMin: number, vMax: number): void {
  const raw = plane.getVerticesData(VertexBuffer.UVKind);
  if (!raw) {
    return;
  }
  const uvs = new Float32Array(raw.length);
  const uSpan = uMax - uMin;
  const vSpan = vMax - vMin;
  for (let i = 0; i < raw.length; i += 2) {
    const u = raw[i] ?? 0;
    const v = raw[i + 1] ?? 0;
    uvs[i] = uMin + u * uSpan;
    uvs[i + 1] = vMin + v * vSpan;
  }
  plane.setVerticesData(VertexBuffer.UVKind, uvs, false);
}

function finalizeMergedGroup(
  name: string,
  boxes: Mesh[],
  mat: StandardMaterial,
  parent: TransformNode,
  outMeshes: AbstractMesh[],
  shadowBucket?: AbstractMesh[],
): AbstractMesh | null {
  if (boxes.length === 0) {
    return null;
  }
  if (boxes.length === 1) {
    const single = boxes[0];
    if (single) {
      single.name = name;
      single.parent = parent;
      single.material = mat;
      single.isPickable = false;
      outMeshes.push(single);
      shadowBucket?.push(single);
      return single;
    }
    return null;
  }
  for (const box of boxes) {
    box.computeWorldMatrix(true);
  }
  const merged = Mesh.MergeMeshes(boxes, true, true, undefined, false, false);
  if (merged) {
    merged.name = name;
    merged.parent = parent;
    merged.material = mat;
    merged.isPickable = false;
    outMeshes.push(merged);
    shadowBucket?.push(merged);
    return merged;
  }
  for (const box of boxes) {
    box.parent = parent;
    box.material = mat;
    box.isPickable = false;
    outMeshes.push(box);
    shadowBucket?.push(box);
  }
  return boxes[0] ?? null;
}

function createFallbackWeaponMesh(
  proto: Mesh,
  weaponId: PickupWeaponId,
  namePrefix: string,
): InstancedMesh {
  let width = 0.07;
  let height = 0.65;
  let depth = 0.07;
  if (weaponId === "beer-bottle" || weaponId === "broken-bottle") {
    width = 0.08;
    height = 0.28;
    depth = 0.08;
  } else if (weaponId === "pool-cue") {
    width = 0.045;
    height = 1.3;
    depth = 0.045;
  } else if (weaponId === "broken-cue") {
    width = 0.045;
    height = 0.78;
    depth = 0.045;
  } else if (weaponId === "wood-leg") {
    width = 0.065;
    height = 0.62;
    depth = 0.065;
  } else if (weaponId === "katana") {
    width = 0.05;
    height = 1.05;
    depth = 0.08;
  } else if (weaponId === "bar-stool" || weaponId === "wooden-chair") {
    width = 0.42;
    height = 0.72;
    depth = 0.42;
  } else if (weaponId === "kitchen-cleaver") {
    width = 0.04;
    height = 0.42;
    depth = 0.14;
  } else if (weaponId === "pimp-cane") {
    width = 0.06;
    height = 0.96;
    depth = 0.06;
  } else if (weaponId === "nunchucks") {
    width = 0.22;
    height = 0.44;
    depth = 0.05;
  } else if (weaponId === "police-baton") {
    width = 0.055;
    height = 0.62;
    depth = 0.16;
  } else if (weaponId === "cafeteria-tray") {
    width = 0.44;
    height = 0.04;
    depth = 0.32;
  } else if (weaponId === "dumbbell") {
    width = 0.38;
    height = 0.15;
    depth = 0.17;
  } else if (weaponId === "shotgun") {
    width = 0.08;
    height = 0.92;
    depth = 0.14;
  } else if (weaponId === "pistol") {
    width = 0.05;
    height = 0.24;
    depth = 0.18;
  }
  const inst = proto.createInstance(`${namePrefix}-fallback-${weaponId}`);
  inst.scaling.set(width, height, depth);
  inst.position.y = height * 0.4;
  inst.isPickable = false;
  return inst;
}

/**
 * Renderer-scoped cache of frozen immutable fighter materials and shared unit-box
 * wound/gore prototypes (dark crimson depth, wet crimson, mid/bright torn flesh,
 * deep cavity, bright/shaded ivory bone).
 * Shared across all 22–24 `VoxelFighterRig`s so hardware instancing batches all
 * carved gore sub-voxels across the entire arena into a handful of draw calls total.
 */
export class VoxelFighterSharedAssets {
  readonly vertexColorMat: StandardMaterial;
  readonly bloodWoundMat: StandardMaterial;
  readonly bloodWoundBrightMat: StandardMaterial;
  readonly crimsonRimMat: StandardMaterial;
  readonly fleshCoreMat: StandardMaterial;
  readonly fleshMidMat: StandardMaterial;
  readonly cavityCoreMat: StandardMaterial;
  readonly boneCoreMat: StandardMaterial;
  readonly boneShadedMat: StandardMaterial;
  readonly fallbackWeaponMat: StandardMaterial;
  readonly woundProtoDark: Mesh;
  readonly woundProtoBright: Mesh;
  readonly crimsonRimProto: Mesh;
  readonly fleshProto: Mesh;
  readonly fleshMidProto: Mesh;
  readonly cavityProto: Mesh;
  readonly boneProto: Mesh;
  readonly boneShadedProto: Mesh;
  readonly fallbackWeaponProto: Mesh;

  private readonly colorMatCache = new Map<string, StandardMaterial>();
  private disposed = false;

  constructor(private readonly scene: Scene) {
    this.vertexColorMat = new StandardMaterial("fighter-shared-vcol", scene);
    this.vertexColorMat.diffuseColor = Color3.White();
    this.vertexColorMat.specularColor = VOXEL_SPECULAR.clone();
    this.vertexColorMat.emissiveColor = BLACK_COLOR.clone();
    this.vertexColorMat.maxSimultaneousLights = FIGHTER_MAX_LIGHTS;
    this.vertexColorMat.freeze();

    this.bloodWoundMat = new StandardMaterial("fighter-shared-wound", scene);
    this.bloodWoundMat.diffuseColor = Color3.FromHexString(GORE_CRIMSON_DEPTH_HEX);
    this.bloodWoundMat.specularColor = WET_BLOOD_SPECULAR.clone();
    this.bloodWoundMat.specularPower = 48;
    this.bloodWoundMat.emissiveColor = new Color3(0.1, 0.008, 0.01);
    this.bloodWoundMat.maxSimultaneousLights = FIGHTER_MAX_LIGHTS;
    this.bloodWoundMat.freeze();

    this.bloodWoundBrightMat = new StandardMaterial("fighter-shared-wound-bright", scene);
    this.bloodWoundBrightMat.diffuseColor = Color3.FromHexString(GORE_WET_BLOOD_HEX);
    this.bloodWoundBrightMat.specularColor = WET_BLOOD_SPECULAR.clone();
    this.bloodWoundBrightMat.specularPower = 56;
    this.bloodWoundBrightMat.emissiveColor = BLOOD_BRIGHT_COLOR.scale(0.16);
    this.bloodWoundBrightMat.maxSimultaneousLights = FIGHTER_MAX_LIGHTS;
    this.bloodWoundBrightMat.freeze();

    this.crimsonRimMat = new StandardMaterial("fighter-shared-crimson-rim", scene);
    this.crimsonRimMat.diffuseColor = Color3.FromHexString(GORE_CRIMSON_RIM_HEX);
    this.crimsonRimMat.specularColor = new Color3(0.18, 0.08, 0.08);
    this.crimsonRimMat.specularPower = 36;
    this.crimsonRimMat.emissiveColor = new Color3(0.05, 0.004, 0.006);
    this.crimsonRimMat.maxSimultaneousLights = FIGHTER_MAX_LIGHTS;
    this.crimsonRimMat.freeze();

    this.fleshCoreMat = new StandardMaterial("fighter-shared-flesh", scene);
    this.fleshCoreMat.diffuseColor = Color3.FromHexString(GORE_FLESH_HEX);
    this.fleshCoreMat.specularColor = FLESH_SPECULAR.clone();
    this.fleshCoreMat.specularPower = 28;
    this.fleshCoreMat.emissiveColor = new Color3(0.11, 0.028, 0.032);
    this.fleshCoreMat.maxSimultaneousLights = FIGHTER_MAX_LIGHTS;
    this.fleshCoreMat.freeze();

    this.fleshMidMat = new StandardMaterial("fighter-shared-flesh-mid", scene);
    this.fleshMidMat.diffuseColor = Color3.FromHexString(GORE_FLESH_MID_HEX);
    this.fleshMidMat.specularColor = FLESH_SPECULAR.clone();
    this.fleshMidMat.specularPower = 32;
    this.fleshMidMat.emissiveColor = new Color3(0.095, 0.02, 0.024);
    this.fleshMidMat.maxSimultaneousLights = FIGHTER_MAX_LIGHTS;
    this.fleshMidMat.freeze();

    this.cavityCoreMat = new StandardMaterial("fighter-shared-cavity", scene);
    this.cavityCoreMat.diffuseColor = Color3.FromHexString(GORE_CAVITY_HEX);
    this.cavityCoreMat.specularColor = new Color3(0.02, 0.005, 0.005);
    this.cavityCoreMat.emissiveColor = BLACK_COLOR.clone();
    this.cavityCoreMat.maxSimultaneousLights = FIGHTER_MAX_LIGHTS;
    this.cavityCoreMat.freeze();

    this.boneCoreMat = new StandardMaterial("fighter-shared-bone", scene);
    this.boneCoreMat.diffuseColor = Color3.FromHexString(GORE_BONE_HEX);
    this.boneCoreMat.specularColor = BONE_SPECULAR.clone();
    this.boneCoreMat.specularPower = 20;
    this.boneCoreMat.emissiveColor = BLACK_COLOR.clone();
    this.boneCoreMat.maxSimultaneousLights = FIGHTER_MAX_LIGHTS;
    this.boneCoreMat.freeze();

    this.boneShadedMat = new StandardMaterial("fighter-shared-bone-shaded", scene);
    this.boneShadedMat.diffuseColor = Color3.FromHexString(GORE_BONE_SHADED_HEX);
    this.boneShadedMat.specularColor = BONE_SPECULAR.clone();
    this.boneShadedMat.specularPower = 18;
    this.boneShadedMat.emissiveColor = BLACK_COLOR.clone();
    this.boneShadedMat.maxSimultaneousLights = FIGHTER_MAX_LIGHTS;
    this.boneShadedMat.freeze();

    this.fallbackWeaponMat = this.getColorMaterial("#969CA4");

    this.woundProtoDark = this.makeUnitProto("fighter-shared-wound-proto-dark", this.bloodWoundMat);
    this.woundProtoBright = this.makeUnitProto(
      "fighter-shared-wound-proto-bright",
      this.bloodWoundBrightMat,
    );
    this.crimsonRimProto = this.makeUnitProto(
      "fighter-shared-crimson-rim-proto",
      this.crimsonRimMat,
    );
    this.fleshProto = this.makeUnitProto("fighter-shared-flesh-proto", this.fleshCoreMat);
    this.fleshMidProto = this.makeUnitProto("fighter-shared-flesh-mid-proto", this.fleshMidMat);
    this.cavityProto = this.makeUnitProto("fighter-shared-cavity-proto", this.cavityCoreMat);
    this.boneProto = this.makeUnitProto("fighter-shared-bone-proto", this.boneCoreMat);
    this.boneShadedProto = this.makeUnitProto(
      "fighter-shared-bone-shaded-proto",
      this.boneShadedMat,
    );
    this.fallbackWeaponProto = this.makeUnitProto(
      "fighter-shared-fallback-wp-proto",
      this.fallbackWeaponMat,
    );
  }

  private makeUnitProto(name: string, mat: StandardMaterial): Mesh {
    const mesh = CreateBox(name, { size: 1 }, this.scene);
    mesh.material = mat;
    mesh.isPickable = false;
    mesh.setEnabled(false);
    return mesh;
  }

  getColorMaterial(hex: string, maxLights = FIGHTER_MAX_LIGHTS): StandardMaterial {
    const key = `${hex.toUpperCase()}:${String(maxLights)}`;
    const existing = this.colorMatCache.get(key);
    if (existing) {
      return existing;
    }
    const mat = new StandardMaterial(`fighter-shared-${key}`, this.scene);
    mat.diffuseColor = Color3.FromHexString(hex);
    mat.specularColor = VOXEL_SPECULAR.clone();
    mat.emissiveColor = BLACK_COLOR.clone();
    mat.maxSimultaneousLights = maxLights;
    mat.freeze();
    this.colorMatCache.set(key, mat);
    return mat;
  }

  dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    this.woundProtoDark.dispose(false, false);
    this.woundProtoBright.dispose(false, false);
    this.crimsonRimProto.dispose(false, false);
    this.fleshProto.dispose(false, false);
    this.fleshMidProto.dispose(false, false);
    this.cavityProto.dispose(false, false);
    this.boneProto.dispose(false, false);
    this.boneShadedProto.dispose(false, false);
    this.fallbackWeaponProto.dispose(false, false);
    this.vertexColorMat.dispose(false, false);
    this.bloodWoundMat.dispose(false, false);
    this.bloodWoundBrightMat.dispose(false, false);
    this.crimsonRimMat.dispose(false, false);
    this.fleshCoreMat.dispose(false, false);
    this.fleshMidMat.dispose(false, false);
    this.cavityCoreMat.dispose(false, false);
    this.boneCoreMat.dispose(false, false);
    this.boneShadedMat.dispose(false, false);
    for (const [, mat] of this.colorMatCache) {
      mat.dispose(false, false);
    }
    this.colorMatCache.clear();
  }
}

export interface FaceCanvasGradient {
  addColorStop(offset: number, color: string): void;
}

export interface FaceCanvasContext {
  fillStyle: string | FaceCanvasGradient;
  strokeStyle: string;
  lineWidth: number;
  lineCap?: CanvasLineCap;
  lineJoin?: CanvasLineJoin;
  canvas?: { readonly width: number; readonly height: number };
  createLinearGradient?(x0: number, y0: number, x1: number, y1: number): FaceCanvasGradient;
  createRadialGradient?(
    x0: number,
    y0: number,
    r0: number,
    x1: number,
    y1: number,
    r1: number,
  ): FaceCanvasGradient;
  fillRect(x: number, y: number, w: number, h: number): void;
  beginPath(): void;
  moveTo(x: number, y: number): void;
  lineTo(x: number, y: number): void;
  quadraticCurveTo?(cpx: number, cpy: number, x: number, y: number): void;
  arc?(x: number, y: number, radius: number, startAngle: number, endAngle: number): void;
  ellipse?(
    x: number,
    y: number,
    radiusX: number,
    radiusY: number,
    rotation: number,
    startAngle: number,
    endAngle: number,
  ): void;
  closePath(): void;
  fill(): void;
  stroke(): void;
}

function parseHexRgb(hex: string): readonly [number, number, number] {
  const clean = hex.startsWith("#") ? hex.slice(1) : hex;
  if (clean.length !== 6) {
    return [90, 62, 48];
  }
  const n = Number.parseInt(clean, 16);
  if (Number.isNaN(n)) {
    return [90, 62, 48];
  }
  return [(n >> 16) & 0xff, (n >> 8) & 0xff, n & 0xff];
}

function mixHexToRgba(hexA: string, hexB: string, t: number, alpha: number): string {
  const [ar, ag, ab] = parseHexRgb(hexA);
  const [br, bg, bb] = parseHexRgb(hexB);
  const r = Math.round(ar + (br - ar) * t);
  const g = Math.round(ag + (bg - ag) * t);
  const b = Math.round(ab + (bb - ab) * t);
  return `rgba(${String(r)}, ${String(g)}, ${String(b)}, ${alpha.toFixed(3)})`;
}

/**
 * High-resolution 256×256 painterly PTTR face renderer (`ref-01`, `ref-03`, `ref-08`).
 * Uses soft sculptural skin shading (brow-ridge, orbital sockets, cheekbones, jaw AO),
 * understated warm-brown/charcoal features (`#3D251C` / `#4A3026`), realistic skin-toned
 * lip shading, warm desaturated facial hair, and integrated multi-tone blood & flesh scrapes.
 */
function paintSleekVectorFace256(
  ctx: FaceCanvasContext,
  skinHex: string,
  hairHex: string,
  expression: FaceExpression,
  hasBeard: boolean,
  bloodStage: number,
  seed: number,
): void {
  const quad = ctx.quadraticCurveTo?.bind(ctx);
  const arc = ctx.arc?.bind(ctx);
  const ellipse = ctx.ellipse?.bind(ctx);
  if (!quad || !arc || !ellipse) {
    return;
  }

  const w = 256;
  const h = 256;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";

  const makeLinear = ctx.createLinearGradient?.bind(ctx);
  const makeRadial = ctx.createRadialGradient?.bind(ctx);

  // Adaptive painterly tones derived from each patron's skin & hair palette
  const skinHighlight = mixHexToRgba(skinHex, "#FFF1DF", 0.28, 0.26);
  const skinWarmCheek = mixHexToRgba(skinHex, "#C86A5A", 0.28, 0.06);
  const skinShadowSoft = mixHexToRgba(skinHex, FACE_INK_SECONDARY, 0.34, 0.22);
  const skinShadowMid = mixHexToRgba(skinHex, FACE_INK_PRIMARY, 0.48, 0.32);
  const skinShadowDeep = mixHexToRgba(skinHex, FACE_INK_PRIMARY, 0.62, 0.44);
  const lipUpperTone = mixHexToRgba(skinHex, "#7C3D35", 0.48, 0.58);
  const lipLowerTone = mixHexToRgba(skinHex, "#945246", 0.34, 0.46);
  const hairSoft = mixHexToRgba(hairHex, "#4E3A30", 0.28, 0.86);
  const hairFeather = mixHexToRgba(hairHex, "#4E3A30", 0.4, 0.26);
  const stubbleWash = mixHexToRgba(hairHex, "#4A362C", 0.46, 0.14);

  // 1. Subtly shaded painterly skin base (temple/jaw AO, brow ridge, cheekbones, orbital hollows)
  ctx.fillStyle = skinHex;
  ctx.fillRect(0, 0, w, h);

  if (makeLinear && makeRadial) {
    // Lateral temple & cheekbone soft ambient-occlusion contour
    const horizAo = makeLinear(0, 0, w, 0);
    horizAo.addColorStop(0.0, mixHexToRgba(skinHex, FACE_INK_PRIMARY, 0.42, 0.38));
    horizAo.addColorStop(0.14, mixHexToRgba(skinHex, FACE_INK_SECONDARY, 0.28, 0.13));
    horizAo.addColorStop(0.5, "rgba(0, 0, 0, 0)");
    horizAo.addColorStop(0.86, mixHexToRgba(skinHex, FACE_INK_SECONDARY, 0.28, 0.13));
    horizAo.addColorStop(1.0, mixHexToRgba(skinHex, FACE_INK_PRIMARY, 0.42, 0.38));
    ctx.fillStyle = horizAo;
    ctx.fillRect(0, 0, w, h);

    // Vertical lighting plane: hairline AO -> warm forehead -> subtle chin/jaw AO
    const vertAo = makeLinear(0, 0, 0, h);
    vertAo.addColorStop(0.0, mixHexToRgba(skinHex, FACE_INK_PRIMARY, 0.4, 0.3));
    vertAo.addColorStop(0.18, skinHighlight);
    vertAo.addColorStop(0.36, "rgba(0, 0, 0, 0)");
    vertAo.addColorStop(0.8, mixHexToRgba(skinHex, FACE_INK_SECONDARY, 0.26, 0.14));
    vertAo.addColorStop(1.0, mixHexToRgba(skinHex, FACE_INK_PRIMARY, 0.48, 0.4));
    ctx.fillStyle = vertAo;
    ctx.fillRect(0, 0, w, h);

    // Soft brow-ridge & orbital eye-socket shading
    for (const cx of [84, 172]) {
      const socket = makeRadial(cx, 102, 5, cx, 104, 34);
      socket.addColorStop(0.0, mixHexToRgba(skinHex, FACE_INK_SECONDARY, 0.42, 0.22));
      socket.addColorStop(0.65, mixHexToRgba(skinHex, FACE_INK_SECONDARY, 0.3, 0.09));
      socket.addColorStop(1.0, "rgba(0, 0, 0, 0)");
      ctx.fillStyle = socket;
      ctx.beginPath();
      ellipse(cx, 104, 34, 24, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    // Subtle warm cheek plane modeling & forehead light catch
    for (const cx of [66, 190]) {
      const cheek = makeRadial(cx, 140, 4, cx, 140, 32);
      cheek.addColorStop(0.0, skinWarmCheek);
      cheek.addColorStop(1.0, "rgba(0, 0, 0, 0)");
      ctx.fillStyle = cheek;
      ctx.beginPath();
      ellipse(cx, 140, 32, 24, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    // Subtle chin highlight + under-chin contour shadow
    const chinLight = makeRadial(128, 218, 2, 128, 218, 26);
    chinLight.addColorStop(0.0, mixHexToRgba(skinHex, "#FFF1DF", 0.22, 0.18));
    chinLight.addColorStop(1.0, "rgba(0, 0, 0, 0)");
    ctx.fillStyle = chinLight;
    ctx.beginPath();
    ellipse(128, 218, 26, 14, 0, 0, Math.PI * 2);
    ctx.fill();
  } else {
    ctx.fillStyle = mixHexToRgba(skinHex, FACE_INK_PRIMARY, 0.38, 0.18);
    ctx.fillRect(0, 0, 14, h);
    ctx.fillRect(w - 14, 0, 14, h);
    ctx.fillRect(0, h - 18, w, 18);
  }

  // Soft under-brow bridge shadow connecting the two eye sockets
  ctx.fillStyle = skinShadowSoft;
  ctx.beginPath();
  ellipse(128, 92, 22, 9, 0, 0, Math.PI * 2);
  ctx.fill();

  // Subtle cheekbone / jaw contour strokes
  ctx.strokeStyle = mixHexToRgba(skinHex, FACE_INK_SECONDARY, 0.34, 0.18);
  ctx.lineWidth = 3.2;
  ctx.beginPath();
  ctx.moveTo(42, 152);
  quad(54, 178, 76, 196);
  ctx.moveTo(214, 152);
  quad(202, 178, 180, 196);
  ctx.stroke();

  // 2. Warm desaturated painterly facial hair (softly feathered onto shaded jaw)
  if (hasBeard) {
    const beardVariant = Math.abs(seed) % 3;
    if (beardVariant === 0) {
      // Soft feathered stubble transition around biker beard edge
      ctx.fillStyle = stubbleWash;
      ctx.beginPath();
      ctx.moveTo(10, 145);
      ctx.lineTo(42, 148);
      quad(48, 184, 70, 200);
      quad(128, 218, 186, 200);
      quad(208, 184, 214, 148);
      ctx.lineTo(246, 145);
      ctx.lineTo(246, 256);
      ctx.lineTo(10, 256);
      ctx.closePath();
      ctx.fill();

      // Neat full biker beard + tapered sideburns + mustache bridge (`ref-03`)
      ctx.fillStyle = hairSoft;
      ctx.beginPath();
      ctx.moveTo(14, 154);
      ctx.lineTo(36, 156);
      quad(42, 190, 66, 207);
      quad(128, 225, 190, 207);
      quad(214, 190, 220, 156);
      ctx.lineTo(242, 154);
      ctx.lineTo(242, 256);
      ctx.lineTo(14, 256);
      ctx.closePath();
      ctx.fill();

      // Soft mustache arch
      ctx.beginPath();
      ctx.moveTo(82, 174);
      quad(128, 158, 174, 174);
      quad(172, 182, 164, 182);
      quad(128, 170, 92, 182);
      quad(84, 182, 82, 174);
      ctx.closePath();
      ctx.fill();
    } else if (beardVariant === 1) {
      // Painterly `ref-01` oval ring goatee (soft feathered halo + warm charcoal stroke)
      ctx.strokeStyle = hairFeather;
      ctx.lineWidth = 14;
      ctx.beginPath();
      ellipse(128, 195, 38, 30, 0, 0, Math.PI * 2);
      ctx.stroke();

      ctx.strokeStyle = hairSoft;
      ctx.lineWidth = 9.5;
      ctx.beginPath();
      ellipse(128, 195, 38, 30, 0, 0, Math.PI * 2);
      ctx.stroke();

      ctx.fillStyle = hairSoft;
      ctx.beginPath();
      ellipse(128, 225, 22, 7.5, 0, 0, Math.PI * 2);
      ctx.fill();
    } else {
      // Subtle 5-o'clock stubble wash + painterly handlebar mustache + chin tuft
      ctx.fillStyle = stubbleWash;
      ctx.beginPath();
      ctx.moveTo(22, 166);
      quad(128, 154, 234, 166);
      ctx.lineTo(234, 256);
      ctx.lineTo(22, 256);
      ctx.closePath();
      ctx.fill();

      ctx.strokeStyle = hairFeather;
      ctx.lineWidth = 11.5;
      ctx.beginPath();
      ctx.moveTo(78, 196);
      quad(80, 166, 128, 168);
      quad(176, 166, 178, 196);
      ctx.stroke();

      ctx.strokeStyle = hairSoft;
      ctx.lineWidth = 7.8;
      ctx.beginPath();
      ctx.moveTo(78, 196);
      quad(80, 166, 128, 168);
      quad(176, 166, 178, 196);
      ctx.stroke();

      ctx.fillStyle = hairSoft;
      ctx.beginPath();
      ellipse(128, 228, 18, 9, 0, 0, Math.PI * 2);
      ctx.fill();
    }
  } else if (Math.abs(seed) % 4 === 1) {
    // Soft trimmed 1970s mustache
    ctx.strokeStyle = hairFeather;
    ctx.lineWidth = 9.5;
    ctx.beginPath();
    ctx.moveTo(94, 174);
    quad(128, 161, 162, 174);
    ctx.stroke();

    ctx.strokeStyle = hairSoft;
    ctx.lineWidth = 6.2;
    ctx.beginPath();
    ctx.moveTo(94, 174);
    quad(128, 161, 162, 174);
    ctx.stroke();
  }

  // 3. Subtly shaded painterly nose (plane shadow + soft bridge highlight + delicate nostrils, y <= 148)
  ctx.fillStyle = mixHexToRgba(skinHex, FACE_INK_SECONDARY, 0.34, 0.22);
  ctx.beginPath();
  ctx.moveTo(129, 100);
  quad(134, 120, 139, 136);
  quad(128, 145, 117, 137);
  quad(124, 138, 128, 134);
  quad(129, 120, 129, 100);
  ctx.closePath();
  ctx.fill();

  ctx.strokeStyle = skinHighlight;
  ctx.lineWidth = 3.2;
  ctx.beginPath();
  ctx.moveTo(126, 105);
  quad(125, 120, 125, 132);
  ctx.stroke();

  // Subtle nose-tip underside shadow & delicate nostrils (`#3D251C` / `#4A3026`)
  ctx.strokeStyle = mixHexToRgba(skinHex, FACE_INK_PRIMARY, 0.56, 0.42);
  ctx.lineWidth = 2.0;
  ctx.beginPath();
  ctx.moveTo(116, 138);
  quad(128, 144, 140, 138);
  ctx.stroke();

  ctx.fillStyle = "rgba(61, 37, 28, 0.44)";
  ctx.beginPath();
  ellipse(119, 137, 3.0, 1.8, 0.22, 0, Math.PI * 2);
  ellipse(137, 137, 3.0, 1.8, -0.22, 0, Math.PI * 2);
  ctx.fill();

  // Subtle philtrum dimple below nose
  ctx.strokeStyle = mixHexToRgba(skinHex, FACE_INK_SECONDARY, 0.35, 0.18);
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(124, 148);
  ctx.lineTo(123, 162);
  ctx.moveTo(132, 148);
  ctx.lineTo(133, 162);
  ctx.stroke();

  // 4. Delicate understated painterly brows, eyes & realistic shaded lips by expression
  if (expression === "calm") {
    // Soft brow-ridge ambient shadow under eyebrows
    ctx.strokeStyle = skinShadowSoft;
    ctx.lineWidth = 7;
    ctx.beginPath();
    ctx.moveTo(62, 87);
    quad(84, 80, 106, 86);
    ctx.moveTo(150, 86);
    quad(172, 80, 194, 87);
    ctx.stroke();

    // Tapered understated painterly brows (`ref-03` chef!)
    ctx.fillStyle = hairSoft;
    ctx.beginPath();
    ctx.moveTo(61, 86);
    quad(84, 76, 107, 81);
    quad(106, 87, 102, 86);
    quad(84, 81, 61, 88);
    ctx.closePath();
    ctx.fill();

    ctx.beginPath();
    ctx.moveTo(195, 86);
    quad(172, 76, 149, 81);
    quad(150, 87, 154, 86);
    quad(172, 81, 195, 88);
    ctx.closePath();
    ctx.fill();

    // Understated realistic almond eyes with soft lid creases & warm dark irises
    for (const cx of [84, 172]) {
      // Delicate eyelid crease above lash
      ctx.strokeStyle = skinShadowMid;
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(cx - 14, 98);
      quad(cx, 93, cx + 14, 98);
      ctx.stroke();

      // Warm muted sclera
      ctx.fillStyle = "#E9E0D4";
      ctx.beginPath();
      ctx.moveTo(cx - 14.5, 106);
      quad(cx, 98, cx + 14.5, 106);
      quad(cx, 113, cx - 14.5, 106);
      ctx.closePath();
      ctx.fill();

      // Soft upper-eyelid cast shadow over top of sclera
      ctx.fillStyle = "rgba(61, 37, 28, 0.16)";
      ctx.beginPath();
      ctx.moveTo(cx - 14, 105);
      quad(cx, 98, cx + 14, 105);
      quad(cx, 102, cx - 14, 105);
      ctx.closePath();
      ctx.fill();

      // Warm charcoal-brown iris + deeper core + understated catchlight
      ctx.fillStyle = FACE_INK_PRIMARY;
      ctx.beginPath();
      arc(cx, 105.6, 4.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#241713";
      ctx.beginPath();
      arc(cx, 105.6, 2.3, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "rgba(255, 250, 244, 0.72)";
      ctx.beginPath();
      arc(cx - 1.4, 104.2, 1.2, 0, Math.PI * 2);
      ctx.fill();

      // Delicate warm-charcoal upper lash & soft lower-lid shadow
      ctx.strokeStyle = FACE_INK_PRIMARY;
      ctx.lineWidth = 2.1;
      ctx.beginPath();
      ctx.moveTo(cx - 15.5, 106);
      quad(cx, 97.5, cx + 15.5, 106);
      ctx.stroke();

      ctx.strokeStyle = skinShadowMid;
      ctx.lineWidth = 1.3;
      ctx.beginPath();
      ctx.moveTo(cx - 12, 110);
      quad(cx, 114, cx + 12, 110);
      ctx.stroke();

      // Soft under-eye shadow curve
      ctx.strokeStyle = skinShadowSoft;
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.moveTo(cx - 14, 114);
      quad(cx, 118, cx + 13, 114);
      ctx.stroke();
    }

    // Realistic skin-toned shaded lips + subtle warm-brown mouth parting (`ref-03` chef!)
    ctx.fillStyle = lipUpperTone;
    ctx.beginPath();
    ctx.moveTo(104, 188);
    quad(118, 181, 128, 184);
    quad(138, 181, 152, 188);
    quad(128, 191, 104, 188);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = lipLowerTone;
    ctx.beginPath();
    ctx.moveTo(108, 189);
    quad(128, 191, 148, 189);
    quad(128, 199, 108, 189);
    ctx.closePath();
    ctx.fill();

    ctx.strokeStyle = FACE_INK_SECONDARY;
    ctx.lineWidth = 2.0;
    ctx.beginPath();
    ctx.moveTo(104, 188);
    quad(128, 191, 152, 188);
    ctx.stroke();

    // Subtle under-lip chin shadow
    ctx.strokeStyle = skinShadowMid;
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.moveTo(116, 200);
    quad(128, 203, 140, 200);
    ctx.stroke();
  } else if (expression === "angry") {
    // Soft lowered brow-ridge shadow
    ctx.strokeStyle = skinShadowMid;
    ctx.lineWidth = 8;
    ctx.beginPath();
    ctx.moveTo(58, 79);
    ctx.lineTo(110, 94);
    ctx.moveTo(198, 79);
    ctx.lineTo(146, 94);
    ctx.stroke();

    // Tapered sculpted angry brows (never bulky cartoon bars!)
    ctx.fillStyle = hairSoft;
    ctx.beginPath();
    ctx.moveTo(57, 75);
    quad(84, 80, 111, 89);
    ctx.lineTo(109, 95);
    quad(84, 87, 56, 81);
    ctx.closePath();
    ctx.fill();

    ctx.beginPath();
    ctx.moveTo(199, 75);
    quad(172, 80, 145, 89);
    ctx.lineTo(147, 95);
    quad(172, 87, 200, 81);
    ctx.closePath();
    ctx.fill();

    // Delicate glabella frown creases
    ctx.strokeStyle = skinShadowDeep;
    ctx.lineWidth = 1.7;
    ctx.beginPath();
    ctx.moveTo(122, 84);
    ctx.lineTo(123, 97);
    ctx.moveTo(134, 84);
    ctx.lineTo(133, 97);
    ctx.stroke();

    // Narrowed realistic eyes under brow shadow
    for (const [cx, tilt] of [
      [84, 1],
      [172, -1],
    ] as const) {
      ctx.fillStyle = "#E7DDD0";
      ctx.beginPath();
      ctx.moveTo(cx - 14.5, 105 - tilt * 2.5);
      ctx.lineTo(cx + 14.5, 105 + tilt * 2.5);
      quad(cx, 114, cx - 14.5, 105 - tilt * 2.5);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = FACE_INK_PRIMARY;
      ctx.beginPath();
      arc(cx + tilt * 1.5, 106.5, 4.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#241713";
      ctx.beginPath();
      arc(cx + tilt * 1.5, 106.5, 2.1, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = FACE_INK_PRIMARY;
      ctx.lineWidth = 2.3;
      ctx.beginPath();
      ctx.moveTo(cx - 15.5, 104.5 - tilt * 2.5);
      ctx.lineTo(cx + 15.5, 104.5 + tilt * 2.5);
      ctx.stroke();

      ctx.strokeStyle = skinShadowMid;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(cx - 12, 111);
      quad(cx, 115, cx + 12, 111);
      ctx.stroke();
    }

    // Subtle nasolabial scowl folds
    ctx.strokeStyle = skinShadowMid;
    ctx.lineWidth = 1.7;
    ctx.beginPath();
    ctx.moveTo(108, 148);
    quad(96, 166, 94, 184);
    ctx.moveTo(148, 148);
    quad(160, 166, 162, 184);
    ctx.stroke();

    // Proportional shaded lips framing compact clenched-teeth snarl (no heavy cartoon outline!)
    ctx.fillStyle = lipUpperTone;
    ctx.beginPath();
    ctx.moveTo(96, 188);
    quad(128, 174, 160, 188);
    quad(162, 198, 155, 204);
    quad(128, 209, 101, 204);
    quad(94, 198, 96, 188);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = "#481E1E";
    ctx.beginPath();
    ctx.moveTo(100, 188);
    quad(128, 180, 156, 188);
    quad(158, 195, 152, 200);
    quad(128, 203, 104, 200);
    quad(98, 195, 100, 188);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = "#DFD5C5";
    ctx.beginPath();
    ctx.moveTo(103, 189);
    quad(128, 183, 153, 189);
    ctx.lineTo(151, 198);
    quad(128, 200, 105, 198);
    ctx.closePath();
    ctx.fill();

    // Soft corner shading on teeth + delicate warm-brown parting lines
    ctx.fillStyle = "rgba(61, 37, 28, 0.22)";
    ctx.fillRect(103, 186, 7, 13);
    ctx.fillRect(146, 186, 7, 13);

    ctx.strokeStyle = "rgba(74, 48, 38, 0.56)";
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.moveTo(104, 194);
    quad(128, 192, 152, 194);
    for (const tx of [113, 123, 133, 143]) {
      ctx.moveTo(tx, 186);
      ctx.lineTo(tx, 199);
    }
    ctx.stroke();

    ctx.strokeStyle = skinShadowMid;
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(114, 210);
    quad(128, 213, 142, 210);
    ctx.stroke();
  } else if (expression === "wince") {
    // Authentic PTTR pain recoil (`ref-03` foreground biker & `ref-08` slashed cultist!)
    ctx.strokeStyle = skinShadowSoft;
    ctx.lineWidth = 6.5;
    ctx.beginPath();
    ctx.moveTo(60, 88);
    quad(84, 76, 107, 83);
    ctx.moveTo(196, 88);
    quad(172, 76, 149, 83);
    ctx.stroke();

    ctx.fillStyle = hairSoft;
    ctx.beginPath();
    ctx.moveTo(60, 87);
    quad(84, 73, 108, 79);
    ctx.lineTo(106, 84);
    quad(84, 79, 61, 89);
    ctx.closePath();
    ctx.fill();

    ctx.beginPath();
    ctx.moveTo(196, 87);
    quad(172, 73, 148, 79);
    ctx.lineTo(150, 84);
    quad(172, 79, 195, 89);
    ctx.closePath();
    ctx.fill();

    // Furrowed forehead & nasal-bridge tension creases (signature `ref-03` painterly detail)
    ctx.strokeStyle = skinShadowDeep;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(117, 79);
    quad(120, 91, 118, 103);
    ctx.moveTo(139, 79);
    quad(136, 91, 138, 103);
    ctx.moveTo(128, 82);
    ctx.lineTo(128, 96);
    ctx.stroke();

    // Delicate squeezed squinting eyelid folds in `#3D251C` + fine crow's-feet (`ref-03` / `ref-08`!)
    ctx.strokeStyle = skinShadowSoft;
    ctx.lineWidth = 5.5;
    ctx.beginPath();
    ctx.moveTo(65, 99);
    quad(85, 104, 102, 107);
    quad(84, 110, 66, 115);
    ctx.moveTo(191, 99);
    quad(171, 104, 154, 107);
    quad(172, 110, 190, 115);
    ctx.stroke();

    ctx.strokeStyle = FACE_INK_PRIMARY;
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.moveTo(66, 99);
    quad(86, 104, 103, 107);
    quad(85, 109, 67, 115);
    ctx.moveTo(190, 99);
    quad(170, 104, 153, 107);
    quad(171, 109, 189, 115);
    ctx.stroke();

    ctx.strokeStyle = skinShadowMid;
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    ctx.moveTo(57, 106);
    ctx.lineTo(68, 107);
    ctx.moveTo(59, 112);
    ctx.lineTo(69, 111);
    ctx.moveTo(199, 106);
    ctx.lineTo(188, 107);
    ctx.moveTo(197, 112);
    ctx.lineTo(187, 111);
    ctx.stroke();

    // Pain cheek & nasolabial tension creases (`ref-03`)
    ctx.strokeStyle = skinShadowMid;
    ctx.lineWidth = 1.7;
    ctx.beginPath();
    ctx.moveTo(106, 146);
    quad(93, 165, 90, 186);
    ctx.moveTo(150, 146);
    quad(163, 165, 166, 186);
    ctx.stroke();

    // Shaded realistic grimacing lips & compact arched clenched teeth (`ref-03` foreground biker!)
    ctx.fillStyle = lipUpperTone;
    ctx.beginPath();
    ctx.moveTo(92, 189);
    quad(128, 173, 164, 189);
    quad(167, 200, 158, 208);
    quad(128, 212, 98, 208);
    quad(89, 200, 92, 189);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = "#461B1B";
    ctx.beginPath();
    ctx.moveTo(96, 189);
    quad(128, 179, 160, 189);
    quad(162, 198, 155, 203);
    quad(128, 206, 101, 203);
    quad(94, 198, 96, 189);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = "#DDD3C2";
    ctx.beginPath();
    ctx.moveTo(99, 190);
    quad(128, 182, 157, 190);
    ctx.lineTo(155, 201);
    quad(128, 203, 101, 201);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = "rgba(61, 37, 28, 0.24)";
    ctx.fillRect(99, 187, 7, 15);
    ctx.fillRect(150, 187, 7, 15);

    ctx.strokeStyle = "rgba(74, 48, 38, 0.54)";
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.moveTo(100, 196);
    quad(128, 193, 156, 196);
    for (const tx of [109, 118, 128, 138, 147]) {
      ctx.moveTo(tx, 186);
      ctx.lineTo(tx, 202);
    }
    ctx.stroke();

    ctx.strokeStyle = skinShadowMid;
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(114, 214);
    quad(128, 217, 142, 214);
    ctx.stroke();
  } else {
    // KO: soft bruised painterly eye sockets + understated warm-charcoal X creases + slack shaded mouth
    ctx.fillStyle = "rgba(92, 34, 42, 0.24)";
    ctx.beginPath();
    ellipse(84, 106, 25, 19, 0, 0, Math.PI * 2);
    ellipse(172, 106, 25, 19, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = hairSoft;
    ctx.beginPath();
    ctx.moveTo(62, 86);
    quad(84, 80, 105, 84);
    ctx.lineTo(104, 88);
    quad(84, 84, 62, 89);
    ctx.closePath();
    ctx.fill();

    ctx.beginPath();
    ctx.moveTo(194, 86);
    quad(172, 80, 151, 84);
    ctx.lineTo(152, 88);
    quad(172, 84, 194, 89);
    ctx.closePath();
    ctx.fill();

    ctx.strokeStyle = FACE_INK_PRIMARY;
    ctx.lineWidth = 2.8;
    ctx.beginPath();
    ctx.moveTo(74, 96);
    ctx.lineTo(94, 116);
    ctx.moveTo(94, 96);
    ctx.lineTo(74, 116);
    ctx.moveTo(162, 96);
    ctx.lineTo(182, 116);
    ctx.moveTo(182, 96);
    ctx.lineTo(162, 116);
    ctx.stroke();

    // Soft skin-toned slack lips + muted KO open mouth
    ctx.fillStyle = lipUpperTone;
    ctx.beginPath();
    ellipse(128, 195, 25, 17, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = "#3D1516";
    ctx.beginPath();
    ellipse(128, 195, 20, 13, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = "#DDD4C4";
    ctx.beginPath();
    ctx.moveTo(112, 187);
    quad(128, 183, 144, 187);
    ctx.lineTo(142, 192);
    quad(128, 190, 114, 192);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = "#944242";
    ctx.beginPath();
    ellipse(128, 202, 12, 5.5, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  // 5. Asymmetric angular voxel bruises, jagged brow/temple slashes & nosebleed streaks (`ref-01`, `ref-03`)
  if (bloodStage > 0) {
    const side = Math.abs(seed) % 2 === 0 ? 1 : -1;
    const fx = (offsetFromCenter: number): number => Math.round(128 + side * offsetFromCenter);

    // Stage 1+: One-sided angular cheekbone bruise + asymmetric nosebleed trickle
    ctx.fillStyle = "rgba(74, 24, 34, 0.34)";
    ctx.fillRect(fx(26), 122, 34, 16);
    ctx.fillRect(fx(34), 134, 24, 12);

    // Jagged crimson brow-cut slash on primary impact side
    ctx.fillStyle = GORE_CRIMSON_DEPTH_HEX;
    ctx.beginPath();
    ctx.moveTo(fx(14), 56);
    ctx.lineTo(fx(58), 44);
    ctx.lineTo(fx(66), 54);
    ctx.lineTo(fx(24), 68);
    ctx.closePath();
    ctx.fill();

    // Thin vertical nosebleed streak from one nostril
    ctx.fillStyle = GORE_WET_BLOOD_HEX;
    ctx.fillRect(fx(7), 138, 5, 22);
    ctx.fillRect(fx(9), 158, 3, 18);

    if (bloodStage >= 2) {
      // Opposite-temple stepped voxel splatter cluster (asymmetric height & shape — never twin cheek dots!)
      const ox = Math.round(128 - side * 78);
      ctx.fillStyle = GORE_CRIMSON_RIM_HEX;
      ctx.fillRect(ox - 10, 44, 26, 18);
      ctx.fillRect(ox - 4, 62, 16, 14);
      ctx.fillStyle = GORE_WET_BLOOD_HEX;
      ctx.fillRect(ox - 6, 48, 18, 12);
      ctx.fillRect(ox + 2, 74, 6, 22);

      // Diagonal crimson scrape across primary cheekbone with narrow angular flesh strip
      ctx.fillStyle = GORE_WET_BLOOD_HEX;
      ctx.beginPath();
      ctx.moveTo(fx(28), 132);
      ctx.lineTo(fx(74), 118);
      ctx.lineTo(fx(82), 136);
      ctx.lineTo(fx(38), 152);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = GORE_FLESH_MID_HEX;
      ctx.fillRect(fx(44), 128, 18, 8);
      ctx.fillStyle = GORE_FLESH_HEX;
      ctx.fillRect(fx(48), 130, 10, 4);
    }

    if (bloodStage >= 3) {
      // Forehead gash + stepped voxel clot + vertical trickle toward eye
      const fxFore = fx(-18 + ((Math.abs(seed) * 11) % 24));
      ctx.fillStyle = GORE_CRIMSON_DEPTH_HEX;
      ctx.fillRect(fxFore - 18, 22, 36, 14);
      ctx.fillRect(fxFore - 8, 36, 22, 12);
      ctx.fillStyle = GORE_CRIMSON_RIM_HEX;
      ctx.fillRect(fxFore - 2, 48, 7, 28);
      ctx.fillRect(fxFore + 10, 44, 5, 20);
      ctx.fillStyle = GORE_FLESH_MID_HEX;
      ctx.fillRect(fxFore - 10, 26, 16, 6);
    }

    if (bloodStage >= 4) {
      // Heavy lower-jaw & split-lip splatter streaking down one side of chin
      ctx.fillStyle = GORE_CRIMSON_DEPTH_HEX;
      ctx.fillRect(fx(18), 178, 36, 22);
      ctx.fillRect(fx(30), 198, 20, 24);
      ctx.fillStyle = GORE_WET_BLOOD_HEX;
      ctx.fillRect(fx(-12), 188, 26, 14);
      ctx.fillRect(fx(-4), 200, 10, 28);
      ctx.fillStyle = GORE_CRIMSON_RIM_HEX;
      ctx.fillRect(fx(44), 160, 16, 30);
    }
  }
}

export function paintVoxelFaceToContext(
  ctx: FaceCanvasContext,
  skinHex: string,
  hairHex: string,
  expression: FaceExpression,
  hasBeard: boolean,
  bloodStage: number,
  seed: number,
): void {
  // Real browser/WebView2 Canvas2D supports curves/ellipses -> sleek 256×256 PTTR vector art!
  if (
    typeof ctx.quadraticCurveTo === "function" &&
    typeof ctx.arc === "function" &&
    typeof ctx.ellipse === "function"
  ) {
    paintSleekVectorFace256(ctx, skinHex, hairHex, expression, hasBeard, bloodStage, seed);
    return;
  }

  // Minimal Canvas2D fallback (headless unit-test mock without curve primitives)
  const w = 128;
  const h = 128;

  ctx.fillStyle = skinHex;
  ctx.fillRect(0, 0, w, h);

  ctx.fillStyle = "rgba(0, 0, 0, 0.05)";
  ctx.fillRect(0, 0, 7, h);
  ctx.fillRect(w - 7, 0, 7, h);
  ctx.fillRect(0, h - 8, w, 8);

  // Subtle minimalist nose & nostril marks
  ctx.fillStyle = "rgba(0, 0, 0, 0.1)";
  ctx.fillRect(62, 54, 4, 14);
  ctx.fillStyle = "rgba(42, 22, 18, 0.42)";
  ctx.fillRect(57, 67, 4, 2);
  ctx.fillRect(67, 67, 4, 2);

  if (hasBeard) {
    ctx.fillStyle = hairHex;
    const beardVariant = Math.abs(seed) % 3;
    if (beardVariant === 0) {
      ctx.fillRect(14, 94, 100, 34);
      ctx.fillRect(10, 78, 12, 42);
      ctx.fillRect(106, 78, 12, 42);
      ctx.fillRect(38, 80, 52, 8);
    } else if (beardVariant === 1) {
      ctx.fillRect(38, 80, 52, 7);
      ctx.fillRect(38, 86, 8, 28);
      ctx.fillRect(82, 86, 8, 28);
      ctx.fillRect(40, 110, 48, 10);
    } else {
      ctx.fillStyle = "rgba(0, 0, 0, 0.09)";
      ctx.fillRect(16, 86, 96, 38);
      ctx.fillStyle = hairHex;
      ctx.fillRect(34, 79, 60, 7);
      ctx.fillRect(32, 84, 8, 15);
      ctx.fillRect(88, 84, 8, 15);
      ctx.fillRect(50, 110, 28, 10);
    }
  } else if (Math.abs(seed) % 4 === 1) {
    ctx.fillStyle = hairHex;
    ctx.fillRect(44, 80, 40, 5);
  }

  if (expression === "calm") {
    ctx.fillStyle = hairHex;
    ctx.fillRect(30, 38, 22, 4);
    ctx.fillRect(76, 38, 22, 4);
    ctx.fillStyle = "#181414";
    ctx.fillRect(32, 47, 18, 2);
    ctx.fillRect(78, 47, 18, 2);
    ctx.fillStyle = "#F4F1EA";
    ctx.fillRect(34, 49, 14, 7);
    ctx.fillRect(80, 49, 14, 7);
    ctx.fillStyle = "#161414";
    ctx.fillRect(38, 50, 6, 6);
    ctx.fillRect(84, 50, 6, 6);
    ctx.fillStyle = "#FFFFFF";
    ctx.fillRect(39, 51, 2, 2);
    ctx.fillRect(85, 51, 2, 2);
    ctx.fillStyle = "#4A2721";
    ctx.fillRect(49, 93, 30, 4);
    ctx.fillStyle = "rgba(0, 0, 0, 0.14)";
    ctx.fillRect(55, 99, 18, 2);
  } else if (expression === "angry") {
    // Sleek V-brows (2 fill() calls)
    ctx.fillStyle = hairHex;
    ctx.beginPath();
    ctx.moveTo(26, 35);
    ctx.lineTo(56, 44);
    ctx.lineTo(54, 49);
    ctx.lineTo(25, 41);
    ctx.closePath();
    ctx.fill();

    ctx.beginPath();
    ctx.moveTo(102, 35);
    ctx.lineTo(72, 44);
    ctx.lineTo(74, 49);
    ctx.lineTo(103, 41);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = "#161111";
    ctx.fillRect(32, 49, 18, 8);
    ctx.fillRect(78, 49, 18, 8);
    ctx.fillStyle = "#F5F2EB";
    ctx.fillRect(33, 51, 16, 6);
    ctx.fillRect(79, 51, 16, 6);
    ctx.fillStyle = "#141111";
    ctx.fillRect(39, 51, 6, 6);
    ctx.fillRect(83, 51, 6, 6);

    ctx.fillStyle = "#2A0A0A";
    ctx.fillRect(42, 88, 44, 16);
    ctx.fillStyle = "#F2ECE0";
    ctx.fillRect(45, 90, 38, 5);
    ctx.fillRect(45, 97, 38, 5);
    ctx.fillStyle = "#3B1515";
    ctx.fillRect(54, 90, 1, 12);
    ctx.fillRect(64, 90, 1, 12);
    ctx.fillRect(74, 90, 1, 12);
  } else if (expression === "wince") {
    ctx.fillStyle = hairHex;
    ctx.fillRect(29, 36, 22, 4);
    ctx.fillRect(77, 36, 22, 4);
    ctx.fillStyle = "rgba(42, 20, 16, 0.42)";
    ctx.fillRect(58, 39, 2, 12);
    ctx.fillRect(68, 39, 2, 12);

    // Squeezed > < pain eyes (1 stroke() call)
    ctx.strokeStyle = "#191515";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(31, 47);
    ctx.lineTo(50, 54);
    ctx.lineTo(31, 60);
    ctx.moveTo(97, 47);
    ctx.lineTo(78, 54);
    ctx.lineTo(97, 60);
    ctx.stroke();

    ctx.fillStyle = "#3A0D0D";
    ctx.fillRect(40, 88, 48, 17);
    ctx.fillStyle = "#F5EFE6";
    ctx.fillRect(43, 91, 42, 11);
    ctx.fillStyle = "#3A0D0D";
    ctx.fillRect(43, 96, 42, 2);
    ctx.fillRect(52, 91, 1, 11);
    ctx.fillRect(60, 91, 1, 11);
    ctx.fillRect(68, 91, 1, 11);
    ctx.fillRect(76, 91, 1, 11);
  } else {
    ctx.fillStyle = "rgba(75, 18, 28, 0.24)";
    ctx.fillRect(26, 42, 28, 20);
    ctx.fillRect(74, 42, 28, 20);

    // KO X X eyes (1 stroke() call)
    ctx.strokeStyle = "#141010";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(34, 45);
    ctx.lineTo(50, 61);
    ctx.moveTo(50, 45);
    ctx.lineTo(34, 61);
    ctx.moveTo(78, 45);
    ctx.lineTo(94, 61);
    ctx.moveTo(94, 45);
    ctx.lineTo(78, 61);
    ctx.stroke();

    ctx.fillStyle = "#260808";
    ctx.fillRect(48, 88, 32, 20);
    ctx.fillStyle = "#EDE6D6";
    ctx.fillRect(52, 90, 24, 4);
    ctx.fillStyle = "#B83232";
    ctx.fillRect(55, 99, 18, 7);
  }

  if (bloodStage > 0) {
    const patches: readonly { x: number; y: number; s: number; c: string; flesh: boolean }[] = [
      { x: 18, y: 12, s: 18, c: GORE_WET_BLOOD_HEX, flesh: false },
      { x: 84, y: 16, s: 16, c: BAR_PALETTE.bloodBright, flesh: true },
      { x: 52, y: 64, s: 16, c: BAR_PALETTE.bloodDeep, flesh: false },
      { x: 24, y: 70, s: 20, c: BAR_PALETTE.bloodBright, flesh: true },
      { x: 76, y: 58, s: 18, c: GORE_WET_BLOOD_HEX, flesh: false },
      { x: 40, y: 8, s: 24, c: BAR_PALETTE.bloodDeep, flesh: true },
      { x: 14, y: 42, s: 18, c: GORE_WET_BLOOD_HEX, flesh: false },
      { x: 90, y: 76, s: 20, c: BAR_PALETTE.bloodBright, flesh: true },
    ];
    const count = Math.min(patches.length, bloodStage * 2);
    for (let i = 0; i < count; i += 1) {
      const p = patches[(i + seed) % patches.length];
      if (!p) continue;
      const ox = ((seed * 17 + i * 29) % 12) - 6;
      const oy = ((seed * 13 + i * 19) % 10) - 5;
      ctx.fillStyle = p.c;
      ctx.fillRect(p.x + ox, p.y + oy, p.s, p.s);
      if (p.flesh && bloodStage >= 2) {
        ctx.fillStyle = GORE_FLESH_HEX;
        ctx.fillRect(p.x + ox + 4, p.y + oy + 4, Math.max(5, p.s - 8), Math.max(5, p.s - 8));
      }
      ctx.fillStyle = BAR_PALETTE.bloodDeep;
      ctx.fillRect(p.x + ox + 4, p.y + oy + p.s, Math.max(4, p.s * 0.35), 9);
    }
  }
}

function paintVoxelFace(
  tex: DynamicTexture,
  skinHex: string,
  hairHex: string,
  expression: FaceExpression,
  hasBeard: boolean,
  bloodStage: number,
  seed: number,
): void {
  paintVoxelFaceToContext(
    tex.getContext() as unknown as FaceCanvasContext,
    skinHex,
    hairHex,
    expression,
    hasBeard,
    bloodStage,
    seed,
  );
  tex.update(true);
}

export class VoxelFighterRig {
  readonly patronId: string;
  readonly root: TransformNode;

  private readonly scene: Scene;
  private readonly shared: VoxelFighterSharedAssets;
  private readonly ownsShared: boolean;

  // Articulated 2-segment humanoid skeleton (hips + knees, shoulders + elbows, torso, head)
  private readonly bodyPivot: TransformNode;
  private readonly torsoPivot: TransformNode;
  private readonly headPivot: TransformNode;
  private readonly armLeftPivot: TransformNode;
  private readonly elbowLeftPivot: TransformNode;
  private readonly armRightPivot: TransformNode;
  private readonly elbowRightPivot: TransformNode;
  private readonly legLeftPivot: TransformNode;
  private readonly kneeLeftPivot: TransformNode;
  private readonly legRightPivot: TransformNode;
  private readonly kneeRightPivot: TransformNode;
  private readonly weaponMount: TransformNode;

  // Silhouette-altering carvable voxel shells + recessed flesh/bone gore cores & stumps.
  // Intact variants merge each rigid bone into 1 single vertex-colored draw call; damaged
  // split variants remain disabled until carved so peak 22-patron draw calls stay ultra-low!
  private readonly headIntactMesh: AbstractMesh | null;
  private readonly headCoreMesh: AbstractMesh | null;
  private readonly headJawMesh: AbstractMesh | null;
  private readonly headCheekMesh: AbstractMesh | null;
  private readonly faceFullPlane: AbstractMesh | null;
  private readonly faceUpperPlane: AbstractMesh | null;
  private readonly faceUpperCheekClippedPlane: AbstractMesh | null;
  private readonly faceLowerPlane: AbstractMesh | null;
  private readonly headJawGoreNode: TransformNode;
  private readonly headCheekGoreNode: TransformNode;
  private readonly neckStumpNode: TransformNode;

  private readonly torsoIntactMesh: AbstractMesh | null;
  private readonly torsoDamagedMesh: AbstractMesh | null;
  private readonly torsoGoreCoreNode: TransformNode;

  private readonly armLeftStumpNode: TransformNode;
  private readonly armRightStumpNode: TransformNode;
  private readonly forearmLeftIntactMesh: AbstractMesh | null;
  private readonly fistLeftStrippedMesh: AbstractMesh | null;
  private readonly forearmLeftGoreNode: TransformNode;
  private readonly forearmRightIntactMesh: AbstractMesh | null;
  private readonly fistRightStrippedMesh: AbstractMesh | null;
  private readonly forearmRightGoreNode: TransformNode;
  private readonly shinLeftGoreNode: TransformNode;
  private readonly shinRightGoreNode: TransformNode;

  // Single per-fighter mutable vertex-colored material (handles blood tint, hit flash & windup)
  private readonly bodyMat: StandardMaterial;
  private readonly materials: StandardMaterial[] = [];
  private readonly meshes: AbstractMesh[] = [];
  private readonly shadowMeshes: AbstractMesh[] = [];
  private readonly woundSlots: WoundVoxelSlot[] = [];

  private readonly faceTexture: DynamicTexture | null;
  private readonly paletteSkinHex: string;
  private readonly paletteHairHex: string;
  private readonly hasBeard: boolean;
  private readonly isBoss: boolean;
  private readonly seed: number;
  private readonly baseWidthScale: number;
  private readonly baseHeightScale: number;

  private lastFace: FaceExpression | null = null;
  private lastHeadBloodStage = -1;
  private lastBloodTintBucket = -1;
  private lastZoneHitsTotal = -1;
  private lastHitFlashActive = false;
  private lastWindupActive = false;
  private lastBossPhase2Active = false;

  // Cached gore-carve & limb-sever state so setEnabled() only fires on real transitions
  private lastJawCarved = false;
  private lastCheekCarved = false;
  private lastTorsoCarved = false;
  private lastSeveredHead = false;
  private lastSeveredLeftArm = false;
  private lastSeveredRightArm = false;
  private lastLeftForearmStripped = false;
  private lastRightForearmStripped = false;
  private lastLeftLegCarved = false;
  private lastRightLegCarved = false;
  private faceRepaintCount = 0;

  // Settled KO pose & root transform caching to avoid per-frame dirtying on downed corpses
  private settledKoPoseApplied = false;
  private lastRootX = Number.NaN;
  private lastRootY = Number.NaN;
  private lastRootZ = Number.NaN;
  private lastRootYaw = Number.NaN;

  private currentWeaponId: WeaponId = "fists";
  private weaponInstance: ModelInstance | null = null;
  private weaponFallbackMesh: InstancedMesh | null = null;
  private weaponUsingCompiledModel = false;
  private disposed = false;

  constructor(scene: Scene, patron: PatronEntity, shared?: VoxelFighterSharedAssets) {
    this.scene = scene;
    this.ownsShared = !shared;
    this.shared = shared ?? new VoxelFighterSharedAssets(scene);
    this.patronId = patron.id;
    this.paletteSkinHex = patron.palette.skinHex;
    this.paletteHairHex = patron.palette.hairHex;
    this.hasBeard = patron.palette.hasBeard;
    this.isBoss = patron.archetype === "boss";
    this.seed = patron.index + 3;
    this.baseWidthScale = patron.widthScale;
    this.baseHeightScale = patron.heightScale;

    const prefix = `fighter-${patron.id}`;
    this.root = new TransformNode(`${prefix}-root`, scene);
    this.root.position.set(patron.x, patron.y, patron.z);
    this.root.rotation.y = patron.yaw;
    this.lastRootX = patron.x;
    this.lastRootY = patron.y;
    this.lastRootZ = patron.z;
    this.lastRootYaw = patron.yaw;

    // Body pivot handles KO tumble, knockdown sprawl & archetype scaling cleanly
    this.bodyPivot = new TransformNode(`${prefix}-body`, scene);
    this.bodyPivot.parent = this.root;
    this.bodyPivot.scaling.set(this.baseWidthScale, this.baseHeightScale, this.baseWidthScale);

    // Single per-fighter mutable vertex-colored material (diffuseColor = White * vertexColor)
    this.bodyMat = createVoxelMaterial(
      scene,
      `${prefix}-body`,
      "#FFFFFF",
      this.materials,
      FIGHTER_MAX_LIGHTS,
    );

    const vcolMat = this.shared.vertexColorMat;
    const bootHex = "#1A1818";
    const patternHex = patron.palette.patternHex;
    const isChecker = Boolean(patternHex) && patron.palette.pattern === "checker";
    const isStripe = Boolean(patternHex) && patron.palette.pattern === "stripe";
    const isDiscoOutfit =
      isChecker || isStripe || patron.station === "dance" || patron.station === "lounge";
    const isPrisonJumpsuit =
      !patron.palette.hasBadge &&
      !patron.palette.hasApron &&
      !patron.palette.vestHex &&
      (patron.palette.shirtHex.toUpperCase() === "#C94A1E" ||
        patron.palette.shirtHex.toUpperCase() === "#D85A20" ||
        patron.palette.pantsHex.toUpperCase() === "#C94A1E" ||
        patron.palette.pantsHex.toUpperCase() === "#D85A20");

    // ---- Articulated 2-Segment Legs (Hip y = 0.68 -> Knee y = 0.34 -> Boot y = 0.0) ----
    this.legLeftPivot = new TransformNode(`${prefix}-leg-l`, scene);
    this.legLeftPivot.parent = this.bodyPivot;
    this.legLeftPivot.position.set(-0.125, 0.68, 0);

    this.kneeLeftPivot = new TransformNode(`${prefix}-knee-l`, scene);
    this.kneeLeftPivot.parent = this.legLeftPivot;
    this.kneeLeftPivot.position.set(0, -0.34, 0);

    this.legRightPivot = new TransformNode(`${prefix}-leg-r`, scene);
    this.legRightPivot.parent = this.bodyPivot;
    this.legRightPivot.position.set(0.125, 0.68, 0);

    this.kneeRightPivot = new TransformNode(`${prefix}-knee-r`, scene);
    this.kneeRightPivot.parent = this.legRightPivot;
    this.kneeRightPivot.position.set(0, -0.34, 0);

    for (const [side, sign, hipPivot, kneePivot] of [
      ["l", -1, this.legLeftPivot, this.kneeLeftPivot],
      ["r", 1, this.legRightPivot, this.kneeRightPivot],
    ] as const) {
      const thighBoxes: Mesh[] = [
        this.makeColoredBox(
          `${prefix}-thigh-${side}`,
          0.195,
          0.35,
          0.205,
          0,
          -0.17,
          0,
          patron.palette.pantsHex,
        ),
      ];
      const shinBoxes: Mesh[] = [
        this.makeColoredBox(
          `${prefix}-shin-${side}`,
          0.18,
          0.2,
          0.19,
          0,
          -0.09,
          0,
          patron.palette.pantsHex,
        ),
        this.makeColoredBox(`${prefix}-boot-${side}`, 0.195, 0.16, 0.255, 0, -0.26, 0.03, bootHex),
      ];

      // Full-leg Disco retro checker & stripe accents on both thighs & shins (ref-04!)
      if (patternHex && isChecker) {
        for (const ty of [-0.08, -0.24]) {
          thighBoxes.push(
            this.makeColoredBox(
              `${prefix}-tchk-o-${side}-${String(ty)}`,
              0.014,
              0.105,
              0.105,
              sign * 0.1,
              ty,
              ty === -0.08 ? 0.03 : -0.03,
              patternHex,
            ),
            this.makeColoredBox(
              `${prefix}-tchk-f-${side}-${String(ty)}`,
              0.095,
              0.105,
              0.014,
              ty === -0.08 ? -0.035 : 0.035,
              ty,
              0.106,
              patternHex,
            ),
            this.makeColoredBox(
              `${prefix}-tchk-b-${side}-${String(ty)}`,
              0.095,
              0.105,
              0.014,
              ty === -0.08 ? 0.035 : -0.035,
              ty,
              -0.106,
              patternHex,
            ),
          );
        }
        shinBoxes.push(
          this.makeColoredBox(
            `${prefix}-schk-o-${side}`,
            0.014,
            0.1,
            0.1,
            sign * 0.092,
            -0.09,
            0.02,
            patternHex,
          ),
          this.makeColoredBox(
            `${prefix}-schk-f-${side}`,
            0.09,
            0.1,
            0.014,
            sign * 0.03,
            -0.09,
            0.098,
            patternHex,
          ),
          this.makeColoredBox(
            `${prefix}-schk-b-${side}`,
            0.09,
            0.1,
            0.014,
            -sign * 0.03,
            -0.09,
            -0.098,
            patternHex,
          ),
        );
      } else if (patternHex && isStripe) {
        thighBoxes.push(
          this.makeColoredBox(
            `${prefix}-tstr-${side}`,
            0.014,
            0.33,
            0.055,
            sign * 0.1,
            -0.17,
            0,
            patternHex,
          ),
        );
        shinBoxes.push(
          this.makeColoredBox(
            `${prefix}-sstr-${side}`,
            0.014,
            0.19,
            0.052,
            sign * 0.092,
            -0.09,
            0,
            patternHex,
          ),
        );
      }

      finalizeMergedGroup(
        `${prefix}-thigh-${side}-merged`,
        thighBoxes,
        vcolMat,
        hipPivot,
        this.meshes,
      );
      finalizeMergedGroup(
        `${prefix}-shin-${side}-merged`,
        shinBoxes,
        vcolMat,
        kneePivot,
        this.meshes,
      );
    }

    // Recessed shin-bone gore clusters (revealed on heavy leg hits, ref-05 homage)
    this.shinLeftGoreNode = this.buildShinGoreNode(`${prefix}-shin-gore-l`, this.kneeLeftPivot, -1);
    this.shinRightGoreNode = this.buildShinGoreNode(
      `${prefix}-shin-gore-r`,
      this.kneeRightPivot,
      1,
    );

    // ---- Carvable Torso (hip y = 0.68 -> shoulders y = 1.26) ----
    // Strictly 1 active draw call per fighter torso (torso-intact OR torso-damaged),
    // and strictly 1 active shadow caster per fighter!
    this.torsoPivot = new TransformNode(`${prefix}-torso`, scene);
    this.torsoPivot.parent = this.bodyPivot;
    this.torsoPivot.position.set(0, 0.68, 0);

    // Carve side avoids hiding the Prison Officer gold badge (+X)
    const torsoCarveSign = patron.palette.hasBadge ? -1 : patron.index % 2 === 0 ? 1 : -1;

    const torsoIntactBoxes = this.collectTorsoBoxes(
      `${prefix}-ti`,
      patron,
      torsoCarveSign,
      bootHex,
      isDiscoOutfit,
      isPrisonJumpsuit,
      isChecker,
      isStripe,
      true,
    );
    const torsoDamagedBoxes = this.collectTorsoBoxes(
      `${prefix}-td`,
      patron,
      torsoCarveSign,
      bootHex,
      isDiscoOutfit,
      isPrisonJumpsuit,
      isChecker,
      isStripe,
      false,
    );

    this.torsoIntactMesh = finalizeMergedGroup(
      `${prefix}-torso-intact`,
      torsoIntactBoxes,
      this.bodyMat,
      this.torsoPivot,
      this.meshes,
      this.shadowMeshes,
    );
    this.torsoDamagedMesh = finalizeMergedGroup(
      `${prefix}-torso-damaged`,
      torsoDamagedBoxes,
      this.bodyMat,
      this.torsoPivot,
      this.meshes,
      this.shadowMeshes,
    );
    this.torsoDamagedMesh?.setEnabled(false);

    // Recessed chest cavity + raw pink flesh + 3 ivory voxel ribs + drips (revealed when torsoCarved)
    this.torsoGoreCoreNode = this.buildTorsoGoreNode(`${prefix}-torso-gore`, torsoCarveSign);

    // Bloody decapitation neck stump (disabled until severedHead === true)
    this.neckStumpNode = this.buildNeckStumpNode(`${prefix}-neck-stump`);

    // ---- Carvable Oversized Chunky Voxel Head (neck y = 0.59 above hip) ----
    // Intact head merges skull + ears + hair/hat/shades into 1 single draw call!
    this.headPivot = new TransformNode(`${prefix}-head`, scene);
    this.headPivot.parent = this.torsoPivot;
    this.headPivot.position.set(0, 0.59, 0);

    const splitY = HEAD_H * FACE_SPLIT_V;
    const upperH = HEAD_H - splitY;
    const cheekSign = patron.index % 2 === 0 ? 1 : -1;
    const cheekSliceW = HEAD_W * 0.24; // Bold stepped temple/cheek carve notch!
    const hasDynamicFace = supportsDynamicFaceTexture(scene);

    const headIntactBoxes: Mesh[] = [
      ...this.collectHeadCoreBoxes(
        `${prefix}-hi`,
        patron,
        splitY,
        upperH,
        cheekSign,
        cheekSliceW,
        bootHex,
        hasDynamicFace,
      ),
      ...this.collectHeadJawBoxes(`${prefix}-hi`, patron, splitY, cheekSign),
      ...this.collectHeadCheekBoxes(`${prefix}-hi`, patron, splitY, upperH, cheekSign, cheekSliceW),
    ];

    this.headIntactMesh = finalizeMergedGroup(
      `${prefix}-head-intact`,
      headIntactBoxes,
      this.bodyMat,
      this.headPivot,
      this.meshes,
    );
    this.headCoreMesh = finalizeMergedGroup(
      `${prefix}-head-core`,
      this.collectHeadCoreBoxes(
        `${prefix}-hc`,
        patron,
        splitY,
        upperH,
        cheekSign,
        cheekSliceW,
        bootHex,
        hasDynamicFace,
      ),
      this.bodyMat,
      this.headPivot,
      this.meshes,
    );
    this.headJawMesh = finalizeMergedGroup(
      `${prefix}-head-jaw`,
      this.collectHeadJawBoxes(`${prefix}-hj`, patron, splitY, cheekSign),
      this.bodyMat,
      this.headPivot,
      this.meshes,
    );
    this.headCheekMesh = finalizeMergedGroup(
      `${prefix}-head-cheek`,
      this.collectHeadCheekBoxes(`${prefix}-hk`, patron, splitY, upperH, cheekSign, cheekSliceW),
      this.bodyMat,
      this.headPivot,
      this.meshes,
    );
    this.headCoreMesh?.setEnabled(false);
    this.headJawMesh?.setEnabled(false);
    this.headCheekMesh?.setEnabled(false);

    // Asymmetric recessed jaw/mouth gore cavity + torn muscle + recessed fractured teeth (ref-03, ref-08)
    this.headJawGoreNode = this.buildHeadJawGoreNode(`${prefix}-jaw-gore`, splitY, cheekSign);
    // Recessed cheek/temple skull gore cavity + pink flesh + skull bone + drips (ref-03!)
    this.headCheekGoreNode = this.buildHeadCheekGoreNode(
      `${prefix}-cheek-gore`,
      cheekSign,
      splitY,
      upperH,
      cheekSliceW,
    );

    // Crisp 256×256 bilinear no-mipmap PTTR face texture (zero mipmap rebuild spikes & -2 MB VRAM)
    if (hasDynamicFace) {
      const dynTex = new DynamicTexture(
        `${prefix}-face-tex`,
        { width: 256, height: 256 },
        scene,
        false,
        Texture.BILINEAR_SAMPLINGMODE,
      );
      const faceMat = new StandardMaterial(`${prefix}-face-mat`, scene);
      faceMat.diffuseTexture = dynTex;
      faceMat.specularColor = VOXEL_SPECULAR.clone();
      faceMat.emissiveColor = BLACK_COLOR.clone();
      faceMat.maxSimultaneousLights = FIGHTER_MAX_LIGHTS;
      faceMat.freeze();
      this.materials.push(faceMat);

      const faceInnerMargin = 0.02;
      const faceUsableH = HEAD_H * (1 - faceInnerMargin * 2);
      const upperFaceH = faceUsableH * (1 - FACE_SPLIT_V);
      const lowerFaceH = faceUsableH * FACE_SPLIT_V;
      const faceZ = HEAD_D * 0.5 + 0.004;

      // 1. Intact single full-face plane (1 draw call when uncarved!)
      const faceFullPlane = CreatePlane(
        `${prefix}-face-plane-full`,
        { width: HEAD_W * 0.94, height: faceUsableH },
        scene,
      );
      remapPlaneUV(faceFullPlane, 0.03, 0.97, 0.02, 0.98);
      faceFullPlane.parent = this.headPivot;
      faceFullPlane.position.set(0, HEAD_H * 0.5, faceZ);
      faceFullPlane.rotation.y = Math.PI;
      faceFullPlane.material = faceMat;
      faceFullPlane.isPickable = false;
      this.meshes.push(faceFullPlane);

      // 2. Upper-only face plane (enabled when jawCarved && !cheekCarved)
      const faceUpperPlane = CreatePlane(
        `${prefix}-face-plane-upper`,
        { width: HEAD_W * 0.94, height: upperFaceH },
        scene,
      );
      remapPlaneUV(faceUpperPlane, 0.03, 0.97, FACE_SPLIT_V, 0.98);
      faceUpperPlane.parent = this.headPivot;
      faceUpperPlane.position.set(
        0,
        HEAD_H * faceInnerMargin + lowerFaceH + upperFaceH * 0.5,
        faceZ,
      );
      faceUpperPlane.rotation.y = Math.PI;
      faceUpperPlane.material = faceMat;
      faceUpperPlane.isPickable = false;
      faceUpperPlane.setEnabled(false);
      this.meshes.push(faceUpperPlane);

      // 3. Cheek-clipped upper face plane (zero floating overhang over carved temple/cheek notch!)
      const clippedW = HEAD_W - cheekSliceW - 0.014;
      const faceUpperClipped = CreatePlane(
        `${prefix}-face-plane-upper-clip`,
        { width: clippedW, height: upperFaceH },
        scene,
      );
      // Plane is rotated Y = Math.PI so local +X maps to UV u = 0 and local -X maps to u = 1
      if (cheekSign > 0) {
        // Carved right (+X) cheek: keep left side x in [-HEAD_W/2 + 0.01, +HEAD_W/2 - cheekSliceW - 0.004]
        remapPlaneUV(faceUpperClipped, 0.25, 0.97, FACE_SPLIT_V, 0.98);
      } else {
        // Carved left (-X) cheek: keep right side x in [-HEAD_W/2 + cheekSliceW + 0.004, +HEAD_W/2 - 0.01]
        remapPlaneUV(faceUpperClipped, 0.03, 0.75, FACE_SPLIT_V, 0.98);
      }
      faceUpperClipped.parent = this.headPivot;
      faceUpperClipped.position.set(
        -cheekSign * (cheekSliceW * 0.5),
        HEAD_H * faceInnerMargin + lowerFaceH + upperFaceH * 0.5,
        faceZ,
      );
      faceUpperClipped.rotation.y = Math.PI;
      faceUpperClipped.material = faceMat;
      faceUpperClipped.isPickable = false;
      faceUpperClipped.setEnabled(false);
      this.meshes.push(faceUpperClipped);

      // 4. Lower face plane (enabled only in the rare case cheekCarved && !jawCarved)
      const faceLowerPlane = CreatePlane(
        `${prefix}-face-plane-lower`,
        { width: HEAD_W * 0.94, height: lowerFaceH },
        scene,
      );
      remapPlaneUV(faceLowerPlane, 0.03, 0.97, 0.02, FACE_SPLIT_V);
      faceLowerPlane.parent = this.headPivot;
      faceLowerPlane.position.set(0, HEAD_H * faceInnerMargin + lowerFaceH * 0.5, faceZ);
      faceLowerPlane.rotation.y = Math.PI;
      faceLowerPlane.material = faceMat;
      faceLowerPlane.isPickable = false;
      faceLowerPlane.setEnabled(false);
      this.meshes.push(faceLowerPlane);

      this.faceFullPlane = faceFullPlane;
      this.faceUpperPlane = faceUpperPlane;
      this.faceUpperCheekClippedPlane = faceUpperClipped;
      this.faceLowerPlane = faceLowerPlane;
      this.faceTexture = dynTex;
    } else {
      this.faceTexture = null;
      this.faceFullPlane = null;
      this.faceUpperPlane = null;
      this.faceUpperCheekClippedPlane = null;
      this.faceLowerPlane = null;
    }

    // ---- Articulated 2-Segment Arms (Shoulder -> Elbow -> Forearm + Fist + Weapon Mount) ----
    // Each upper arm = 1 merged draw call; each forearm + fist = 1 merged draw call!
    this.armLeftPivot = new TransformNode(`${prefix}-arm-l`, scene);
    this.armLeftPivot.parent = this.torsoPivot;
    this.armLeftPivot.position.set(-0.33, 0.52, 0);

    this.elbowLeftPivot = new TransformNode(`${prefix}-elbow-l`, scene);
    this.elbowLeftPivot.parent = this.armLeftPivot;
    this.elbowLeftPivot.position.set(0, -0.27, 0);

    this.armRightPivot = new TransformNode(`${prefix}-arm-r`, scene);
    this.armRightPivot.parent = this.torsoPivot;
    this.armRightPivot.position.set(0.33, 0.52, 0);

    this.elbowRightPivot = new TransformNode(`${prefix}-elbow-r`, scene);
    this.elbowRightPivot.parent = this.armRightPivot;
    this.elbowRightPivot.position.set(0, -0.27, 0);

    // Bloody shoulder stumps (disabled until severedLeftArm / severedRightArm!)
    this.armLeftStumpNode = this.buildShoulderStumpNode(`${prefix}-stump-l`, -1);
    this.armRightStumpNode = this.buildShoulderStumpNode(`${prefix}-stump-r`, 1);

    const sleeveless =
      patron.palette.sleeveless ?? (patron.archetype === "bruiser" || patron.archetype === "boss");
    const longSleeve =
      !sleeveless && (isDiscoOutfit || isPrisonJumpsuit || patron.palette.hasBadge);

    let leftForearmIntact: AbstractMesh | null = null;
    let leftFistStripped: AbstractMesh | null = null;
    let rightForearmIntact: AbstractMesh | null = null;
    let rightFistStripped: AbstractMesh | null = null;

    for (const [side, sign, shoulderPivot, elbowPivot] of [
      ["l", -1, this.armLeftPivot, this.elbowLeftPivot],
      ["r", 1, this.armRightPivot, this.elbowRightPivot],
    ] as const) {
      // Upper arm + sleeve patch/checker/stripe merged into 1 single draw call!
      const upperArmHex = sleeveless ? patron.palette.skinHex : patron.palette.shirtHex;
      const upperArmBoxes: Mesh[] = [
        this.makeColoredBox(
          `${prefix}-uarm-box-${side}`,
          0.165,
          0.28,
          0.165,
          0,
          -0.135,
          0,
          upperArmHex,
        ),
      ];
      if (!sleeveless && patron.palette.hasBadge) {
        upperArmBoxes.push(
          this.makeColoredBox(
            `${prefix}-arm-patch-${side}`,
            0.016,
            0.075,
            0.07,
            sign * 0.088,
            -0.1,
            0,
            "#F2C94C",
          ),
        );
      } else if (!sleeveless && patternHex && isChecker) {
        upperArmBoxes.push(
          this.makeColoredBox(
            `${prefix}-achk-${side}-1`,
            0.014,
            0.095,
            0.095,
            sign * 0.088,
            -0.08,
            0.02,
            patternHex,
          ),
          this.makeColoredBox(
            `${prefix}-achk-${side}-2`,
            0.095,
            0.095,
            0.014,
            0,
            -0.19,
            0.088,
            patternHex,
          ),
        );
      } else if (!sleeveless && patternHex && isStripe) {
        upperArmBoxes.push(
          this.makeColoredBox(
            `${prefix}-astr-${side}`,
            0.014,
            0.25,
            0.048,
            sign * 0.088,
            -0.135,
            0,
            patternHex,
          ),
        );
      }
      finalizeMergedGroup(
        `${prefix}-uarm-${side}`,
        upperArmBoxes,
        this.bodyMat,
        shoulderPivot,
        this.meshes,
      );

      // Forearm + fist merged into 1 single draw call when intact; swapped to fist-only when stripped!
      const forearmHex = longSleeve ? patron.palette.shirtHex : patron.palette.skinHex;
      const forearmIntactMesh = finalizeMergedGroup(
        `${prefix}-farm-intact-${side}`,
        [
          this.makeColoredBox(`${prefix}-farm-${side}`, 0.15, 0.22, 0.15, 0, -0.105, 0, forearmHex),
          this.makeColoredBox(
            `${prefix}-fist-intact-${side}`,
            0.16,
            0.125,
            0.16,
            0,
            -0.255,
            0.01,
            patron.palette.skinHex,
          ),
        ],
        this.bodyMat,
        elbowPivot,
        this.meshes,
      );
      const fistStrippedMesh = finalizeMergedGroup(
        `${prefix}-fist-stripped-${side}`,
        [
          this.makeColoredBox(
            `${prefix}-fist-box-${side}`,
            0.16,
            0.125,
            0.16,
            0,
            -0.255,
            0.01,
            patron.palette.skinHex,
          ),
        ],
        this.bodyMat,
        elbowPivot,
        this.meshes,
      );
      fistStrippedMesh?.setEnabled(false);

      if (side === "l") {
        leftForearmIntact = forearmIntactMesh;
        leftFistStripped = fistStrippedMesh;
      } else {
        rightForearmIntact = forearmIntactMesh;
        rightFistStripped = fistStrippedMesh;
      }
    }

    this.forearmLeftIntactMesh = leftForearmIntact;
    this.fistLeftStrippedMesh = leftFistStripped;
    this.forearmRightIntactMesh = rightForearmIntact;
    this.fistRightStrippedMesh = rightFistStripped;
    this.forearmLeftGoreNode = this.buildForearmGoreNode(
      `${prefix}-farm-gore-l`,
      this.elbowLeftPivot,
    );
    this.forearmRightGoreNode = this.buildForearmGoreNode(
      `${prefix}-farm-gore-r`,
      this.elbowRightPivot,
    );

    // Weapon mount attached to articulated right forearm/fist!
    this.weaponMount = new TransformNode(`${prefix}-weapon-mount`, scene);
    this.weaponMount.parent = this.elbowRightPivot;
    this.weaponMount.position.set(0, -0.26, 0.065);

    // ---- Pre-attached Flush Voxel Wound Insets (shared instanced prototypes, never protruding!) ----
    this.buildWoundVoxels(prefix, cheekSign, torsoCarveSign);
  }

  private collectTorsoBoxes(
    prefix: string,
    patron: PatronEntity,
    torsoCarveSign: number,
    bootHex: string,
    isDiscoOutfit: boolean,
    isPrisonJumpsuit: boolean,
    isChecker: boolean,
    isStripe: boolean,
    includeCarvePatch: boolean,
  ): Mesh[] {
    const boxes: Mesh[] = [];
    const shirtHex = patron.palette.shirtHex;
    const vestHex = patron.palette.vestHex;
    const patternHex = patron.palette.patternHex;

    // Lower intact torso band (y = 0..0.24)
    boxes.push(this.makeColoredBox(`${prefix}-chest-low`, 0.48, 0.24, 0.26, 0, 0.12, 0, shirtHex));
    // Upper intact half (opposite carve side, y = 0.24..0.58)
    boxes.push(
      this.makeColoredBox(
        `${prefix}-chest-up-intact`,
        0.21,
        0.34,
        0.26,
        -torsoCarveSign * 0.135,
        0.41,
        0,
        shirtHex,
      ),
    );
    // Deep recessed rear wall behind carved quadrant (z = -0.13..-0.05 -> 18cm hollow chest cavity!)
    boxes.push(
      this.makeColoredBox(
        `${prefix}-chest-up-back`,
        0.27,
        0.34,
        0.08,
        torsoCarveSign * 0.105,
        0.41,
        -0.09,
        shirtHex,
      ),
    );

    if (includeCarvePatch) {
      // Removable front-upper chest quadrant carved away on heavy torso hits
      boxes.push(
        this.makeColoredBox(
          `${prefix}-chest-carve-quad`,
          0.27,
          0.34,
          0.18,
          torsoCarveSign * 0.105,
          0.41,
          0.04,
          shirtHex,
        ),
      );
    } else {
      // Integrated recessed dark-crimson & mid-flesh perimeter strips blending torn fabric into cavity
      boxes.push(
        this.makeColoredBox(
          `${prefix}-carve-rim-inner`,
          0.018,
          0.336,
          0.172,
          -torsoCarveSign * 0.025,
          0.41,
          0.036,
          GORE_CRIMSON_RIM_HEX,
        ),
        this.makeColoredBox(
          `${prefix}-carve-rim-bot`,
          0.264,
          0.022,
          0.172,
          torsoCarveSign * 0.105,
          0.246,
          0.036,
          GORE_CRIMSON_DEPTH_HEX,
        ),
        this.makeColoredBox(
          `${prefix}-carve-rim-top`,
          0.264,
          0.018,
          0.168,
          torsoCarveSign * 0.105,
          0.571,
          0.034,
          GORE_CRIMSON_RIM_HEX,
        ),
        this.makeColoredBox(
          `${prefix}-carve-rim-flesh`,
          0.02,
          0.24,
          0.12,
          -torsoCarveSign * 0.012,
          0.41,
          0.015,
          GORE_FLESH_MID_HEX,
        ),
      );
    }

    // Belt + buckle detail
    boxes.push(
      this.makeColoredBox(`${prefix}-belt`, 0.5, 0.075, 0.28, 0, 0.038, 0, bootHex),
      this.makeColoredBox(
        `${prefix}-buckle`,
        0.11,
        0.08,
        0.292,
        0,
        0.038,
        0.005,
        patron.palette.accentHex,
      ),
    );

    const pushDetail = (mesh: Mesh, x: number, y: number, z: number): void => {
      const inCarveZone = y >= 0.23 && z > 0.01 && x * torsoCarveSign >= -0.025;
      if (inCarveZone && !includeCarvePatch) {
        mesh.dispose(false, false);
        return;
      }
      boxes.push(mesh);
    };

    // Optional biker leather vest (open front lapels + back panel + patch)
    if (vestHex) {
      boxes.push(
        this.makeColoredBox(`${prefix}-vest-back`, 0.5, 0.55, 0.05, 0, 0.3, -0.125, vestHex),
      );
      if (torsoCarveSign < 0) {
        if (includeCarvePatch) {
          boxes.push(
            this.makeColoredBox(`${prefix}-vest-l`, 0.18, 0.54, 0.28, -0.165, 0.3, 0.005, vestHex),
          );
        }
        boxes.push(
          this.makeColoredBox(`${prefix}-vest-r`, 0.18, 0.54, 0.28, 0.165, 0.3, 0.005, vestHex),
        );
      } else {
        boxes.push(
          this.makeColoredBox(`${prefix}-vest-l`, 0.18, 0.54, 0.28, -0.165, 0.3, 0.005, vestHex),
        );
        if (includeCarvePatch) {
          boxes.push(
            this.makeColoredBox(`${prefix}-vest-r`, 0.18, 0.54, 0.28, 0.165, 0.3, 0.005, vestHex),
          );
        }
      }
      boxes.push(
        this.makeColoredBox(
          `${prefix}-vest-patch`,
          0.22,
          0.2,
          0.02,
          0,
          0.35,
          -0.155,
          patron.palette.accentHex,
        ),
      );
    }

    // Distinct imposing Boss silhouettes (Biker Big Red, Disco Black Dragon, Prison Iron Jaw)
    if (this.isBoss) {
      if (patron.palette.hairStyle === "bandana" && patron.palette.hasBeard) {
        boxes.push(
          this.makeColoredBox(`${prefix}-boss-pad-l`, 0.19, 0.09, 0.28, -0.25, 0.58, 0, "#1E1B1D"),
          this.makeColoredBox(`${prefix}-boss-pad-r`, 0.19, 0.09, 0.28, 0.25, 0.58, 0, "#1E1B1D"),
          this.makeColoredBox(
            `${prefix}-boss-stud-l`,
            0.055,
            0.055,
            0.055,
            -0.29,
            0.64,
            0,
            "#D2D8E0",
          ),
          this.makeColoredBox(
            `${prefix}-boss-stud-r`,
            0.055,
            0.055,
            0.055,
            0.29,
            0.64,
            0,
            "#D2D8E0",
          ),
        );
      } else if (patron.palette.hairStyle === "bandana" && !patron.palette.hasBeard) {
        pushDetail(
          this.makeColoredBox(
            `${prefix}-dragon-col-l`,
            0.08,
            0.26,
            0.024,
            -0.09,
            0.47,
            0.142,
            "#F5C438",
            0,
            0,
            -0.26,
          ),
          -0.09,
          0.47,
          0.142,
        );
        pushDetail(
          this.makeColoredBox(
            `${prefix}-dragon-col-r`,
            0.08,
            0.26,
            0.024,
            0.09,
            0.47,
            0.142,
            "#F5C438",
            0,
            0,
            0.26,
          ),
          0.09,
          0.47,
          0.142,
        );
        boxes.push(
          this.makeColoredBox(`${prefix}-dragon-sash`, 0.51, 0.09, 0.29, 0, 0.055, 0, "#C91C22"),
        );
      } else {
        boxes.push(
          this.makeColoredBox(`${prefix}-jugg-sh-l`, 0.16, 0.06, 0.24, -0.22, 0.58, 0, "#7C8690"),
          this.makeColoredBox(`${prefix}-jugg-sh-r`, 0.16, 0.06, 0.24, 0.22, 0.58, 0, "#7C8690"),
          this.makeColoredBox(
            `${prefix}-jugg-strap`,
            0.08,
            0.54,
            0.285,
            -torsoCarveSign * 0.04,
            0.31,
            0,
            "#505862",
            0,
            0,
            torsoCarveSign * 0.35,
          ),
        );
      }
    }

    // Optional bartender / kitchen apron (ref-03 chef!)
    if (patron.palette.hasApron) {
      const apronHex = "#1B1D20";
      boxes.push(
        this.makeColoredBox(`${prefix}-apron-front`, 0.41, 0.44, 0.04, 0, 0.07, 0.145, apronHex),
        this.makeColoredBox(`${prefix}-apron-tie-b`, 0.49, 0.045, 0.03, 0, 0.16, -0.14, apronHex),
      );
      pushDetail(
        this.makeColoredBox(`${prefix}-apron-bib`, 0.26, 0.26, 0.04, 0, 0.42, 0.145, apronHex),
        0,
        0.42,
        0.145,
      );
    }

    // Prison Officer golden chest badge + navy shoulder epaulets + utility belt pouches (ref-07!)
    if (patron.palette.hasBadge) {
      const badgeHex = "#F2C94C";
      const epHex = "#1D2638";
      boxes.push(
        this.makeColoredBox(
          `${prefix}-badge-shield`,
          0.088,
          0.098,
          0.022,
          0.13,
          0.43,
          0.14,
          badgeHex,
        ),
        this.makeColoredBox(`${prefix}-ep-l`, 0.14, 0.034, 0.13, -0.17, 0.59, 0, epHex),
        this.makeColoredBox(`${prefix}-ep-r`, 0.14, 0.034, 0.13, 0.17, 0.59, 0, epHex),
        this.makeColoredBox(`${prefix}-tie`, 0.055, 0.34, 0.018, 0, 0.38, 0.138, epHex),
        this.makeColoredBox(`${prefix}-pouch-l`, 0.09, 0.09, 0.06, -0.18, 0.04, 0.15, "#15181E"),
        this.makeColoredBox(`${prefix}-pouch-r`, 0.09, 0.09, 0.06, 0.18, 0.04, 0.15, "#15181E"),
      );
      pushDetail(
        this.makeColoredBox(`${prefix}-pocket`, 0.11, 0.085, 0.016, -0.13, 0.41, 0.138, epHex),
        -0.13,
        0.41,
        0.138,
      );
    }

    // Prison inmate jumpsuit collar V + stenciled inmate ID plate (ref-07!)
    if (isPrisonJumpsuit) {
      boxes.push(
        this.makeColoredBox(`${prefix}-inmate-v`, 0.14, 0.11, 0.02, 0, 0.53, 0.136, "#E6E2DA"),
        this.makeColoredBox(`${prefix}-inmate-id-b`, 0.2, 0.06, 0.016, 0, 0.44, -0.136, "#1E1B1A"),
      );
      pushDetail(
        this.makeColoredBox(
          `${prefix}-inmate-id-f`,
          0.11,
          0.045,
          0.016,
          -torsoCarveSign * 0.12,
          0.44,
          0.136,
          "#1E1B1A",
        ),
        -torsoCarveSign * 0.12,
        0.44,
        0.136,
      );
    }

    // 1978 Disco wide lapels + gold chest medallion + full retro checker/stripe suit patterns (ref-04!)
    if (isDiscoOutfit && !this.isBoss && !patron.palette.hasApron) {
      const lapelHex = patternHex ?? patron.palette.accentHex;
      pushDetail(
        this.makeColoredBox(
          `${prefix}-disco-col-l`,
          0.1,
          0.12,
          0.025,
          -0.12,
          0.55,
          0.138,
          lapelHex,
          0,
          0,
          -0.32,
        ),
        -0.12,
        0.55,
        0.138,
      );
      pushDetail(
        this.makeColoredBox(
          `${prefix}-disco-col-r`,
          0.1,
          0.12,
          0.025,
          0.12,
          0.55,
          0.138,
          lapelHex,
          0,
          0,
          0.32,
        ),
        0.12,
        0.55,
        0.138,
      );
      if (patron.index % 2 === 0) {
        pushDetail(
          this.makeColoredBox(`${prefix}-medallion`, 0.075, 0.075, 0.024, 0, 0.45, 0.14, "#F5C438"),
          0,
          0.45,
          0.14,
        );
      }
    }

    if (patternHex && isChecker) {
      const xs = [-0.15, 0.0, 0.15];
      const ys = [0.14, 0.29, 0.44];
      for (let r = 0; r < ys.length; r += 1) {
        const py = ys[r];
        if (py === undefined) continue;
        for (let c = 0; c < xs.length; c += 1) {
          if ((r + c) % 2 !== 0) continue;
          const px = xs[c];
          if (px === undefined) continue;
          pushDetail(
            this.makeColoredBox(
              `${prefix}-chk-${String(r)}-${String(c)}-f`,
              0.125,
              0.125,
              0.014,
              px,
              py,
              0.135,
              patternHex,
            ),
            px,
            py,
            0.135,
          );
          boxes.push(
            this.makeColoredBox(
              `${prefix}-chk-${String(r)}-${String(c)}-b`,
              0.125,
              0.125,
              0.014,
              px,
              py,
              -0.135,
              patternHex,
            ),
          );
        }
      }
      for (const sx of [-0.244, 0.244]) {
        for (const sy of [0.18, 0.4]) {
          pushDetail(
            this.makeColoredBox(
              `${prefix}-chks-${String(sx)}-${String(sy)}`,
              0.012,
              0.12,
              0.12,
              sx,
              sy,
              0,
              patternHex,
            ),
            sx,
            sy,
            0.05,
          );
        }
      }
    } else if (patternHex && isStripe) {
      for (const px of [-0.12, 0.12]) {
        pushDetail(
          this.makeColoredBox(
            `${prefix}-str-${String(px)}-f`,
            0.068,
            0.48,
            0.014,
            px,
            0.31,
            0.135,
            patternHex,
          ),
          px,
          0.31,
          0.135,
        );
        boxes.push(
          this.makeColoredBox(
            `${prefix}-str-${String(px)}-b`,
            0.068,
            0.48,
            0.014,
            px,
            0.31,
            -0.135,
            patternHex,
          ),
        );
      }
    }

    return boxes;
  }

  private collectHeadCoreBoxes(
    prefix: string,
    patron: PatronEntity,
    splitY: number,
    upperH: number,
    cheekSign: number,
    cheekSliceW: number,
    bootHex: string,
    hasDynamicFace: boolean,
  ): Mesh[] {
    const skinHex = patron.palette.skinHex;
    const mainUpperW = HEAD_W - cheekSliceW;
    const boxes: Mesh[] = [
      // Deep recessed rear lower backing behind carvable jaw (hollow mouth cavity!)
      this.makeColoredBox(
        `${prefix}-skull-neck-back`,
        HEAD_W,
        splitY,
        HEAD_D * 0.36,
        0,
        splitY * 0.5,
        -HEAD_D * 0.32,
        skinHex,
      ),
      // Asymmetric intact lower-cheek stub on -cheekSign so jaw carves form a jagged notch, never a symmetrical grin box
      this.makeColoredBox(
        `${prefix}-skull-jaw-stub`,
        JAW_STUB_W,
        splitY,
        HEAD_D * 0.64,
        -cheekSign * (HEAD_W * 0.5 - JAW_STUB_W * 0.5),
        splitY * 0.5,
        HEAD_D * 0.18,
        skinHex,
      ),
      // Main upper cranium block (non-carvable side + center)
      this.makeColoredBox(
        `${prefix}-skull-up-main`,
        mainUpperW,
        upperH,
        HEAD_D,
        -cheekSign * (cheekSliceW * 0.5),
        splitY + upperH * 0.5,
        0,
        skinHex,
      ),
      // Deep recessed rear backing behind the carvable cheek/temple corner
      this.makeColoredBox(
        `${prefix}-skull-cheek-back`,
        cheekSliceW,
        upperH,
        HEAD_D * 0.4,
        cheekSign * (HEAD_W * 0.5 - cheekSliceW * 0.5),
        splitY + upperH * 0.5,
        -HEAD_D * 0.3,
        skinHex,
      ),
      // Intact opposite ear
      this.makeColoredBox(
        `${prefix}-ear-intact`,
        0.05,
        0.11,
        0.09,
        -cheekSign * (HEAD_W * 0.5 + 0.02),
        HEAD_H * 0.48,
        -0.02,
        skinHex,
      ),
    ];

    if (!hasDynamicFace) {
      boxes.push(
        this.makeColoredBox(
          `${prefix}-eye-l`,
          0.055,
          0.04,
          0.02,
          -0.09,
          HEAD_H * 0.56,
          HEAD_D * 0.5 + 0.008,
          bootHex,
        ),
        this.makeColoredBox(
          `${prefix}-eye-r`,
          0.055,
          0.04,
          0.02,
          0.09,
          HEAD_H * 0.56,
          HEAD_D * 0.5 + 0.008,
          bootHex,
        ),
      );
    }

    this.collectHeadgearBoxes(
      prefix,
      patron,
      HEAD_W,
      HEAD_H,
      HEAD_D,
      patron.palette.hairHex,
      patron.palette.accentHex,
      bootHex,
      boxes,
    );
    return boxes;
  }

  private collectHeadJawBoxes(
    prefix: string,
    patron: PatronEntity,
    splitY: number,
    cheekSign: number,
  ): Mesh[] {
    const boxes: Mesh[] = [
      // Asymmetric removable front lower-jaw wedge (leaves -cheekSign stub intact for jagged voxel carving!)
      this.makeColoredBox(
        `${prefix}-skull-jaw`,
        JAW_CARVE_W,
        splitY,
        HEAD_D * 0.64,
        cheekSign * (JAW_STUB_W * 0.5),
        splitY * 0.5,
        HEAD_D * 0.18,
        patron.palette.skinHex,
      ),
    ];
    // Iron Jaw boss riveted iron mandible chin-guard carves cleanly with the jaw!
    if (this.isBoss && patron.palette.hairStyle === "bald" && patron.palette.hasBeard) {
      boxes.push(
        this.makeColoredBox(
          `${prefix}-iron-jaw-plate`,
          HEAD_W + 0.03,
          0.075,
          0.06,
          0,
          0.042,
          HEAD_D * 0.5 + 0.015,
          "#94A0AC",
        ),
        this.makeColoredBox(
          `${prefix}-iron-jaw-rim`,
          HEAD_W + 0.04,
          0.025,
          0.07,
          0,
          0.082,
          HEAD_D * 0.5 + 0.02,
          "#5A646E",
        ),
      );
    }
    return boxes;
  }

  private collectHeadCheekBoxes(
    prefix: string,
    patron: PatronEntity,
    splitY: number,
    upperH: number,
    cheekSign: number,
    cheekSliceW: number,
  ): Mesh[] {
    const skinHex = patron.palette.skinHex;
    return [
      // Removable front-side temple/cheek corner + ear (notches skull silhouette dramatically!)
      this.makeColoredBox(
        `${prefix}-skull-cheek-front`,
        cheekSliceW,
        upperH,
        HEAD_D * 0.6,
        cheekSign * (HEAD_W * 0.5 - cheekSliceW * 0.5),
        splitY + upperH * 0.5,
        HEAD_D * 0.2,
        skinHex,
      ),
      this.makeColoredBox(
        `${prefix}-ear-carve`,
        0.05,
        0.11,
        0.09,
        cheekSign * (HEAD_W * 0.5 + 0.02),
        HEAD_H * 0.48,
        -0.02,
        skinHex,
      ),
    ];
  }

  /**
   * Exposes both mutually-exclusive torso meshes (`torsoIntactMesh` and `torsoDamagedMesh`)
   * to `BarWorldRenderer`'s PCF `ShadowGenerator` so carved fighters keep directional shadows
   * while active shadow draw calls remain strictly 1 per fighter.
   */
  getShadowMeshes(): readonly AbstractMesh[] {
    return this.shadowMeshes;
  }

  getFaceRepaintCount(): number {
    return this.faceRepaintCount;
  }

  private addGoreInstance(
    name: string,
    proto: Mesh,
    parent: TransformNode,
    x: number,
    y: number,
    z: number,
    sx: number,
    sy: number,
    sz: number,
    rx = 0,
    ry = 0,
    rz = 0,
  ): InstancedMesh {
    const inst = proto.createInstance(name);
    inst.parent = parent;
    inst.position.set(x, y, z);
    inst.scaling.set(sx, sy, sz);
    if (rx !== 0 || ry !== 0 || rz !== 0) {
      inst.rotation.set(rx, ry, rz);
    }
    inst.isPickable = false;
    this.meshes.push(inst);
    return inst;
  }

  private buildHeadJawGoreNode(prefix: string, splitY: number, cheekSign: number): TransformNode {
    const node = new TransformNode(prefix, this.scene);
    node.parent = this.headPivot;

    // Asymmetric carved jaw wedge spans from innerWallX (-cheekSign * 0.088) to outerEdgeX (cheekSign * 0.22)
    const cx = cheekSign * (JAW_STUB_W * 0.5);
    const innerWallX = -cheekSign * (HEAD_W * 0.5 - JAW_STUB_W);
    const outerEdgeX = cheekSign * (HEAD_W * 0.5);

    // Deep dark #260104 recessed mouth chasm inside the asymmetric carved wedge (ref-03, ref-08)
    this.addGoreInstance(
      `${prefix}-cav-back`,
      this.shared.cavityProto,
      node,
      cx,
      splitY * 0.52,
      -0.044,
      JAW_CARVE_W * 0.96,
      splitY * 0.94,
      0.048,
    );
    this.addGoreInstance(
      `${prefix}-cav-ceil`,
      this.shared.cavityProto,
      node,
      cx - cheekSign * 0.008,
      splitY - 0.008,
      0.042,
      JAW_CARVE_W * 0.9,
      0.02,
      0.165,
    );
    this.addGoreInstance(
      `${prefix}-cav-inner`,
      this.shared.cavityProto,
      node,
      innerWallX + cheekSign * 0.014,
      splitY * 0.5,
      0.052,
      0.028,
      splitY * 0.92,
      0.19,
    );
    this.addGoreInstance(
      `${prefix}-cav-floor`,
      this.shared.cavityProto,
      node,
      cx - cheekSign * 0.008,
      0.014,
      0.042,
      JAW_CARVE_W * 0.88,
      0.024,
      0.16,
    );

    // Irregular stepped dark-crimson tear rims (never a symmetrical picture-frame grin!)
    this.addGoreInstance(
      `${prefix}-rim-top-outer`,
      this.shared.crimsonRimProto,
      node,
      cx + cheekSign * 0.042,
      splitY - 0.016,
      0.125,
      JAW_CARVE_W * 0.56,
      0.028,
      0.072,
    );
    this.addGoreInstance(
      `${prefix}-rim-top-inner`,
      this.shared.woundProtoDark,
      node,
      innerWallX + cheekSign * 0.064,
      splitY - 0.01,
      0.142,
      0.105,
      0.018,
      0.055,
    );
    this.addGoreInstance(
      `${prefix}-rim-inner-wall`,
      this.shared.woundProtoDark,
      node,
      innerWallX + cheekSign * 0.016,
      splitY * 0.54,
      0.148,
      0.032,
      splitY * 0.82,
      0.058,
    );
    this.addGoreInstance(
      `${prefix}-rim-outer-step`,
      this.shared.crimsonRimProto,
      node,
      outerEdgeX - cheekSign * 0.028,
      splitY * 0.34,
      0.086,
      0.044,
      splitY * 0.58,
      0.115,
    );
    this.addGoreInstance(
      `${prefix}-rim-chin`,
      this.shared.crimsonRimProto,
      node,
      cx - cheekSign * 0.018,
      0.02,
      0.118,
      JAW_CARVE_W * 0.64,
      0.026,
      0.068,
    );

    // Asymmetric recessed torn cheek muscle & palate tissue (deep inside z <= 0.108)
    this.addGoreInstance(
      `${prefix}-flesh-inner`,
      this.shared.fleshMidProto,
      node,
      innerWallX + cheekSign * 0.036,
      splitY * 0.5,
      0.082,
      0.04,
      splitY * 0.64,
      0.102,
    );
    this.addGoreInstance(
      `${prefix}-flesh-palate`,
      this.shared.fleshMidProto,
      node,
      cx - cheekSign * 0.01,
      splitY - 0.028,
      0.094,
      0.185,
      0.022,
      0.072,
    );
    this.addGoreInstance(
      `${prefix}-flesh-gum`,
      this.shared.fleshProto,
      node,
      cx - cheekSign * 0.014,
      splitY - 0.034,
      0.106,
      0.142,
      0.016,
      0.038,
    );

    // Small uneven fractured upper teeth recessed deep inside the dark chasm (z <= 0.115, never blooming white!)
    const upperTeeth: readonly { dx: number; h: number; w: number; z: number; shaded: boolean }[] =
      [
        { dx: -0.054, h: 0.03, w: 0.026, z: 0.112, shaded: true },
        { dx: -0.01, h: 0.034, w: 0.028, z: 0.114, shaded: false },
        { dx: 0.046, h: 0.024, w: 0.024, z: 0.108, shaded: true },
      ];
    for (let t = 0; t < upperTeeth.length; t += 1) {
      const tooth = upperTeeth[t];
      if (!tooth) continue;
      this.addGoreInstance(
        `${prefix}-tooth-u-${String(t)}`,
        tooth.shaded ? this.shared.boneShadedProto : this.shared.boneProto,
        node,
        cx + cheekSign * tooth.dx,
        splitY - 0.038 - tooth.h * 0.5,
        tooth.z,
        tooth.w,
        tooth.h,
        0.024,
      );
    }

    // Shadowed fractured lower mandible sliver & 2 tiny uneven lower tooth nubs (deeply recessed z <= 0.112)
    this.addGoreInstance(
      `${prefix}-jaw-shelf-base`,
      this.shared.boneShadedProto,
      node,
      cx - cheekSign * 0.024,
      0.032,
      0.078,
      0.162,
      0.024,
      0.074,
    );
    this.addGoreInstance(
      `${prefix}-tooth-l-1`,
      this.shared.boneShadedProto,
      node,
      cx - cheekSign * 0.046,
      0.052,
      0.108,
      0.024,
      0.022,
      0.022,
    );
    this.addGoreInstance(
      `${prefix}-tooth-l-2`,
      this.shared.boneProto,
      node,
      cx + cheekSign * 0.018,
      0.05,
      0.112,
      0.024,
      0.02,
      0.022,
    );

    // Subtle clotted blood tucked asymmetrically inside the torn corner
    this.addGoreInstance(
      `${prefix}-clot-corner`,
      this.shared.woundProtoBright,
      node,
      cx + cheekSign * 0.078,
      0.044,
      0.132,
      0.042,
      0.044,
      0.028,
    );

    node.setEnabled(false);
    return node;
  }

  private buildHeadCheekGoreNode(
    prefix: string,
    cheekSign: number,
    splitY: number,
    upperH: number,
    cheekSliceW: number,
  ): TransformNode {
    const node = new TransformNode(prefix, this.scene);
    node.parent = this.headPivot;
    const xWall = cheekSign * (HEAD_W * 0.5 - cheekSliceW);
    const yMid = splitY + upperH * 0.5;

    // Deep hollow #340205 recessed temple/cheek skull cavity strictly inside head profile (ref-03!)
    this.addGoreInstance(
      `${prefix}-cav-inner`,
      this.shared.cavityProto,
      node,
      xWall + cheekSign * 0.01,
      yMid,
      0.038,
      0.026,
      upperH * 0.92,
      0.205,
    );
    this.addGoreInstance(
      `${prefix}-cav-back`,
      this.shared.cavityProto,
      node,
      xWall + cheekSign * (cheekSliceW * 0.48),
      yMid,
      -0.034,
      cheekSliceW * 0.9,
      upperH * 0.9,
      0.036,
    );
    // Dark crimson recessed perimeter rim (#63080D / #8A0D12) framing the carved notch cleanly
    this.addGoreInstance(
      `${prefix}-rim-front`,
      this.shared.crimsonRimProto,
      node,
      xWall + cheekSign * 0.016,
      yMid,
      0.162,
      0.03,
      upperH * 0.94,
      0.056,
    );
    this.addGoreInstance(
      `${prefix}-rim-top`,
      this.shared.woundProtoDark,
      node,
      xWall + cheekSign * (cheekSliceW * 0.45),
      HEAD_H - 0.014,
      0.072,
      cheekSliceW * 0.88,
      0.024,
      0.22,
    );
    this.addGoreInstance(
      `${prefix}-rim-bot`,
      this.shared.woundProtoDark,
      node,
      xWall + cheekSign * (cheekSliceW * 0.45),
      splitY + 0.012,
      0.072,
      cheekSliceW * 0.88,
      0.024,
      0.22,
    );
    // Multi-tone torn cheek & temple muscle (#D85A64 outer transition + #F07882 inner tissue, strictly recessed!)
    this.addGoreInstance(
      `${prefix}-flesh-mid-1`,
      this.shared.fleshMidProto,
      node,
      xWall + cheekSign * 0.034,
      yMid - 0.042,
      0.075,
      0.048,
      0.11,
      0.125,
    );
    this.addGoreInstance(
      `${prefix}-flesh-mid-2`,
      this.shared.fleshMidProto,
      node,
      xWall + cheekSign * 0.036,
      yMid + 0.064,
      0.048,
      0.046,
      0.072,
      0.11,
    );
    this.addGoreInstance(
      `${prefix}-flesh-core`,
      this.shared.fleshProto,
      node,
      xWall + cheekSign * 0.044,
      yMid - 0.02,
      0.088,
      0.034,
      0.078,
      0.082,
    );
    // Varied ivory skull vault & fractured cheekbone fragments (#EDE6D6 + #D6CCB8, strictly inside x <= 0.205, z <= 0.175!)
    this.addGoreInstance(
      `${prefix}-skull-vault-deep`,
      this.shared.boneShadedProto,
      node,
      xWall + cheekSign * 0.038,
      yMid + 0.046,
      0.085,
      0.048,
      0.095,
      0.105,
    );
    this.addGoreInstance(
      `${prefix}-skull-vault-hi`,
      this.shared.boneProto,
      node,
      xWall + cheekSign * 0.048,
      yMid + 0.052,
      0.122,
      0.036,
      0.068,
      0.062,
    );
    this.addGoreInstance(
      `${prefix}-cheek-bone`,
      this.shared.boneProto,
      node,
      xWall + cheekSign * 0.048,
      yMid - 0.056,
      0.132,
      0.04,
      0.044,
      0.06,
    );
    this.addGoreInstance(
      `${prefix}-orbit-shard`,
      this.shared.boneShadedProto,
      node,
      xWall + cheekSign * 0.03,
      yMid + 0.008,
      0.145,
      0.032,
      0.042,
      0.038,
    );
    // Flush axis-aligned crimson moisture lining bottom carved edge (zero outward-jutting rotated cubes!)
    this.addGoreInstance(
      `${prefix}-blood-1`,
      this.shared.woundProtoBright,
      node,
      xWall + cheekSign * 0.056,
      yMid - 0.088,
      0.142,
      0.042,
      0.062,
      0.048,
    );
    this.addGoreInstance(
      `${prefix}-blood-2`,
      this.shared.woundProtoDark,
      node,
      xWall + cheekSign * 0.042,
      yMid - 0.1,
      0.078,
      0.046,
      0.05,
      0.072,
    );

    node.setEnabled(false);
    return node;
  }

  private buildNeckStumpNode(prefix: string): TransformNode {
    const node = new TransformNode(prefix, this.scene);
    node.parent = this.torsoPivot;
    node.position.set(0, 0.585, 0);

    // Glossy blood collar puddle + raw pink severed neck meat + protruding white spine bone
    this.addGoreInstance(
      `${prefix}-pool`,
      this.shared.woundProtoDark,
      node,
      0,
      0.015,
      0,
      0.3,
      0.035,
      0.22,
    );
    this.addGoreInstance(
      `${prefix}-flesh-1`,
      this.shared.fleshProto,
      node,
      -0.04,
      0.045,
      0.01,
      0.14,
      0.07,
      0.13,
      0.08,
      0.2,
      0,
    );
    this.addGoreInstance(
      `${prefix}-flesh-2`,
      this.shared.fleshProto,
      node,
      0.05,
      0.04,
      -0.02,
      0.12,
      0.06,
      0.11,
      -0.06,
      -0.25,
      0,
    );
    this.addGoreInstance(
      `${prefix}-spine`,
      this.shared.boneProto,
      node,
      0,
      0.078,
      -0.02,
      0.065,
      0.1,
      0.065,
    );
    this.addGoreInstance(
      `${prefix}-clot`,
      this.shared.woundProtoBright,
      node,
      0.02,
      0.052,
      0.06,
      0.09,
      0.055,
      0.075,
    );

    node.setEnabled(false);
    return node;
  }

  private buildTorsoGoreNode(prefix: string, carveSign: number): TransformNode {
    const node = new TransformNode(prefix, this.scene);
    node.parent = this.torsoPivot;
    const xMid = carveSign * 0.105;

    // Deep hollow #340205 recessed chest cavity (strictly inside torso profile z <= 0.125!)
    this.addGoreInstance(
      `${prefix}-cav`,
      this.shared.cavityProto,
      node,
      xMid,
      0.41,
      -0.038,
      0.25,
      0.32,
      0.036,
    );
    this.addGoreInstance(
      `${prefix}-cav-inner`,
      this.shared.cavityProto,
      node,
      -carveSign * 0.02,
      0.41,
      0.038,
      0.024,
      0.31,
      0.15,
    );
    // Multi-tone torn pectoral flesh (#D85A64 perimeter + #F07882 exposed muscle tissue, recessed!)
    this.addGoreInstance(
      `${prefix}-flesh-mid-1`,
      this.shared.fleshMidProto,
      node,
      xMid - carveSign * 0.058,
      0.315,
      0.028,
      0.105,
      0.125,
      0.07,
    );
    this.addGoreInstance(
      `${prefix}-flesh-mid-2`,
      this.shared.fleshMidProto,
      node,
      xMid + carveSign * 0.062,
      0.495,
      0.026,
      0.105,
      0.105,
      0.07,
    );
    this.addGoreInstance(
      `${prefix}-flesh-core-1`,
      this.shared.fleshProto,
      node,
      xMid - carveSign * 0.04,
      0.34,
      0.042,
      0.068,
      0.082,
      0.048,
    );
    this.addGoreInstance(
      `${prefix}-flesh-core-2`,
      this.shared.fleshProto,
      node,
      xMid + carveSign * 0.048,
      0.48,
      0.04,
      0.066,
      0.068,
      0.046,
    );
    // Varied fractured ivory ribs (#EDE6D6 + #D6CCB8) recessed cleanly inside chest front (z <= 0.095)
    const ribs: readonly { y: number; w: number; xOff: number; shaded: boolean }[] = [
      { y: 0.315, w: 0.195, xOff: -0.008, shaded: true },
      { y: 0.398, w: 0.215, xOff: 0.004, shaded: false },
      { y: 0.48, w: 0.175, xOff: -0.014, shaded: false },
    ];
    for (let r = 0; r < ribs.length; r += 1) {
      const rib = ribs[r];
      if (!rib) continue;
      this.addGoreInstance(
        `${prefix}-rib-${String(r)}`,
        rib.shaded ? this.shared.boneShadedProto : this.shared.boneProto,
        node,
        xMid + carveSign * rib.xOff,
        rib.y,
        0.074,
        rib.w,
        0.032,
        0.038,
      );
    }
    // Sternum cartilage bridge at inner carved wall
    this.addGoreInstance(
      `${prefix}-sternum`,
      this.shared.boneShadedProto,
      node,
      xMid - carveSign * 0.095,
      0.4,
      0.072,
      0.034,
      0.2,
      0.036,
    );
    // Recessed crimson clot & trickle strips seated cleanly inside the carved opening (z <= 0.118!)
    this.addGoreInstance(
      `${prefix}-blood-1`,
      this.shared.woundProtoBright,
      node,
      xMid + carveSign * 0.07,
      0.268,
      0.096,
      0.074,
      0.072,
      0.042,
    );
    this.addGoreInstance(
      `${prefix}-blood-2`,
      this.shared.woundProtoDark,
      node,
      xMid - carveSign * 0.052,
      0.262,
      0.098,
      0.068,
      0.065,
      0.042,
    );
    this.addGoreInstance(
      `${prefix}-blood-3`,
      this.shared.crimsonRimProto,
      node,
      xMid - carveSign * 0.048,
      0.54,
      0.088,
      0.095,
      0.052,
      0.048,
    );

    node.setEnabled(false);
    return node;
  }

  private buildShoulderStumpNode(prefix: string, sideSign: number): TransformNode {
    const node = new TransformNode(prefix, this.scene);
    node.parent = this.torsoPivot;
    node.position.set(sideSign * 0.245, 0.5, 0);

    // Glossy blood stump base + torn pink deltoid flesh + protruding humerus bone stub
    this.addGoreInstance(
      `${prefix}-blood`,
      this.shared.woundProtoDark,
      node,
      sideSign * 0.015,
      0,
      0,
      0.055,
      0.17,
      0.17,
    );
    this.addGoreInstance(
      `${prefix}-flesh`,
      this.shared.fleshProto,
      node,
      sideSign * 0.045,
      -0.01,
      0.01,
      0.065,
      0.12,
      0.12,
      0.2,
      0,
      0.15,
    );
    this.addGoreInstance(
      `${prefix}-bone`,
      this.shared.boneProto,
      node,
      sideSign * 0.085,
      -0.015,
      0,
      0.095,
      0.052,
      0.052,
    );

    node.setEnabled(false);
    return node;
  }

  private buildForearmGoreNode(prefix: string, elbowPivot: TransformNode): TransformNode {
    const node = new TransformNode(prefix, this.scene);
    node.parent = elbowPivot;

    // Central exposed ivory forearm bone shaft surrounded by shredded pink meat & blood (ref-03!)
    this.addGoreInstance(
      `${prefix}-bone`,
      this.shared.boneProto,
      node,
      0,
      -0.11,
      0,
      0.055,
      0.21,
      0.055,
    );
    this.addGoreInstance(
      `${prefix}-flesh-1`,
      this.shared.fleshProto,
      node,
      0.025,
      -0.065,
      0.025,
      0.1,
      0.085,
      0.095,
    );
    this.addGoreInstance(
      `${prefix}-flesh-2`,
      this.shared.fleshProto,
      node,
      -0.02,
      -0.155,
      -0.015,
      0.095,
      0.08,
      0.09,
    );
    this.addGoreInstance(
      `${prefix}-blood`,
      this.shared.woundProtoBright,
      node,
      -0.025,
      -0.105,
      0.035,
      0.09,
      0.11,
      0.07,
    );

    node.setEnabled(false);
    return node;
  }

  private buildShinGoreNode(
    prefix: string,
    kneePivot: TransformNode,
    sideSign: number,
  ): TransformNode {
    const node = new TransformNode(prefix, this.scene);
    node.parent = kneePivot;

    // Exposed tibia sliver & shredded crimson flesh on shin (ref-05!)
    this.addGoreInstance(
      `${prefix}-flesh`,
      this.shared.fleshProto,
      node,
      sideSign * 0.055,
      -0.1,
      0.065,
      0.09,
      0.13,
      0.08,
    );
    this.addGoreInstance(
      `${prefix}-bone`,
      this.shared.boneProto,
      node,
      sideSign * 0.06,
      -0.1,
      0.09,
      0.04,
      0.11,
      0.035,
    );
    this.addGoreInstance(
      `${prefix}-blood`,
      this.shared.woundProtoDark,
      node,
      sideSign * 0.03,
      -0.13,
      0.075,
      0.1,
      0.08,
      0.07,
    );

    node.setEnabled(false);
    return node;
  }

  private makeTempBox(
    name: string,
    width: number,
    height: number,
    depth: number,
    x: number,
    y: number,
    z: number,
    rotX = 0,
    rotY = 0,
    rotZ = 0,
  ): Mesh {
    const mesh = CreateBox(name, { width, height, depth }, this.scene);
    mesh.position.set(x, y, z);
    if (rotX !== 0 || rotY !== 0 || rotZ !== 0) {
      mesh.rotation.set(rotX, rotY, rotZ);
    }
    return mesh;
  }

  private makeColoredBox(
    name: string,
    width: number,
    height: number,
    depth: number,
    x: number,
    y: number,
    z: number,
    hex: string,
    rotX = 0,
    rotY = 0,
    rotZ = 0,
  ): Mesh {
    const mesh = this.makeTempBox(name, width, height, depth, x, y, z, rotX, rotY, rotZ);
    applyVertexColorHex(mesh, hex);
    return mesh;
  }

  private collectHeadgearBoxes(
    prefix: string,
    patron: PatronEntity,
    headW: number,
    headH: number,
    headD: number,
    hairHex: string,
    accentHex: string,
    darkHex: string,
    out: Mesh[],
  ): void {
    const style = patron.palette.hairStyle;
    if (style === "short") {
      // Sculpted stepped pompadour / biker sweep + back + sideburns
      out.push(
        this.makeColoredBox(
          `${prefix}-hair-top`,
          headW + 0.03,
          0.1,
          headD + 0.04,
          0,
          headH + 0.035,
          -0.01,
          hairHex,
        ),
        this.makeColoredBox(
          `${prefix}-hair-quiff`,
          headW * 0.72,
          0.075,
          0.14,
          0,
          headH + 0.09,
          headD * 0.34,
          hairHex,
        ),
        this.makeColoredBox(
          `${prefix}-hair-back`,
          headW + 0.03,
          0.29,
          0.09,
          0,
          headH * 0.64,
          -headD * 0.5 - 0.01,
          hairHex,
        ),
      );
    } else if (style === "mohawk") {
      // Multi-stepped spiked voxel mohawk crest
      out.push(
        this.makeColoredBox(
          `${prefix}-hair-mohawk`,
          0.11,
          0.22,
          headD + 0.05,
          0,
          headH + 0.09,
          -0.01,
          hairHex,
        ),
        this.makeColoredBox(
          `${prefix}-hair-mohawk-mid`,
          0.09,
          0.13,
          0.32,
          0,
          headH + 0.2,
          0.01,
          accentHex,
        ),
        this.makeColoredBox(
          `${prefix}-hair-mohawk-front`,
          0.075,
          0.09,
          0.14,
          0,
          headH + 0.27,
          0.09,
          accentHex,
        ),
      );
    } else if (style === "ponytail") {
      out.push(
        this.makeColoredBox(
          `${prefix}-hair-top`,
          headW + 0.03,
          0.1,
          headD + 0.03,
          0,
          headH + 0.03,
          -0.01,
          hairHex,
        ),
        this.makeColoredBox(
          `${prefix}-hair-back`,
          headW + 0.03,
          0.34,
          0.08,
          0,
          headH * 0.56,
          -headD * 0.5 - 0.02,
          hairHex,
        ),
        this.makeColoredBox(
          `${prefix}-hair-band`,
          0.15,
          0.05,
          0.12,
          0,
          headH * 0.42,
          -headD * 0.5 - 0.06,
          accentHex,
        ),
        this.makeColoredBox(
          `${prefix}-hair-tail`,
          0.13,
          0.34,
          0.11,
          0,
          headH * 0.22,
          -headD * 0.5 - 0.095,
          hairHex,
          0.26,
          0,
          0,
        ),
      );
    } else if (style === "bandana") {
      out.push(
        this.makeColoredBox(
          `${prefix}-bandana`,
          headW + 0.045,
          0.13,
          headD + 0.045,
          0,
          headH - 0.04,
          0,
          accentHex,
        ),
        this.makeColoredBox(
          `${prefix}-bandana-top`,
          headW + 0.02,
          0.07,
          headD + 0.02,
          0,
          headH + 0.045,
          0,
          accentHex,
        ),
        this.makeColoredBox(
          `${prefix}-bandana-knot`,
          0.11,
          0.09,
          0.08,
          0,
          headH * 0.84,
          -headD * 0.5 - 0.03,
          accentHex,
        ),
        this.makeColoredBox(
          `${prefix}-bandana-tl`,
          0.07,
          0.22,
          0.04,
          -0.06,
          headH * 0.62,
          -headD * 0.5 - 0.045,
          accentHex,
          0.32,
          0,
          -0.2,
        ),
        this.makeColoredBox(
          `${prefix}-bandana-tr`,
          0.07,
          0.22,
          0.04,
          0.06,
          headH * 0.62,
          -headD * 0.5 - 0.045,
          accentHex,
          0.32,
          0,
          0.2,
        ),
      );
    } else if (style === "cap") {
      out.push(
        this.makeColoredBox(
          `${prefix}-cap-crown`,
          headW + 0.04,
          0.15,
          headD + 0.04,
          0,
          headH + 0.025,
          0,
          accentHex,
        ),
        this.makeColoredBox(
          `${prefix}-cap-patch`,
          0.16,
          0.09,
          0.02,
          0,
          headH + 0.03,
          headD * 0.5 + 0.024,
          "#EAE6DC",
        ),
        this.makeColoredBox(
          `${prefix}-cap-brim`,
          headW + 0.04,
          0.045,
          0.23,
          0,
          headH - 0.03,
          headD * 0.5 + 0.095,
          darkHex,
        ),
      );
    } else if (style === "beanie") {
      out.push(
        this.makeColoredBox(
          `${prefix}-beanie-cuff`,
          headW + 0.055,
          0.1,
          headD + 0.055,
          0,
          headH - 0.02,
          0,
          accentHex,
        ),
        this.makeColoredBox(
          `${prefix}-beanie-top`,
          headW - 0.02,
          0.13,
          headD - 0.02,
          0,
          headH + 0.085,
          -0.01,
          accentHex,
        ),
        this.makeColoredBox(
          `${prefix}-beanie-pom`,
          0.12,
          0.09,
          0.12,
          0,
          headH + 0.165,
          -0.01,
          hairHex,
        ),
      );
    } else if (style === "afro") {
      // Iconic 1978 Disco multi-tiered stair-stepped blocky afro (ref-04!)
      out.push(
        this.makeColoredBox(
          `${prefix}-afro-core`,
          headW + 0.24,
          0.34,
          headD + 0.24,
          0,
          headH + 0.08,
          -0.025,
          hairHex,
        ),
        this.makeColoredBox(
          `${prefix}-afro-sides`,
          headW + 0.32,
          0.22,
          headD + 0.14,
          0,
          headH + 0.045,
          -0.025,
          hairHex,
        ),
        this.makeColoredBox(
          `${prefix}-afro-back-drop`,
          headW + 0.2,
          0.22,
          0.14,
          0,
          headH * 0.62,
          -headD * 0.5 - 0.07,
          hairHex,
        ),
        this.makeColoredBox(
          `${prefix}-afro-mid-step`,
          headW + 0.18,
          0.12,
          headD + 0.18,
          0,
          headH + 0.24,
          -0.02,
          hairHex,
        ),
        this.makeColoredBox(
          `${prefix}-afro-crown`,
          headW + 0.06,
          0.09,
          headD + 0.06,
          0,
          headH + 0.33,
          -0.02,
          hairHex,
        ),
      );
    } else if (style === "guard-cap") {
      // Peaked Prison Officer cap with gold eagle/shield insignia + glossy visor (ref-07!)
      const capHex = "#1C263B";
      out.push(
        this.makeColoredBox(
          `${prefix}-gcap-band`,
          headW + 0.055,
          0.06,
          headD + 0.055,
          0,
          headH - 0.01,
          -0.005,
          darkHex,
        ),
        this.makeColoredBox(
          `${prefix}-gcap-crown`,
          headW + 0.05,
          0.11,
          headD + 0.05,
          0,
          headH + 0.045,
          -0.01,
          capHex,
        ),
        this.makeColoredBox(
          `${prefix}-gcap-top`,
          headW + 0.12,
          0.075,
          headD + 0.12,
          0,
          headH + 0.12,
          -0.01,
          capHex,
        ),
        this.makeColoredBox(
          `${prefix}-gcap-visor`,
          headW + 0.05,
          0.042,
          0.2,
          0,
          headH - 0.025,
          headD * 0.5 + 0.085,
          darkHex,
        ),
        this.makeColoredBox(
          `${prefix}-gcap-badge`,
          0.085,
          0.085,
          0.032,
          0,
          headH + 0.06,
          headD * 0.5 + 0.036,
          accentHex,
        ),
      );
    }

    // Signature chunky biker / disco sunglasses (with distinct twin voxel lenses + bridge!)
    if (patron.palette.hasShades) {
      const shadesHex = patron.archetype === "boss" ? "#2B080A" : darkHex;
      const lensHex = patron.archetype === "boss" ? "#660E14" : "#111318";
      out.push(
        this.makeColoredBox(
          `${prefix}-shades-frame`,
          headW + 0.024,
          0.042,
          0.038,
          0,
          headH * 0.62,
          headD * 0.5 + 0.018,
          shadesHex,
        ),
        this.makeColoredBox(
          `${prefix}-shades-lens-l`,
          0.16,
          0.088,
          0.042,
          -0.11,
          headH * 0.575,
          headD * 0.5 + 0.02,
          lensHex,
        ),
        this.makeColoredBox(
          `${prefix}-shades-lens-r`,
          0.16,
          0.088,
          0.042,
          0.11,
          headH * 0.575,
          headD * 0.5 + 0.02,
          lensHex,
        ),
        this.makeColoredBox(
          `${prefix}-shades-t-l`,
          0.03,
          0.04,
          headD * 0.55,
          -(headW * 0.5 + 0.012),
          headH * 0.59,
          headD * 0.22,
          shadesHex,
        ),
        this.makeColoredBox(
          `${prefix}-shades-t-r`,
          0.03,
          0.04,
          headD * 0.55,
          headW * 0.5 + 0.012,
          headH * 0.59,
          headD * 0.22,
          shadesHex,
        ),
      );
    }
  }

  private buildWoundVoxels(prefix: string, cheekSign: number, torsoCarveSign: number): void {
    // Keep indices 0..9 aligned with unit test assertions (wound-6 is leftArm threshold 1).
    // Every slot is axis-aligned and strictly recessed/flush inside its body silhouette
    // (never jutting outward as pasted uniform red cubes or floating over carved voids!).
    const specs: readonly {
      readonly zone: "head" | "torso" | "leftArm" | "rightArm";
      readonly parent: TransformNode;
      readonly pos: readonly [number, number, number];
      readonly scale: readonly [number, number, number];
      readonly proto: Mesh;
      readonly threshold: number;
    }[] = [
      {
        zone: "head",
        parent: this.headPivot,
        pos: [-cheekSign * 0.207, 0.32, 0.06],
        scale: [0.028, 0.066, 0.062],
        proto: this.shared.fleshMidProto,
        threshold: 1,
      },
      {
        zone: "head",
        parent: this.headPivot,
        pos: [-cheekSign * 0.14, 0.25, -0.197],
        scale: [0.072, 0.06, 0.028],
        proto: this.shared.woundProtoDark,
        threshold: 2,
      },
      {
        zone: "head",
        parent: this.headPivot,
        pos: [-cheekSign * 0.11, 0.427, -0.05],
        scale: [0.068, 0.028, 0.068],
        proto: this.shared.crimsonRimProto,
        threshold: 3,
      },
      {
        zone: "torso",
        parent: this.torsoPivot,
        pos: [-torsoCarveSign * 0.13, 0.38, 0.118],
        scale: [0.078, 0.068, 0.026],
        proto: this.shared.woundProtoDark,
        threshold: 1,
      },
      {
        zone: "torso",
        parent: this.torsoPivot,
        pos: [torsoCarveSign * 0.1, 0.155, 0.118],
        scale: [0.082, 0.064, 0.026],
        proto: this.shared.fleshMidProto,
        threshold: 2,
      },
      {
        zone: "torso",
        parent: this.torsoPivot,
        pos: [0.0, 0.34, -0.118],
        scale: [0.09, 0.076, 0.026],
        proto: this.shared.crimsonRimProto,
        threshold: 3,
      },
      {
        zone: "leftArm",
        parent: this.armLeftPivot,
        pos: [-0.071, -0.15, 0.02],
        scale: [0.026, 0.068, 0.064],
        proto: this.shared.woundProtoDark,
        threshold: 1,
      },
      {
        zone: "leftArm",
        parent: this.elbowLeftPivot,
        pos: [-0.01, -0.11, 0.064],
        scale: [0.058, 0.068, 0.024],
        proto: this.shared.fleshMidProto,
        threshold: 2,
      },
      {
        zone: "rightArm",
        parent: this.armRightPivot,
        pos: [0.071, -0.15, 0.02],
        scale: [0.026, 0.068, 0.064],
        proto: this.shared.woundProtoDark,
        threshold: 1,
      },
      {
        zone: "rightArm",
        parent: this.elbowRightPivot,
        pos: [0.01, -0.11, 0.064],
        scale: [0.058, 0.068, 0.024],
        proto: this.shared.fleshMidProto,
        threshold: 2,
      },
    ];

    for (let i = 0; i < specs.length; i += 1) {
      const s = specs[i];
      if (!s) continue;
      const cube = s.proto.createInstance(`${prefix}-wound-${String(i)}`);
      cube.parent = s.parent;
      cube.position.set(s.pos[0], s.pos[1], s.pos[2]);
      cube.scaling.set(s.scale[0], s.scale[1], s.scale[2]);
      cube.isPickable = false;
      cube.setEnabled(false);
      this.meshes.push(cube);
      this.woundSlots.push({ mesh: cube, zone: s.zone, threshold: s.threshold });
    }
  }

  /**
   * Resets an existing rig in place for a same-level restart without disposing/rebuilding
   * GPU geometries, materials, or face DynamicTextures.
   */
  resetForPatron(
    patron: PatronEntity,
    catalog: BarModelCatalog,
    elapsedSec: number,
    brawlActive: boolean,
  ): void {
    if (this.disposed) {
      return;
    }
    this.lastFace = null;
    this.lastHeadBloodStage = -1;
    this.lastBloodTintBucket = -1;
    this.lastZoneHitsTotal = -1;
    this.lastHitFlashActive = false;
    this.lastWindupActive = false;
    this.lastBossPhase2Active = false;
    this.settledKoPoseApplied = false;
    this.lastRootX = Number.NaN;
    this.lastRootY = Number.NaN;
    this.lastRootZ = Number.NaN;
    this.lastRootYaw = Number.NaN;

    // Restore intact silhouette & hide all carved gore cores/stumps
    this.lastJawCarved = false;
    this.lastCheekCarved = false;
    this.lastTorsoCarved = false;
    this.lastSeveredHead = false;
    this.lastSeveredLeftArm = false;
    this.lastSeveredRightArm = false;
    this.lastLeftForearmStripped = false;
    this.lastRightForearmStripped = false;
    this.lastLeftLegCarved = false;
    this.lastRightLegCarved = false;

    this.headPivot.setEnabled(true);
    this.syncHeadCarveMeshes(false, false);
    this.headJawGoreNode.setEnabled(false);
    this.headCheekGoreNode.setEnabled(false);
    this.neckStumpNode.setEnabled(false);

    this.torsoIntactMesh?.setEnabled(true);
    this.torsoDamagedMesh?.setEnabled(false);
    this.torsoGoreCoreNode.setEnabled(false);

    this.armLeftPivot.setEnabled(true);
    this.armRightPivot.setEnabled(true);
    this.armLeftStumpNode.setEnabled(false);
    this.armRightStumpNode.setEnabled(false);
    this.forearmLeftIntactMesh?.setEnabled(true);
    this.fistLeftStrippedMesh?.setEnabled(false);
    this.forearmLeftGoreNode.setEnabled(false);
    this.forearmRightIntactMesh?.setEnabled(true);
    this.fistRightStrippedMesh?.setEnabled(false);
    this.forearmRightGoreNode.setEnabled(false);
    this.shinLeftGoreNode.setEnabled(false);
    this.shinRightGoreNode.setEnabled(false);

    this.bodyMat.diffuseColor.copyFrom(WHITE_COLOR);
    this.bodyMat.emissiveColor.copyFrom(BLACK_COLOR);
    for (const slot of this.woundSlots) {
      slot.mesh.setEnabled(false);
    }

    this.update(patron, catalog, elapsedSec, brawlActive);
  }

  private syncHeadCarveMeshes(jawCarved: boolean, cheekCarved: boolean): void {
    const anyHeadCarved = jawCarved || cheekCarved;
    this.headIntactMesh?.setEnabled(!anyHeadCarved);
    this.headCoreMesh?.setEnabled(anyHeadCarved);
    this.headJawMesh?.setEnabled(anyHeadCarved && !jawCarved);
    this.headCheekMesh?.setEnabled(anyHeadCarved && !cheekCarved);

    this.faceFullPlane?.setEnabled(!anyHeadCarved);
    this.faceUpperPlane?.setEnabled(jawCarved && !cheekCarved);
    this.faceUpperCheekClippedPlane?.setEnabled(cheekCarved);
    this.faceLowerPlane?.setEnabled(!jawCarved && cheekCarved);
  }

  syncWeaponModel(weaponId: WeaponId, catalog: BarModelCatalog): void {
    const modelLoaded = weaponId !== "fists" && catalog.isLoaded(weaponId);
    if (weaponId === this.currentWeaponId && this.weaponUsingCompiledModel === modelLoaded) {
      return;
    }

    this.clearHeldWeapon();
    this.currentWeaponId = weaponId;
    this.weaponUsingCompiledModel = false;

    if (weaponId === "fists") {
      return;
    }

    const grip = ENEMY_WEAPON_GRIPS[weaponId];
    const inst = catalog.instantiate(weaponId, {
      namePrefix: `fighter-${this.patronId}-wp-${weaponId}`,
      maxSimultaneousLights: FIGHTER_MAX_LIGHTS,
    });
    if (inst) {
      inst.root.parent = this.weaponMount;
      inst.root.position.set(grip.posX, grip.posY, grip.posZ);
      inst.root.rotation.set(grip.rotX, grip.rotY, grip.rotZ);
      inst.root.scaling.setAll(grip.scale);
      this.weaponInstance = inst;
      this.weaponUsingCompiledModel = true;
    } else {
      catalog.ensureModelLoaded(weaponId);
      const fallback = createFallbackWeaponMesh(
        this.shared.fallbackWeaponProto,
        weaponId,
        `fighter-${this.patronId}`,
      );
      fallback.parent = this.weaponMount;
      fallback.rotation.set(grip.rotX, grip.rotY, grip.rotZ);
      this.weaponFallbackMesh = fallback;
    }
  }

  private clearHeldWeapon(): void {
    if (this.weaponInstance) {
      this.weaponInstance.dispose();
      this.weaponInstance = null;
    }
    if (this.weaponFallbackMesh) {
      this.weaponFallbackMesh.dispose();
      this.weaponFallbackMesh = null;
    }
  }

  update(
    patron: PatronEntity,
    catalog: BarModelCatalog,
    elapsedSec: number,
    brawlActive: boolean,
    distSqToCamera = 0,
    faceRepaintBudget?: FaceRepaintBudget,
  ): void {
    if (this.disposed) {
      return;
    }

    // 1. World transform (skip dirtying transforms on stationary/settled bodies)
    if (patron.x !== this.lastRootX || patron.y !== this.lastRootY || patron.z !== this.lastRootZ) {
      this.root.position.set(patron.x, patron.y, patron.z);
      this.lastRootX = patron.x;
      this.lastRootY = patron.y;
      this.lastRootZ = patron.z;
    }
    if (patron.yaw !== this.lastRootYaw) {
      this.root.rotation.y = patron.yaw;
      this.lastRootYaw = patron.yaw;
    }

    // 2. Held weapon sync
    this.syncWeaponModel(patron.weaponId, catalog);

    // 3. Progressive blood staining, silhouette voxel carving, severing & hit-flash visuals
    this.syncDamageVisuals(patron, distSqToCamera, faceRepaintBudget);

    // 4. Articulated elbow/knee pose animation
    this.updatePose(patron, elapsedSec, brawlActive);
  }

  private syncDamageVisuals(
    patron: PatronEntity,
    distSqToCamera = 0,
    faceRepaintBudget?: FaceRepaintBudget,
  ): void {
    const contract: FighterDamageContract = patron;
    const headHits = contract.zoneHits.head ?? 0;
    const torsoHits = contract.zoneHits.torso ?? 0;
    const leftArmHits = contract.zoneHits.leftArm ?? 0;
    const rightArmHits = contract.zoneHits.rightArm ?? 0;
    const legHits = contract.zoneHits.legs ?? 0;

    // 1. Budgeted no-mipmap DynamicTexture face repaint (defers multi-hit overflow cleanly across frames)
    const headBloodStage = Math.min(
      4,
      headHits + (patron.bloodLevel >= 0.7 ? 2 : patron.bloodLevel >= 0.35 ? 1 : 0),
    );
    if (this.faceTexture) {
      const decision = evaluateFighterFaceRepaint(
        this.lastFace,
        this.lastHeadBloodStage,
        patron.face,
        headBloodStage,
        distSqToCamera,
        faceRepaintBudget,
      );
      if (decision === "paint") {
        paintVoxelFace(
          this.faceTexture,
          this.paletteSkinHex,
          this.paletteHairHex,
          patron.face,
          this.hasBeard,
          headBloodStage,
          this.seed,
        );
        this.lastFace = patron.face;
        this.lastHeadBloodStage = headBloodStage;
        this.faceRepaintCount += 1;
      }
    }

    // 2. True Silhouette-Altering Voxel Gore Carving & Limb Severing (dirty-checked!)
    const severedHead = contract.severedHead === true;
    if (severedHead !== this.lastSeveredHead) {
      this.lastSeveredHead = severedHead;
      this.headPivot.setEnabled(!severedHead);
      this.neckStumpNode.setEnabled(severedHead);
    }

    const jawCarved = !severedHead && (contract.jawCarved === true || headHits >= 2);
    const cheekCarved =
      !severedHead &&
      (headHits >= 3 ||
        (headHits >= 1 && patron.bloodLevel >= 0.55) ||
        (jawCarved && headHits >= 2));
    if (jawCarved !== this.lastJawCarved || cheekCarved !== this.lastCheekCarved) {
      this.lastJawCarved = jawCarved;
      this.lastCheekCarved = cheekCarved;
      this.syncHeadCarveMeshes(jawCarved, cheekCarved);
      this.headJawGoreNode.setEnabled(jawCarved);
      this.headCheekGoreNode.setEnabled(cheekCarved);
    }

    const torsoCarved = contract.torsoCarved === true || torsoHits >= 2;
    if (torsoCarved !== this.lastTorsoCarved) {
      this.lastTorsoCarved = torsoCarved;
      this.torsoIntactMesh?.setEnabled(!torsoCarved);
      this.torsoDamagedMesh?.setEnabled(torsoCarved);
      this.torsoGoreCoreNode.setEnabled(torsoCarved);
    }

    const severedLeftArm = contract.severedLeftArm === true;
    if (severedLeftArm !== this.lastSeveredLeftArm) {
      this.lastSeveredLeftArm = severedLeftArm;
      this.armLeftPivot.setEnabled(!severedLeftArm);
      this.armLeftStumpNode.setEnabled(severedLeftArm);
    }

    const severedRightArm = contract.severedRightArm === true;
    if (severedRightArm !== this.lastSeveredRightArm) {
      this.lastSeveredRightArm = severedRightArm;
      this.armRightPivot.setEnabled(!severedRightArm);
      this.armRightStumpNode.setEnabled(severedRightArm);
    }

    const leftForearmStripped = !severedLeftArm && leftArmHits >= 2;
    if (leftForearmStripped !== this.lastLeftForearmStripped) {
      this.lastLeftForearmStripped = leftForearmStripped;
      this.forearmLeftIntactMesh?.setEnabled(!leftForearmStripped);
      this.fistLeftStrippedMesh?.setEnabled(leftForearmStripped);
      this.forearmLeftGoreNode.setEnabled(leftForearmStripped);
    }

    const rightForearmStripped = !severedRightArm && rightArmHits >= 2;
    if (rightForearmStripped !== this.lastRightForearmStripped) {
      this.lastRightForearmStripped = rightForearmStripped;
      this.forearmRightIntactMesh?.setEnabled(!rightForearmStripped);
      this.fistRightStrippedMesh?.setEnabled(rightForearmStripped);
      this.forearmRightGoreNode.setEnabled(rightForearmStripped);
    }

    const leftLegCarved = legHits >= 2;
    if (leftLegCarved !== this.lastLeftLegCarved) {
      this.lastLeftLegCarved = leftLegCarved;
      this.shinLeftGoreNode.setEnabled(leftLegCarved);
    }

    const rightLegCarved = legHits >= 3;
    if (rightLegCarved !== this.lastRightLegCarved) {
      this.lastRightLegCarved = rightLegCarved;
      this.shinRightGoreNode.setEnabled(rightLegCarved);
    }

    // 3. Stain fighter subtly in quantized buckets so outfits stay crisp & legible
    const tintBucket = Math.round(patron.bloodLevel * 10);
    const tintChanged = tintBucket !== this.lastBloodTintBucket;
    if (tintChanged) {
      this.lastBloodTintBucket = tintBucket;
      const ratio = tintBucket / 10;
      Color3.LerpToRef(WHITE_COLOR, BLOOD_TINT_TARGET, ratio * 0.16, this.bodyMat.diffuseColor);
    }

    // 4. Track zoneHits independently of bloodLevel buckets so limb wounds reveal reliably
    const zoneHitsTotal = headHits + torsoHits + leftArmHits + rightArmHits + legHits;
    if (tintChanged || zoneHitsTotal !== this.lastZoneHitsTotal) {
      this.lastZoneHitsTotal = zoneHitsTotal;
      for (const slot of this.woundSlots) {
        const hits = patron.zoneHits[slot.zone];
        const byRatio =
          (slot.zone === "head" || slot.zone === "torso") &&
          patron.bloodLevel >= slot.threshold * 0.32;
        slot.mesh.setEnabled(hits >= slot.threshold || byRatio);
      }
    }

    // 5. Hit flash, windup telegraph & Boss Phase 2 emissive glow
    const flashActive = patron.hitFlashTimer > 0;
    const windupActive = !flashActive && contract.state === "windup";
    const bossPhase2Active =
      !flashActive && !windupActive && this.isBoss && contract.bossPhase === 2;
    if (
      flashActive !== this.lastHitFlashActive ||
      windupActive !== this.lastWindupActive ||
      bossPhase2Active !== this.lastBossPhase2Active
    ) {
      this.lastHitFlashActive = flashActive;
      this.lastWindupActive = windupActive;
      this.lastBossPhase2Active = bossPhase2Active;
      const emissive = flashActive
        ? HIT_FLASH_EMISSIVE
        : windupActive
          ? WINDUP_EMISSIVE
          : bossPhase2Active
            ? BOSS_PHASE2_EMISSIVE
            : BLACK_COLOR;
      this.bodyMat.emissiveColor.copyFrom(emissive);
    }
  }

  private updatePose(patron: PatronEntity, elapsedSec: number, brawlActive: boolean): void {
    const contract: FighterDamageContract = patron;
    const state = contract.state;
    const phase = elapsedSec + patron.index * 0.9;

    // 1. Permanent KO ("downed") — 3 varied directional ragdoll-like sprawl poses
    if (state === "downed") {
      const isSettled =
        patron.koProgress >= 1 &&
        patron.grounded &&
        Math.abs(patron.vx) < 0.01 &&
        Math.abs(patron.vy) < 0.01 &&
        Math.abs(patron.vz) < 0.01;
      if (this.settledKoPoseApplied && isSettled) {
        return;
      }

      const k = Math.min(1, patron.koProgress);
      const eased = 1 - (1 - k) * (1 - k);
      const fallStyle = contract.knockoutFallStyle ?? ((patron.index % 3) as 0 | 1 | 2);
      const hitRightDot =
        patron.lastHitDirX * Math.cos(patron.yaw) - patron.lastHitDirZ * Math.sin(patron.yaw);
      const sideSign =
        Math.abs(hitRightDot) > 0.15
          ? hitRightDot >= 0
            ? -1
            : 1
          : patron.index % 2 === 0
            ? 1
            : -1;

      if (fallStyle === 1) {
        // Sideways crumple aligned to knockback direction: slumped onto hip/shoulder with bent knees
        this.bodyPivot.position.set(-sideSign * 0.16 * eased, 0.22 * eased, -0.08 * eased);
        this.bodyPivot.rotation.set(
          -0.24 * eased,
          sideSign * 0.15 * eased,
          sideSign * 1.48 * eased,
        );
        this.torsoPivot.rotation.set(0.18 * eased, 0, sideSign * 0.12 * eased);
        this.headPivot.rotation.set(
          0.16 * eased,
          -sideSign * 0.35 * eased,
          -sideSign * 0.25 * eased,
        );
        this.armLeftPivot.rotation.set(-0.75 * eased, 0.2 * eased, 0.45 * eased);
        this.elbowLeftPivot.rotation.set(-0.95 * eased, 0, 0);
        this.armRightPivot.rotation.set(-0.55 * eased, -0.25 * eased, -0.65 * eased);
        this.elbowRightPivot.rotation.set(-0.85 * eased, 0, 0);
        this.legLeftPivot.rotation.set(-0.52 * eased, 0, 0.12 * eased);
        this.kneeLeftPivot.rotation.set(1.05 * eased, 0, 0);
        this.legRightPivot.rotation.set(-0.26 * eased, 0, -0.14 * eased);
        this.kneeRightPivot.rotation.set(0.68 * eased, 0, 0);
      } else if (fallStyle === 2) {
        // Face-down forward slump: pitched forward onto chest with bent knee & arms splayed
        this.bodyPivot.position.set(0, 0.18 * eased, 0.28 * eased);
        this.bodyPivot.rotation.set(Math.PI * 0.48 * eased, 0, sideSign * 0.16 * eased);
        this.torsoPivot.rotation.set(0.08 * eased, sideSign * 0.12 * eased, 0);
        this.headPivot.rotation.set(-0.18 * eased, sideSign * 0.65 * eased, 0);
        this.armLeftPivot.rotation.set(-2.25 * eased, 0.15 * eased, 0.55 * eased);
        this.elbowLeftPivot.rotation.set(-0.62 * eased, 0, 0);
        this.armRightPivot.rotation.set(-2.05 * eased, -0.15 * eased, -0.78 * eased);
        this.elbowRightPivot.rotation.set(-0.48 * eased, 0, 0);
        this.legLeftPivot.rotation.set(0.08 * eased, 0, 0.22 * eased);
        this.kneeLeftPivot.rotation.set(0.75 * eased, 0, 0);
        this.legRightPivot.rotation.set(-0.06 * eased, 0, -0.25 * eased);
        this.kneeRightPivot.rotation.set(0.32 * eased, 0, 0);
      } else {
        // Classic backward flat sprawl (splayed elbows, one bent knee, lolled head)
        this.bodyPivot.position.set(0, 0.16 * eased, -0.32 * eased);
        this.bodyPivot.rotation.set(-Math.PI * 0.5 * eased, 0, sideSign * 0.18 * eased);
        this.torsoPivot.rotation.set(0, 0, 0);
        this.headPivot.rotation.set(0.15 * eased, ((patron.index % 3) - 1) * 0.35 * eased, 0);
        this.armLeftPivot.rotation.set(-0.3 * eased, 0, 0.95 * eased);
        this.elbowLeftPivot.rotation.set(-0.38 * eased, 0, 0);
        this.armRightPivot.rotation.set(-0.4 * eased, 0, -1.05 * eased);
        this.elbowRightPivot.rotation.set(-0.62 * eased, 0, 0);
        this.legLeftPivot.rotation.set(-0.18 * eased, 0, 0.24 * eased);
        this.kneeLeftPivot.rotation.set(0.58 * eased, 0, 0);
        this.legRightPivot.rotation.set(0.08 * eased, 0, -0.28 * eased);
        this.kneeRightPivot.rotation.set(0.16 * eased, 0, 0);
      }

      this.settledKoPoseApplied = isSettled;
      return;
    }

    this.settledKoPoseApplied = false;

    // 2. Temporary Knockdown ("knocked_down" — curled & writhing, ready for ground-pound finisher!)
    if (state === "knocked_down") {
      const writhe = Math.sin(elapsedSec * 7.5 + patron.index * 1.4);
      this.bodyPivot.position.set(0, 0.22, -0.24);
      this.bodyPivot.rotation.set(-1.42, 0, writhe * 0.08);
      this.torsoPivot.rotation.set(0.22, writhe * 0.12, 0);
      this.headPivot.rotation.set(0.32, -writhe * 0.22, 0);
      this.armLeftPivot.rotation.set(-0.85, 0.3, 0.35);
      this.elbowLeftPivot.rotation.set(-1.15 + writhe * 0.14, 0, 0);
      this.armRightPivot.rotation.set(-0.85, -0.3, -0.35);
      this.elbowRightPivot.rotation.set(-1.1 - writhe * 0.14, 0, 0);
      this.legLeftPivot.rotation.set(-0.62, 0, 0.16);
      this.kneeLeftPivot.rotation.set(1.22 + writhe * 0.12, 0, 0);
      this.legRightPivot.rotation.set(-0.48, 0, -0.18);
      this.kneeRightPivot.rotation.set(0.95 - writhe * 0.12, 0, 0);
      return;
    }

    this.bodyPivot.position.set(0, 0, 0);
    this.bodyPivot.rotation.set(0, 0, 0);

    // 3. Staggered Recoil (arched back, knees buckled, forearms flung wide!)
    if (state === "staggered") {
      const wobble = Math.sin(elapsedSec * 16 + patron.index) * 0.18;
      this.bodyPivot.position.y = -0.05;
      this.torsoPivot.rotation.set(-0.34, wobble, wobble * 0.5);
      this.headPivot.rotation.set(-0.32, -wobble * 1.2, 0);
      this.armLeftPivot.rotation.set(-0.85, 0, 0.72);
      this.elbowLeftPivot.rotation.set(-0.62, 0, 0);
      this.armRightPivot.rotation.set(-0.92, 0, -0.72);
      this.elbowRightPivot.rotation.set(-0.58, 0, 0);
      this.legLeftPivot.rotation.set(-0.24, 0, 0.08);
      this.kneeLeftPivot.rotation.set(0.46, 0, 0);
      this.legRightPivot.rotation.set(0.14, 0, -0.08);
      this.kneeRightPivot.rotation.set(0.32, 0, 0);
      return;
    }

    // 4. Defensive Blocking Guard (crossed bent forearms protecting face + crouched knees)
    if (state === "blocking") {
      this.bodyPivot.position.y = -0.06;
      this.torsoPivot.rotation.set(0.16, -0.12, 0);
      this.headPivot.rotation.set(-0.1, 0.1, 0);
      this.armLeftPivot.rotation.set(-0.98, 0.45, 0.18);
      this.elbowLeftPivot.rotation.set(-1.38, 0, 0.36);
      this.armRightPivot.rotation.set(-1.05, -0.42, -0.18);
      this.elbowRightPivot.rotation.set(-1.32, 0, -0.34);
      this.legLeftPivot.rotation.set(-0.28, 0, 0.06);
      this.kneeLeftPivot.rotation.set(0.46, 0, 0);
      this.legRightPivot.rotation.set(0.12, 0, -0.06);
      this.kneeRightPivot.rotation.set(0.34, 0, 0);
      return;
    }

    const isShotgun = patron.weaponId === "shotgun";
    const isPistol = patron.weaponId === "pistol";

    // 5. Strike Windup / Firearm Aim Telegraph (clear read for Timed Parry!)
    if (state === "windup") {
      const tremble = Math.sin(elapsedSec * 28) * 0.05;
      if (isShotgun || isPistol) {
        // Steady firearm aim windup!
        this.bodyPivot.position.y = -0.03;
        this.torsoPivot.rotation.set(0.06, isShotgun ? -0.32 : -0.18, 0);
        this.headPivot.rotation.set(0.02, isShotgun ? 0.28 : 0.16, 0);
        this.armRightPivot.rotation.set(-1.46 + tremble * 0.4, 0.06, -0.06);
        this.elbowRightPivot.rotation.set(isShotgun ? -0.34 : -0.14, 0, 0);
        this.armLeftPivot.rotation.set(
          isShotgun ? -1.18 : -1.05,
          isShotgun ? 0.62 : 0.42,
          isShotgun ? 0.24 : 0.18,
        );
        this.elbowLeftPivot.rotation.set(isShotgun ? -0.68 : -0.58, 0, 0);
        this.legLeftPivot.rotation.set(-0.22, 0, 0);
        this.kneeLeftPivot.rotation.set(0.32, 0, 0);
        this.legRightPivot.rotation.set(0.18, 0, 0);
        this.kneeRightPivot.rotation.set(0.24, 0, 0);
        return;
      }

      this.bodyPivot.position.y = -0.04;
      this.torsoPivot.rotation.set(-0.14, -0.46, 0.06);
      this.headPivot.rotation.set(0.06, 0.38, 0);
      this.armLeftPivot.rotation.set(-0.72, 0.34, 0.22);
      this.elbowLeftPivot.rotation.set(-1.18, 0, 0);
      this.armRightPivot.rotation.set(-2.22 + tremble, -0.25, -0.38);
      this.elbowRightPivot.rotation.set(-0.88, 0, 0);
      this.legLeftPivot.rotation.set(-0.32, 0, 0);
      this.kneeLeftPivot.rotation.set(0.38, 0, 0);
      this.legRightPivot.rotation.set(0.22, 0, 0);
      this.kneeRightPivot.rotation.set(0.28, 0, 0);
      return;
    }

    // 6. Snappy Punch / Weapon Follow-Through Arc (elbow snaps straight on impact!)
    if (patron.swingTimer > 0 && patron.swingDuration > 0) {
      const progress = Math.max(0, Math.min(1, 1 - patron.swingTimer / patron.swingDuration));
      const snap = Math.sin(progress * Math.PI);
      this.bodyPivot.position.y = -0.04 * snap;
      this.torsoPivot.rotation.set(0.2 * snap, 0.54 * snap, -0.08 * snap);
      this.headPivot.rotation.set(0.06, -0.32 * snap, 0);
      this.armLeftPivot.rotation.set(-0.48, 0.2, 0.16);
      this.elbowLeftPivot.rotation.set(-1.25, 0, 0);
      this.armRightPivot.rotation.set(-1.35 - 0.52 * (1 - progress), 0.45 * snap, -0.14);
      // Forearm whips from cocked (-0.9) to extended (-0.12) across impact
      this.elbowRightPivot.rotation.set(-0.12 - 0.78 * (1 - snap), 0, 0);
      this.legLeftPivot.rotation.set(-0.34 * snap, 0, 0);
      this.kneeLeftPivot.rotation.set(0.42 * snap, 0, 0);
      this.legRightPivot.rotation.set(0.28 * snap, 0, 0);
      this.kneeRightPivot.rotation.set(0.35 * snap, 0, 0);
      return;
    }

    // 7. Combat Stride & Raised Boxing Guard (bent knees + bent elbows!)
    if (state === "chase" || state === "seek_weapon" || state === "recover") {
      const speedMag = Math.hypot(patron.vx, patron.vz);
      const runFactor = Math.min(1, speedMag / 2.2);
      const stride = Math.sin(patron.walkPhase) * runFactor;
      const leftKnee = Math.max(0.14, 0.18 + Math.max(0, stride) * 0.62 + runFactor * 0.14);
      const rightKnee = Math.max(0.14, 0.18 + Math.max(0, -stride) * 0.62 + runFactor * 0.14);

      this.bodyPivot.position.y = Math.abs(Math.cos(patron.walkPhase)) * 0.03 * runFactor - 0.025;
      this.torsoPivot.rotation.set(0.14, stride * 0.16, 0);
      this.headPivot.rotation.set(-0.08, -stride * 0.1, 0);
      this.legLeftPivot.rotation.set(stride * 0.58 - 0.12, 0, 0);
      this.kneeLeftPivot.rotation.set(leftKnee, 0, 0);
      this.legRightPivot.rotation.set(-stride * 0.58 - 0.12, 0, 0);
      this.kneeRightPivot.rotation.set(rightKnee, 0, 0);

      if (isShotgun || isPistol) {
        this.armRightPivot.rotation.set(-1.12 + stride * 0.12, 0.05, -0.08);
        this.elbowRightPivot.rotation.set(isShotgun ? -0.42 : -0.28, 0, 0);
        this.armLeftPivot.rotation.set(
          isShotgun ? -0.95 - stride * 0.1 : -0.58 - stride * 0.18,
          isShotgun ? 0.52 : 0.28,
          0.16,
        );
        this.elbowLeftPivot.rotation.set(isShotgun ? -0.78 : -1.05, 0, 0);
      } else {
        // Articulated boxing guard: upper arms angled slightly forward, forearms bent cleanly up!
        this.armLeftPivot.rotation.set(-0.52 - stride * 0.22, 0.26, 0.14);
        this.elbowLeftPivot.rotation.set(-1.18 - stride * 0.14, 0, 0);
        this.armRightPivot.rotation.set(
          patron.weaponId !== "fists" ? -0.48 + stride * 0.16 : -0.58 + stride * 0.22,
          -0.22,
          -0.14,
        );
        this.elbowRightPivot.rotation.set(
          patron.weaponId !== "fists" ? -0.82 + stride * 0.1 : -1.24 + stride * 0.14,
          0,
          0,
        );
      }
      return;
    }

    // 8. Calm Before the Storm — distinct articulated poses by station!
    const breath = Math.sin(phase * 2.1);
    const sway = Math.sin(phase * 1.35);
    this.legLeftPivot.rotation.set(-0.04, 0, 0);
    this.kneeLeftPivot.rotation.set(0.08, 0, 0);
    this.legRightPivot.rotation.set(-0.04, 0, 0);
    this.kneeRightPivot.rotation.set(0.08, 0, 0);

    if (patron.station === "dance" && !brawlActive) {
      // Lively 1978 Disco boogie with authentic bent knees & groovy elbows (ref-04!)
      const beat = elapsedSec * Math.PI * 2 + patron.index * 1.1;
      const bounce = Math.abs(Math.sin(beat));
      const groove = Math.sin(beat * 0.5);
      const kneeDip = 0.36 + (1 - bounce) * 0.34;
      this.bodyPivot.position.y = bounce * 0.08 - 0.05;
      this.torsoPivot.rotation.set(0.08 + bounce * 0.06, groove * 0.3, groove * 0.13);
      this.headPivot.rotation.set(bounce * 0.08, -groove * 0.2, -groove * 0.08);
      this.legLeftPivot.rotation.set(-0.24 - bounce * 0.16 * (groove >= 0 ? 1 : 0.2), 0, -0.07);
      this.kneeLeftPivot.rotation.set(kneeDip + (groove >= 0 ? 0.18 : 0), 0, 0);
      this.legRightPivot.rotation.set(-0.24 - bounce * 0.16 * (groove < 0 ? 1 : 0.2), 0, 0.07);
      this.kneeRightPivot.rotation.set(kneeDip + (groove < 0 ? 0.18 : 0), 0, 0);
      // Alternating Saturday Night Fever finger-point & 90-degree bent elbow pump
      const leftUp = Math.max(0, groove);
      const rightUp = Math.max(0, -groove);
      this.armLeftPivot.rotation.set(-0.45 - leftUp * 1.45, 0.35 * leftUp, 0.3 + leftUp * 0.35);
      this.elbowLeftPivot.rotation.set(-1.15 + leftUp * 0.85, 0, 0);
      this.armRightPivot.rotation.set(
        -0.45 - rightUp * 1.45,
        -0.35 * rightUp,
        -0.3 - rightUp * 0.35,
      );
      this.elbowRightPivot.rotation.set(-1.15 + rightUp * 0.85, 0, 0);
    } else if (patron.station === "weight-room" && !brawlActive) {
      // Gym muscle-inmate alternating bicep curls (real elbow flexion!)
      const curl = Math.sin(elapsedSec * 3.4 + patron.index * 1.3);
      this.bodyPivot.position.y = -0.03;
      this.torsoPivot.rotation.set(0.06, curl * 0.08, 0);
      this.headPivot.rotation.set(0.03, -curl * 0.08, 0);
      this.legLeftPivot.rotation.set(-0.14, 0, -0.06);
      this.kneeLeftPivot.rotation.set(0.24, 0, 0);
      this.legRightPivot.rotation.set(-0.14, 0, 0.06);
      this.kneeRightPivot.rotation.set(0.24, 0, 0);
      this.armLeftPivot.rotation.set(-0.22, 0.08, 0.14);
      this.elbowLeftPivot.rotation.set(-0.52 - Math.max(0, curl) * 1.15, 0, 0);
      this.armRightPivot.rotation.set(-0.22, -0.08, -0.14);
      this.elbowRightPivot.rotation.set(-0.52 - Math.max(0, -curl) * 1.15, 0, 0);
    } else if (patron.station === "catwalk" && !brawlActive) {
      // Alert Prison Guard catwalk watch: tall stance, scanning with baton/pistol at ready
      const scan = Math.sin(phase * 0.65);
      this.torsoPivot.rotation.set(0.02, scan * 0.14, 0);
      this.headPivot.rotation.set(0.04, scan * 0.38, 0);
      this.armLeftPivot.rotation.set(-0.14, 0.18, 0.08);
      this.elbowLeftPivot.rotation.set(-0.42, 0, 0);
      this.armRightPivot.rotation.set(-0.28 + breath * 0.04, -0.12, -0.08);
      this.elbowRightPivot.rotation.set(-0.68, 0, 0);
    } else if (patron.station === "lounge" && !brawlActive) {
      const nod = Math.sin(elapsedSec * 4.2 + patron.index);
      this.torsoPivot.rotation.set(0.03, sway * 0.12, sway * 0.04);
      this.headPivot.rotation.set(nod * 0.09, Math.sin(phase * 0.8) * 0.24, 0);
      this.armLeftPivot.rotation.set(-0.18, 0.12, 0.12);
      this.elbowLeftPivot.rotation.set(-0.58, 0, 0);
      this.armRightPivot.rotation.set(-0.24 + nod * 0.06, -0.12, -0.1);
      this.elbowRightPivot.rotation.set(-0.72 + nod * 0.12, 0, 0);
    } else if (patron.station === "stage" && !brawlActive) {
      const groove = Math.sin(elapsedSec * 5.2 + patron.index * 1.4);
      this.bodyPivot.position.y = -0.03;
      this.torsoPivot.rotation.set(0.08 + Math.abs(groove) * 0.08, groove * 0.14, groove * 0.06);
      this.headPivot.rotation.set(groove * 0.14, -groove * 0.1, 0);
      this.legLeftPivot.rotation.set(-0.16, 0, -0.06);
      this.kneeLeftPivot.rotation.set(0.28, 0, 0);
      this.legRightPivot.rotation.set(-0.16, 0, 0.06);
      this.kneeRightPivot.rotation.set(0.28, 0, 0);
      this.armLeftPivot.rotation.set(-0.48 + groove * 0.14, 0.45, 0.12);
      this.elbowLeftPivot.rotation.set(-0.92, 0, 0);
      this.armRightPivot.rotation.set(-0.42 - groove * 0.22, -0.35, -0.1);
      this.elbowRightPivot.rotation.set(-0.95 - groove * 0.22, 0, 0);
    } else if (patron.station === "pool" && !brawlActive) {
      this.bodyPivot.position.y = -0.04;
      this.torsoPivot.rotation.set(0.24 + breath * 0.03, sway * 0.06, 0);
      this.headPivot.rotation.set(-0.18, sway * 0.08, 0);
      this.legLeftPivot.rotation.set(-0.22, 0, 0);
      this.kneeLeftPivot.rotation.set(0.32, 0, 0);
      this.legRightPivot.rotation.set(0.14, 0, 0);
      this.kneeRightPivot.rotation.set(0.16, 0, 0);
      this.armLeftPivot.rotation.set(-0.55, 0.25, 0.08);
      this.elbowLeftPivot.rotation.set(-0.42, 0, 0);
      this.armRightPivot.rotation.set(-0.25, -0.1, -0.1);
      this.elbowRightPivot.rotation.set(-0.78 + Math.sin(phase * 2.5) * 0.22, 0, 0);
    } else if (patron.station === "bar" && !brawlActive) {
      const sip = Math.max(0, Math.sin(phase * 0.85));
      this.torsoPivot.rotation.set(0.04, sway * 0.08, 0);
      this.headPivot.rotation.set(breath * 0.05, Math.sin(phase * 0.7) * 0.22, 0);
      this.armLeftPivot.rotation.set(-0.15, 0, 0.06);
      this.elbowLeftPivot.rotation.set(-0.35, 0, 0);
      this.armRightPivot.rotation.set(-0.22 - sip * 0.35, -0.15, -0.06);
      this.elbowRightPivot.rotation.set(-0.45 - sip * 0.95, 0, 0);
    } else {
      // Tables, mezzanine, backroom conversational idle
      this.torsoPivot.rotation.set(0.03 + breath * 0.025, sway * 0.08, 0);
      this.headPivot.rotation.set(breath * 0.04, Math.sin(phase * 0.9) * 0.28, 0);
      this.armLeftPivot.rotation.set(-0.12 + Math.max(0, sway) * 0.12, 0, 0.08);
      this.elbowLeftPivot.rotation.set(-0.28 - Math.max(0, sway) * 0.28, 0, 0);
      this.armRightPivot.rotation.set(-0.12 + Math.max(0, -sway) * 0.12, 0, -0.08);
      this.elbowRightPivot.rotation.set(-0.28 - Math.max(0, -sway) * 0.28, 0, 0);
    }
  }

  dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    this.clearHeldWeapon();
    for (const mesh of this.meshes) {
      mesh.dispose(false, false);
    }
    this.meshes.length = 0;
    this.shadowMeshes.length = 0;
    this.woundSlots.length = 0;
    if (this.faceTexture) {
      this.faceTexture.dispose();
    }
    for (const mat of this.materials) {
      mat.dispose(false, false);
    }
    this.materials.length = 0;
    this.root.dispose(false, false);
    if (this.ownsShared) {
      this.shared.dispose();
    }
  }
}
