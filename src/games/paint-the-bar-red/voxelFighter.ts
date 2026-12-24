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

const BLOOD_STAIN_COLOR = Color3.FromHexString(BAR_PALETTE.bloodMid);
const BLOOD_BRIGHT_COLOR = Color3.FromHexString(BAR_PALETTE.bloodBright);
const BLOOD_DEEP_COLOR = Color3.FromHexString(BAR_PALETTE.bloodDeep);
const HIT_FLASH_EMISSIVE = new Color3(0.24, 0.04, 0.03);
const WINDUP_EMISSIVE = new Color3(0.32, 0.14, 0.03);
const BLACK_COLOR = new Color3(0, 0, 0);
const VOXEL_SPECULAR = new Color3(0.12, 0.12, 0.12);

interface WoundVoxelSlot {
  readonly mesh: InstancedMesh;
  readonly zone: "head" | "torso" | "leftArm" | "rightArm";
  readonly threshold: number;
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
  "baseball-bat": { posX: 0, posY: -0.06, posZ: 0.08, rotX: 1.32, rotY: 0, rotZ: 0, scale: 0.96 },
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
  maxLights = 4,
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

function finalizeMergedGroup(
  name: string,
  boxes: Mesh[],
  mat: StandardMaterial,
  parent: TransformNode,
  outMeshes: AbstractMesh[],
): void {
  if (boxes.length === 0) {
    return;
  }
  if (boxes.length === 1) {
    const single = boxes[0];
    if (single) {
      single.name = name;
      single.parent = parent;
      single.material = mat;
      single.isPickable = false;
      outMeshes.push(single);
    }
    return;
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
  } else {
    for (const box of boxes) {
      box.parent = parent;
      box.material = mat;
      box.isPickable = false;
      outMeshes.push(box);
    }
  }
}

function createFallbackWeaponMesh(
  scene: Scene,
  weaponId: PickupWeaponId,
  namePrefix: string,
  mat: StandardMaterial,
): Mesh {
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
  }
  const mesh = CreateBox(`${namePrefix}-fallback-${weaponId}`, { width, height, depth }, scene);
  mesh.position.y = height * 0.4;
  mesh.material = mat;
  mesh.isPickable = false;
  return mesh;
}

/**
 * Renderer-scoped cache of frozen immutable fighter materials and shared unit-box wound
 * prototypes. Shared across all 22–24 `VoxelFighterRig`s to eliminate ~200+ duplicate
 * materials and ~240 duplicate wound geometries.
 */
export class VoxelFighterSharedAssets {
  readonly vertexColorMat: StandardMaterial;
  readonly bloodWoundMat: StandardMaterial;
  readonly bloodWoundBrightMat: StandardMaterial;
  readonly fallbackWeaponMat: StandardMaterial;
  readonly woundProtoDark: Mesh;
  readonly woundProtoBright: Mesh;

  private readonly colorMatCache = new Map<string, StandardMaterial>();
  private disposed = false;

  constructor(private readonly scene: Scene) {
    this.vertexColorMat = new StandardMaterial("fighter-shared-vcol", scene);
    this.vertexColorMat.diffuseColor = Color3.White();
    this.vertexColorMat.specularColor = VOXEL_SPECULAR.clone();
    this.vertexColorMat.emissiveColor = BLACK_COLOR.clone();
    this.vertexColorMat.maxSimultaneousLights = 4;
    this.vertexColorMat.freeze();

    this.bloodWoundMat = new StandardMaterial("fighter-shared-wound", scene);
    this.bloodWoundMat.diffuseColor = Color3.FromHexString(BAR_PALETTE.bloodMid);
    this.bloodWoundMat.specularColor = VOXEL_SPECULAR.clone();
    this.bloodWoundMat.emissiveColor = new Color3(0.18, 0.01, 0.01);
    this.bloodWoundMat.maxSimultaneousLights = 4;
    this.bloodWoundMat.freeze();

    this.bloodWoundBrightMat = new StandardMaterial("fighter-shared-wound-bright", scene);
    this.bloodWoundBrightMat.diffuseColor = Color3.FromHexString(BAR_PALETTE.bloodBright);
    this.bloodWoundBrightMat.specularColor = VOXEL_SPECULAR.clone();
    this.bloodWoundBrightMat.emissiveColor = BLOOD_BRIGHT_COLOR.scale(0.24);
    this.bloodWoundBrightMat.maxSimultaneousLights = 4;
    this.bloodWoundBrightMat.freeze();

    this.fallbackWeaponMat = this.getColorMaterial("#969CA4");

    this.woundProtoDark = CreateBox("fighter-shared-wound-proto-dark", { size: 1 }, scene);
    this.woundProtoDark.material = this.bloodWoundMat;
    this.woundProtoDark.isPickable = false;
    this.woundProtoDark.setEnabled(false);

    this.woundProtoBright = CreateBox("fighter-shared-wound-proto-bright", { size: 1 }, scene);
    this.woundProtoBright.material = this.bloodWoundBrightMat;
    this.woundProtoBright.isPickable = false;
    this.woundProtoBright.setEnabled(false);
  }

  getColorMaterial(hex: string, maxLights = 4): StandardMaterial {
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
    this.vertexColorMat.dispose(false, false);
    this.bloodWoundMat.dispose(false, false);
    this.bloodWoundBrightMat.dispose(false, false);
    for (const [, mat] of this.colorMatCache) {
      mat.dispose(false, false);
    }
    this.colorMatCache.clear();
  }
}

export interface FaceCanvasContext {
  fillStyle: string;
  strokeStyle: string;
  lineWidth: number;
  fillRect(x: number, y: number, w: number, h: number): void;
  beginPath(): void;
  moveTo(x: number, y: number): void;
  lineTo(x: number, y: number): void;
  closePath(): void;
  fill(): void;
  stroke(): void;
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
  const w = 128;
  const h = 128;

  // Base skin fill with subtle blocky cheek/forehead depth
  ctx.fillStyle = skinHex;
  ctx.fillRect(0, 0, w, h);

  // Subtle side cheek shading for blocky depth
  ctx.fillStyle = "rgba(0, 0, 0, 0.08)";
  ctx.fillRect(0, 0, 10, h);
  ctx.fillRect(w - 10, 0, 10, h);
  ctx.fillRect(0, h - 14, w, 14);

