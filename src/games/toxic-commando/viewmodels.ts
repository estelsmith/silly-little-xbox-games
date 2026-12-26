import type { Camera } from "@babylonjs/core/Cameras/camera";
import { Constants } from "@babylonjs/core/Engines/constants";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { DynamicTexture } from "@babylonjs/core/Materials/Textures/dynamicTexture";
import { Texture } from "@babylonjs/core/Materials/Textures/texture";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { Vector4 } from "@babylonjs/core/Maths/math.vector";
import { CreateBox } from "@babylonjs/core/Meshes/Builders/boxBuilder";
import { CreateCylinder } from "@babylonjs/core/Meshes/Builders/cylinderBuilder";
import { CreatePlane } from "@babylonjs/core/Meshes/Builders/planeBuilder";
import type { Mesh } from "@babylonjs/core/Meshes/mesh";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import type { Scene } from "@babylonjs/core/scene";
import type { ModelInstance } from "../../shared/modelAssets.ts";
import type { ToxicModelCatalog } from "./modelCatalog.ts";
import type { ToxicCommandoSimulation } from "./simulation.ts";
import type { PlayerSimState, ToxicModelId, WeaponId } from "./types.ts";

type ViewmodelSlotId = WeaponId | "wonderboy-bat";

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
    adsY: -0.13,
    adsZ: 0.24,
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
    adsZ: 0.25,
    muzzleX: 0.0,
    muzzleY: 0.0648,
    muzzleZ: 0.538,
    scale: 1.0,
  },
  flamethrower: {
    hipX: 0.27,
    hipY: -0.24,
    hipZ: 0.48,
    adsX: 0.0,
    adsY: -0.175,
    adsZ: 0.34,
    muzzleX: 0.0,
    muzzleY: 0.0684,
    muzzleZ: 0.585,
    scale: 1.0,
  },
};

const VIEWMODEL_RENDERING_GROUP = 1;
const MELEE_TOTAL_DURATION_SEC = 0.32;
const FLASH_TEX_SIZE = 128;
const GOLDEN_ANGLE_RAD = 2.399963229728653;

const EMPTY_CAP_UV = new Vector4(0, 0, 0, 0);
const FULL_SIDE_UV = new Vector4(0, 0, 1, 1);

