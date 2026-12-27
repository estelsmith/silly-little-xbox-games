import { Constants } from "@babylonjs/core/Engines/constants";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { DynamicTexture } from "@babylonjs/core/Materials/Textures/dynamicTexture";
import { Texture } from "@babylonjs/core/Materials/Textures/texture";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import type { AbstractMesh } from "@babylonjs/core/Meshes/abstractMesh";
import { CreatePlane } from "@babylonjs/core/Meshes/Builders/planeBuilder";
import type { Mesh } from "@babylonjs/core/Meshes/mesh";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import type { Scene } from "@babylonjs/core/scene";
import { includeMeshInGlow } from "./environmentIbl.ts";

const FLASH_TEX_SIZE = 128;

export interface MuzzleFlashRigOptions {
  readonly namePrefix: string;
  readonly parent: TransformNode;
  readonly renderingGroupId?: number;
  readonly starSize: number;
  readonly plumeLength: number;
  readonly plumeWidth: number;
  readonly sideVentWidth: number;
  readonly sideVentHeight: number;
  readonly coreSize: number;
  readonly sparkSize?: number;
  readonly includeInGlow?: boolean;
  readonly excludeFromGlow?: boolean;
  readonly starMeshName?: string;
  readonly plumeHMeshName?: string;
  readonly plumeVMeshName?: string;
  readonly ventMeshName?: string;
  readonly coreMeshName?: string;
  readonly sparkMeshName?: string;
  readonly rootNodeName?: string;
}

export interface MuzzleFlashRig {
  readonly root: TransformNode;
  readonly starPlane: Mesh;
  readonly plumeH: Mesh;
  readonly plumeV: Mesh;
  readonly sideVentPlane: Mesh;
  readonly coreGlow: Mesh;
  readonly sparkCross: Mesh;
  setEnabled(enabled: boolean): void;
  isEnabled(): boolean;
  /**
   * Zero-alloc per-frame pulse transform.
   * @param scale Uniform radial scale (star, core, vents)
   * @param rollRad Axial roll around barrel +Z (randomized per shot via GOLDEN_ANGLE_RAD)
   * @param lengthScale Axial forward stretch for plumeH/plumeV
   * @param ventScale Lateral multiplier for compensator side-vents (e.g. 1.35 for shotgun/HMG, 0.85 for AR)
   * @param sparkAlpha 0..1 intensity multiplier for radial muzzle spark needles
   */
  updatePulse(
    scale: number,
    rollRad: number,
    lengthScale: number,
    ventScale?: number,
    sparkAlpha?: number,
  ): void;
  getMeshes(): readonly AbstractMesh[];
  dispose(): void;
}

interface SharedFlashTextures {
  readonly starTex: DynamicTexture;
  readonly plumeTex: DynamicTexture;
  readonly ventTex: DynamicTexture;
  readonly sparkTex: DynamicTexture;
  refCount: number;
}

const sceneFlashTextureCache = new WeakMap<Scene, SharedFlashTextures>();