  // Nose bridge voxel
  ctx.fillStyle = "rgba(0, 0, 0, 0.14)";
  ctx.fillRect(58, 56, 12, 18);
  ctx.fillStyle = "rgba(255, 255, 255, 0.1)";
  ctx.fillRect(58, 54, 10, 6);

  // Beard / goatee / mustache
  if (hasBeard) {
    ctx.fillStyle = hairHex;
    // Lower jaw beard
    ctx.fillRect(14, 92, 100, 36);
    ctx.fillRect(8, 76, 16, 44);
    ctx.fillRect(104, 76, 16, 44);
    // Mustache bar
    ctx.fillRect(36, 78, 56, 12);
  }

  // Eyes & eyebrows by expression
  ctx.fillStyle = "#161414";
  if (expression === "calm") {
    // Brows
    ctx.fillStyle = hairHex;
    ctx.fillRect(24, 34, 28, 7);
    ctx.fillRect(76, 34, 28, 7);
    // Whites + dark pupils
    ctx.fillStyle = "#F5F2EB";
    ctx.fillRect(28, 45, 20, 13);
    ctx.fillRect(80, 45, 20, 13);
    ctx.fillStyle = "#161414";
    ctx.fillRect(35, 47, 10, 10);
    ctx.fillRect(83, 47, 10, 10);
    // Neutral mouth
    ctx.fillStyle = "#4A2721";
    ctx.fillRect(46, 94, 36, 8);
  } else if (expression === "angry") {
    // Fierce V-brows
    ctx.fillStyle = hairHex;
    ctx.beginPath();
    ctx.moveTo(20, 28);
    ctx.lineTo(54, 42);
    ctx.lineTo(54, 50);
    ctx.lineTo(20, 38);
    ctx.closePath();
    ctx.fill();

    ctx.beginPath();
    ctx.moveTo(108, 28);
    ctx.lineTo(74, 42);
    ctx.lineTo(74, 50);
    ctx.lineTo(108, 38);
    ctx.closePath();
    ctx.fill();

    // Eyes narrowed under brows
    ctx.fillStyle = "#F5F2EB";
    ctx.fillRect(28, 48, 22, 11);
    ctx.fillRect(78, 48, 22, 11);
    ctx.fillStyle = "#141111";
    ctx.fillRect(36, 49, 10, 10);
    ctx.fillRect(82, 49, 10, 10);

    // Clenched shouting mouth with white teeth bar
    ctx.fillStyle = "#2E0C0C";
    ctx.fillRect(40, 88, 48, 20);
    ctx.fillStyle = "#F2ECE0";
    ctx.fillRect(44, 91, 40, 6);
    ctx.fillRect(44, 100, 40, 5);
  } else if (expression === "wince") {
    // Squeezed > < pain eyes (signature pttr_ref_02.jpg expression!)
    ctx.strokeStyle = "#191515";
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.moveTo(26, 40);
    ctx.lineTo(48, 50);
    ctx.lineTo(26, 60);
    ctx.moveTo(102, 40);
    ctx.lineTo(80, 50);
    ctx.lineTo(102, 60);
    ctx.stroke();

    // Grimacing teeth mouth
    ctx.fillStyle = "#3A0D0D";
    ctx.fillRect(38, 86, 52, 22);
    ctx.fillStyle = "#F5EFE6";
    ctx.fillRect(42, 90, 44, 14);
    ctx.fillStyle = "#3A0D0D";
    ctx.fillRect(42, 96, 44, 3);
  } else {
    // KO: bold X X eyes + slack open mouth
    ctx.strokeStyle = "#141010";
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.moveTo(26, 38);
    ctx.lineTo(50, 62);
    ctx.moveTo(50, 38);
    ctx.lineTo(26, 62);
    ctx.moveTo(78, 38);
    ctx.lineTo(102, 62);
    ctx.moveTo(102, 38);
    ctx.lineTo(78, 62);
    ctx.stroke();

    ctx.fillStyle = "#260808";
    ctx.fillRect(46, 88, 36, 24);
    ctx.fillStyle = "#B83232";
    ctx.fillRect(54, 100, 20, 10);
  }

