import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { DynamicTexture } from "@babylonjs/core/Materials/Textures/dynamicTexture";
import { Texture } from "@babylonjs/core/Materials/Textures/texture";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { CreateBox } from "@babylonjs/core/Meshes/Builders/boxBuilder";
import { CreatePlane } from "@babylonjs/core/Meshes/Builders/planeBuilder";
import type { Mesh } from "@babylonjs/core/Meshes/mesh";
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
  readonly mesh: Mesh;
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
  private readonly bodyPivot: TransformNode;
  private readonly torsoPivot: TransformNode;
  private readonly headPivot: TransformNode;
  private readonly armLeftPivot: TransformNode;
  private readonly armRightPivot: TransformNode;
  private readonly legLeftPivot: TransformNode;
  private readonly legRightPivot: TransformNode;
  private readonly weaponMount: TransformNode;

  private readonly skinMat: StandardMaterial;
  private readonly shirtMat: StandardMaterial;
  private readonly vestMat: StandardMaterial | null;
  private readonly bloodWoundMat: StandardMaterial;
  private readonly bloodWoundBrightMat: StandardMaterial;
  private readonly fallbackWeaponMat: StandardMaterial;
  private readonly materials: StandardMaterial[] = [];
  private readonly meshes: Mesh[] = [];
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
  private lastHitFlashActive = false;
  private lastWindupActive = false;

  private currentWeaponId: WeaponId = "fists";
  private weaponInstance: ModelInstance | null = null;
  private weaponFallbackMesh: Mesh | null = null;
  private weaponUsingCompiledModel = false;
  private disposed = false;

  constructor(scene: Scene, patron: PatronEntity) {
    this.scene = scene;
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

    // Body pivot handles KO tumble rotation + scale cleanly
    this.bodyPivot = new TransformNode(`${prefix}-body`, scene);
    this.bodyPivot.parent = this.root;
    this.bodyPivot.scaling.set(this.baseWidthScale, this.baseHeightScale, this.baseWidthScale);

    // Core materials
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
    const pantsMat = createVoxelMaterial(
      scene,
      `${prefix}-pants`,
      patron.palette.pantsHex,
      this.materials,
    );
    const bootMat = createVoxelMaterial(scene, `${prefix}-boot`, "#1A1818", this.materials);
    const hairMat = createVoxelMaterial(
      scene,
      `${prefix}-hair`,
      patron.palette.hairHex,
      this.materials,
    );
    const accentMat = createVoxelMaterial(
      scene,
      `${prefix}-accent`,
      patron.palette.accentHex,
      this.materials,
    );
    this.bloodWoundMat = createVoxelMaterial(
      scene,
      `${prefix}-wound`,
      BAR_PALETTE.bloodMid,
      this.materials,
    );
    this.bloodWoundMat.emissiveColor = new Color3(0.18, 0.01, 0.01);
    this.bloodWoundBrightMat = createVoxelMaterial(
      scene,
      `${prefix}-wound-bright`,
      BAR_PALETTE.bloodBright,
      this.materials,
    );
    this.bloodWoundBrightMat.emissiveColor = BLOOD_BRIGHT_COLOR.scale(0.24);
    this.fallbackWeaponMat = createVoxelMaterial(
      scene,
      `${prefix}-wp-fallback`,
      "#969CA4",
      this.materials,
    );

    this.baseSkinColor = this.skinMat.diffuseColor.clone();
    this.baseShirtColor = this.shirtMat.diffuseColor.clone();
    this.baseVestColor = this.vestMat ? this.vestMat.diffuseColor.clone() : null;

    // ---- Legs (hip y = 0.68 -> boots at y = 0.0) ----
    this.legLeftPivot = new TransformNode(`${prefix}-leg-l`, scene);
    this.legLeftPivot.parent = this.bodyPivot;
    this.legLeftPivot.position.set(-0.125, 0.68, 0);

    this.legRightPivot = new TransformNode(`${prefix}-leg-r`, scene);
    this.legRightPivot.parent = this.bodyPivot;
    this.legRightPivot.position.set(0.125, 0.68, 0);

    for (const [side, pivot] of [
      ["l", this.legLeftPivot],
      ["r", this.legRightPivot],
    ] as const) {
      const pant = this.addBox(`${prefix}-pant-${side}`, 0.19, 0.5, 0.2, pantsMat, pivot);
      pant.position.set(0, -0.25, 0);
      const boot = this.addBox(`${prefix}-boot-${side}`, 0.2, 0.18, 0.25, bootMat, pivot);
      boot.position.set(0, -0.59, 0.025);
    }

    // ---- Torso (hip y = 0.68 -> shoulders y = 1.26) ----
    this.torsoPivot = new TransformNode(`${prefix}-torso`, scene);
    this.torsoPivot.parent = this.bodyPivot;
    this.torsoPivot.position.set(0, 0.68, 0);

    const chest = this.addBox(`${prefix}-chest`, 0.48, 0.58, 0.26, this.shirtMat, this.torsoPivot);
    chest.position.set(0, 0.29, 0);

    // Belt + buckle detail
    const belt = this.addBox(`${prefix}-belt`, 0.5, 0.075, 0.28, bootMat, this.torsoPivot);
    belt.position.set(0, 0.035, 0);
    const buckle = this.addBox(`${prefix}-buckle`, 0.1, 0.078, 0.29, accentMat, this.torsoPivot);
    buckle.position.set(0, 0.035, 0.005);

    // Optional biker leather vest (open front lapels + back panel + patch)
    if (this.vestMat) {
      const vestBack = this.addBox(
        `${prefix}-vest-back`,
        0.5,
        0.55,
        0.05,
        this.vestMat,
        this.torsoPivot,
      );
      vestBack.position.set(0, 0.3, -0.125);
      const vestL = this.addBox(
        `${prefix}-vest-l`,
        0.18,
        0.54,
        0.28,
        this.vestMat,
        this.torsoPivot,
      );
      vestL.position.set(-0.165, 0.3, 0.005);
      const vestR = this.addBox(
        `${prefix}-vest-r`,
        0.18,
        0.54,
        0.28,
        this.vestMat,
        this.torsoPivot,
      );
      vestR.position.set(0.165, 0.3, 0.005);
      // Biker club accent emblem on back
      const patch = this.addBox(
        `${prefix}-vest-patch`,
        0.22,
        0.2,
        0.02,
        accentMat,
        this.torsoPivot,
      );
      patch.position.set(0, 0.35, -0.155);
    }

    // Optional bartender / kitchen apron
    if (patron.palette.hasApron) {
      const apronMat = createVoxelMaterial(scene, `${prefix}-apron`, "#1B1D20", this.materials);
      const apronFront = this.addBox(
        `${prefix}-apron-front`,
        0.4,
        0.64,
        0.04,
        apronMat,
        this.torsoPivot,
      );
      apronFront.position.set(0, 0.16, 0.145);
      const apronBib = this.addBox(
        `${prefix}-apron-bib`,
        0.26,
        0.24,
        0.04,
        apronMat,
        this.torsoPivot,
      );
      apronBib.position.set(0, 0.44, 0.145);
    }

    // Optional Prison Officer golden chest badge + navy shoulder epaulets (pttr_ref_07.jpg!)
    if (patron.palette.hasBadge) {
      const badgeMat = createVoxelMaterial(scene, `${prefix}-badge`, "#F2C94C", this.materials);
      const badge = this.addBox(
        `${prefix}-badge-shield`,
        0.085,
        0.095,
        0.02,
        badgeMat,
        this.torsoPivot,
      );
      badge.position.set(0.13, 0.43, 0.138);
      const epMat = createVoxelMaterial(scene, `${prefix}-epaulet`, "#1D2638", this.materials);
      for (const sx of [-1, 1]) {
        const ep = this.addBox(
          `${prefix}-ep-${sx < 0 ? "l" : "r"}`,
          0.14,
          0.032,
          0.12,
          epMat,
          this.torsoPivot,
        );
        ep.position.set(sx * 0.17, 0.59, 0);
      }
      // Officer chest pocket flap
      const pocket = this.addBox(`${prefix}-pocket`, 0.11, 0.085, 0.015, epMat, this.torsoPivot);
      pocket.position.set(-0.13, 0.41, 0.136);
    }

    // Optional 1970s Disco checkered or striped leisure-suit pattern accents (pttr_ref_04.jpg!)
    if (
      patron.palette.patternHex &&
      (patron.palette.pattern === "checker" || patron.palette.pattern === "stripe")
    ) {
      const patMat = createVoxelMaterial(
        scene,
        `${prefix}-pattern`,
        patron.palette.patternHex,
        this.materials,
      );
      if (patron.palette.pattern === "checker") {
        // Staggered retro voxel checkerboard squares on front & back of torso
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
              const sq = this.addBox(
                `${prefix}-chk-${String(r)}-${String(c)}-${fz > 0 ? "f" : "b"}`,
                0.12,
                0.12,
                0.012,
                patMat,
                this.torsoPivot,
              );
              sq.position.set(px, py, fz);
            }
          }
        }
        // Matching checkered outer-leg accent squares
        for (const [side, pivot] of [
          ["l", this.legLeftPivot],
          ["r", this.legRightPivot],
        ] as const) {
          const sign = side === "l" ? -1 : 1;
          for (const ly of [-0.14, -0.34]) {
            const lsq = this.addBox(
              `${prefix}-lchk-${side}-${String(ly)}`,
              0.015,
              0.11,
              0.11,
              patMat,
              pivot,
            );
            lsq.position.set(sign * 0.098, ly, 0);
          }
        }
      } else {
        // Bold vertical 70s disco leisure stripes down chest, back, and outer trouser seams
        for (const px of [-0.11, 0.11]) {
          for (const fz of [0.134, -0.134]) {
            const st = this.addBox(
              `${prefix}-str-${String(px)}-${fz > 0 ? "f" : "b"}`,
              0.065,
              0.48,
              0.012,
              patMat,
              this.torsoPivot,
            );
            st.position.set(px, 0.31, fz);
          }
        }
        for (const [side, pivot] of [
          ["l", this.legLeftPivot],
          ["r", this.legRightPivot],
        ] as const) {
          const sign = side === "l" ? -1 : 1;
          const lst = this.addBox(`${prefix}-lstr-${side}`, 0.015, 0.46, 0.055, patMat, pivot);
          lst.position.set(sign * 0.098, -0.25, 0);
        }
      }
    }

    // ---- Oversized Chunky Voxel Head (neck y = 0.59 above hip) ----
    this.headPivot = new TransformNode(`${prefix}-head`, scene);
    this.headPivot.parent = this.torsoPivot;
    this.headPivot.position.set(0, 0.59, 0);

    const headW = 0.44;
    const headH = 0.44;
    const headD = 0.42;
    const skull = this.addBox(`${prefix}-skull`, headW, headH, headD, this.skinMat, this.headPivot);
    skull.position.set(0, headH * 0.5, 0);

    // Blocky side ears
    for (const sx of [-1, 1]) {
      const ear = this.addBox(
        `${prefix}-ear-${sx < 0 ? "l" : "r"}`,
        0.05,
        0.11,
        0.09,
        this.skinMat,
        this.headPivot,
      );
      ear.position.set(sx * (headW * 0.5 + 0.02), headH * 0.48, -0.02);
    }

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
      // Headless NullEngine fallback: crisp minimal voxel eye blocks
      this.faceTexture = null;
      const eyeL = this.addBox(`${prefix}-eye-l`, 0.06, 0.05, 0.02, bootMat, this.headPivot);
      eyeL.position.set(-0.09, headH * 0.56, headD * 0.5 + 0.008);
      const eyeR = this.addBox(`${prefix}-eye-r`, 0.06, 0.05, 0.02, bootMat, this.headPivot);
      eyeR.position.set(0.09, headH * 0.56, headD * 0.5 + 0.008);
    }

    // Hair & headgear voxels
    this.buildHeadgear(prefix, patron, headW, headH, headD, hairMat, accentMat, bootMat);

    // ---- Articulated Boxy Arms & Weapon Mount ----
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
      const upperMat = sleeveless ? this.skinMat : this.shirtMat;
      const upper = this.addBox(`${prefix}-uarm-${side}`, 0.16, 0.28, 0.16, upperMat, pivot);
      upper.position.set(0, -0.14, 0);
      const forearm = this.addBox(`${prefix}-farm-${side}`, 0.15, 0.24, 0.15, this.skinMat, pivot);
      forearm.position.set(0, -0.38, 0);
      const fist = this.addBox(`${prefix}-fist-${side}`, 0.165, 0.13, 0.165, this.skinMat, pivot);
      fist.position.set(0, -0.53, 0.01);
    }

    this.weaponMount = new TransformNode(`${prefix}-weapon-mount`, scene);
    this.weaponMount.parent = this.armRightPivot;
    this.weaponMount.position.set(0, -0.52, 0.06);

    // ---- Pre-attached Progressive Crimson Voxel Wound Cubes ----
    this.buildWoundVoxels(prefix);
  }

  private addBox(
    name: string,
    width: number,
    height: number,
    depth: number,
    mat: StandardMaterial,
    parent: TransformNode,
  ): Mesh {
    const mesh = CreateBox(name, { width, height, depth }, this.scene);
    mesh.parent = parent;
    mesh.material = mat;
    mesh.isPickable = false;
    this.meshes.push(mesh);
    return mesh;
  }

  private buildHeadgear(
    prefix: string,
    patron: PatronEntity,
    headW: number,
    headH: number,
    headD: number,
    hairMat: StandardMaterial,
    accentMat: StandardMaterial,
    darkMat: StandardMaterial,
  ): void {
    const style = patron.palette.hairStyle;
    if (style === "short") {
      const top = this.addBox(
        `${prefix}-hair-top`,
        headW + 0.03,
        0.1,
        headD + 0.03,
        hairMat,
        this.headPivot,
      );
      top.position.set(0, headH + 0.03, -0.01);
      const back = this.addBox(
        `${prefix}-hair-back`,
        headW + 0.03,
        0.28,
        0.09,
        hairMat,
        this.headPivot,
      );
      back.position.set(0, headH * 0.65, -headD * 0.5 - 0.01);
    } else if (style === "mohawk") {
      const crest = this.addBox(
        `${prefix}-hair-mohawk`,
        0.1,
        0.22,
        headD + 0.04,
        hairMat,
        this.headPivot,
      );
      crest.position.set(0, headH + 0.09, -0.01);
      const tip = this.addBox(
        `${prefix}-hair-mohawk-tip`,
        0.08,
        0.12,
        0.26,
        accentMat,
        this.headPivot,
      );
      tip.position.set(0, headH + 0.19, 0.04);
    } else if (style === "ponytail") {
      const top = this.addBox(
        `${prefix}-hair-top`,
        headW + 0.03,
        0.1,
        headD + 0.03,
        hairMat,
        this.headPivot,
      );
      top.position.set(0, headH + 0.03, -0.01);
      const back = this.addBox(
        `${prefix}-hair-back`,
        headW + 0.03,
        0.34,
        0.08,
        hairMat,
        this.headPivot,
      );
      back.position.set(0, headH * 0.56, -headD * 0.5 - 0.02);
      const tail = this.addBox(`${prefix}-hair-tail`, 0.13, 0.32, 0.11, hairMat, this.headPivot);
      tail.position.set(0, headH * 0.25, -headD * 0.5 - 0.09);
      tail.rotation.x = 0.24;
    } else if (style === "bandana") {
      const band = this.addBox(
        `${prefix}-bandana`,
        headW + 0.04,
        0.13,
        headD + 0.04,
        accentMat,
        this.headPivot,
      );
      band.position.set(0, headH - 0.04, 0);
      const dome = this.addBox(
        `${prefix}-bandana-top`,
        headW + 0.02,
        0.06,
        headD + 0.02,
        accentMat,
        this.headPivot,
      );
      dome.position.set(0, headH + 0.04, 0);
      const tailL = this.addBox(`${prefix}-bandana-tl`, 0.07, 0.2, 0.04, accentMat, this.headPivot);
      tailL.position.set(-0.06, headH * 0.65, -headD * 0.5 - 0.04);
      tailL.rotation.set(0.32, 0, -0.18);
      const tailR = this.addBox(`${prefix}-bandana-tr`, 0.07, 0.2, 0.04, accentMat, this.headPivot);
      tailR.position.set(0.06, headH * 0.65, -headD * 0.5 - 0.04);
      tailR.rotation.set(0.32, 0, 0.18);
    } else if (style === "cap") {
      const crown = this.addBox(
        `${prefix}-cap-crown`,
        headW + 0.04,
        0.14,
        headD + 0.04,
        accentMat,
        this.headPivot,
      );
      crown.position.set(0, headH + 0.02, 0);
      const brim = this.addBox(
        `${prefix}-cap-brim`,
        headW + 0.04,
        0.045,
        0.22,
        darkMat,
        this.headPivot,
      );
      brim.position.set(0, headH - 0.03, headD * 0.5 + 0.09);
    } else if (style === "beanie") {
      const cuff = this.addBox(
        `${prefix}-beanie-cuff`,
        headW + 0.05,
        0.1,
        headD + 0.05,
        accentMat,
        this.headPivot,
      );
      cuff.position.set(0, headH - 0.02, 0);
      const dome = this.addBox(
        `${prefix}-beanie-top`,
        headW - 0.02,
        0.12,
        headD - 0.02,
        accentMat,
        this.headPivot,
      );
      dome.position.set(0, headH + 0.08, -0.01);
    } else if (style === "afro") {
      // Iconic big chunky 1970s disco afro crown (pttr_ref_04.jpg!)
      const core = this.addBox(
        `${prefix}-afro-core`,
        headW + 0.22,
        0.34,
        headD + 0.22,
        hairMat,
        this.headPivot,
      );
      core.position.set(0, headH + 0.07, -0.02);
      const sides = this.addBox(
        `${prefix}-afro-sides`,
        headW + 0.28,
        0.22,
        headD + 0.12,
        hairMat,
        this.headPivot,
      );
      sides.position.set(0, headH + 0.04, -0.02);
      const crown = this.addBox(
        `${prefix}-afro-crown`,
        headW + 0.12,
        0.1,
        headD + 0.12,
        hairMat,
        this.headPivot,
      );
      crown.position.set(0, headH + 0.26, -0.02);
    } else if (style === "guard-cap") {
      // Navy-blue peaked Prison Officer cap with dark visor & silver/gold emblem (pttr_ref_07.jpg!)
      const capMat = createVoxelMaterial(this.scene, `${prefix}-gcap`, "#1C263B", this.materials);
      const crown = this.addBox(
        `${prefix}-gcap-crown`,
        headW + 0.05,
        0.12,
        headD + 0.05,
        capMat,
        this.headPivot,
      );
      crown.position.set(0, headH + 0.02, -0.01);
      const flare = this.addBox(
        `${prefix}-gcap-top`,
        headW + 0.1,
        0.07,
        headD + 0.1,
        capMat,
        this.headPivot,
      );
      flare.position.set(0, headH + 0.1, -0.01);
      const visor = this.addBox(
        `${prefix}-gcap-visor`,
        headW + 0.04,
        0.04,
        0.19,
        darkMat,
        this.headPivot,
      );
      visor.position.set(0, headH - 0.025, headD * 0.5 + 0.08);
      const emblem = this.addBox(
        `${prefix}-gcap-badge`,
        0.08,
        0.08,
        0.03,
        accentMat,
        this.headPivot,
      );
      emblem.position.set(0, headH + 0.05, headD * 0.5 + 0.032);
    }

    // Signature chunky biker sunglasses
    if (patron.palette.hasShades) {
      const shadesMat =
        patron.archetype === "boss"
          ? createVoxelMaterial(this.scene, `${prefix}-boss-shades`, "#2B080A", this.materials)
          : darkMat;
      const visor = this.addBox(
        `${prefix}-shades-front`,
        headW + 0.02,
        0.095,
        0.04,
        shadesMat,
        this.headPivot,
      );
      visor.position.set(0, headH * 0.58, headD * 0.5 + 0.018);
      for (const sx of [-1, 1]) {
        const temple = this.addBox(
          `${prefix}-shades-t-${sx < 0 ? "l" : "r"}`,
          0.03,
          0.04,
          headD * 0.55,
          shadesMat,
          this.headPivot,
        );
        temple.position.set(sx * (headW * 0.5 + 0.012), headH * 0.59, headD * 0.22);
      }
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
      const cube = this.addBox(
        `${prefix}-wound-${String(i)}`,
        s.size,
        s.size,
        s.size,
        i % 2 === 0 ? this.bloodWoundMat : this.bloodWoundBrightMat,
        s.parent,
      );
      cube.position.set(s.pos[0], s.pos[1], s.pos[2]);
      cube.rotation.set(i * 0.4, i * 0.6, i * 0.25);
      cube.setEnabled(false);
      this.woundSlots.push({ mesh: cube, zone: s.zone, threshold: s.threshold });
    }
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
        this.fallbackWeaponMat,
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

    // 1. World transform
    this.root.position.set(patron.x, patron.y, patron.z);
    this.root.rotation.y = patron.yaw;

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
    if (tintBucket !== this.lastBloodTintBucket) {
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

      // Reveal attached crimson wound voxel cubes per hit zone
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
      return;
    }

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
    if (this.faceTexture) {
      this.faceTexture.dispose();
    }
    for (const mat of this.materials) {
      mat.dispose(false, false);
    }
    this.materials.length = 0;
    this.root.dispose(false, false);
  }
}