function clampFinite(value: number, min: number, max: number, fallback: number): number {
  if (!Number.isFinite(value)) {
    return fallback;
  }
  return value < min ? min : value > max ? max : value;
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

function excludeMeshFromGlowLayers(scene: Scene, mesh: Mesh): void {
  const layers = scene.effectLayers;
  for (let i = 0; i < layers.length; i += 1) {
    const layer = layers[i];
    if (
      layer &&
      "addExcludedMesh" in layer &&
      typeof (layer as { addExcludedMesh?: unknown }).addExcludedMesh === "function"
    ) {
      (layer as { addExcludedMesh: (target: Mesh) => void }).addExcludedMesh(mesh);
    }
  }
}

function configureFlashTexture(tex: DynamicTexture): DynamicTexture {
  tex.update(true);
  tex.hasAlpha = true;
  tex.wrapU = Texture.CLAMP_ADDRESSMODE;
  tex.wrapV = Texture.CLAMP_ADDRESSMODE;
  return tex;
}

function createStarburstTexture(scene: Scene): DynamicTexture {
  const size = FLASH_TEX_SIZE;
  const half = size * 0.5;
  const tex = new DynamicTexture("fx-tex-muzzle-star", { width: size, height: size }, scene, false);
  const ctx = tex.getContext();
  ctx.clearRect(0, 0, size, size);

  // 1. Wide warm fiery outer bloom halo feathering smoothly to 0 alpha well before edges
  const halo = ctx.createRadialGradient(half, half, 2, half, half, 56);
  halo.addColorStop(0.0, "rgba(255, 248, 212, 0.92)");
  halo.addColorStop(0.24, "rgba(255, 198, 64, 0.68)");
  halo.addColorStop(0.56, "rgba(255, 107, 20, 0.28)");
  halo.addColorStop(0.84, "rgba(220, 56, 8, 0.06)");
  halo.addColorStop(1.0, "rgba(0, 0, 0, 0)");
  ctx.fillStyle = halo;
  ctx.beginPath();
  ctx.arc(half, half, 56, 0, Math.PI * 2);
  ctx.fill();

  // 2. Ten asymmetric jagged flame spikes reaching up to 58/64px (crisp incandescent starburst)
  const spikes: ReadonlyArray<{
    readonly ang: number;
    readonly len: number;
    readonly halfW: number;
    readonly skew: number;
  }> = [
    { ang: 0.05, len: 58, halfW: 10.5, skew: 0.24 },
    { ang: 0.64, len: 45, halfW: 7.2, skew: 0.32 },
    { ang: 1.24, len: 56, halfW: 9.8, skew: 0.26 },
    { ang: 1.91, len: 42, halfW: 6.8, skew: 0.3 },
    { ang: 2.52, len: 57, halfW: 10.2, skew: 0.23 },
    { ang: 3.16, len: 48, halfW: 8.4, skew: 0.28 },
    { ang: 3.79, len: 58, halfW: 10.8, skew: 0.25 },
    { ang: 4.44, len: 41, halfW: 6.6, skew: 0.31 },
    { ang: 5.05, len: 55, halfW: 9.4, skew: 0.27 },
    { ang: 5.68, len: 46, halfW: 7.5, skew: 0.29 },
  ];

  for (let i = 0; i < spikes.length; i += 1) {
    const sp = spikes[i];
    if (!sp) {
      continue;
    }
    ctx.save();
    ctx.translate(half, half);
    ctx.rotate(sp.ang);

    const grad = ctx.createLinearGradient(0, 0, sp.len, 0);
    grad.addColorStop(0.0, "rgba(255, 252, 228, 0.98)");
    grad.addColorStop(0.26, "rgba(255, 208, 64, 0.88)");
    grad.addColorStop(0.64, "rgba(255, 107, 20, 0.44)");
    grad.addColorStop(1.0, "rgba(0, 0, 0, 0)");
    ctx.fillStyle = grad;

    ctx.beginPath();
    ctx.moveTo(-4, 0);
    ctx.quadraticCurveTo(sp.len * sp.skew, -sp.halfW, sp.len, 0);
    ctx.quadraticCurveTo(sp.len * (sp.skew + 0.06), sp.halfW * 0.88, -4, 0);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  // 3. Blazing incandescent white-yellow core
  const core = ctx.createRadialGradient(half, half, 1, half, half, 26);
  core.addColorStop(0.0, "rgba(255, 255, 252, 1.0)");
  core.addColorStop(0.32, "rgba(255, 252, 224, 0.96)");
  core.addColorStop(0.64, "rgba(255, 208, 64, 0.48)");
  core.addColorStop(1.0, "rgba(0, 0, 0, 0)");
  ctx.fillStyle = core;
  ctx.beginPath();
  ctx.arc(half, half, 26, 0, Math.PI * 2);
  ctx.fill();

  return configureFlashTexture(tex);
}

function createPlumeTexture(scene: Scene): DynamicTexture {
  const size = FLASH_TEX_SIZE;
  const midY = size * 0.5;
  const tex = new DynamicTexture(
    "fx-tex-muzzle-plume",
    { width: size, height: size },
    scene,
    false,
  );
  const ctx = tex.getContext();
  ctx.clearRect(0, 0, size, size);

  // 1. Multi-forked directional flame spear expanding along +U and tapering cleanly to 0 at edges
  const tongues: ReadonlyArray<{
    readonly yOff: number;
    readonly len: number;
    readonly halfH: number;
    readonly peakAlpha: number;
  }> = [
    { yOff: 0, len: 120, halfH: 34, peakAlpha: 0.92 },
    { yOff: -10, len: 98, halfH: 20, peakAlpha: 0.64 },
    { yOff: 9, len: 102, halfH: 21, peakAlpha: 0.64 },
  ];

  for (let i = 0; i < tongues.length; i += 1) {
    const t = tongues[i];
    if (!t) {
      continue;
    }
    const grad = ctx.createLinearGradient(0, midY + t.yOff, t.len, midY + t.yOff);
    grad.addColorStop(0.0, "rgba(0, 0, 0, 0)");
    grad.addColorStop(0.08, `rgba(255, 248, 204, ${t.peakAlpha.toFixed(2)})`);
    grad.addColorStop(0.3, `rgba(255, 198, 54, ${(t.peakAlpha * 0.85).toFixed(2)})`);
    grad.addColorStop(0.68, `rgba(255, 102, 18, ${(t.peakAlpha * 0.36).toFixed(2)})`);
    grad.addColorStop(1.0, "rgba(0, 0, 0, 0)");
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(2, midY + t.yOff);
    ctx.quadraticCurveTo(t.len * 0.24, midY + t.yOff - t.halfH, t.len, midY + t.yOff);
    ctx.quadraticCurveTo(t.len * 0.24, midY + t.yOff + t.halfH, 2, midY + t.yOff);
    ctx.closePath();
    ctx.fill();
  }

  // 2. Razor-sharp incandescent white-yellow inner flame dart
  const innerGrad = ctx.createLinearGradient(4, midY, 84, midY);
  innerGrad.addColorStop(0.0, "rgba(0, 0, 0, 0)");
  innerGrad.addColorStop(0.14, "rgba(255, 255, 248, 1.0)");
  innerGrad.addColorStop(0.48, "rgba(255, 232, 138, 0.78)");
  innerGrad.addColorStop(0.82, "rgba(255, 162, 36, 0.24)");
  innerGrad.addColorStop(1.0, "rgba(0, 0, 0, 0)");
  ctx.fillStyle = innerGrad;
  ctx.beginPath();
  ctx.moveTo(4, midY);
  ctx.quadraticCurveTo(26, midY - 14, 84, midY);
  ctx.quadraticCurveTo(26, midY + 14, 4, midY);
  ctx.closePath();
  ctx.fill();

  return configureFlashTexture(tex);
}

function createSideVentTexture(scene: Scene): DynamicTexture {
  const size = FLASH_TEX_SIZE;
  const half = size * 0.5;
  const tex = new DynamicTexture("fx-tex-muzzle-vent", { width: size, height: size }, scene, false);
  const ctx = tex.getContext();
  ctx.clearRect(0, 0, size, size);

  // Bilateral horizontal compensator / muzzle-brake flame jets blasting ±X with secondary vent licks
  const jets: ReadonlyArray<{
    readonly dir: -1 | 1;
    readonly ang: number;
    readonly len: number;
    readonly halfH: number;
    readonly alpha: number;
  }> = [
    { dir: 1, ang: 0.0, len: 58, halfH: 18, alpha: 0.96 },
    { dir: -1, ang: 0.0, len: 58, halfH: 18, alpha: 0.96 },
    { dir: 1, ang: -0.22, len: 46, halfH: 10, alpha: 0.62 },
    { dir: 1, ang: 0.21, len: 48, halfH: 10, alpha: 0.62 },
    { dir: -1, ang: -0.21, len: 47, halfH: 10, alpha: 0.62 },
    { dir: -1, ang: 0.22, len: 45, halfH: 10, alpha: 0.62 },
  ];

  for (let i = 0; i < jets.length; i += 1) {
    const j = jets[i];
    if (!j) {
      continue;
    }
    ctx.save();
    ctx.translate(half, half);
    if (j.dir < 0) {
      ctx.rotate(Math.PI + j.ang);
    } else {
      ctx.rotate(j.ang);
    }

    const grad = ctx.createLinearGradient(0, 0, j.len, 0);
    grad.addColorStop(0.0, `rgba(255, 252, 232, ${j.alpha.toFixed(2)})`);
    grad.addColorStop(0.28, `rgba(255, 210, 66, ${(j.alpha * 0.88).toFixed(2)})`);
    grad.addColorStop(0.68, `rgba(255, 108, 22, ${(j.alpha * 0.42).toFixed(2)})`);
    grad.addColorStop(1.0, "rgba(0, 0, 0, 0)");
    ctx.fillStyle = grad;

    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.quadraticCurveTo(j.len * 0.34, -j.halfH, j.len, 0);
    ctx.quadraticCurveTo(j.len * 0.34, j.halfH, 0, 0);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  // Hot pinched incandescent port core
  const portCore = ctx.createRadialGradient(half, half, 1, half, half, 18);
  portCore.addColorStop(0.0, "rgba(255, 255, 250, 1.0)");
  portCore.addColorStop(0.45, "rgba(255, 236, 152, 0.82)");
  portCore.addColorStop(1.0, "rgba(0, 0, 0, 0)");
  ctx.fillStyle = portCore;
  ctx.beginPath();
  ctx.arc(half, half, 18, 0, Math.PI * 2);
  ctx.fill();

  return configureFlashTexture(tex);
}

function createSparkStreakTexture(scene: Scene): DynamicTexture {
  const size = FLASH_TEX_SIZE;
  const half = size * 0.5;
  const tex = new DynamicTexture(
    "fx-tex-muzzle-spark",
    { width: size, height: size },
    scene,
    false,
  );
  const ctx = tex.getContext();
  ctx.clearRect(0, 0, size, size);

  // 18 radial needle-thin incandescent spark streaks fanning around the muzzle
  const count = 18;
  for (let i = 0; i < count; i += 1) {
    const ang = (i / count) * Math.PI * 2 + (i % 3 === 0 ? 0.09 : i % 3 === 1 ? -0.07 : 0.03);
    const startR = 9 + (i % 4) * 3.5;
    const endR = 40 + ((i * 7) % 5) * 4.8; // up to 59.2px, strictly inside 64px half-width
    const halfW = i % 2 === 0 ? 2.2 : 1.5;

    ctx.save();
    ctx.translate(half, half);
    ctx.rotate(ang);

    const grad = ctx.createLinearGradient(startR, 0, endR, 0);
    grad.addColorStop(0.0, "rgba(0, 0, 0, 0)");
    grad.addColorStop(0.18, "rgba(255, 244, 182, 0.86)");
    grad.addColorStop(0.62, "rgba(255, 255, 245, 1.0)");
    grad.addColorStop(0.88, "rgba(255, 180, 48, 0.72)");
    grad.addColorStop(1.0, "rgba(0, 0, 0, 0)");
    ctx.fillStyle = grad;

    ctx.beginPath();
    ctx.moveTo(startR, 0);
    ctx.quadraticCurveTo((startR + endR) * 0.55, -halfW, endR, 0);
    ctx.quadraticCurveTo((startR + endR) * 0.55, halfW, startR, 0);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  return configureFlashTexture(tex);
}

function acquireSharedFlashTextures(scene: Scene): SharedFlashTextures | null {
  if (!canCreateFlashTexture(scene)) {
    return null;
  }
  const existing = sceneFlashTextureCache.get(scene);
  if (existing && existing.refCount > 0) {
    existing.refCount += 1;
    return existing;
  }

  const created: SharedFlashTextures = {
    starTex: createStarburstTexture(scene),
    plumeTex: createPlumeTexture(scene),
    ventTex: createSideVentTexture(scene),
    sparkTex: createSparkStreakTexture(scene),
    refCount: 1,
  };
  sceneFlashTextureCache.set(scene, created);
  return created;
}

function releaseSharedFlashTextures(scene: Scene, textures: SharedFlashTextures | null): void {
  if (!textures) {
    return;
  }
  textures.refCount = Math.max(0, textures.refCount - 1);
  if (textures.refCount === 0) {
    if (sceneFlashTextureCache.get(scene) === textures) {
      sceneFlashTextureCache.delete(scene);
    }
    textures.starTex.dispose();
    textures.plumeTex.dispose();
    textures.ventTex.dispose();
    textures.sparkTex.dispose();
  }
}

function makeAdditiveMaterial(
  scene: Scene,
  name: string,
  tintHex: string,
  alpha: number,
  tex: DynamicTexture | null,
): StandardMaterial {
  const mat = new StandardMaterial(name, scene);
  mat.disableLighting = true;
  mat.needDepthPrePass = false;
  mat.maxSimultaneousLights = 0;
  mat.fogEnabled = false;
  mat.alphaMode = Constants.ALPHA_ADD;
  mat.disableDepthWrite = true;
  mat.backFaceCulling = false;
  mat.alpha = alpha;
  if (tex) {
    mat.emissiveColor = Color3.Black();
    mat.diffuseColor = Color3.FromHexString(tintHex);
    mat.linkEmissiveWithDiffuse = true;
    mat.emissiveTexture = tex;
    mat.opacityTexture = tex;
  } else {
    mat.emissiveColor = Color3.FromHexString(tintHex);
  }
  mat.freeze();
  return mat;
}

export function createMuzzleFlashRig(scene: Scene, options: MuzzleFlashRigOptions): MuzzleFlashRig {
  const renderingGroupId = options.renderingGroupId ?? 0;
  const sparkSize = options.sparkSize ?? options.starSize * 1.35;
  const plumeStartZ = Math.max(0.015, options.plumeLength * 0.06);
  const initialPlumeCenterZ = plumeStartZ + options.plumeLength * 0.5;

  const sharedTextures = acquireSharedFlashTextures(scene);

  const starMat = makeAdditiveMaterial(
    scene,
    `${options.namePrefix}-mat`,
    sharedTextures ? "#FFD868" : "#FFBC3A",
    0.94,
    sharedTextures?.starTex ?? null,
  );
  const plumeMat = makeAdditiveMaterial(
    scene,
    `${options.namePrefix}-plume-mat`,
    sharedTextures ? "#FFA434" : "#FF9828",
    0.92,
    sharedTextures?.plumeTex ?? null,
  );
  const ventMat = makeAdditiveMaterial(
    scene,
    `${options.namePrefix}-vent-mat`,
    sharedTextures ? "#FFC848" : "#FFB438",
    0.92,
    sharedTextures?.ventTex ?? null,
  );
  const coreMat = makeAdditiveMaterial(
    scene,
    `${options.namePrefix}-hot-mat`,
    "#FFFBE0",
    0.96,
    sharedTextures?.starTex ?? null,
  );
  const sparkMat = makeAdditiveMaterial(
    scene,
    `${options.namePrefix}-spark-mat`,
    "#FFF4C2",
    0.95,
    sharedTextures?.sparkTex ?? null,
  );

  const root = new TransformNode(options.rootNodeName ?? `${options.namePrefix}-root`, scene);
  root.parent = options.parent;
  root.setEnabled(false);

  const starPlane = CreatePlane(
    options.starMeshName ?? `${options.namePrefix}-star`,
    { width: options.starSize, height: options.starSize },
    scene,
  );
  starPlane.parent = root;
  starPlane.position.set(0, 0, Math.max(0.02, options.starSize * 0.12));
  starPlane.material = starMat;
  starPlane.isPickable = false;
  starPlane.renderingGroupId = renderingGroupId;

  const plumeH = CreatePlane(
    options.plumeHMeshName ?? `${options.namePrefix}-plume-h`,
    { width: options.plumeLength, height: options.plumeWidth },
    scene,
  );
  plumeH.parent = root;
  plumeH.position.set(0, 0, initialPlumeCenterZ);
  plumeH.rotation.set(Math.PI * 0.5, -Math.PI * 0.5, 0);
  plumeH.material = plumeMat;
  plumeH.isPickable = false;
  plumeH.renderingGroupId = renderingGroupId;

  const plumeV = CreatePlane(
    options.plumeVMeshName ?? `${options.namePrefix}-plume-v`,
    { width: options.plumeLength, height: options.plumeWidth },
    scene,
  );
  plumeV.parent = root;
  plumeV.position.set(0, 0, initialPlumeCenterZ);
  plumeV.rotation.set(0, -Math.PI * 0.5, 0);
  plumeV.material = plumeMat;
  plumeV.isPickable = false;
  plumeV.renderingGroupId = renderingGroupId;

  const sideVentPlane = CreatePlane(
    options.ventMeshName ?? `${options.namePrefix}-vent`,
    { width: options.sideVentWidth, height: options.sideVentHeight },
    scene,
  );
  sideVentPlane.parent = root;
  sideVentPlane.position.set(0, 0, Math.max(0.015, options.starSize * 0.08));
  sideVentPlane.material = ventMat;
  sideVentPlane.isPickable = false;
  sideVentPlane.renderingGroupId = renderingGroupId;

  const coreGlow = CreatePlane(
    options.coreMeshName ?? `${options.namePrefix}-core-glow`,
    { width: options.coreSize, height: options.coreSize },
    scene,
  );
  coreGlow.parent = root;
  coreGlow.position.set(0, 0, Math.max(0.014, options.starSize * 0.07));
  coreGlow.material = coreMat;
  coreGlow.isPickable = false;
  coreGlow.renderingGroupId = renderingGroupId;

  const sparkCross = CreatePlane(
    options.sparkMeshName ?? `${options.namePrefix}-spark`,
    { width: sparkSize, height: sparkSize },
    scene,
  );
  sparkCross.parent = root;
  sparkCross.position.set(0, 0, Math.max(0.024, options.starSize * 0.14));
  sparkCross.material = sparkMat;
  sparkCross.isPickable = false;
  sparkCross.renderingGroupId = renderingGroupId;

  const meshes: readonly Mesh[] = [starPlane, plumeH, plumeV, sideVentPlane, coreGlow, sparkCross];
  const materials: readonly StandardMaterial[] = [starMat, plumeMat, ventMat, coreMat, sparkMat];

  if (options.includeInGlow) {
    includeMeshInGlow(scene, starPlane);
    includeMeshInGlow(scene, coreGlow);
  }
  if (options.excludeFromGlow) {
    for (let i = 0; i < meshes.length; i += 1) {
      const m = meshes[i];
      if (m) {
        excludeMeshFromGlowLayers(scene, m);
      }
    }
  }

  let enabledCached = false;
  let disposed = false;

  return {
    root,
    starPlane,
    plumeH,
    plumeV,
    sideVentPlane,
    coreGlow,
    sparkCross,

    setEnabled(enabled: boolean): void {
      if (disposed || enabledCached === enabled) {
        return;
      }
      enabledCached = enabled;
      root.setEnabled(enabled);
    },

    isEnabled(): boolean {
      return !disposed && enabledCached;
    },

    updatePulse(
      scale: number,
      rollRad: number,
      lengthScale: number,
      ventScale = 1,
      sparkAlpha = 1,
    ): void {
      if (disposed) {
        return;
      }
      const s = clampFinite(scale, 0.05, 4.0, 1.0);
      const roll = Number.isFinite(rollRad) ? rollRad : 0;
      const len = clampFinite(lengthScale, 0.1, 4.0, 1.0);
      const vent = clampFinite(ventScale, 0.0, 3.0, 1.0);
      const spark = clampFinite(sparkAlpha, 0.0, 1.0, 1.0);

      const corePulse = s * (0.94 + Math.sin(roll * 3.7) * 0.08);
      const plumeWidthScale = s * (0.88 + Math.min(0.32, (len - 1) * 0.25));
      const plumeCenterZ = plumeStartZ + options.plumeLength * len * 0.5;
      const ventHeightScale = s * (0.82 + vent * 0.2);
      const sparkScale = s * (0.94 + spark * 0.18);

      // Keep root upright so side-vent compensator jets stay near-horizontal while star/core/sparks roll freely
      root.rotation.z = 0;
      starPlane.rotation.z = roll;
      starPlane.scaling.set(s, s, 1);

      coreGlow.rotation.z = -roll * 0.55;
      coreGlow.scaling.set(corePulse, corePulse, 1);

      plumeH.scaling.set(len, plumeWidthScale, 1);
      plumeH.position.z = plumeCenterZ;
      plumeV.scaling.set(len, plumeWidthScale, 1);
      plumeV.position.z = plumeCenterZ;

      sideVentPlane.rotation.z = Math.sin(roll * 1.7) * 0.14;
      sideVentPlane.scaling.set(s * vent, ventHeightScale, 1);

      sparkCross.rotation.z = roll * 0.8 + 0.35;
      sparkCross.scaling.set(sparkScale, sparkScale, 1);
      sparkCross.visibility = spark;
    },

    getMeshes(): readonly AbstractMesh[] {
      return meshes;
    },

    dispose(): void {
      if (disposed) {
        return;
      }
      disposed = true;
      enabledCached = false;

      for (let i = 0; i < meshes.length; i += 1) {
        meshes[i]?.dispose();
      }
      for (let i = 0; i < materials.length; i += 1) {
        materials[i]?.dispose();
      }
      releaseSharedFlashTextures(scene, sharedTextures);
      root.dispose();
    },
  };
}