  // Progressive chunky crimson blood splatters on the face
  if (bloodStage > 0) {
    const patches: readonly { x: number; y: number; s: number; c: string }[] = [
      { x: 16, y: 12, s: 22, c: BAR_PALETTE.bloodMid },
      { x: 84, y: 18, s: 20, c: BAR_PALETTE.bloodBright },
      { x: 52, y: 66, s: 18, c: BAR_PALETTE.bloodDeep },
      { x: 24, y: 72, s: 26, c: BAR_PALETTE.bloodBright },
      { x: 76, y: 60, s: 24, c: BAR_PALETTE.bloodMid },
      { x: 40, y: 10, s: 32, c: BAR_PALETTE.bloodDeep },
      { x: 12, y: 42, s: 24, c: BAR_PALETTE.bloodMid },
      { x: 92, y: 78, s: 24, c: BAR_PALETTE.bloodBright },
    ];
    const count = Math.min(patches.length, bloodStage * 2);
    for (let i = 0; i < count; i += 1) {
      const p = patches[(i + seed) % patches.length];
      if (!p) continue;
      const ox = ((seed * 17 + i * 29) % 14) - 7;
      const oy = ((seed * 13 + i * 19) % 12) - 6;
      ctx.fillStyle = p.c;
      ctx.fillRect(p.x + ox, p.y + oy, p.s, p.s);
      // Dripping voxel droplet below main blotch
      ctx.fillRect(p.x + ox + 4, p.y + oy + p.s, Math.max(6, p.s * 0.45), 10);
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

  private readonly bodyPivot: TransformNode;
  private readonly torsoPivot: TransformNode;
  private readonly headPivot: TransformNode;
  private readonly armLeftPivot: TransformNode;
  private readonly armRightPivot: TransformNode;
  private readonly legLeftPivot: TransformNode;
  private readonly legRightPivot: TransformNode;
  private readonly weaponMount: TransformNode;

  // Per-fighter mutable materials (only skin, shirt, optional vest tint/flash dynamically)
  private readonly skinMat: StandardMaterial;
  private readonly shirtMat: StandardMaterial;
  private readonly vestMat: StandardMaterial | null;
  private readonly materials: StandardMaterial[] = [];
  private readonly meshes: AbstractMesh[] = [];
  private readonly woundSlots: WoundVoxelSlot[] = [];

  private readonly baseSkinColor: Color3;
  private readonly baseShirtColor: Color3;
  private readonly baseVestColor: Color3 | null;

  private readonly faceTexture: DynamicTexture | null;
  private readonly paletteSkinHex: string;
  private readonly paletteHairHex: string;
  private readonly hasBeard: boolean;
  private readonly seed: number;
  private readonly baseWidthScale: number;
  private readonly baseHeightScale: number;

  private lastFace: FaceExpression | null = null;
  private lastHeadBloodStage = -1;
  private lastBloodTintBucket = -1;
  private lastZoneHitsTotal = -1;
  private lastHitFlashActive = false;
  private lastWindupActive = false;

  // Settled KO pose & root transform caching to avoid per-frame dirtying on downed corpses
  private settledKoPoseApplied = false;
  private lastRootX = Number.NaN;
  private lastRootY = Number.NaN;
  private lastRootZ = Number.NaN;
  private lastRootYaw = Number.NaN;

  private currentWeaponId: WeaponId = "fists";
  private weaponInstance: ModelInstance | null = null;
  private weaponFallbackMesh: Mesh | null = null;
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

    // Body pivot handles KO tumble rotation + scale cleanly
    this.bodyPivot = new TransformNode(`${prefix}-body`, scene);
    this.bodyPivot.parent = this.root;
    this.bodyPivot.scaling.set(this.baseWidthScale, this.baseHeightScale, this.baseWidthScale);

    // Per-fighter mutable materials (only skin, shirt & optional vest change tint/emissive)
    this.skinMat = createVoxelMaterial(
      scene,
      `${prefix}-skin`,
      patron.palette.skinHex,
      this.materials,
    );
    this.shirtMat = createVoxelMaterial(
      scene,
      `${prefix}-shirt`,
      patron.palette.shirtHex,
      this.materials,
    );
    this.vestMat = patron.palette.vestHex
      ? createVoxelMaterial(scene, `${prefix}-vest`, patron.palette.vestHex, this.materials)
      : null;

    this.baseSkinColor = this.skinMat.diffuseColor.clone();
    this.baseShirtColor = this.shirtMat.diffuseColor.clone();
    this.baseVestColor = this.vestMat ? this.vestMat.diffuseColor.clone() : null;

    const vcolMat = this.shared.vertexColorMat;
    const bootHex = "#1A1818";

    // ---- Legs (hip y = 0.68 -> boots at y = 0.0), merged into 1 draw call per leg ----
    this.legLeftPivot = new TransformNode(`${prefix}-leg-l`, scene);
    this.legLeftPivot.parent = this.bodyPivot;
    this.legLeftPivot.position.set(-0.125, 0.68, 0);

    this.legRightPivot = new TransformNode(`${prefix}-leg-r`, scene);
    this.legRightPivot.parent = this.bodyPivot;
    this.legRightPivot.position.set(0.125, 0.68, 0);

    const legLeftStatic: Mesh[] = [];
    const legRightStatic: Mesh[] = [];
    for (const [side, bucket] of [
      ["l", legLeftStatic],
      ["r", legRightStatic],
    ] as const) {
      bucket.push(
        this.makeColoredBox(
          `${prefix}-pant-${side}`,
          0.19,
          0.5,
          0.2,
          0,
          -0.25,
          0,
          patron.palette.pantsHex,
        ),
      );
      bucket.push(
        this.makeColoredBox(`${prefix}-boot-${side}`, 0.2, 0.18, 0.25, 0, -0.59, 0.025, bootHex),
      );
    }

    // ---- Torso (hip y = 0.68 -> shoulders y = 1.26) ----
    this.torsoPivot = new TransformNode(`${prefix}-torso`, scene);
    this.torsoPivot.parent = this.bodyPivot;
    this.torsoPivot.position.set(0, 0.68, 0);

    const torsoShirtBoxes: Mesh[] = [
      this.makeTempBox(`${prefix}-chest`, 0.48, 0.58, 0.26, 0, 0.29, 0),
    ];
    const torsoVestBoxes: Mesh[] = [];
    const torsoStaticBoxes: Mesh[] = [
      // Belt + buckle detail
      this.makeColoredBox(`${prefix}-belt`, 0.5, 0.075, 0.28, 0, 0.035, 0, bootHex),
      this.makeColoredBox(
        `${prefix}-buckle`,
        0.1,
        0.078,
        0.29,
        0,
        0.035,
        0.005,
        patron.palette.accentHex,
      ),
    ];

    // Optional biker leather vest (open front lapels + back panel + patch)
    if (this.vestMat) {
      torsoVestBoxes.push(
        this.makeTempBox(`${prefix}-vest-back`, 0.5, 0.55, 0.05, 0, 0.3, -0.125),
        this.makeTempBox(`${prefix}-vest-l`, 0.18, 0.54, 0.28, -0.165, 0.3, 0.005),
        this.makeTempBox(`${prefix}-vest-r`, 0.18, 0.54, 0.28, 0.165, 0.3, 0.005),
      );
      // Biker club accent emblem on back
      torsoStaticBoxes.push(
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

    // Optional bartender / kitchen apron
    if (patron.palette.hasApron) {
      const apronHex = "#1B1D20";
      torsoStaticBoxes.push(
        this.makeColoredBox(`${prefix}-apron-front`, 0.4, 0.64, 0.04, 0, 0.16, 0.145, apronHex),
        this.makeColoredBox(`${prefix}-apron-bib`, 0.26, 0.24, 0.04, 0, 0.44, 0.145, apronHex),
      );
    }

    // Optional Prison Officer golden chest badge + navy shoulder epaulets
    if (patron.palette.hasBadge) {
      const badgeHex = "#F2C94C";
      const epHex = "#1D2638";
      torsoStaticBoxes.push(
        this.makeColoredBox(
          `${prefix}-badge-shield`,
          0.085,
          0.095,
          0.02,
          0.13,
          0.43,
          0.138,
          badgeHex,
        ),
        this.makeColoredBox(`${prefix}-ep-l`, 0.14, 0.032, 0.12, -0.17, 0.59, 0, epHex),
        this.makeColoredBox(`${prefix}-ep-r`, 0.14, 0.032, 0.12, 0.17, 0.59, 0, epHex),
        this.makeColoredBox(`${prefix}-pocket`, 0.11, 0.085, 0.015, -0.13, 0.41, 0.136, epHex),
      );
    }

    // Optional 1970s Disco checkered or striped leisure-suit pattern accents
    if (
      patron.palette.patternHex &&
      (patron.palette.pattern === "checker" || patron.palette.pattern === "stripe")
    ) {
      const patHex = patron.palette.patternHex;
      if (patron.palette.pattern === "checker") {
        // Staggered retro voxel checkerboard squares on front & back of torso (all merged!)
        const xs = [-0.14, 0.0, 0.14];
        const ys = [0.16, 0.31, 0.46];
        for (let r = 0; r < ys.length; r += 1) {
          const py = ys[r];
          if (py === undefined) continue;
          for (let c = 0; c < xs.length; c += 1) {
            if ((r + c) % 2 !== 0) continue;
            const px = xs[c];
            if (px === undefined) continue;
            for (const fz of [0.134, -0.134]) {
              torsoStaticBoxes.push(
                this.makeColoredBox(
                  `${prefix}-chk-${String(r)}-${String(c)}-${fz > 0 ? "f" : "b"}`,
                  0.12,
                  0.12,
                  0.012,
                  px,
                  py,
                  fz,
                  patHex,
                ),
              );
            }
          }
        }
        // Matching checkered outer-leg accent squares (merged into each leg mesh!)
        for (const [side, sign, bucket] of [
          ["l", -1, legLeftStatic],
          ["r", 1, legRightStatic],
        ] as const) {
          for (const ly of [-0.14, -0.34]) {
            bucket.push(
              this.makeColoredBox(
                `${prefix}-lchk-${side}-${String(ly)}`,
                0.015,
                0.11,
                0.11,
                sign * 0.098,
                ly,
                0,
                patHex,
              ),
            );
          }
        }
      } else {
        // Bold vertical 70s disco leisure stripes down chest, back, and outer trouser seams
        for (const px of [-0.11, 0.11]) {
          for (const fz of [0.134, -0.134]) {
            torsoStaticBoxes.push(
              this.makeColoredBox(
                `${prefix}-str-${String(px)}-${fz > 0 ? "f" : "b"}`,
                0.065,
                0.48,
                0.012,
                px,
                0.31,
                fz,
                patHex,
              ),
            );
          }
        }
        for (const [side, sign, bucket] of [
          ["l", -1, legLeftStatic],
          ["r", 1, legRightStatic],
        ] as const) {
          bucket.push(
            this.makeColoredBox(
              `${prefix}-lstr-${side}`,
              0.015,
              0.46,
              0.055,
              sign * 0.098,
              -0.25,
              0,
              patHex,
            ),
          );
        }
      }
    }

    finalizeMergedGroup(
      `${prefix}-leg-l-merged`,
      legLeftStatic,
      vcolMat,
      this.legLeftPivot,
      this.meshes,
    );
    finalizeMergedGroup(
      `${prefix}-leg-r-merged`,
      legRightStatic,
      vcolMat,
      this.legRightPivot,
      this.meshes,
    );
    finalizeMergedGroup(
      `${prefix}-torso-shirt`,
      torsoShirtBoxes,
      this.shirtMat,
      this.torsoPivot,
      this.meshes,
    );
    if (this.vestMat && torsoVestBoxes.length > 0) {
      finalizeMergedGroup(
        `${prefix}-torso-vest`,
        torsoVestBoxes,
        this.vestMat,
        this.torsoPivot,
        this.meshes,
      );
    }
    finalizeMergedGroup(
      `${prefix}-torso-details`,
      torsoStaticBoxes,
      vcolMat,
      this.torsoPivot,
      this.meshes,
    );

    // ---- Oversized Chunky Voxel Head (neck y = 0.59 above hip) ----
    this.headPivot = new TransformNode(`${prefix}-head`, scene);
    this.headPivot.parent = this.torsoPivot;
    this.headPivot.position.set(0, 0.59, 0);

    const headW = 0.44;
    const headH = 0.44;
    const headD = 0.42;
    const headSkinBoxes: Mesh[] = [
      this.makeTempBox(`${prefix}-skull`, headW, headH, headD, 0, headH * 0.5, 0),
      this.makeTempBox(
        `${prefix}-ear-l`,
        0.05,
        0.11,
        0.09,
        -(headW * 0.5 + 0.02),
        headH * 0.48,
        -0.02,
      ),
      this.makeTempBox(
        `${prefix}-ear-r`,
        0.05,
        0.11,
        0.09,
        headW * 0.5 + 0.02,
        headH * 0.48,
        -0.02,
      ),
    ];
    finalizeMergedGroup(
      `${prefix}-head-skin`,
      headSkinBoxes,
      this.skinMat,
      this.headPivot,
      this.meshes,
    );

    const headStaticBoxes: Mesh[] = [];

    // Expressive DynamicTexture face plane on front (+Z) of skull
    if (supportsDynamicFaceTexture(scene)) {
      const dynTex = new DynamicTexture(
        `${prefix}-face-tex`,
        { width: 128, height: 128 },
        scene,
        false,
        Texture.NEAREST_SAMPLINGMODE,
      );
      const faceMat = new StandardMaterial(`${prefix}-face-mat`, scene);
      faceMat.diffuseTexture = dynTex;
      faceMat.specularColor = VOXEL_SPECULAR.clone();
      faceMat.emissiveColor = BLACK_COLOR.clone();
      faceMat.maxSimultaneousLights = 4;
      faceMat.freeze();
      this.materials.push(faceMat);

      const facePlane = CreatePlane(
        `${prefix}-face-plane`,
        { width: headW * 0.96, height: headH * 0.96 },
        scene,
      );
      facePlane.parent = this.headPivot;
      facePlane.position.set(0, headH * 0.5, headD * 0.5 + 0.004);
      facePlane.rotation.y = Math.PI;
      facePlane.material = faceMat;
      facePlane.isPickable = false;
      this.meshes.push(facePlane);
      this.faceTexture = dynTex;
    } else {
      // Headless NullEngine fallback: crisp minimal voxel eye blocks (merged with headgear!)
      this.faceTexture = null;
      headStaticBoxes.push(
        this.makeColoredBox(
          `${prefix}-eye-l`,
          0.06,
          0.05,
          0.02,
          -0.09,
          headH * 0.56,
          headD * 0.5 + 0.008,
          bootHex,
        ),
        this.makeColoredBox(
          `${prefix}-eye-r`,
          0.06,
          0.05,
          0.02,
          0.09,
          headH * 0.56,
          headD * 0.5 + 0.008,
          bootHex,
        ),
      );
    }

    // Hair & headgear voxels (all merged into a single vertex-colored head-gear mesh!)
    this.collectHeadgearBoxes(
      prefix,
      patron,
      headW,
      headH,
      headD,
      patron.palette.hairHex,
      patron.palette.accentHex,
      bootHex,
      headStaticBoxes,
    );
    finalizeMergedGroup(
      `${prefix}-head-gear`,
      headStaticBoxes,
      vcolMat,
      this.headPivot,
      this.meshes,
    );

    // ---- Articulated Boxy Arms & Weapon Mount (merged per material per arm!) ----
    this.armLeftPivot = new TransformNode(`${prefix}-arm-l`, scene);
    this.armLeftPivot.parent = this.torsoPivot;
    this.armLeftPivot.position.set(-0.33, 0.52, 0);

    this.armRightPivot = new TransformNode(`${prefix}-arm-r`, scene);
    this.armRightPivot.parent = this.torsoPivot;
    this.armRightPivot.position.set(0.33, 0.52, 0);

    const sleeveless =
      patron.palette.sleeveless ?? (patron.archetype === "bruiser" || patron.archetype === "boss");
    for (const [side, pivot] of [
      ["l", this.armLeftPivot],
      ["r", this.armRightPivot],
    ] as const) {
      const armSkinBoxes: Mesh[] = [
        this.makeTempBox(`${prefix}-farm-${side}`, 0.15, 0.24, 0.15, 0, -0.38, 0),
        this.makeTempBox(`${prefix}-fist-${side}`, 0.165, 0.13, 0.165, 0, -0.53, 0.01),
      ];
      if (sleeveless) {
        armSkinBoxes.push(
          this.makeTempBox(`${prefix}-uarm-${side}`, 0.16, 0.28, 0.16, 0, -0.14, 0),
        );
      } else {
        finalizeMergedGroup(
          `${prefix}-arm-shirt-${side}`,
          [this.makeTempBox(`${prefix}-uarm-${side}`, 0.16, 0.28, 0.16, 0, -0.14, 0)],
          this.shirtMat,
          pivot,
          this.meshes,
        );
      }
      finalizeMergedGroup(
        `${prefix}-arm-skin-${side}`,
        armSkinBoxes,
        this.skinMat,
        pivot,
        this.meshes,
      );
    }

    this.weaponMount = new TransformNode(`${prefix}-weapon-mount`, scene);
    this.weaponMount.parent = this.armRightPivot;
    this.weaponMount.position.set(0, -0.52, 0.06);

    // ---- Pre-attached Progressive Crimson Voxel Wound Cubes (shared instanced prototypes!) ----
    this.buildWoundVoxels(prefix);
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
          0.28,
          0.09,
          0,
          headH * 0.65,
          -headD * 0.5 - 0.01,
          hairHex,
        ),
      );
    } else if (style === "mohawk") {
      out.push(
        this.makeColoredBox(
          `${prefix}-hair-mohawk`,
          0.1,
          0.22,
          headD + 0.04,
          0,
          headH + 0.09,
          -0.01,
          hairHex,
        ),
        this.makeColoredBox(
          `${prefix}-hair-mohawk-tip`,
          0.08,
          0.12,
          0.26,
          0,
          headH + 0.19,
          0.04,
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
          `${prefix}-hair-tail`,
          0.13,
          0.32,
          0.11,
          0,
          headH * 0.25,
          -headD * 0.5 - 0.09,
          hairHex,
          0.24,
          0,
          0,
        ),
      );
    } else if (style === "bandana") {
      out.push(
        this.makeColoredBox(
          `${prefix}-bandana`,
          headW + 0.04,
          0.13,
          headD + 0.04,
          0,
          headH - 0.04,
          0,
          accentHex,
        ),
        this.makeColoredBox(
          `${prefix}-bandana-top`,
          headW + 0.02,
          0.06,
          headD + 0.02,
          0,
          headH + 0.04,
          0,
          accentHex,
        ),
        this.makeColoredBox(
          `${prefix}-bandana-tl`,
          0.07,
          0.2,
          0.04,
          -0.06,
          headH * 0.65,
          -headD * 0.5 - 0.04,
          accentHex,
          0.32,
          0,
          -0.18,
        ),
        this.makeColoredBox(
          `${prefix}-bandana-tr`,
          0.07,
          0.2,
          0.04,
          0.06,
          headH * 0.65,
          -headD * 0.5 - 0.04,
          accentHex,
          0.32,
          0,
          0.18,
        ),
      );
    } else if (style === "cap") {
      out.push(
        this.makeColoredBox(
          `${prefix}-cap-crown`,
          headW + 0.04,
          0.14,
          headD + 0.04,
          0,
          headH + 0.02,
          0,
          accentHex,
        ),
        this.makeColoredBox(
          `${prefix}-cap-brim`,
          headW + 0.04,
          0.045,
          0.22,
          0,
          headH - 0.03,
          headD * 0.5 + 0.09,
          darkHex,
        ),
      );
    } else if (style === "beanie") {
      out.push(
        this.makeColoredBox(
          `${prefix}-beanie-cuff`,
          headW + 0.05,
          0.1,
          headD + 0.05,
          0,
          headH - 0.02,
          0,
          accentHex,
        ),
        this.makeColoredBox(
          `${prefix}-beanie-top`,
          headW - 0.02,
          0.12,
          headD - 0.02,
          0,
          headH + 0.08,
          -0.01,
          accentHex,
        ),
      );
    } else if (style === "afro") {
      out.push(
        this.makeColoredBox(
          `${prefix}-afro-core`,
          headW + 0.22,
          0.34,
          headD + 0.22,
          0,
          headH + 0.07,
          -0.02,
          hairHex,
        ),
        this.makeColoredBox(
          `${prefix}-afro-sides`,
          headW + 0.28,
          0.22,
          headD + 0.12,
          0,
          headH + 0.04,
          -0.02,
          hairHex,
        ),
        this.makeColoredBox(
          `${prefix}-afro-crown`,
          headW + 0.12,
          0.1,
          headD + 0.12,
          0,
          headH + 0.26,
          -0.02,
          hairHex,
        ),
      );
    } else if (style === "guard-cap") {
      const capHex = "#1C263B";
      out.push(
        this.makeColoredBox(
          `${prefix}-gcap-crown`,
          headW + 0.05,
          0.12,
          headD + 0.05,
          0,
          headH + 0.02,
          -0.01,
          capHex,
        ),
        this.makeColoredBox(
          `${prefix}-gcap-top`,
          headW + 0.1,
          0.07,
          headD + 0.1,
          0,
          headH + 0.1,
          -0.01,
          capHex,
        ),
        this.makeColoredBox(
          `${prefix}-gcap-visor`,
          headW + 0.04,
          0.04,
          0.19,
          0,
          headH - 0.025,
          headD * 0.5 + 0.08,
          darkHex,
        ),
        this.makeColoredBox(
          `${prefix}-gcap-badge`,
          0.08,
          0.08,
          0.03,
          0,
          headH + 0.05,
          headD * 0.5 + 0.032,
          accentHex,
        ),
      );
    }

    // Signature chunky biker sunglasses
    if (patron.palette.hasShades) {
      const shadesHex = patron.archetype === "boss" ? "#2B080A" : darkHex;
      out.push(
        this.makeColoredBox(
          `${prefix}-shades-front`,
          headW + 0.02,
          0.095,
          0.04,
          0,
          headH * 0.58,
          headD * 0.5 + 0.018,
          shadesHex,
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

  private buildWoundVoxels(prefix: string): void {
    const specs: readonly {
      readonly zone: "head" | "torso" | "leftArm" | "rightArm";
      readonly parent: TransformNode;
      readonly pos: readonly [number, number, number];
      readonly size: number;
      readonly threshold: number;
    }[] = [
      { zone: "head", parent: this.headPivot, pos: [-0.14, 0.36, 0.2], size: 0.09, threshold: 1 },
      { zone: "head", parent: this.headPivot, pos: [0.16, 0.24, 0.19], size: 0.085, threshold: 2 },
      { zone: "head", parent: this.headPivot, pos: [0.02, 0.43, 0.05], size: 0.1, threshold: 3 },
      { zone: "torso", parent: this.torsoPivot, pos: [0.1, 0.38, 0.14], size: 0.11, threshold: 1 },
      { zone: "torso", parent: this.torsoPivot, pos: [-0.13, 0.24, 0.14], size: 0.1, threshold: 2 },
      { zone: "torso", parent: this.torsoPivot, pos: [0.0, 0.32, -0.14], size: 0.11, threshold: 3 },
      {
        zone: "leftArm",
        parent: this.armLeftPivot,
        pos: [-0.07, -0.22, 0.06],
        size: 0.08,
        threshold: 1,
      },
      {
        zone: "leftArm",
        parent: this.armLeftPivot,
        pos: [0.02, -0.4, 0.07],
        size: 0.075,
        threshold: 2,
      },
      {
        zone: "rightArm",
        parent: this.armRightPivot,
        pos: [0.07, -0.22, 0.06],
        size: 0.08,
        threshold: 1,
      },
      {
        zone: "rightArm",
        parent: this.armRightPivot,
        pos: [-0.02, -0.4, 0.07],
        size: 0.075,
        threshold: 2,
      },
    ];

    for (let i = 0; i < specs.length; i += 1) {
      const s = specs[i];
      if (!s) continue;
      const proto = i % 2 === 0 ? this.shared.woundProtoDark : this.shared.woundProtoBright;
      const cube = proto.createInstance(`${prefix}-wound-${String(i)}`);
      cube.parent = s.parent;
      cube.position.set(s.pos[0], s.pos[1], s.pos[2]);
      cube.scaling.setAll(s.size);
      cube.rotation.set(i * 0.4, i * 0.6, i * 0.25);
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
    this.settledKoPoseApplied = false;
    this.lastRootX = Number.NaN;
    this.lastRootY = Number.NaN;
    this.lastRootZ = Number.NaN;
    this.lastRootYaw = Number.NaN;

    this.skinMat.diffuseColor.copyFrom(this.baseSkinColor);
    this.skinMat.emissiveColor.copyFrom(BLACK_COLOR);
    this.shirtMat.diffuseColor.copyFrom(this.baseShirtColor);
    this.shirtMat.emissiveColor.copyFrom(BLACK_COLOR);
    if (this.vestMat && this.baseVestColor) {
      this.vestMat.diffuseColor.copyFrom(this.baseVestColor);
      this.vestMat.emissiveColor.copyFrom(BLACK_COLOR);
    }
    for (const slot of this.woundSlots) {
      slot.mesh.setEnabled(false);
    }

    this.update(patron, catalog, elapsedSec, brawlActive);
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
      maxSimultaneousLights: 4,
    });
    if (inst) {
      inst.root.parent = this.weaponMount;
      inst.root.position.set(grip.posX, grip.posY, grip.posZ);
      inst.root.rotation.set(grip.rotX, grip.rotY, grip.rotZ);
      inst.root.scaling.setAll(grip.scale);
      this.weaponInstance = inst;
      this.weaponUsingCompiledModel = true;
    } else {
      const fallback = createFallbackWeaponMesh(
        this.scene,
        weaponId,
        `fighter-${this.patronId}`,
        this.shared.fallbackWeaponMat,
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

    // 3. Progressive blood staining & hit-flash visuals
    this.syncDamageVisuals(patron);

    // 4. Procedural pose animation
    this.updatePose(patron, elapsedSec, brawlActive);
  }

  private syncDamageVisuals(patron: PatronEntity): void {
    // Update DynamicTexture face only when expression or blood stage changes
    const headBloodStage = Math.min(
      4,
      patron.zoneHits.head + (patron.bloodLevel >= 0.7 ? 2 : patron.bloodLevel >= 0.35 ? 1 : 0),
    );
    if (
      this.faceTexture &&
      (this.lastFace !== patron.face || this.lastHeadBloodStage !== headBloodStage)
    ) {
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
    }

    // Stain skin/shirt/vest materials subtly in quantized buckets so outfits stay crisp & legible
    const tintBucket = Math.round(patron.bloodLevel * 10);
    const tintChanged = tintBucket !== this.lastBloodTintBucket;
    if (tintChanged) {
      this.lastBloodTintBucket = tintBucket;
      const ratio = tintBucket / 10;
      Color3.LerpToRef(
        this.baseSkinColor,
        BLOOD_STAIN_COLOR,
        ratio * 0.14,
        this.skinMat.diffuseColor,
      );
      Color3.LerpToRef(
        this.baseShirtColor,
        BLOOD_STAIN_COLOR,
        ratio * 0.18,
        this.shirtMat.diffuseColor,
      );
      if (this.vestMat && this.baseVestColor) {
        Color3.LerpToRef(
          this.baseVestColor,
          BLOOD_DEEP_COLOR,
          ratio * 0.18,
          this.vestMat.diffuseColor,
        );
      }
    }

    // Track zoneHits independently of bloodLevel tint buckets so limb wounds still reveal
    // after bloodLevel saturates at 1.0 or when light strikes stay within one bucket.
    const zoneHitsTotal =
      patron.zoneHits.head +
      patron.zoneHits.torso +
      patron.zoneHits.leftArm +
      patron.zoneHits.rightArm;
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

    // Hit flash & windup telegraph emissive glow
    const flashActive = patron.hitFlashTimer > 0;
    const windupActive = !flashActive && patron.state === "windup";
    if (flashActive !== this.lastHitFlashActive || windupActive !== this.lastWindupActive) {
      this.lastHitFlashActive = flashActive;
      this.lastWindupActive = windupActive;
      const emissive = flashActive
        ? HIT_FLASH_EMISSIVE
        : windupActive
          ? WINDUP_EMISSIVE
          : BLACK_COLOR;
      this.skinMat.emissiveColor.copyFrom(emissive);
      this.shirtMat.emissiveColor.copyFrom(emissive);
      if (this.vestMat) {
        this.vestMat.emissiveColor.copyFrom(emissive);
      }
    }
  }

  private updatePose(patron: PatronEntity, elapsedSec: number, brawlActive: boolean): void {
    const phase = elapsedSec + patron.index * 0.9;

    // Reset bodyPivot defaults unless downed
    if (patron.state === "downed") {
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
      // Tumble backward flat onto the concrete floor
      this.bodyPivot.position.set(0, 0.16 * eased, -0.32 * eased);
      this.bodyPivot.rotation.set(
        -Math.PI * 0.5 * eased,
        0,
        (patron.index % 2 === 0 ? 1 : -1) * 0.18 * eased,
      );

      this.torsoPivot.rotation.set(0, 0, 0);
      this.headPivot.rotation.set(0.15 * eased, ((patron.index % 3) - 1) * 0.35 * eased, 0);
      this.armLeftPivot.rotation.set(-0.3 * eased, 0, 0.95 * eased);
      this.armRightPivot.rotation.set(-0.4 * eased, 0, -1.05 * eased);
      this.legLeftPivot.rotation.set(0.12 * eased, 0, 0.24 * eased);
      this.legRightPivot.rotation.set(-0.08 * eased, 0, -0.28 * eased);
      this.settledKoPoseApplied = isSettled;
      return;
    }

    this.settledKoPoseApplied = false;
    this.bodyPivot.position.set(0, 0, 0);
    this.bodyPivot.rotation.set(0, 0, 0);

    if (patron.state === "staggered") {
      const wobble = Math.sin(elapsedSec * 16 + patron.index) * 0.18;
      this.torsoPivot.rotation.set(-0.34, wobble, wobble * 0.5);
      this.headPivot.rotation.set(-0.32, -wobble * 1.2, 0);
      this.armLeftPivot.rotation.set(-1.1, 0, 0.65);
      this.armRightPivot.rotation.set(-1.15, 0, -0.65);
      this.legLeftPivot.rotation.set(0.2, 0, 0.08);
      this.legRightPivot.rotation.set(-0.2, 0, -0.08);
      return;
    }

    if (patron.state === "windup") {
      // Unmistakable high-cocked strike telegraph so player can read Timed Parry!
      const tremble = Math.sin(elapsedSec * 28) * 0.05;
      this.torsoPivot.rotation.set(-0.12, -0.42, 0.06);
      this.headPivot.rotation.set(0.05, 0.35, 0);
      this.armLeftPivot.rotation.set(-1.15, 0.3, 0.22);
      this.armRightPivot.rotation.set(-2.45 + tremble, -0.25, -0.36);
      this.legLeftPivot.rotation.set(-0.25, 0, 0);
      this.legRightPivot.rotation.set(0.25, 0, 0);
      return;
    }

    if (patron.swingTimer > 0 && patron.swingDuration > 0) {
      // Snappy punch / weapon follow-through arc
      const progress = Math.max(0, Math.min(1, 1 - patron.swingTimer / patron.swingDuration));
      const snap = Math.sin(progress * Math.PI);
      this.torsoPivot.rotation.set(0.18 * snap, 0.52 * snap, -0.08 * snap);
      this.headPivot.rotation.set(0.06, -0.3 * snap, 0);
      this.armLeftPivot.rotation.set(-0.85, 0.15, 0.15);
      this.armRightPivot.rotation.set(-1.45 - 0.55 * (1 - progress), 0.45 * snap, -0.15);
      this.legLeftPivot.rotation.set(0.28 * snap, 0, 0);
      this.legRightPivot.rotation.set(-0.28 * snap, 0, 0);
      return;
    }

    if (patron.state === "chase" || patron.state === "seek_weapon" || patron.state === "recover") {
      const speedMag = Math.hypot(patron.vx, patron.vz);
      const stride = Math.sin(patron.walkPhase) * Math.min(1, speedMag / 2.2);
      this.torsoPivot.rotation.set(0.14, stride * 0.14, 0);
      this.headPivot.rotation.set(-0.08, -stride * 0.1, 0);
      this.legLeftPivot.rotation.set(stride * 0.62, 0, 0);
      this.legRightPivot.rotation.set(-stride * 0.62, 0, 0);
      // Raised brawler guard while closing distance
      this.armLeftPivot.rotation.set(-1.12 - stride * 0.24, 0.22, 0.12);
      this.armRightPivot.rotation.set(
        patron.weaponId !== "fists" ? -0.95 + stride * 0.18 : -1.24 + stride * 0.24,
        -0.18,
        -0.14,
      );
      return;
    }

    // Calm Before the Storm — distinct lively tavern poses by station!
    const breath = Math.sin(phase * 2.1);
    const sway = Math.sin(phase * 1.35);
    this.legLeftPivot.rotation.set(0, 0, 0);
    this.legRightPivot.rotation.set(0, 0, 0);

    if (patron.station === "dance" && !brawlActive) {
      // Lively 1970s Disco boogie (bouncing knees, groovy hip sway, alternating disco arm pumps!)
      const beat = elapsedSec * Math.PI * 2 + patron.index * 1.1;
      const bounce = Math.abs(Math.sin(beat));
      const groove = Math.sin(beat * 0.5);
      this.bodyPivot.position.y = bounce * 0.075;
      this.torsoPivot.rotation.set(0.06 + bounce * 0.06, groove * 0.28, groove * 0.12);
      this.headPivot.rotation.set(bounce * 0.08, -groove * 0.18, -groove * 0.08);
      this.legLeftPivot.rotation.set(bounce * 0.24 * (groove >= 0 ? 1 : -0.6), 0, -0.06);
      this.legRightPivot.rotation.set(bounce * 0.24 * (groove < 0 ? 1 : -0.6), 0, 0.06);
      // Alternating Saturday Night Fever finger-point & groovy elbow pump
      const leftUp = Math.max(0, groove);
      const rightUp = Math.max(0, -groove);
      this.armLeftPivot.rotation.set(-0.9 - leftUp * 1.35, 0.35 * leftUp, 0.25 + leftUp * 0.35);
      this.armRightPivot.rotation.set(
        -0.9 - rightUp * 1.35,
        -0.35 * rightUp,
        -0.25 - rightUp * 0.35,
      );
    } else if (patron.station === "weight-room" && !brawlActive) {
      // Gym muscle-inmate alternating bicep curls & solid stance
      const curl = Math.sin(elapsedSec * 3.4 + patron.index * 1.3);
      this.torsoPivot.rotation.set(0.05, curl * 0.08, 0);
      this.headPivot.rotation.set(0.03, -curl * 0.08, 0);
      this.armLeftPivot.rotation.set(-0.75 - Math.max(0, curl) * 0.9, 0.1, 0.14);
      this.armRightPivot.rotation.set(-0.75 - Math.max(0, -curl) * 0.9, -0.1, -0.14);
    } else if (patron.station === "catwalk" && !brawlActive) {
      // Alert Prison Guard catwalk watch: tall posture, scanning left-right with baton ready
      const scan = Math.sin(phase * 0.65);
      this.torsoPivot.rotation.set(0.02, scan * 0.14, 0);
      this.headPivot.rotation.set(0.04, scan * 0.38, 0);
      this.armLeftPivot.rotation.set(-0.22, 0.18, 0.08);
      this.armRightPivot.rotation.set(-0.52 + breath * 0.04, -0.12, -0.08);
    } else if (patron.station === "lounge" && !brawlActive) {
      // Cool 70s club swagger with rhythmic head bob
      const nod = Math.sin(elapsedSec * 4.2 + patron.index);
      this.torsoPivot.rotation.set(0.02, sway * 0.12, sway * 0.04);
      this.headPivot.rotation.set(nod * 0.09, Math.sin(phase * 0.8) * 0.24, 0);
      this.armLeftPivot.rotation.set(-0.35, 0.1, 0.12);
      this.armRightPivot.rotation.set(-0.48 + nod * 0.1, -0.12, -0.1);
    } else if (patron.station === "stage" && !brawlActive) {
      const groove = Math.sin(elapsedSec * 5.2 + patron.index * 1.4);
      this.torsoPivot.rotation.set(0.08 + Math.abs(groove) * 0.08, groove * 0.14, groove * 0.06);
      this.headPivot.rotation.set(groove * 0.14, -groove * 0.1, 0);
      this.armLeftPivot.rotation.set(-0.95 + groove * 0.2, 0.45, 0.12);
      this.armRightPivot.rotation.set(-0.95 - groove * 0.28, -0.35, -0.1);
    } else if (patron.station === "pool" && !brawlActive) {
      this.torsoPivot.rotation.set(0.24 + breath * 0.03, sway * 0.06, 0);
      this.headPivot.rotation.set(-0.18, sway * 0.08, 0);
      this.armLeftPivot.rotation.set(-0.65, 0.25, 0.08);
      this.armRightPivot.rotation.set(-0.55 + Math.sin(phase * 2.5) * 0.12, -0.1, -0.1);
    } else if (patron.station === "bar" && !brawlActive) {
      const sip = Math.max(0, Math.sin(phase * 0.85));
      this.torsoPivot.rotation.set(0.04, sway * 0.08, 0);
      this.headPivot.rotation.set(breath * 0.05, Math.sin(phase * 0.7) * 0.22, 0);
      this.armLeftPivot.rotation.set(-0.22, 0, 0.06);
      this.armRightPivot.rotation.set(-0.35 - sip * 0.85, -0.15, -0.06);
    } else {
      // Tables, mezzanine, backroom conversational idle
      this.torsoPivot.rotation.set(0.03 + breath * 0.025, sway * 0.08, 0);
      this.headPivot.rotation.set(breath * 0.04, Math.sin(phase * 0.9) * 0.28, 0);
      this.armLeftPivot.rotation.set(-0.18 + Math.max(0, sway) * 0.22, 0, 0.08);
      this.armRightPivot.rotation.set(-0.18 + Math.max(0, -sway) * 0.22, 0, -0.08);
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