interface ViewmodelSlotRig {
  readonly id: ViewmodelSlotId;
  readonly root: TransformNode;
  readonly fallbacks: Mesh[];
  instance: ModelInstance | null;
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

function assignViewmodelRenderingGroup(node: TransformNode): void {
  for (const mesh of node.getChildMeshes(false)) {
    mesh.isPickable = false;
    mesh.renderingGroupId = VIEWMODEL_RENDERING_GROUP;
  }
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function clamp01(value: number): number {
  return value <= 0 ? 0 : value >= 1 ? 1 : value;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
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
  const underscored = `_${suffix}`;
  const childNodes = root.getChildTransformNodes(false);
  for (let i = 0; i < childNodes.length; i += 1) {
    const node = childNodes[i];
    if (node && (node.name === suffix || node.name.endsWith(underscored))) {
      return node;
    }
  }
  const childMeshes = root.getChildMeshes(false);
  for (let i = 0; i < childMeshes.length; i += 1) {
    const mesh = childMeshes[i];
    if (mesh && (mesh.name === suffix || mesh.name.endsWith(underscored))) {
      return mesh;
    }
  }
  return null;
}

function captureSubPart(root: TransformNode, suffix: string): AnimatedSubPart | null {
  const found = findModelNode(root, suffix);
  if (!found) {
    return null;
  }
  detachQuaternion(found);
  return {
    node: found,
    baseX: found.position.x,
    baseY: found.position.y,
    baseZ: found.position.z,
    baseRotX: found.rotation.x,
    baseRotY: found.rotation.y,
    baseRotZ: found.rotation.z,
    baseScaleX: found.scaling.x,
    baseScaleY: found.scaling.y,
    baseScaleZ: found.scaling.z,
    enabledCached: true,
  };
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
  // glTF __root__ reflects local +X -> world -X; negate dxScreen for screen-right motion
  part.node.position.set(part.baseX - dxScreen, part.baseY + dyUp, part.baseZ + dzFwd);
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

function createMuzzleStarTexture(scene: Scene): DynamicTexture {
  const size = FLASH_TEX_SIZE;
  const half = size * 0.5;
  const tex = new DynamicTexture("vm-tex-muzzle-star", { width: size, height: size }, scene, false);
  const ctx = tex.getContext();
  ctx.clearRect(0, 0, size, size);

  // 1. Soft radial warm amber halo fading completely to (0,0,0,0) well inside margins
  const halo = ctx.createRadialGradient(half, half, 2, half, half, 52);
  halo.addColorStop(0.0, "rgba(255, 224, 138, 0.72)");
  halo.addColorStop(0.28, "rgba(255, 152, 42, 0.44)");
  halo.addColorStop(0.62, "rgba(214, 74, 14, 0.14)");
  halo.addColorStop(1.0, "rgba(0, 0, 0, 0)");
  ctx.fillStyle = halo;
  ctx.beginPath();
  ctx.arc(half, half, 52, 0, Math.PI * 2);
  ctx.fill();

  // 2. Seven irregular wispy golden-amber/orange starburst flame petals
  const petals: ReadonlyArray<{ readonly ang: number; readonly len: number; readonly w: number }> =
    [
      { ang: 0.08, len: 50, w: 9.5 },
      { ang: 0.94, len: 41, w: 8.0 },
      { ang: 1.82, len: 48, w: 9.0 },
      { ang: 2.71, len: 36, w: 7.2 },
      { ang: 3.58, len: 51, w: 10.0 },
      { ang: 4.49, len: 39, w: 7.5 },
      { ang: 5.39, len: 46, w: 8.8 },
    ];
  for (let i = 0; i < petals.length; i += 1) {
    const p = petals[i];
    if (!p) continue;
    ctx.save();
    ctx.translate(half, half);
    ctx.rotate(p.ang);
    const grad = ctx.createLinearGradient(0, 0, p.len, 0);
    grad.addColorStop(0.0, "rgba(255, 242, 186, 0.88)");
    grad.addColorStop(0.32, "rgba(255, 172, 52, 0.68)");
    grad.addColorStop(0.7, "rgba(232, 92, 18, 0.24)");
    grad.addColorStop(1.0, "rgba(0, 0, 0, 0)");
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(-4, 0);
    ctx.quadraticCurveTo(p.len * 0.28, -p.w, p.len, 0);
    ctx.quadraticCurveTo(p.len * 0.28, p.w, -4, 0);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  // 3. Compact intense yellow-white core spark
  const core = ctx.createRadialGradient(half, half, 1, half, half, 22);
  core.addColorStop(0.0, "rgba(255, 255, 246, 1.0)");
  core.addColorStop(0.36, "rgba(255, 244, 188, 0.84)");
  core.addColorStop(0.72, "rgba(255, 176, 58, 0.24)");
  core.addColorStop(1.0, "rgba(0, 0, 0, 0)");
  ctx.fillStyle = core;
  ctx.beginPath();
  ctx.arc(half, half, 22, 0, Math.PI * 2);
  ctx.fill();

  tex.update(true);
  tex.hasAlpha = true;
  tex.wrapU = Texture.CLAMP_ADDRESSMODE;
  tex.wrapV = Texture.CLAMP_ADDRESSMODE;
  return tex;
}

function createMuzzlePlumeTexture(scene: Scene): DynamicTexture {
  const size = FLASH_TEX_SIZE;
  const midY = size * 0.5;
  const tex = new DynamicTexture(
    "vm-tex-muzzle-plume",
    { width: size, height: size },
    scene,
    false,
  );
  const ctx = tex.getContext();
  ctx.clearRect(0, 0, size, size);

  // 1. Overlapping wispy flame tongues starting near u=0 and feathering smoothly to edges/tip
  const tongues: ReadonlyArray<{
    readonly yOff: number;
    readonly len: number;
    readonly halfH: number;
    readonly peakAlpha: number;
  }> = [
    { yOff: 0, len: 114, halfH: 30, peakAlpha: 0.76 },
    { yOff: -7, len: 92, halfH: 20, peakAlpha: 0.48 },
    { yOff: 7, len: 96, halfH: 21, peakAlpha: 0.48 },
  ];
  for (let i = 0; i < tongues.length; i += 1) {
    const t = tongues[i];
    if (!t) continue;
    const grad = ctx.createLinearGradient(0, midY + t.yOff, t.len, midY + t.yOff);
    grad.addColorStop(0.0, "rgba(0, 0, 0, 0)");
    grad.addColorStop(0.08, `rgba(255, 228, 138, ${t.peakAlpha.toFixed(2)})`);
    grad.addColorStop(0.32, `rgba(255, 150, 38, ${(t.peakAlpha * 0.75).toFixed(2)})`);
    grad.addColorStop(0.72, `rgba(220, 72, 14, ${(t.peakAlpha * 0.25).toFixed(2)})`);
    grad.addColorStop(1.0, "rgba(0, 0, 0, 0)");
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(2, midY + t.yOff);
    ctx.quadraticCurveTo(t.len * 0.26, midY + t.yOff - t.halfH, t.len, midY + t.yOff);
    ctx.quadraticCurveTo(t.len * 0.26, midY + t.yOff + t.halfH, 2, midY + t.yOff);
    ctx.closePath();
    ctx.fill();
  }

  // 2. Hot compact inner spear near nozzle origin
  const innerGrad = ctx.createLinearGradient(4, midY, 68, midY);
  innerGrad.addColorStop(0.0, "rgba(0, 0, 0, 0)");
  innerGrad.addColorStop(0.16, "rgba(255, 255, 238, 0.96)");
  innerGrad.addColorStop(0.55, "rgba(255, 222, 120, 0.56)");
  innerGrad.addColorStop(1.0, "rgba(0, 0, 0, 0)");
  ctx.fillStyle = innerGrad;
  ctx.beginPath();
  ctx.moveTo(4, midY);
  ctx.quadraticCurveTo(22, midY - 12, 68, midY);
  ctx.quadraticCurveTo(22, midY + 12, 4, midY);
  ctx.closePath();
  ctx.fill();

  tex.update(true);
  tex.hasAlpha = true;
  tex.wrapU = Texture.CLAMP_ADDRESSMODE;
  tex.wrapV = Texture.CLAMP_ADDRESSMODE;
  return tex;
}

function createFlameJetTexture(scene: Scene): DynamicTexture {
  const size = FLASH_TEX_SIZE;
  const tex = new DynamicTexture("vm-tex-flame-jet", { width: size, height: size }, scene, false);
  const ctx = tex.getContext();
  const img = ctx.getImageData(0, 0, size, size);
  const data = img.data;

  for (let y = 0; y < size; y += 1) {
    // Canvas y = size-1 maps to cylinder v = 0 (nozzle origin); y = 0 maps to v = 1 (far tip)
    const vFromNozzle = 1 - y / (size - 1);
    const nozzleFade = smoothstep(0.02, 0.14, vFromNozzle);
    const edgeGuard = y <= 2 || y >= size - 2 ? 0 : 1;

    for (let x = 0; x < size; x += 1) {
      const idx = (y * size + x) * 4;
      if (edgeGuard === 0 || nozzleFade <= 0) {
        data[idx] = 0;
        data[idx + 1] = 0;
        data[idx + 2] = 0;
        data[idx + 3] = 0;
        continue;
      }

      // Seamless periodic cylindrical turbulence along u in [0, 1]
      const u = x / size;
      const tau = u * Math.PI * 2;
      const waveA = 0.5 + 0.5 * Math.sin(tau * 3 + vFromNozzle * 5.2);
      const waveB = 0.5 + 0.5 * Math.cos(tau * 5 - vFromNozzle * 8.4 + 1.1);
      const waveC = 0.5 + 0.5 * Math.sin(tau * 8 + vFromNozzle * 12.6 + 2.3);
      const turb = waveA * 0.5 + waveB * 0.32 + waveC * 0.18;

      const tipFade = 1 - smoothstep(0.42 + turb * 0.44, 0.94, vFromNozzle);
      const intensity = nozzleFade * tipFade * (0.45 + 0.55 * turb);

      const heat = clamp01(1 - vFromNozzle * 0.85 + turb * 0.25);
      const r = Math.round(clamp01(intensity * 1.35) * 255);
      const g = Math.round(clamp01(intensity * (0.35 + heat * 0.85)) * 255);
      const b = Math.round(clamp01(intensity * Math.max(0, heat - 0.55) * 1.4) * 255);
      const a = Math.round(clamp01(intensity * 1.15) * 255);

      data[idx] = r;
      data[idx + 1] = g;
      data[idx + 2] = b;
      data[idx + 3] = a;
    }
  }

  ctx.putImageData(img, 0, 0);
  tex.update(true);
  tex.hasAlpha = true;
  tex.wrapU = Texture.WRAP_ADDRESSMODE;
  tex.wrapV = Texture.CLAMP_ADDRESSMODE;
  return tex;
}

export class ToxicViewmodelRenderer {
  private readonly scene: Scene;
  private readonly catalog: ToxicModelCatalog;

  private readonly viewmodelRoot: TransformNode;
  private readonly gunRigPivot: TransformNode;
  private readonly batRigPivot: TransformNode;
  private readonly handsRoot: TransformNode;
  private readonly muzzleFlashNode: TransformNode;
  private readonly muzzleStarPlane: Mesh;
  private readonly muzzlePlumeH: Mesh;
  private readonly muzzlePlumeV: Mesh;
  private readonly muzzleCoreGlow: Mesh;
  private readonly gunFlashMeshes: readonly Mesh[];
  private readonly flameConeMesh: Mesh;
  private readonly flameInnerConeMesh: Mesh;

  private readonly slots: Readonly<Record<ViewmodelSlotId, ViewmodelSlotRig>>;
  private readonly handsFallbacks: Mesh[] = [];
  private readonly handsFallbackMaterials: StandardMaterial[] = [];
  private handsInstance: ModelInstance | null = null;
  private handsUsingModel = false;

  // Cached animated weapon & tactical-hand sub-parts captured on rebuildFromModels()
  private arMagazine: AnimatedSubPart | null = null;
  private arChargingHandle: AnimatedSubPart | null = null;
  private arBoltCarrier: AnimatedSubPart | null = null;
  private shotgunPumpForend: AnimatedSubPart | null = null;
  private shotgunReloadShell: AnimatedSubPart | null = null;
  private flamerTankL: AnimatedSubPart | null = null;
  private flamerTankR: AnimatedSubPart | null = null;
  private handRight: AnimatedSubPart | null = null;
  private handLeft: AnimatedSubPart | null = null;

  private readonly ownedMaterials: StandardMaterial[] = [];
  private readonly fallbackMaterials: StandardMaterial[] = [];
  private readonly ownedMeshes: Mesh[] = [];
  private readonly ownedTextures: DynamicTexture[] = [];

  private readonly muzzleFlashMat: StandardMaterial;
  private readonly muzzlePlumeMat: StandardMaterial;
  private readonly muzzleHotMat: StandardMaterial;
  private readonly flameConeMat: StandardMaterial;
  private readonly flameInnerMat: StandardMaterial;

  // Reusable zero-alloc scratch pose for reload & post-shot pump choreography
  private readonly rigOffsetScratch: RigPoseOffset = {
    posX: 0,
    posY: 0,
    posZ: 0,
    rotX: 0,
    rotY: 0,
    rotZ: 0,
  };

  private lastWorldRevision = -1;
  private smoothAds = 0;
  private prevRecoilKick = 0;
  private shotFlashSeed = 0;
  private currentFlashRoll = 0;
  private subPartsDirty = false;
  private visibleCached: boolean | null = null;
  private activeGunCached: WeaponId | null = null;
  private meleeActiveCached: boolean | null = null;
  private muzzleFlashEnabledCached = false;
  private flameModeCached = false;
  private disposed = false;

  constructor(scene: Scene, camera: Camera, catalog: ToxicModelCatalog) {
    this.scene = scene;
    this.catalog = catalog;

    // Clear depth buffer before rendering viewmodels so FPS weapons never clip into walls/zombies
    scene.setRenderingAutoClearDepthStencil(VIEWMODEL_RENDERING_GROUP, true, true, false);

    this.viewmodelRoot = new TransformNode("toxic-vm-root", scene);
    this.viewmodelRoot.parent = camera;

    this.gunRigPivot = new TransformNode("toxic-vm-gun-pivot", scene);
    this.gunRigPivot.parent = this.viewmodelRoot;

    this.batRigPivot = new TransformNode("toxic-vm-bat-pivot", scene);
    this.batRigPivot.parent = this.viewmodelRoot;
    this.batRigPivot.setEnabled(false);

    // Shared procedural fallback materials (high-contrast 10-foot silhouettes)
    const matDark = this.makeMat("vm-fb-dark", "#212529", 0.35, 4, this.fallbackMaterials);
    const matOrange = this.makeMat("vm-fb-orange", "#D94A22", 0.3, 4, this.fallbackMaterials);
    const matYellow = this.makeMat("vm-fb-yellow", "#E0B84C", 0.3, 4, this.fallbackMaterials);
    const matAcid = this.makeMat("vm-fb-acid", "#4CC438", 0.35, 4, this.fallbackMaterials);
    const matCrimson = this.makeMat("vm-fb-crimson", "#C92424", 0.3, 4, this.fallbackMaterials);
    const matSteel = this.makeMat("vm-fb-steel", "#94A3B8", 0.5, 4, this.fallbackMaterials);
    const matSleeve = this.makeMat("vm-fb-sleeve", "#262E36", 0.15, 4, this.handsFallbackMaterials);
    const matGlove = this.makeMat("vm-fb-glove", "#1A1E24", 0.12, 4, this.ownedMaterials);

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

    // Gloved hand gripping the Wonderboy bat
    const batGlove = CreateBox("vm-bat-glove", { width: 0.09, height: 0.1, depth: 0.11 }, scene);
    batGlove.parent = this.batRigPivot;
    batGlove.position.set(0, -0.01, 0);
    batGlove.material = matGlove;
    batGlove.isPickable = false;
    batGlove.renderingGroupId = VIEWMODEL_RENDERING_GROUP;
    this.ownedMeshes.push(batGlove);

    // Build all 4 weapon slots with open-sight procedural fallbacks ready immediately
    const arSlot = this.createWeaponSlot("assault-rifle", this.gunRigPivot, [
      this.makeFallbackBox("vm-ar-body", 0.055, 0.09, 0.44, 0, 0.05, 0.16, matDark),
      this.makeFallbackBox("vm-ar-guard", 0.068, 0.055, 0.22, 0, 0.055, 0.26, matOrange),
      this.makeFallbackBox("vm-ar-barrel", 0.025, 0.025, 0.24, 0, 0.064, 0.44, matSteel),
      this.makeFallbackBox("vm-ar-optic-l", 0.008, 0.042, 0.07, -0.024, 0.13, 0.06, matDark),
      this.makeFallbackBox("vm-ar-optic-r", 0.008, 0.042, 0.07, 0.024, 0.13, 0.06, matDark),
      this.makeFallbackBox("vm-ar-optic-t", 0.056, 0.008, 0.07, 0, 0.155, 0.06, matDark),
    ]);

    const sgSlot = this.createWeaponSlot("holo-shotgun", this.gunRigPivot, [
      this.makeFallbackBox("vm-sg-body", 0.068, 0.095, 0.56, 0, 0.052, 0.2, matDark),
      this.makeFallbackBox("vm-sg-pump", 0.078, 0.055, 0.19, 0, 0.018, 0.28, matYellow),
      this.makeFallbackBox("vm-sg-holo-l", 0.008, 0.054, 0.08, -0.028, 0.141, 0.07, matYellow),
      this.makeFallbackBox("vm-sg-holo-r", 0.008, 0.054, 0.08, 0.028, 0.141, 0.07, matYellow),
      this.makeFallbackBox("vm-sg-holo-t", 0.064, 0.01, 0.08, 0, 0.172, 0.07, matYellow),
    ]);

    const flSlot = this.createWeaponSlot("flamethrower", this.gunRigPivot, [
      this.makeFallbackBox("vm-fl-body", 0.09, 0.11, 0.52, 0, 0.055, 0.2, matDark),
      this.makeFallbackBox("vm-fl-tank-l", 0.065, 0.085, 0.28, -0.075, 0.045, 0.16, matAcid),
      this.makeFallbackBox("vm-fl-tank-r", 0.065, 0.085, 0.28, 0.075, 0.045, 0.16, matAcid),
      this.makeFallbackBox("vm-fl-nozzle", 0.042, 0.042, 0.2, 0, 0.065, 0.5, matOrange),
    ]);

    const batSlot = this.createWeaponSlot("wonderboy-bat", this.batRigPivot, [
      this.makeFallbackCylinder("vm-bat-barrel", 0.68, 0.082, 0.036, 0, 0.34, 0.06, matDark),
      this.makeFallbackCylinder("vm-bat-crown", 0.12, 0.048, 0.084, 0, 0.68, 0.11, matCrimson),
      this.makeFallbackBox("vm-bat-bolt", 0.13, 0.025, 0.025, 0, 0.56, 0.09, matSteel),
    ]);

    this.slots = {
      "assault-rifle": arSlot,
      "holo-shotgun": sgSlot,
      flamethrower: flSlot,
      "wonderboy-bat": batSlot,
    };

    // Lightweight 128x128 procedural Canvas 2D additive flash & flame jet textures (headless-safe)
    const hasFlashTextures = canCreateFlashTexture(scene);
    const muzzleStarTex = hasFlashTextures ? createMuzzleStarTexture(scene) : null;
    const muzzlePlumeTex = hasFlashTextures ? createMuzzlePlumeTexture(scene) : null;
    const flameJetTex = hasFlashTextures ? createFlameJetTexture(scene) : null;
    if (muzzleStarTex) this.ownedTextures.push(muzzleStarTex);
    if (muzzlePlumeTex) this.ownedTextures.push(muzzlePlumeTex);
    if (flameJetTex) this.ownedTextures.push(flameJetTex);

    // Translucent, additive, depth-tested (no depth write) muzzle flash & flamethrower materials
    this.muzzleFlashMat = this.makeAdditiveFlashMat(
      "vm-muzzle-mat",
      muzzleStarTex ? "#FFD070" : "#FFAE2B",
      0.62,
      muzzleStarTex,
    );
    this.muzzlePlumeMat = this.makeAdditiveFlashMat(
      "vm-muzzle-plume-mat",
      muzzlePlumeTex ? "#FF9424" : "#FF9C2A",
      0.62,
      muzzlePlumeTex,
    );
    this.muzzleHotMat = this.makeAdditiveFlashMat(
      "vm-muzzle-hot-mat",
      "#FFF2CC",
      0.66,
      muzzleStarTex,
    );
    this.flameConeMat = this.makeAdditiveFlashMat(
      "vm-flame-mat",
      flameJetTex ? "#FF9E44" : "#FF6A14",
      0.58,
      flameJetTex,
    );
    this.flameInnerMat = this.makeAdditiveFlashMat(
      "vm-flame-inner-mat",
      flameJetTex ? "#FFF2B8" : "#FFE44D",
      0.68,
      flameJetTex,
    );

    this.muzzleFlashNode = new TransformNode("vm-muzzle-node", scene);
    this.muzzleFlashNode.parent = this.gunRigPivot;
    this.muzzleFlashNode.setEnabled(false);

    // Sleek additive crossed planes anchored strictly AHEAD of barrel tip (local z > 0)
    this.muzzleStarPlane = CreatePlane("vm-muzzle-star", { width: 0.16, height: 0.16 }, scene);
    this.muzzleStarPlane.parent = this.muzzleFlashNode;
    this.muzzleStarPlane.position.set(0, 0, 0.025);
    this.muzzleStarPlane.material = this.muzzleFlashMat;
    this.muzzleStarPlane.isPickable = false;
    this.muzzleStarPlane.renderingGroupId = VIEWMODEL_RENDERING_GROUP;
    this.ownedMeshes.push(this.muzzleStarPlane);

    // Horizontal axial flame tongue spanning strictly forward from local z = 0.015 to 0.185
    this.muzzlePlumeH = CreatePlane("vm-muzzle-plume-h", { width: 0.17, height: 0.085 }, scene);
    this.muzzlePlumeH.parent = this.muzzleFlashNode;
    this.muzzlePlumeH.position.set(0, 0, 0.1);
    this.muzzlePlumeH.rotation.set(Math.PI * 0.5, -Math.PI * 0.5, 0);
    this.muzzlePlumeH.material = this.muzzlePlumeMat;
    this.muzzlePlumeH.isPickable = false;
    this.muzzlePlumeH.renderingGroupId = VIEWMODEL_RENDERING_GROUP;
    this.ownedMeshes.push(this.muzzlePlumeH);

    // Vertical axial flame tongue spanning strictly forward from local z = 0.015 to 0.185
    this.muzzlePlumeV = CreatePlane("vm-muzzle-plume-v", { width: 0.17, height: 0.085 }, scene);
    this.muzzlePlumeV.parent = this.muzzleFlashNode;
    this.muzzlePlumeV.position.set(0, 0, 0.1);
    this.muzzlePlumeV.rotation.set(0, -Math.PI * 0.5, 0);
    this.muzzlePlumeV.material = this.muzzlePlumeMat;
    this.muzzlePlumeV.isPickable = false;
    this.muzzlePlumeV.renderingGroupId = VIEWMODEL_RENDERING_GROUP;
    this.ownedMeshes.push(this.muzzlePlumeV);

    // Compact hot additive core spark strictly forward of barrel tip
    this.muzzleCoreGlow = CreatePlane(
      "vm-muzzle-core-glow",
      { width: 0.075, height: 0.075 },
      scene,
    );
    this.muzzleCoreGlow.parent = this.muzzleFlashNode;
    this.muzzleCoreGlow.position.set(0, 0, 0.018);
    this.muzzleCoreGlow.material = this.muzzleHotMat;
    this.muzzleCoreGlow.isPickable = false;
    this.muzzleCoreGlow.renderingGroupId = VIEWMODEL_RENDERING_GROUP;
    this.ownedMeshes.push(this.muzzleCoreGlow);

    this.gunFlashMeshes = [
      this.muzzleStarPlane,
      this.muzzlePlumeH,
      this.muzzlePlumeV,
      this.muzzleCoreGlow,
    ];

    // Translucent additive outer & inner flamethrower plasma cones (caps mapped to transparent corner)
    this.flameConeMesh = CreateCylinder(
      "vm-flame-cone",
      {
        height: 1.35,
        diameterTop: 0.48,
        diameterBottom: 0.06,
        tessellation: 10,
        faceUV: [EMPTY_CAP_UV, FULL_SIDE_UV, EMPTY_CAP_UV],
      },
      scene,
    );
    this.flameConeMesh.parent = this.muzzleFlashNode;
    this.flameConeMesh.rotation.x = Math.PI * 0.5;
    this.flameConeMesh.position.z = 0.69;
    this.flameConeMesh.material = this.flameConeMat;
    this.flameConeMesh.isPickable = false;
    this.flameConeMesh.renderingGroupId = VIEWMODEL_RENDERING_GROUP;
    this.flameConeMesh.setEnabled(false);
    this.ownedMeshes.push(this.flameConeMesh);

    this.flameInnerConeMesh = CreateCylinder(
      "vm-flame-inner-cone",
      {
        height: 0.92,
        diameterTop: 0.22,
        diameterBottom: 0.04,
        tessellation: 10,
        faceUV: [EMPTY_CAP_UV, FULL_SIDE_UV, EMPTY_CAP_UV],
      },
      scene,
    );
    this.flameInnerConeMesh.parent = this.muzzleFlashNode;
    this.flameInnerConeMesh.rotation.x = Math.PI * 0.5;
    this.flameInnerConeMesh.position.z = 0.48;
    this.flameInnerConeMesh.material = this.flameInnerMat;
    this.flameInnerConeMesh.isPickable = false;
    this.flameInnerConeMesh.renderingGroupId = VIEWMODEL_RENDERING_GROUP;
    this.flameInnerConeMesh.setEnabled(false);
    this.ownedMeshes.push(this.flameInnerConeMesh);

    this.rebuildFromModels();
  }

  private makeMat(
    name: string,
    hex: string,
    spec: number,
    maxLights: number,
    bucket: StandardMaterial[],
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

  private setMuzzleFlashEnabled(enabled: boolean): void {
    if (this.muzzleFlashEnabledCached !== enabled) {
      this.muzzleFlashEnabledCached = enabled;
      this.muzzleFlashNode.setEnabled(enabled);
    }
  }

  private setFlameMode(isFlamer: boolean): void {
    if (this.flameModeCached !== isFlamer) {
      this.flameModeCached = isFlamer;
      this.flameConeMesh.setEnabled(isFlamer);
      this.flameInnerConeMesh.setEnabled(isFlamer);
      for (const mesh of this.gunFlashMeshes) {
        mesh.setEnabled(!isFlamer);
      }
    }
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
      usingModel: false,
    };
  }

  private captureWeaponSubParts(id: ViewmodelSlotId, root: TransformNode): void {
    if (id === "assault-rifle") {
      this.arMagazine = captureSubPart(root, "ARMagazine");
      this.arChargingHandle = captureSubPart(root, "ARChargingHandle");
      this.arBoltCarrier = captureSubPart(root, "ARBoltCarrier");
    } else if (id === "holo-shotgun") {
      this.shotgunPumpForend = captureSubPart(root, "ShotgunPumpForend");
      this.shotgunReloadShell = captureSubPart(root, "ShotgunReloadShell");
      // Reload shell must remain hidden at rest until shell-loading strokes begin
      resetSubPart(this.shotgunReloadShell, false);
    } else if (id === "flamethrower") {
      this.flamerTankL = captureSubPart(root, "FlamerFuelTankL");
      this.flamerTankR = captureSubPart(root, "FlamerFuelTankR");
    }
  }

  private resetAllSubParts(): void {
    resetSubPart(this.arMagazine, true);
    resetSubPart(this.arChargingHandle, true);
    resetSubPart(this.arBoltCarrier, true);
    resetSubPart(this.shotgunPumpForend, true);
    resetSubPart(this.shotgunReloadShell, false);
    resetSubPart(this.flamerTankL, true);
    resetSubPart(this.flamerTankR, true);
    resetSubPart(this.handRight, true);
    resetSubPart(this.handLeft, true);
    this.subPartsDirty = false;
  }

  private animateAssaultRifleReload(p: number, rig: RigPoseOffset): void {
    // 0.00-0.16 lift & cant, 0.16-0.40 mag eject/drop, 0.40-0.66 fresh mag insert + bump, 0.66-0.88 charge rack, 0.88-1.00 recover
    const cant = trapezoid(0.0, 0.16, 0.86, 1.0, p);
    const seatBump = bellCurve(0.59, 0.68, p);
    const pullBack = p < 0.8 ? smoothstep(0.69, 0.8, p) : 1 - smoothstep(0.8, 0.86, p);
    const rackJolt = bellCurve(0.75, 0.87, p);

    // Lift & pull inward above/left of bottom-right Weapon HUD; clockwise roll exposes magwell & ejection port
    rig.posX = -0.11 * cant;
    rig.posY = 0.105 * cant + 0.022 * seatBump;
    rig.posZ = 0.05 * cant - 0.018 * rackJolt;
    rig.rotX = -0.12 * cant - 0.06 * seatBump + 0.055 * rackJolt;
    rig.rotY = -0.18 * cant;
    rig.rotZ = -0.32 * cant;

    const magVisible = p < 0.38 || p > 0.44;
    const magDrop = p < 0.4 ? smoothstep(0.16, 0.39, p) : 1 - smoothstep(0.42, 0.63, p);
    setSubPartEnabled(this.arMagazine, magVisible);
    applySubPartOffset(this.arMagazine, 0, -0.17 * magDrop, -0.012 * magDrop, 0.14 * magDrop, 0, 0);

    applySubPartOffset(this.arChargingHandle, 0, 0, -0.075 * pullBack);
    applySubPartOffset(this.arBoltCarrier, 0, 0, -0.075 * pullBack);

    const toMag = trapezoid(0.08, 0.17, 0.62, 0.68, p);
    const toCharge = trapezoid(0.65, 0.72, 0.84, 0.94, p);
    const handMagDrop = p < 0.41 ? smoothstep(0.16, 0.4, p) : 1 - smoothstep(0.41, 0.63, p);

    // HandLeft stays cleanly on screen-LEFT & strictly below/left of the red-dot optic while racking
    applySubPartOffset(
      this.handLeft,
      0.018 * toMag - 0.042 * toCharge,
      (-0.095 - 0.17 * handMagDrop) * toMag + 0.02 * toCharge,
      -0.12 * toMag + (-0.27 - 0.075 * pullBack) * toCharge,
      -0.18 * toMag + 0.1 * toCharge,
      0,
      -0.18 * toMag - 0.14 * toCharge,
    );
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
    let toBreech: number;
    let toPump = 0;
    let strokeT = 0;

    if (phase === "enter") {
      loadCant = smoothstep(0, 1, phaseT);
      toBreech = smoothstep(0.15, 0.95, phaseT);
      resetSubPart(this.shotgunReloadShell, false);
    } else if (phase === "shell") {
      loadCant = 1;
      toBreech = 1;
      const shellVisible = phaseT >= 0.05 && phaseT <= 0.88;
      const feedT = smoothstep(0.05, 0.82, phaseT);
      if (shellVisible) {
        const shellDx = lerp(-0.025, -0.005, feedT);
        const shellDy = lerp(-0.14, -0.015, feedT);
        const shellDz = lerp(0.02, 0.09, feedT);
        setSubPartEnabled(this.shotgunReloadShell, true);
        applySubPartOffset(
          this.shotgunReloadShell,
          shellDx,
          shellDy,
          shellDz,
          lerp(-0.42, -0.12, feedT),
          lerp(-0.12, -0.03, feedT),
          0,
        );
        if (this.shotgunReloadShell) {
          this.shotgunReloadShell.node.scaling.set(
            this.shotgunReloadShell.baseScaleX * 1.45,
            this.shotgunReloadShell.baseScaleY * 1.45,
            this.shotgunReloadShell.baseScaleZ * 1.45,
          );
        }
      } else {
        resetSubPart(this.shotgunReloadShell, false);
      }
      shellJolt = bellCurve(0.68, 0.94, phaseT);
      strokeT = phaseT < 0.82 ? feedT : 1 - smoothstep(0.82, 1.0, phaseT);
    } else {
      // "pump": unwind cant, sweep HandLeft onto forend, rack -0.095m, settle cleanly back to hipfire
      resetSubPart(this.shotgunReloadShell, false);
      loadCant = 1 - smoothstep(0, 0.28, phaseT);
      pumpPose = bellCurve(0.05, 0.95, phaseT);
      rackBack = bellCurve(0.24, 0.76, phaseT);
      toBreech = 1 - smoothstep(0, 0.24, phaseT);
      toPump = trapezoid(0.14, 0.24, 0.76, 0.92, phaseT);
    }

    applySubPartOffset(this.shotgunPumpForend, 0, 0, -0.095 * rackBack);

    // Lift into center-left open frame; clockwise roll (-Z) & left yaw (-Y) open the underside loading port toward camera
    rig.posX = -0.15 * loadCant - 0.09 * pumpPose;
    rig.posY = 0.13 * loadCant + 0.085 * pumpPose + 0.02 * shellJolt;
    rig.posZ = 0.06 * loadCant + 0.03 * pumpPose - 0.022 * rackBack;
    rig.rotX = -0.18 * loadCant - 0.07 * pumpPose - 0.06 * shellJolt + 0.065 * rackBack;
    rig.rotY = -0.38 * loadCant - 0.1 * pumpPose;
    rig.rotZ = -0.95 * loadCant - 0.14 * pumpPose;

    const pathDx = lerp(-0.025, -0.005, strokeT);
    const pathDy = lerp(-0.14, -0.015, strokeT);
    const pathDz = lerp(0.02, 0.09, strokeT);

    // Compensate for HandLeft_base - Shell_base = (-0.023, +0.021, +0.151) so HandLeft sits (-0.045, -0.055, -0.050) relative to shell
    const breechHandX = pathDx - 0.022;
    const breechHandY = pathDy - 0.076;
    const breechHandZ = pathDz - 0.201;

    applySubPartOffset(
      this.handLeft,
      breechHandX * toBreech,
      breechHandY * toBreech - 0.01 * rackBack * toPump,
      breechHandZ * toBreech - 0.095 * rackBack * toPump,
      -0.22 * toBreech + 0.08 * rackBack * toPump,
      0,
      -0.18 * toBreech,
    );
  }

  private animateFlamethrowerReload(p: number, rig: RigPoseOffset): void {
    // 0.00-0.16 lift & cant, 0.16-0.46 unlatch/twist/drop twin tanks, 0.48-0.84 hoist/lock + bump, 0.84-1.00 recover
    const cant = trapezoid(0.0, 0.16, 0.84, 1.0, p);
    const unlatchTwist = bellCurve(0.15, 0.28, p);
    const lockTwist = bellCurve(0.73, 0.85, p);
    const lockBump = bellCurve(0.74, 0.85, p);

    const dropAmount = p < 0.48 ? smoothstep(0.2, 0.45, p) : 1 - smoothstep(0.5, 0.76, p);
    const twistHold =
      p < 0.48 ? 0.42 * smoothstep(0.16, 0.26, p) : 0.42 * (1 - smoothstep(0.74, 0.84, p));
    const tanksVisible = p < 0.44 || p > 0.5;
    const outward = 0.055 * dropAmount;
    const tankTwist = twistHold + 0.15 * unlatchTwist;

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
    rig.posY = 0.115 * cant + 0.028 * lockBump;
    rig.posZ = 0.05 * cant;
    rig.rotX = -0.14 * cant - 0.095 * lockBump;
    rig.rotY = -0.22 * cant;
    rig.rotZ = -0.26 * cant - 0.08 * lockBump;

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

  private animateShotgunPostShotPump(fireCooldownSec: number, rig: RigPoseOffset): void {
    // Ensure reload shell stays hidden & unscaled even when fire-interrupting straight into post-shot pump
    resetSubPart(this.shotgunReloadShell, false);
    // Post-shot pump cycle during fireCooldownSec in (0.10, 0.56)
    const pumpProgress = clamp01((0.56 - fireCooldownSec) / (0.56 - 0.1));
    const rack =
      pumpProgress < 0.42
        ? smoothstep(0.0, 0.42, pumpProgress)
        : 1 - smoothstep(0.42, 0.92, pumpProgress);
    const adsDamp = 1 - this.smoothAds * 0.55;

    applySubPartOffset(this.shotgunPumpForend, 0, 0, -0.095 * rack);
    applySubPartOffset(this.handLeft, 0, -0.008 * rack, -0.095 * rack, 0.06 * rack, 0, 0);

    rig.posZ = -0.018 * rack * adsDamp;
    rig.rotX = 0.055 * rack * adsDamp;
    rig.rotZ = 0.08 * rack * adsDamp;
  }

  rebuildFromModels(): void {
    if (this.disposed) {
      return;
    }

    const ids: readonly ViewmodelSlotId[] = [
      "assault-rifle",
      "holo-shotgun",
      "flamethrower",
      "wonderboy-bat",
    ];
    for (const id of ids) {
      const slot = this.slots[id];
      if (slot.usingModel) {
        continue;
      }
      const modelId: ToxicModelId = id;
      if (!this.catalog.isLoaded(modelId)) {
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
      slot.instance = inst;
      slot.usingModel = true;

      for (const fb of slot.fallbacks) {
        fb.dispose();
      }
      slot.fallbacks.length = 0;
    }

    if (this.fallbackMaterials.length > 0 && ids.every((id) => this.slots[id].usingModel)) {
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
  }

  sync(sim: ToxicCommandoSimulation, dtSec: number): void {
    if (this.disposed) {
      return;
    }

    if (sim.worldRevision !== this.lastWorldRevision) {
      this.lastWorldRevision = sim.worldRevision;
      this.smoothAds = sim.player.adsBlend;
      this.prevRecoilKick = 0;
      this.shotFlashSeed = 0;
      this.currentFlashRoll = 0;
      this.resetAllSubParts();
    }

    const shouldShow = sim.mode === "playing" && !sim.player.inVehicle;
    if (this.visibleCached !== shouldShow) {
      this.visibleCached = shouldShow;
      this.viewmodelRoot.setEnabled(shouldShow);
    }
    if (!shouldShow) {
      return;
    }

    const player = sim.player;
    const meleeActive = player.meleeSwingSec > 0;
    if (this.meleeActiveCached !== meleeActive) {
      this.meleeActiveCached = meleeActive;
      this.batRigPivot.setEnabled(meleeActive);
      this.gunRigPivot.setEnabled(!meleeActive);
      if (meleeActive && this.subPartsDirty) {
        this.resetAllSubParts();
      }
    }

    if (meleeActive) {
      this.setMuzzleFlashEnabled(false);
      // Dramatic Ref 07 diagonal slash swing across center screen with the WONDERBOY studded bat
      const progress = clamp01(1 - player.meleeSwingSec / MELEE_TOTAL_DURATION_SEC);
      const swingCurve = Math.sin(progress * Math.PI);
      const bx = lerp(0.36, -0.34, progress);
      const by = -0.3 + swingCurve * 0.18;
      const bz = 0.42 + swingCurve * 0.16;
      this.batRigPivot.position.set(bx, by, bz);
      this.batRigPivot.rotation.set(
        0.22 + swingCurve * 0.92,
        lerp(-0.45, 0.85, progress),
        lerp(-0.35, 1.48, progress),
      );
      return;
    }

    // Active firearm slot visibility
    const activeWeapon = player.activeWeapon;
    if (this.activeGunCached !== activeWeapon) {
      this.activeGunCached = activeWeapon;
      this.slots["assault-rifle"].root.setEnabled(activeWeapon === "assault-rifle");
      this.slots["holo-shotgun"].root.setEnabled(activeWeapon === "holo-shotgun");
      this.slots.flamethrower.root.setEnabled(activeWeapon === "flamethrower");
      this.resetAllSubParts();
    }

    const pose = WEAPON_POSE_CONFIGS[activeWeapon];
    const blendRate = Math.min(1, Math.max(0, dtSec) * 18);
    this.smoothAds = lerp(this.smoothAds, player.adsBlend, blendRate || 1);

    // Multi-stage weapon reload choreography & post-shot shotgun pump action
    const rig = this.rigOffsetScratch;
    rig.posX = 0;
    rig.posY = 0;
    rig.posZ = 0;
    rig.rotX = 0;
    rig.rotY = 0;
    rig.rotZ = 0;

    if (player.reloadingSec > 0) {
      const reloadProgress = clamp01(
        1 - player.reloadingSec / Math.max(0.01, player.reloadDurationSec),
      );
      this.subPartsDirty = true;
      if (activeWeapon === "assault-rifle") {
        this.animateAssaultRifleReload(reloadProgress, rig);
      } else if (activeWeapon === "holo-shotgun") {
        this.animateShotgunReload(player, reloadProgress, rig);
      } else {
        this.animateFlamethrowerReload(reloadProgress, rig);
      }
    } else if (
      activeWeapon === "holo-shotgun" &&
      player.fireCooldownSec > 0.1 &&
      player.fireCooldownSec < 0.56
    ) {
      this.subPartsDirty = true;
      this.animateShotgunPostShotPump(player.fireCooldownSec, rig);
    } else if (this.subPartsDirty) {
      this.resetAllSubParts();
    }

    // Subtle idle breathing + sprint/walk bob dampened while aiming down sights
    const bobScale = (1 - this.smoothAds * 0.82) * (player.sprinting ? 1.35 : 1);
    const walkSin = Math.sin(player.walkPhase);
    const walkCos = Math.cos(player.walkPhase * 2);
    const breathY = Math.sin(sim.visualTimeSec * 2.1) * 0.004 * (1 - this.smoothAds * 0.7);
    const bobX = walkSin * 0.012 * bobScale;
    const bobY = walkCos * 0.009 * bobScale + breathY;

    const recoil = player.recoilKick;
    const gx = lerp(pose.hipX, pose.adsX, this.smoothAds) + bobX + rig.posX;
    const gy = lerp(pose.hipY, pose.adsY, this.smoothAds) + bobY + rig.posY + recoil * 0.018;
    const gz = lerp(pose.hipZ, pose.adsZ, this.smoothAds) + rig.posZ - recoil * 0.058;

    this.gunRigPivot.position.set(gx, gy, gz);
    this.gunRigPivot.rotation.set(
      -recoil * 0.14 + rig.rotX,
      lerp(-0.04, 0, this.smoothAds) - walkSin * 0.018 * bobScale + rig.rotY,
      lerp(0.02, 0, this.smoothAds) + rig.rotZ,
    );
    this.gunRigPivot.scaling.set(pose.scale, pose.scale, pose.scale);

    // Translucent additive muzzle flash / flamethrower jet strictly forward of barrel tip
    const isFlamer = activeWeapon === "flamethrower";
    const firingFlash =
      player.reloadingSec <= 0 &&
      (isFlamer
        ? player.fireCooldownSec > 0 || recoil > 0.04
        : recoil > 0.42 ||
          (activeWeapon === "assault-rifle" && player.fireCooldownSec > 0.068 && recoil > 0.18));

    if (firingFlash) {
      const wasOff = !this.muzzleFlashEnabledCached;
      const newShotSpike = recoil > this.prevRecoilKick + 0.06;
      if (!isFlamer && (wasOff || newShotSpike)) {
        this.shotFlashSeed = (this.shotFlashSeed + 1) | 0;
        this.currentFlashRoll = (this.shotFlashSeed * GOLDEN_ANGLE_RAD) % (Math.PI * 2);
      }

      this.setMuzzleFlashEnabled(true);
      this.muzzleFlashNode.position.set(pose.muzzleX, pose.muzzleY, pose.muzzleZ);
      this.setFlameMode(isFlamer);

      if (isFlamer) {
        this.muzzleFlashNode.rotation.z = sim.visualTimeSec * 9.5;
        const pulse = 0.86 + Math.sin(sim.visualTimeSec * 38) * 0.18;
        const innerPulse = 0.9 + Math.cos(sim.visualTimeSec * 47) * 0.2;
        const outerLenScale = 1.0 + recoil * 0.35;
        const innerLenScale = 1.0 + recoil * 0.42;
        this.flameConeMesh.scaling.set(pulse, outerLenScale, pulse);
        this.flameConeMesh.position.z = 0.015 + 0.675 * outerLenScale;
        this.flameInnerConeMesh.scaling.set(innerPulse, innerLenScale, innerPulse);
        this.flameInnerConeMesh.position.z = 0.02 + 0.46 * innerLenScale;
      } else {
        // Scale flash compactly during ADS so hollow optic sight line stays 100% unobstructed
        const adsFlashScale = lerp(1.0, 0.46, this.smoothAds);
        const weaponScale = activeWeapon === "holo-shotgun" ? 1.28 : 1.0;
        const intensity = 0.72 + recoil * 0.42;
        const starScale = weaponScale * adsFlashScale * intensity;
        const plumeLenScale = weaponScale * adsFlashScale * (0.78 + recoil * 0.45);
        const plumeWidthScale = weaponScale * adsFlashScale * (0.76 + recoil * 0.28);
        const plumeCenterZ = 0.015 + 0.085 * plumeLenScale;
        const coreScale =
          starScale * (0.9 + Math.sin(this.shotFlashSeed * 13.7 + sim.visualTimeSec * 52) * 0.12);

        this.muzzleFlashNode.rotation.z =
          this.currentFlashRoll + Math.sin(sim.visualTimeSec * 58) * 0.06;
        this.muzzleStarPlane.scaling.set(starScale, starScale, 1);
        this.muzzleCoreGlow.scaling.set(coreScale, coreScale, 1);
        this.muzzlePlumeH.scaling.set(plumeLenScale, plumeWidthScale, 1);
        this.muzzlePlumeH.position.z = plumeCenterZ;
        this.muzzlePlumeV.scaling.set(plumeLenScale, plumeWidthScale, 1);
        this.muzzlePlumeV.position.z = plumeCenterZ;
      }
    } else {
      this.setMuzzleFlashEnabled(false);
    }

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
    this.shotgunPumpForend = null;
    this.shotgunReloadShell = null;
    this.flamerTankL = null;
    this.flamerTankR = null;
    this.handRight = null;
    this.handLeft = null;

    for (const slot of Object.values(this.slots)) {
      slot.instance?.dispose();
      slot.instance = null;
      for (const fb of slot.fallbacks) {
        fb.dispose();
      }
      slot.fallbacks.length = 0;
      slot.root.dispose();
    }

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

    for (const mesh of this.ownedMeshes) {
      mesh.dispose();
    }
    this.ownedMeshes.length = 0;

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

    this.handsRoot.dispose();
    this.muzzleFlashNode.dispose();
    this.batRigPivot.dispose();
    this.gunRigPivot.dispose();
    this.viewmodelRoot.dispose();
  }
}
