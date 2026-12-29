import { VertexBuffer } from "@babylonjs/core/Buffers/buffer";
import { Constants } from "@babylonjs/core/Engines/constants";
import type { Light } from "@babylonjs/core/Lights/light";
import { PointLight } from "@babylonjs/core/Lights/pointLight";
import type { Material } from "@babylonjs/core/Materials/material";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { DynamicTexture } from "@babylonjs/core/Materials/Textures/dynamicTexture";
import { Texture } from "@babylonjs/core/Materials/Textures/texture";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { Matrix, Quaternion, Vector3 } from "@babylonjs/core/Maths/math.vector";
import type { AbstractMesh } from "@babylonjs/core/Meshes/abstractMesh";
import { CreateBox } from "@babylonjs/core/Meshes/Builders/boxBuilder";
import { CreateCylinder } from "@babylonjs/core/Meshes/Builders/cylinderBuilder";
import { CreatePlane } from "@babylonjs/core/Meshes/Builders/planeBuilder";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import "@babylonjs/core/Meshes/thinInstanceMesh";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import type { Observer } from "@babylonjs/core/Misc/observable";
import { Scene } from "@babylonjs/core/scene";
import type { ModelInstance } from "../../shared/modelAssets.ts";
import {
  BAR_BACKROOM_CEILING_Y,
  BAR_BACKROOM_DOOR_HALF_WIDTH,
  BAR_BACKROOM_DOOR_HEIGHT,
  BAR_BACKROOM_MAX_X,
  BAR_BACKROOM_MAX_Z,
  BAR_BACKROOM_MIN_X,
  BAR_BACKROOM_MIN_Z,
  BAR_COUNTER_HEIGHT,
  BAR_MAIN_CEILING_Y,
  BAR_MAIN_MAX_X,
  BAR_MAIN_MAX_Z,
  BAR_MAIN_MIN_X,
  BAR_MAIN_MIN_Z,
  BAR_MAIN_RIDGE_Y,
  BAR_MEZZANINE_NORTH_MIN_Z,
  BAR_MEZZANINE_RAILING_H,
  BAR_MEZZANINE_WEST_MAX_X,
  BAR_MEZZANINE_WEST_MIN_Z,
  BAR_MEZZANINE_Y,
  BAR_PALETTE,
  BAR_POOL_TABLE_HEIGHT,
  BAR_STAGE_HEIGHT,
  BAR_STAGE_MAX_X,
  BAR_STAGE_MAX_Z,
  BAR_STAGE_MIN_X,
  BAR_STAGE_MIN_Z,
  BAR_STAIRS_END_X,
  BAR_STAIRS_LANDING_MIN_X,
  BAR_STAIRS_MAX_Z,
  BAR_STAIRS_MIN_Z,
  BAR_STAIRS_START_X,
  BAR_TABLE_HEIGHT,
  BAR_TRUSS_Z_POSITIONS,
  MOOSE_HEAD_POS,
  type LevelId,
} from "./config.ts";
import type { LevelDefinition } from "./levels.ts";
import {
  markFrozenMaterialsLightDirty,
  type BarModelCatalog,
  type BarModelId,
} from "./modelCatalog.ts";

export interface LevelEnvironmentInstance {
  readonly levelId: LevelId;
  getShadowCasterMeshes(): readonly AbstractMesh[];
  getShadowReceiverMeshes(): readonly AbstractMesh[];
  getExtraActiveLightCount(): number;
  update(animTime: number, dtSec: number): void;
  upgradeCompiledModels(catalog: BarModelCatalog): void;
  dispose(): void;
}

interface StaticPropSlot {
  readonly id: string;
  readonly modelId: BarModelId;
  readonly root: TransformNode;
  fallbackRoot: TransformNode | null;
  readonly freezeInstance: boolean;
  readonly castsShadow: boolean;
  readonly receivesShadow: boolean;
  instance: ModelInstance | null;
}

interface StaticPropShadowFlags {
  readonly castsShadow?: boolean;
  readonly receivesShadow?: boolean;
}

interface SurfaceMaterialOptions {
  readonly maxLights?: number;
  readonly specular?: number;
  readonly specularPower?: number;
  readonly receivesShadow?: boolean;
  readonly castsShadow?: boolean;
}

interface ThinTransform {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly rotX?: number;
  readonly rotY?: number;
  readonly rotZ?: number;
  readonly sx?: number;
  readonly sy?: number;
  readonly sz?: number;
}

interface PendingSignSpec {
  readonly id: string;
  readonly label: string;
  readonly glowHex: string;
  readonly accentHex: string;
  readonly bgHex: string;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly rotY: number;
  readonly width: number;
  readonly height: number;
}

interface PendingPosterSpec {
  readonly id: string;
  readonly title: string;
  readonly subTitle: string;
  readonly paperHex: string;
  readonly accentHex: string;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly rotY: number;
  readonly width: number;
  readonly height: number;
  readonly fallbackPaperMat: StandardMaterial;
}

const SCRATCH_MATRIX = new Matrix();
const SCRATCH_SCALE = new Vector3(1, 1, 1);
const SCRATCH_QUAT = new Quaternion();
const SCRATCH_POS = new Vector3(0, 0, 0);
const MAX_SCENE_ACTIVE_LIGHTS = 6;
const DYNAMIC_FX_LIGHT_NAMES = ["bar-berserk-fx-light", "bar-fx-flash-light"] as const;

const BIKER_MEZZANINE_PILLARS: readonly { readonly x: number; readonly z: number }[] = [
  { x: -8.8, z: 5.2 },
  { x: -4.0, z: 5.2 },
  { x: 0.5, z: 5.2 },
  { x: 4.7, z: 5.2 },
  { x: 10.7, z: 5.2 },
  { x: -8.8, z: 0.5 },
  { x: -8.8, z: -4.0 },
  { x: -8.8, z: -7.4 },
];

const PRISON_TABLE_CENTERS: readonly {
  readonly id: string;
  readonly x: number;
  readonly z: number;
}[] = [
  { id: "prison-table-1", x: -6.0, z: -5.4 },
  { id: "prison-table-2", x: -1.6, z: -5.4 },
  { id: "prison-table-3", x: -6.0, z: -0.8 },
  { id: "prison-table-4", x: -1.6, z: -0.8 },
  { id: "prison-table-5", x: -6.0, z: 3.8 },
  { id: "prison-table-6", x: -1.6, z: 3.8 },
];

const PRISON_CATWALK_PILLARS: readonly { readonly x: number; readonly z: number }[] = [
  { x: 10.3, z: -8.4 },
  { x: 10.3, z: -3.5 },
  { x: 10.3, z: 2.0 },
  { x: 10.3, z: 7.4 },
  { x: 5.0, z: 7.4 },
  { x: -1.0, z: 7.4 },
  { x: -6.5, z: 7.4 },
  { x: -10.3, z: -8.4 },
  { x: -10.3, z: -3.5 },
  { x: -10.3, z: -0.4 },
];

// Disco 120 BPM animated LED floor color constants (hoisted for zero per-frame allocations;
// tuned to 1.05-1.25 luminous emissive range so cyan #00D8FE & yellow #F7EA00 bloom richly without white clipping!)
const DISCO_BORDER_BASE = new Color3(0.28, 0.15, 0.1);
const DISCO_BORDER_PULSE = new Color3(0.4, 0.22, 0.14);
const DISCO_CYAN = new Color3(0.0, 1.0, 1.18);
const DISCO_YELLOW = new Color3(1.1, 1.04, 0.01);
const DISCO_EMERALD = new Color3(0.0, 1.05, 0.72);
const DISCO_MAGENTA = new Color3(1.08, 0.16, 0.86);
const DISCO_CENTER_DARK = new Color3(0.18, 0.1, 0.22);
const DISCO_BOUNCE_CYAN = Color3.FromHexString("#00D8FE");
const DISCO_BOUNCE_YELLOW = Color3.FromHexString("#F7EA00");

interface DiscoPbrMaterialLike {
  readonly name: string;
  metallic?: number | null;
  roughness?: number | null;
  environmentIntensity?: number;
  albedoColor?: Color3;
  emissiveColor?: Color3;
  unfreeze(): void;
  freeze(): void;
}

function enhanceDiscoBallMaterials(meshes: readonly AbstractMesh[]): void {
  const visited = new Set<DiscoPbrMaterialLike>();
  for (const child of meshes) {
    const rawMat = child.material as unknown as DiscoPbrMaterialLike | null;
    if (!rawMat || visited.has(rawMat) || !("metallic" in rawMat) || !("roughness" in rawMat)) {
      continue;
    }
    visited.add(rawMat);
    rawMat.unfreeze();
    const matName = rawMat.name;
    if (matName.includes("DiscoBallSteelCore")) {
      rawMat.metallic = 0.88;
      rawMat.roughness = 0.24;
      rawMat.environmentIntensity = 1.6;
      rawMat.albedoColor?.copyFromFloats(0.055, 0.068, 0.095);
    } else if (matName.includes("DiscoMirrorSilver")) {
      rawMat.metallic = 0.98;
      rawMat.roughness = 0.05;
      rawMat.environmentIntensity = 2.6;
      rawMat.albedoColor?.copyFromFloats(0.86, 0.91, 0.96);
      rawMat.emissiveColor?.copyFromFloats(0.08, 0.11, 0.15);
    } else if (matName.includes("DiscoMirrorCyan")) {
      rawMat.metallic = 0.96;
      rawMat.roughness = 0.06;
      rawMat.environmentIntensity = 2.6;
      rawMat.albedoColor?.copyFromFloats(0.45, 0.94, 1.0);
      rawMat.emissiveColor?.copyFromFloats(0.05, 0.34, 0.44);
    } else if (matName.includes("DiscoMirrorViolet")) {
      rawMat.metallic = 0.96;
      rawMat.roughness = 0.06;
      rawMat.environmentIntensity = 2.5;
      rawMat.albedoColor?.copyFromFloats(0.66, 0.52, 0.86);
      rawMat.emissiveColor?.copyFromFloats(0.14, 0.06, 0.22);
    } else if (matName.includes("DiscoMirrorGold")) {
      rawMat.metallic = 0.96;
      rawMat.roughness = 0.06;
      rawMat.environmentIntensity = 2.5;
      rawMat.albedoColor?.copyFromFloats(0.94, 0.86, 0.54);
      rawMat.emissiveColor?.copyFromFloats(0.2, 0.16, 0.04);
    }
    rawMat.freeze();
  }
}

function canCreateCanvasTexture(scene: Scene): boolean {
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

function nextSeeded(state: { seed: number }): number {
  state.seed = (Math.imul(state.seed, 1664525) + 1013904223) >>> 0;
  return state.seed / 4294967296;
}

function hexToRgb(hex: string): readonly [number, number, number] {
  const clean = hex.startsWith("#") ? hex.slice(1) : hex;
  const r = Number.parseInt(clean.slice(0, 2), 16) || 0;
  const g = Number.parseInt(clean.slice(2, 4), 16) || 0;
  const b = Number.parseInt(clean.slice(4, 6), 16) || 0;
  return [r, g, b];
}

function rgbStr(r: number, g: number, b: number, a = 1): string {
  const cr = Math.max(0, Math.min(255, Math.round(r)));
  const cg = Math.max(0, Math.min(255, Math.round(g)));
  const cb = Math.max(0, Math.min(255, Math.round(b)));
  return a < 1
    ? `rgba(${String(cr)},${String(cg)},${String(cb)},${a.toFixed(3)})`
    : `rgb(${String(cr)},${String(cg)},${String(cb)})`;
}

/**
 * Applies world-space box-projected UVs onto a unit/sized box mesh so walls, floors,
 * tables, and counters tile procedural textures at uniform texel density without stretching
 * or 90-degree rotation drift across merged static batches.
 */
function applyWorldScaleBoxUvs(
  mesh: Mesh,
  width: number,
  height: number,
  depth: number,
  tileMeters: number,
): void {
  const positions = mesh.getVerticesData(VertexBuffer.PositionKind);
  const normals = mesh.getVerticesData(VertexBuffer.NormalKind);
  if (!positions || !normals || tileMeters <= 0) {
    return;
  }
  const vertCount = Math.floor(positions.length / 3);
  const uvs = new Float32Array(vertCount * 2);
  const invTile = 1 / tileMeters;
  const hw = width * 0.5;
  const hh = height * 0.5;
  const hd = depth * 0.5;
  for (let i = 0; i < vertCount; i += 1) {
    const px = positions[i * 3] ?? 0;
    const py = positions[i * 3 + 1] ?? 0;
    const pz = positions[i * 3 + 2] ?? 0;
    const nx = Math.abs(normals[i * 3] ?? 0);
    const ny = Math.abs(normals[i * 3 + 1] ?? 0);
    if (ny > 0.5) {
      uvs[i * 2] = (px + hw) * invTile;
      uvs[i * 2 + 1] = (pz + hd) * invTile;
    } else if (nx > 0.5) {
      uvs[i * 2] = (pz + hd) * invTile;
      uvs[i * 2 + 1] = (py + hh) * invTile;
    } else {
      uvs[i * 2] = (px + hw) * invTile;
      uvs[i * 2 + 1] = (py + hh) * invTile;
    }
  }
  mesh.setVerticesData(VertexBuffer.UVKind, uvs, false);
}

function remapPlaneAtlasUvs(mesh: Mesh, u0: number, v0: number, u1: number, v1: number): void {
  const uvs = mesh.getVerticesData(VertexBuffer.UVKind);
  if (!uvs) {
    return;
  }
  const remapped = new Float32Array(uvs.length);
  for (let i = 0; i < uvs.length; i += 2) {
    const u = uvs[i] ?? 0;
    const v = uvs[i + 1] ?? 0;
    remapped[i] = u0 + u * (u1 - u0);
    remapped[i + 1] = v0 + v * (v1 - v0);
  }
  mesh.setVerticesData(VertexBuffer.UVKind, remapped, false);
}

function selectPrimaryShadowCaster(meshes: readonly AbstractMesh[]): AbstractMesh | null {
  let best: AbstractMesh | null = null;
  let bestVol = -1;
  for (const m of meshes) {
    if (m.getTotalVertices() <= 0) {
      continue;
    }
    m.computeWorldMatrix(true);
    const sz = m.getBoundingInfo().boundingBox.extendSizeWorld;
    const vol = Math.max(0.001, sz.x) * Math.max(0.001, sz.y) * Math.max(0.001, sz.z);
    if (vol > bestVol) {
      bestVol = vol;
      best = m;
    }
  }
  return best ?? meshes[0] ?? null;
}

class LevelBuilderContext implements LevelEnvironmentInstance {
  readonly levelId: LevelId;
  readonly scene: Scene;
  readonly canTexture: boolean;
  private readonly catalog: BarModelCatalog;

  private readonly materials: StandardMaterial[] = [];
  private readonly dynamicFxLitMaterials: StandardMaterial[] = [];
  private readonly flareMaterials = new Map<string, StandardMaterial>();
  private readonly animatedMaterials = new Set<StandardMaterial>();
  private readonly receiverMaterials = new Set<StandardMaterial>();
  private readonly casterMaterials = new Set<StandardMaterial>();
  private readonly matTileMeters = new Map<StandardMaterial, number>();
  private readonly textures: DynamicTexture[] = [];
  private readonly meshes: Mesh[] = [];
  private readonly shadowCasters: AbstractMesh[] = [];
  private readonly shadowReceivers: AbstractMesh[] = [];
  private readonly lights: Light[] = [];
  private readonly lightObservers: Array<{
    readonly light: Light;
    readonly observer: Observer<boolean>;
  }> = [];
  private readonly staticBoxBuckets = new Map<StandardMaterial, Mesh[]>();
  private readonly volumetricConeBuckets = new Map<StandardMaterial, Mesh[]>();
  private readonly aoStripMeshes: Mesh[] = [];
  private readonly pendingSigns: PendingSignSpec[] = [];
  private readonly pendingPosters: PendingPosterSpec[] = [];
  private readonly nodes: TransformNode[] = [];
  private readonly propSlots: StaticPropSlot[] = [];
  private readonly updaters: ((animTime: number, dtSec: number) => void)[] = [];
  private yieldableLight: Light | null = null;
  private signBackingMat: StandardMaterial | null = null;
  private aoStripMat: StandardMaterial | null = null;
  private sharedFlareTex: DynamicTexture | null = null;
  private sharedFlarePlaneProto: Mesh | null = null;
  private sharedLightShaftTex: DynamicTexture | null = null;
  private sharedAoStripTex: DynamicTexture | null = null;
  private disposed = false;

  constructor(levelId: LevelId, scene: Scene, catalog: BarModelCatalog) {
    this.levelId = levelId;
    this.scene = scene;
    this.catalog = catalog;
    this.canTexture = canCreateCanvasTexture(scene);
  }

  setAtmosphericFog(density: number, hex: string): void {
    this.scene.fogMode = Scene.FOGMODE_EXP2;
    this.scene.fogDensity = density;
    this.scene.fogColor = Color3.FromHexString(hex);
    this.scene.fogEnabled = true;
  }

  clearAtmosphericFog(): void {
    this.scene.fogMode = Scene.FOGMODE_NONE;
    this.scene.fogDensity = 0;
    this.scene.fogEnabled = false;
  }

  markAnimatedMaterial(mat: StandardMaterial): void {
    this.animatedMaterials.add(mat);
  }

  trackLight(light: Light): Light {
    this.lights.push(light);
    return light;
  }

  /**
   * Registers an optional level-specific accent light (e.g. Disco LED floor bounce) that
   * automatically yields whenever the scene would otherwise exceed MAX_SCENE_ACTIVE_LIGHTS (6).
   */
  trackYieldableLight(light: Light): Light {
    this.yieldableLight = light;
    return this.trackLight(light);
  }

  private syncYieldableLightBudget(): void {
    const extra = this.yieldableLight;
    if (!extra || this.disposed) {
      return;
    }
    let otherEnabled = 0;
    for (const light of this.scene.lights) {
      if (light !== extra && light.isEnabled()) {
        otherEnabled += 1;
      }
    }
    const allowExtra = otherEnabled < MAX_SCENE_ACTIVE_LIGHTS;
    if (extra.isEnabled() !== allowExtra) {
      extra.setEnabled(allowExtra);
    }
  }

  private markDynamicFxLitMaterialsDirty(): void {
    if (this.disposed) {
      return;
    }
    const dirtyMats = new Set<Material>();
    for (const mat of this.dynamicFxLitMaterials) {
      if (mat.isFrozen) {
        dirtyMats.add(mat);
      }
    }
    markFrozenMaterialsLightDirty(this.scene, dirtyMats);
  }

  private bindDynamicFxLightObservers(): void {
    for (const lightName of DYNAMIC_FX_LIGHT_NAMES) {
      const light = this.scene.getLightByName(lightName);
      if (!light) {
        continue;
      }
      const observer = light.onEnabledStateChangedObservable.add(() => {
        this.syncYieldableLightBudget();
        this.markDynamicFxLitMaterialsDirty();
      });
      this.lightObservers.push({ light, observer });
    }
    this.syncYieldableLightBudget();
  }

  getShadowCasterMeshes(): readonly AbstractMesh[] {
    return this.shadowCasters;
  }

  getShadowReceiverMeshes(): readonly AbstractMesh[] {
    return this.shadowReceivers;
  }

  getExtraActiveLightCount(): number {
    let count = 0;
    for (const light of this.lights) {
      if (light.isEnabled()) {
        count += 1;
      }
    }
    return count;
  }

  makeMat(
    name: string,
    hex: string,
    maxLightsOrOptions: number | SurfaceMaterialOptions = 4,
  ): StandardMaterial {
    const opts: SurfaceMaterialOptions =
      typeof maxLightsOrOptions === "number"
        ? { maxLights: maxLightsOrOptions }
        : maxLightsOrOptions;
    const mat = new StandardMaterial(name, this.scene);
    mat.diffuseColor = Color3.FromHexString(hex);
    const spec = opts.specular ?? 0.1;
    mat.specularColor = new Color3(spec, spec, spec);
    mat.specularPower = opts.specularPower ?? 32;
    mat.emissiveColor = new Color3(0, 0, 0);
    mat.maxSimultaneousLights = Math.min(6, opts.maxLights ?? 4);
    if (mat.maxSimultaneousLights > 4) {
      this.dynamicFxLitMaterials.push(mat);
    }
    if (opts.receivesShadow) {
      this.receiverMaterials.add(mat);
    }
    if (opts.castsShadow) {
      this.casterMaterials.add(mat);
    }
    this.materials.push(mat);
    return mat;
  }

  makeEmissiveMat(
    name: string,
    hex: string,
    alpha = 1.0,
    boost = 1.0,
    additive = false,
  ): StandardMaterial {
    const mat = new StandardMaterial(name, this.scene);
    mat.diffuseColor = new Color3(0, 0, 0);
    mat.specularColor = new Color3(0, 0, 0);
    const base = Color3.FromHexString(hex);
    mat.emissiveColor = new Color3(base.r * boost, base.g * boost, base.b * boost);
    mat.disableLighting = true;
    mat.alpha = alpha;
    if (additive) {
      mat.alphaMode = Constants.ALPHA_ADD;
      mat.disableDepthWrite = true;
      mat.backFaceCulling = false;
      mat.fogEnabled = false;
    } else if (alpha < 0.99) {
      mat.disableDepthWrite = true;
    }
    this.materials.push(mat);
    return mat;
  }

  attachSurfaceTexture(
    mat: StandardMaterial,
    tex: DynamicTexture | null,
    tileMeters: number,
  ): void {
    if (!tex) {
      return;
    }
    tex.wrapU = Texture.WRAP_ADDRESSMODE;
    tex.wrapV = Texture.WRAP_ADDRESSMODE;
    tex.anisotropicFilteringLevel = 4;
    mat.diffuseTexture = tex;
    mat.diffuseColor = Color3.White();
    this.matTileMeters.set(mat, tileMeters);
  }

  private createProceduralTexture(
    name: string,
    size: number,
    paint: (ctx2d: CanvasRenderingContext2D, size: number) => void,
    hasAlpha = false,
  ): DynamicTexture | null {
    if (!this.canTexture) {
      return null;
    }
    const tex = new DynamicTexture(
      name,
      { width: size, height: size },
      this.scene,
      true,
      Texture.TRILINEAR_SAMPLINGMODE,
    );
    tex.hasAlpha = hasAlpha;
    const ctx2d = tex.getContext() as unknown as CanvasRenderingContext2D;
    paint(ctx2d, size);
    tex.update(true);
    this.textures.push(tex);
    return tex;
  }

  createPlasterTexture(
    name: string,
    baseHex: string,
    seed: number,
    contrast = 10,
  ): DynamicTexture | null {
    const [br, bg, bb] = hexToRgb(baseHex);
    const soft = contrast * 0.38;
    return this.createProceduralTexture(name, 256, (c, s) => {
      c.fillStyle = rgbStr(br, bg, bb);
      c.fillRect(0, 0, s, s);
      const rng = { seed };
      // Sleek matte troweled plaster washes (~65% softer contrast than raw noise)
      for (let i = 0; i < 42; i += 1) {
        const d = (nextSeeded(rng) - 0.5) * soft * 1.4;
        c.fillStyle = rgbStr(br + d, bg + d, bb + d, 0.12);
        const x = nextSeeded(rng) * s;
        const y = nextSeeded(rng) * s;
        const w = 32 + nextSeeded(rng) * 56;
        const h = 18 + nextSeeded(rng) * 32;
        c.fillRect(x, y, w, h);
        if (x + w > s) c.fillRect(x - s, y, w, h);
        if (y + h > s) c.fillRect(x, y - s, w, h);
      }
      // Ultra-subtle fine matte finish
      for (let i = 0; i < 160; i += 1) {
        const d = (nextSeeded(rng) - 0.5) * soft * 1.3;
        c.fillStyle = rgbStr(br + d, bg + d, bb + d, 0.11);
        c.fillRect(nextSeeded(rng) * s, nextSeeded(rng) * s, 3, 3);
      }
    });
  }

  createWoodPlankTexture(
    name: string,
    baseHex: string,
    seamHex: string,
    seed: number,
    plankCount = 6,
    vertical = false,
  ): DynamicTexture | null {
    const [br, bg, bb] = hexToRgb(baseHex);
    const [sr, sg, sb] = hexToRgb(seamHex);
    // Blend seam closer to base so planks read sleek & matte rather than harsh stripes
    const mr = br * 0.58 + sr * 0.42;
    const mg = bg * 0.58 + sg * 0.42;
    const mb = bb * 0.58 + sb * 0.42;
    return this.createProceduralTexture(name, 256, (c, s) => {
      const rng = { seed };
      const plankSize = s / plankCount;
      for (let p = 0; p < plankCount; p += 1) {
        const tone = (nextSeeded(rng) - 0.5) * 8;
        const pr = br + tone;
        const pg = bg + tone * 0.9;
        const pb = bb + tone * 0.8;
        c.fillStyle = rgbStr(pr, pg, pb);
        if (vertical) {
          c.fillRect(p * plankSize, 0, plankSize, s);
        } else {
          c.fillRect(0, p * plankSize, s, plankSize);
        }
        // Subtle timber grain streaks
        for (let g = 0; g < 10; g += 1) {
          const gd = (nextSeeded(rng) - 0.5) * 9;
          c.fillStyle = rgbStr(pr + gd, pg + gd * 0.9, pb + gd * 0.8, 0.15);
          if (vertical) {
            const gx = p * plankSize + nextSeeded(rng) * (plankSize - 3);
            c.fillRect(gx, 0, 2, s);
          } else {
            const gy = p * plankSize + nextSeeded(rng) * (plankSize - 3);
            c.fillRect(0, gy, s, 2);
          }
        }
        // Clean low-contrast seam groove + delicate bevel highlight
        c.fillStyle = rgbStr(mr, mg, mb, 0.48);
        if (vertical) {
          c.fillRect(p * plankSize, 0, 2, s);
          c.fillStyle = rgbStr(pr + 10, pg + 9, pb + 7, 0.11);
          c.fillRect(p * plankSize + 2, 0, 1.5, s);
        } else {
          c.fillRect(0, p * plankSize, s, 2);
          c.fillStyle = rgbStr(pr + 10, pg + 9, pb + 7, 0.11);
          c.fillRect(0, p * plankSize + 2, s, 1.5);
          const jointX = ((p * 97 + 43) % (s - 32)) + 16;
          c.fillStyle = rgbStr(mr, mg, mb, 0.28);
          c.fillRect(jointX, p * plankSize, 1.5, plankSize);
        }
      }
    });
  }

  createConcreteTexture(
    name: string,
    baseHex: string,
    seed: number,
    scuffStrength = 14,
    withGrid = true,
  ): DynamicTexture | null {
    const [br, bg, bb] = hexToRgb(baseHex);
    const soft = scuffStrength * 0.42;
    return this.createProceduralTexture(name, 256, (c, s) => {
      c.fillStyle = rgbStr(br, bg, bb);
      c.fillRect(0, 0, s, s);
      const rng = { seed };
      // Broad smooth matte concrete variation
      for (let i = 0; i < 48; i += 1) {
        const d = (nextSeeded(rng) - 0.52) * soft * 1.4;
        c.fillStyle = rgbStr(br + d, bg + d, bb + d, 0.12);
        const x = nextSeeded(rng) * s;
        const y = nextSeeded(rng) * s;
        const w = 24 + nextSeeded(rng) * 48;
        const h = 24 + nextSeeded(rng) * 48;
        c.fillRect(x, y, w, h);
        if (x + w > s) c.fillRect(x - s, y, w, h);
        if (y + h > s) c.fillRect(x, y - s, w, h);
      }
      // Subtle mineral flecks
      for (let i = 0; i < 220; i += 1) {
        const d = (nextSeeded(rng) - 0.5) * soft * 1.5;
        c.fillStyle = rgbStr(br + d, bg + d, bb + d, 0.14);
        const sz = nextSeeded(rng) > 0.7 ? 3 : 2;
        c.fillRect(nextSeeded(rng) * s, nextSeeded(rng) * s, sz, sz);
      }
      if (withGrid) {
        c.fillStyle = rgbStr(br - 11, bg - 11, bb - 11, 0.22);
        c.fillRect(0, 0, s, 1.5);
        c.fillRect(0, 0, 1.5, s);
        c.fillStyle = rgbStr(br + 7, bg + 7, bb + 7, 0.08);
        c.fillRect(0, 1.5, s, 1);
        c.fillRect(1.5, 0, 1, s);
      }
    });
  }

  createBrickOrBlockTexture(
    name: string,
    baseHex: string,
    mortarHex: string,
    seed: number,
    cols = 4,
    rows = 8,
    variance = 14,
  ): DynamicTexture | null {
    const [br, bg, bb] = hexToRgb(baseHex);
    const [mr, mg, mb] = hexToRgb(mortarHex);
    // Dial back mortar contrast ~65% so cinderblock/brick reads sleek & matte like ref-07
    const softMr = br * 0.65 + mr * 0.35;
    const softMg = bg * 0.65 + mg * 0.35;
    const softMb = bb * 0.65 + mb * 0.35;
    const softVar = variance * 0.38;
    return this.createProceduralTexture(name, 256, (c, s) => {
      c.fillStyle = rgbStr(softMr, softMg, softMb);
      c.fillRect(0, 0, s, s);
      const rng = { seed };
      const cw = s / cols;
      const rh = s / rows;
      const mortar = 1.6;
      for (let r = 0; r < rows; r += 1) {
        const offset = r % 2 === 1 ? cw * 0.5 : 0;
        for (let col = -1; col <= cols; col += 1) {
          const x = col * cw + offset;
          const y = r * rh;
          const d = (nextSeeded(rng) - 0.5) * softVar;
          c.fillStyle = rgbStr(br + d, bg + d * 0.92, bb + d * 0.85);
          c.fillRect(x + mortar * 0.5, y + mortar * 0.5, cw - mortar, rh - mortar);
          c.fillStyle = rgbStr(br + d + 6, bg + d + 5, bb + d + 4, 0.08);
          c.fillRect(x + mortar * 0.5, y + mortar * 0.5, cw - mortar, 1.5);
        }
      }
      for (let i = 0; i < 140; i += 1) {
        const d = (nextSeeded(rng) - 0.5) * 8;
        c.fillStyle = rgbStr(br + d, bg + d, bb + d, 0.09);
        c.fillRect(nextSeeded(rng) * s, nextSeeded(rng) * s, 2, 2);
      }
    });
  }

  createTerrazzoTileTexture(
    name: string,
    baseHex: string,
    groutHex: string,
    seed: number,
    tilesPerAxis = 4,
  ): DynamicTexture | null {
    const [br, bg, bb] = hexToRgb(baseHex);
    const [gr, gg, gb] = hexToRgb(groutHex);
    // Dial back tile grout & chip contrast ~65% into clean smooth matte surfaces (ref-07!)
    const softGr = br * 0.68 + gr * 0.32;
    const softGg = bg * 0.68 + gg * 0.32;
    const softGb = bb * 0.68 + gb * 0.32;
    return this.createProceduralTexture(name, 256, (c, s) => {
      c.fillStyle = rgbStr(softGr, softGg, softGb);
      c.fillRect(0, 0, s, s);
      const rng = { seed };
      const step = s / tilesPerAxis;
      for (let ry = 0; ry < tilesPerAxis; ry += 1) {
        for (let rx = 0; rx < tilesPerAxis; rx += 1) {
          const tone = (nextSeeded(rng) - 0.5) * 4;
          c.fillStyle = rgbStr(br + tone, bg + tone, bb + tone);
          c.fillRect(rx * step + 0.75, ry * step + 0.75, step - 1.5, step - 1.5);
        }
      }
      for (let i = 0; i < 160; i += 1) {
        const lightChip = nextSeeded(rng) > 0.45;
        const delta = lightChip ? 6 + nextSeeded(rng) * 7 : -(6 + nextSeeded(rng) * 7);
        c.fillStyle = rgbStr(br + delta, bg + delta, bb + delta, 0.16);
        const w = 2 + Math.floor(nextSeeded(rng) * 2);
        const h = 2 + Math.floor(nextSeeded(rng) * 2);
        c.fillRect(nextSeeded(rng) * s, nextSeeded(rng) * s, w, h);
      }
    });
  }

  createAcousticOrVelvetTexture(
    name: string,
    baseHex: string,
    seed: number,
    ribbed: boolean,
  ): DynamicTexture | null {
    const [br, bg, bb] = hexToRgb(baseHex);
    return this.createProceduralTexture(name, 256, (c, s) => {
      c.fillStyle = rgbStr(br, bg, bb);
      c.fillRect(0, 0, s, s);
      const rng = { seed };
      if (ribbed) {
        const slats = 16;
        const sw = s / slats;
        for (let i = 0; i < slats; i += 1) {
          c.fillStyle = rgbStr(br - 4, bg - 4, bb - 4, 0.38);
          c.fillRect(i * sw, 0, 2.5, s);
          c.fillStyle = rgbStr(br + 4, bg + 4, bb + 5, 0.18);
          c.fillRect(i * sw + 2.5, 0, 1.5, s);
        }
      } else {
        for (let i = 0; i < 220; i += 1) {
          const d = (nextSeeded(rng) - 0.5) * 8;
          c.fillStyle = rgbStr(br + d, bg + d, bb + d, 0.15);
          c.fillRect(nextSeeded(rng) * s, nextSeeded(rng) * s, 3, 2);
        }
        for (let y = 32; y < s; y += 64) {
          for (let x = 32; x < s; x += 64) {
            c.fillStyle = rgbStr(br - 10, bg - 10, bb - 10, 0.24);
            c.fillRect(x - 3, y - 3, 6, 6);
          }
        }
      }
    });
  }

  createBrushedMetalTexture(name: string, baseHex: string, seed: number): DynamicTexture | null {
    const [br, bg, bb] = hexToRgb(baseHex);
    return this.createProceduralTexture(name, 256, (c, s) => {
      c.fillStyle = rgbStr(br, bg, bb);
      c.fillRect(0, 0, s, s);
      const rng = { seed };
      for (let i = 0; i < 120; i += 1) {
        const d = (nextSeeded(rng) - 0.5) * 14;
        c.fillStyle = rgbStr(br + d, bg + d, bb + d, 0.18);
        c.fillRect(0, nextSeeded(rng) * s, s, 1 + nextSeeded(rng) * 2);
      }
    });
  }

  createDiscoLedTileTexture(name: string): DynamicTexture | null {
    return this.createProceduralTexture(name, 256, (c, s) => {
      // Crisp dark recessed bezel around each backlit LED glass tile (multiplied via diffuseTexture!)
      c.fillStyle = "#0A090F";
      c.fillRect(0, 0, s, s);
      // Soft radial frosted glass transmission mask (bright across interior -> crisp dark bezel rim)
      const grad = c.createRadialGradient(s * 0.5, s * 0.5, s * 0.08, s * 0.5, s * 0.5, s * 0.64);
      grad.addColorStop(0.0, "#FFFFFF");
      grad.addColorStop(0.64, "#F0F0F0");
      grad.addColorStop(0.9, "#C2C2C2");
      grad.addColorStop(1.0, "#8A8A8A");
      c.fillStyle = grad;
      c.fillRect(10, 10, s - 20, s - 20);
      // Subtle inner bevel highlight
      c.strokeStyle = "rgba(255,255,255,0.22)";
      c.lineWidth = 3;
      c.strokeRect(14, 14, s - 28, s - 28);
    });
  }

  private getSharedFlareTexture(): DynamicTexture | null {
    if (this.sharedFlareTex || !this.canTexture) {
      return this.sharedFlareTex;
    }
    this.sharedFlareTex = this.createProceduralTexture(
      "env-shared-flare-tex",
      128,
      (c, s) => {
        const mid = s * 0.5;
        c.clearRect(0, 0, s, s);
        // Pure radial soft-falloff alpha glow fading cleanly to 0 by r = 0.80 so quad edges are 100% invisible!
        const outerR = mid * 0.8;
        const grad = c.createRadialGradient(mid, mid, 0, mid, mid, outerR);
        grad.addColorStop(0.0, "rgba(255,255,255,1.0)");
        grad.addColorStop(0.16, "rgba(255,255,255,0.72)");
        grad.addColorStop(0.38, "rgba(255,255,255,0.28)");
        grad.addColorStop(0.65, "rgba(255,255,255,0.06)");
        grad.addColorStop(0.86, "rgba(255,255,255,0.01)");
        grad.addColorStop(1.0, "rgba(255,255,255,0.0)");
        c.fillStyle = grad;
        c.beginPath();
        c.arc(mid, mid, outerR, 0, Math.PI * 2);
        c.fill();
        // Subtle soft tapered 4-point starburst streaks fading to 0 well inside r = 0.72
        const streakHalf = mid * 0.72;
        const hGrad = c.createLinearGradient(mid - streakHalf, mid, mid + streakHalf, mid);
        hGrad.addColorStop(0.0, "rgba(255,255,255,0.0)");
        hGrad.addColorStop(0.35, "rgba(255,255,255,0.16)");
        hGrad.addColorStop(0.5, "rgba(255,255,255,0.42)");
        hGrad.addColorStop(0.65, "rgba(255,255,255,0.16)");
        hGrad.addColorStop(1.0, "rgba(255,255,255,0.0)");
        c.fillStyle = hGrad;
        c.fillRect(mid - streakHalf, mid - 1.5, streakHalf * 2, 3);
        const vGrad = c.createLinearGradient(mid, mid - streakHalf, mid, mid + streakHalf);
        vGrad.addColorStop(0.0, "rgba(255,255,255,0.0)");
        vGrad.addColorStop(0.35, "rgba(255,255,255,0.16)");
        vGrad.addColorStop(0.5, "rgba(255,255,255,0.42)");
        vGrad.addColorStop(0.65, "rgba(255,255,255,0.16)");
        vGrad.addColorStop(1.0, "rgba(255,255,255,0.0)");
        c.fillStyle = vGrad;
        c.fillRect(mid - 1.5, mid - streakHalf, 3, streakHalf * 2);
      },
      true,
    );
    if (this.sharedFlareTex) {
      this.sharedFlareTex.wrapU = Texture.CLAMP_ADDRESSMODE;
      this.sharedFlareTex.wrapV = Texture.CLAMP_ADDRESSMODE;
    }
    return this.sharedFlareTex;
  }

  private getSharedLightShaftTexture(): DynamicTexture | null {
    if (this.sharedLightShaftTex || !this.canTexture) {
      return this.sharedLightShaftTex;
    }
    this.sharedLightShaftTex = this.createProceduralTexture(
      "env-shared-light-shaft-tex",
      128,
      (c, s) => {
        c.clearRect(0, 0, s, s);
        // Smooth top-to-bottom volumetric light fade reaching 0 well before bottom rim
        const vGrad = c.createLinearGradient(0, 0, 0, s);
        vGrad.addColorStop(0.0, "rgba(255,255,255,0.0)");
        vGrad.addColorStop(0.12, "rgba(255,255,255,0.92)");
        vGrad.addColorStop(0.38, "rgba(255,255,255,0.52)");
        vGrad.addColorStop(0.7, "rgba(255,255,255,0.14)");
        vGrad.addColorStop(0.92, "rgba(255,255,255,0.0)");
        vGrad.addColorStop(1.0, "rgba(255,255,255,0.0)");
        c.fillStyle = vGrad;
        c.fillRect(0, 0, s, s);
      },
      true,
    );
    if (this.sharedLightShaftTex) {
      this.sharedLightShaftTex.wrapU = Texture.WRAP_ADDRESSMODE;
      this.sharedLightShaftTex.wrapV = Texture.CLAMP_ADDRESSMODE;
    }
    return this.sharedLightShaftTex;
  }

  private getSharedAoStripTexture(): DynamicTexture | null {
    if (this.sharedAoStripTex || !this.canTexture) {
      return this.sharedAoStripTex;
    }
    this.sharedAoStripTex = this.createProceduralTexture(
      "env-shared-ao-strip-tex",
      64,
      (c, s) => {
        c.clearRect(0, 0, s, s);
        // Smooth quadratic wall-seam AO fade: darkest at y=0 (v=1, wall seam) -> 0 at y=s (v=0)
        const grad = c.createLinearGradient(0, 0, 0, s);
        grad.addColorStop(0.0, "rgba(255,255,255,1.0)");
        grad.addColorStop(0.28, "rgba(255,255,255,0.55)");
        grad.addColorStop(0.62, "rgba(255,255,255,0.16)");
        grad.addColorStop(1.0, "rgba(255,255,255,0.0)");
        c.fillStyle = grad;
        c.fillRect(0, 0, s, s);
      },
      true,
    );
    if (this.sharedAoStripTex) {
      this.sharedAoStripTex.wrapU = Texture.WRAP_ADDRESSMODE;
      this.sharedAoStripTex.wrapV = Texture.CLAMP_ADDRESSMODE;
    }
    return this.sharedAoStripTex;
  }

  makeVolumetricShaftMat(name: string, hex: string, alpha = 0.085): StandardMaterial {
    const mat = new StandardMaterial(name, this.scene);
    mat.diffuseColor = Color3.Black();
    mat.specularColor = Color3.Black();
    mat.emissiveColor = Color3.FromHexString(hex);
    mat.emissiveTexture = null;
    const shaftTex = this.getSharedLightShaftTexture();
    if (shaftTex) {
      mat.opacityTexture = shaftTex;
    }
    mat.alpha = Math.min(0.11, alpha);
    mat.alphaMode = Constants.ALPHA_ADD;
    mat.disableLighting = true;
    mat.disableDepthWrite = true;
    mat.backFaceCulling = false;
    mat.fogEnabled = false;
    this.materials.push(mat);
    return mat;
  }

  addVolumetricCone(
    name: string,
    diameterTop: number,
    diameterBottom: number,
    height: number,
    x: number,
    y: number,
    z: number,
    mat: StandardMaterial,
    rotX = 0,
    rotY = 0,
    rotZ = 0,
    tessellation = 12,
  ): Mesh {
    const cone = CreateCylinder(
      name,
      { diameterTop, diameterBottom, height, tessellation, cap: Mesh.NO_CAP },
      this.scene,
    );
    cone.position.set(x, y, z);
    if (rotX !== 0 || rotY !== 0 || rotZ !== 0) {
      cone.rotation.set(rotX, rotY, rotZ);
    }
    cone.material = mat;
    cone.isPickable = false;
    let bucket = this.volumetricConeBuckets.get(mat);
    if (!bucket) {
      bucket = [];
      this.volumetricConeBuckets.set(mat, bucket);
    }
    bucket.push(cone);
    return cone;
  }

  addFloorWallAoPerimeter(
    prefix: string,
    minX: number,
    maxX: number,
    minZ: number,
    maxZ: number,
    strength = 0.28,
    tintHex = "#14100C",
    stripWidth = 0.44,
    floorY = 0.0032,
  ): void {
    const aoTex = this.getSharedAoStripTexture();
    if (!aoTex) {
      return;
    }
    if (!this.aoStripMat) {
      const mat = new StandardMaterial("env-floor-ao-mat", this.scene);
      mat.diffuseColor = Color3.Black();
      mat.specularColor = Color3.Black();
      mat.emissiveColor = Color3.FromHexString(tintHex);
      mat.emissiveTexture = null;
      mat.opacityTexture = aoTex;
      mat.alpha = strength;
      mat.alphaMode = Constants.ALPHA_COMBINE;
      mat.disableLighting = true;
      mat.disableDepthWrite = true;
      mat.backFaceCulling = false;
      this.materials.push(mat);
      this.aoStripMat = mat;
    }

    const spanX = maxX - minX;
    const spanZ = maxZ - minZ;
    const midX = (minX + maxX) * 0.5;
    const midZ = (minZ + maxZ) * 0.5;
    const halfW = stripWidth * 0.5;

    const addStrip = (
      name: string,
      width: number,
      height: number,
      x: number,
      y: number,
      z: number,
      rotX: number,
      rotY: number,
      rotZ = 0,
    ): void => {
      const plane = CreatePlane(name, { width, height }, this.scene);
      plane.position.set(x, y, z);
      plane.rotation.set(rotX, rotY, rotZ);
      plane.material = this.aoStripMat;
      plane.isPickable = false;
      this.aoStripMeshes.push(plane);
    };

    // Floor-wall contact AO along all 4 perimeter walls (v=1 sits flush against wall seam)
    addStrip(`${prefix}-ao-n`, spanX, stripWidth, midX, floorY, maxZ - halfW, Math.PI * 0.5, 0);
    addStrip(
      `${prefix}-ao-s`,
      spanX,
      stripWidth,
      midX,
      floorY,
      minZ + halfW,
      Math.PI * 0.5,
      Math.PI,
    );
    addStrip(
      `${prefix}-ao-e`,
      spanZ,
      stripWidth,
      maxX - halfW,
      floorY,
      midZ,
      Math.PI * 0.5,
      Math.PI * 0.5,
    );
    addStrip(
      `${prefix}-ao-w`,
      spanZ,
      stripWidth,
      minX + halfW,
      floorY,
      midZ,
      Math.PI * 0.5,
      -Math.PI * 0.5,
    );
  }

  addThinInstanceBoxes(
    name: string,
    width: number,
    height: number,
    depth: number,
    mat: StandardMaterial,
    transforms: readonly ThinTransform[],
  ): Mesh | null {
    if (transforms.length === 0) {
      return null;
    }
    const proto = CreateBox(name, { width, height, depth }, this.scene);
    const tileMeters = this.matTileMeters.get(mat);
    if (tileMeters !== undefined) {
      applyWorldScaleBoxUvs(proto, width, height, depth, tileMeters);
    }
    proto.material = mat;
    proto.isPickable = false;
    const buf = new Float32Array(transforms.length * 16);
    for (let i = 0; i < transforms.length; i += 1) {
      const t = transforms[i];
      if (!t) continue;
      SCRATCH_SCALE.set(t.sx ?? 1, t.sy ?? 1, t.sz ?? 1);
      Quaternion.FromEulerAnglesToRef(t.rotX ?? 0, t.rotY ?? 0, t.rotZ ?? 0, SCRATCH_QUAT);
      SCRATCH_POS.set(t.x, t.y, t.z);
      Matrix.ComposeToRef(SCRATCH_SCALE, SCRATCH_QUAT, SCRATCH_POS, SCRATCH_MATRIX);
      SCRATCH_MATRIX.copyToArray(buf, i * 16);
    }
    proto.thinInstanceSetBuffer("matrix", buf, 16, true);
    proto.freezeWorldMatrix();
    this.trackMesh(proto);
    return proto;
  }

  addThinInstanceCylinders(
    name: string,
    diameter: number,
    height: number,
    tessellation: number,
    mat: StandardMaterial,
    transforms: readonly ThinTransform[],
  ): Mesh | null {
    if (transforms.length === 0) {
      return null;
    }
    const proto = CreateCylinder(name, { diameter, height, tessellation }, this.scene);
    proto.material = mat;
    proto.isPickable = false;
    const buf = new Float32Array(transforms.length * 16);
    for (let i = 0; i < transforms.length; i += 1) {
      const t = transforms[i];
      if (!t) continue;
      SCRATCH_SCALE.set(t.sx ?? 1, t.sy ?? 1, t.sz ?? 1);
      Quaternion.FromEulerAnglesToRef(t.rotX ?? 0, t.rotY ?? 0, t.rotZ ?? 0, SCRATCH_QUAT);
      SCRATCH_POS.set(t.x, t.y, t.z);
      Matrix.ComposeToRef(SCRATCH_SCALE, SCRATCH_QUAT, SCRATCH_POS, SCRATCH_MATRIX);
      SCRATCH_MATRIX.copyToArray(buf, i * 16);
    }
    proto.thinInstanceSetBuffer("matrix", buf, 16, true);
    proto.freezeWorldMatrix();
    this.trackMesh(proto);
    return proto;
  }

  addFlareBillboard(
    name: string,
    hex: string,
    x: number,
    y: number,
    z: number,
    size: number,
    alpha = 0.72,
    boost = 1.05,
  ): Mesh | null {
    const tex = this.getSharedFlareTexture();
    if (!tex) {
      return null;
    }
    const matKey = `${hex.toUpperCase()}|${alpha.toFixed(3)}|${boost.toFixed(3)}`;
    let mat = this.flareMaterials.get(matKey);
    if (!mat) {
      // Use ONLY opacityTexture (NEVER emissiveTexture + emissiveColor, which adds across corners!)
      mat = new StandardMaterial(`env-flare-mat-${String(this.flareMaterials.size)}`, this.scene);
      mat.diffuseColor = Color3.Black();
      mat.specularColor = Color3.Black();
      const base = Color3.FromHexString(hex);
      mat.emissiveColor = new Color3(base.r * boost, base.g * boost, base.b * boost);
      mat.emissiveTexture = null;
      mat.opacityTexture = tex;
      mat.alpha = alpha;
      mat.alphaMode = Constants.ALPHA_ADD;
      mat.disableLighting = true;
      mat.disableDepthWrite = true;
      mat.backFaceCulling = false;
      mat.fogEnabled = false;
      this.materials.push(mat);
      this.flareMaterials.set(matKey, mat);
    }

    const clampedSize = Math.max(0.45, Math.min(1.65, size));
    let plane: Mesh;
    if (!this.sharedFlarePlaneProto) {
      plane = CreatePlane(name, { size: 1 }, this.scene);
      this.sharedFlarePlaneProto = plane;
    } else {
      plane = this.sharedFlarePlaneProto.clone(name, null, true);
    }
    plane.position.set(x, y, z);
    plane.scaling.set(clampedSize, clampedSize, 1);
    plane.billboardMode = Mesh.BILLBOARDMODE_ALL;
    plane.material = mat;
    plane.isPickable = false;
    this.meshes.push(plane);
    return plane;
  }

  trackMesh(mesh: Mesh, shadowFlags?: StaticPropShadowFlags): Mesh {
    if (shadowFlags?.receivesShadow) {
      mesh.receiveShadows = true;
      this.shadowReceivers.push(mesh);
    }
    if (shadowFlags?.castsShadow) {
      this.shadowCasters.push(mesh);
    }
    this.meshes.push(mesh);
    return mesh;
  }

  addUpdater(fn: (animTime: number, dtSec: number) => void): void {
    this.updaters.push(fn);
  }

  addStaticBox(
    name: string,
    width: number,
    height: number,
    depth: number,
    x: number,
    y: number,
    z: number,
    mat: StandardMaterial,
    rotX = 0,
    rotY = 0,
    rotZ = 0,
  ): Mesh {
    const mesh = CreateBox(name, { width, height, depth }, this.scene);
    const tileMeters = this.matTileMeters.get(mat);
    if (tileMeters !== undefined) {
      applyWorldScaleBoxUvs(mesh, width, height, depth, tileMeters);
    }
    mesh.position.set(x, y, z);
    if (rotX !== 0 || rotY !== 0 || rotZ !== 0) {
      mesh.rotation.set(rotX, rotY, rotZ);
    }
    mesh.material = mat;
    mesh.isPickable = false;
    let bucket = this.staticBoxBuckets.get(mat);
    if (!bucket) {
      bucket = [];
      this.staticBoxBuckets.set(mat, bucket);
    }
    bucket.push(mesh);
    return mesh;
  }

  addStaticPropSlot(
    id: string,
    modelId: BarModelId,
    x: number,
    y: number,
    z: number,
    rotY: number,
    buildFallback: (parent: TransformNode) => void,
    freezeInstance = true,
    shadowFlags?: StaticPropShadowFlags,
  ): TransformNode {
    const root = new TransformNode(`prop-slot-${id}`, this.scene);
    root.position.set(x, y, z);
    root.rotation.y = rotY;
    this.nodes.push(root);

    const castsShadow = shadowFlags?.castsShadow ?? false;
    const receivesShadow = shadowFlags?.receivesShadow ?? false;

    let fallbackRoot: TransformNode | null = null;
    if (!this.catalog.isLoaded(modelId)) {
      fallbackRoot = new TransformNode(`prop-fallback-${id}`, this.scene);
      fallbackRoot.parent = root;
      this.nodes.push(fallbackRoot);
      buildFallback(fallbackRoot);
      if (castsShadow || receivesShadow) {
        const children = fallbackRoot.getChildMeshes(false);
        if (receivesShadow) {
          for (const childMesh of children) {
            childMesh.receiveShadows = true;
            this.shadowReceivers.push(childMesh);
          }
        }
        if (castsShadow) {
          const primary = selectPrimaryShadowCaster(children);
          if (primary) {
            this.shadowCasters.push(primary);
          }
        }
      }
    }

    this.propSlots.push({
      id,
      modelId,
      root,
      fallbackRoot,
      freezeInstance,
      castsShadow,
      receivesShadow,
      instance: null,
    });
    return root;
  }

  buildSignPanel(
    id: string,
    label: string,
    glowHex: string,
    accentHex: string,
    x: number,
    y: number,
    z: number,
    rotY: number,
    width: number,
    height: number,
    fallbackGlowMat: StandardMaterial,
    bgHex = "#120B0D",
    showTubes = true,
  ): void {
    const backingMat =
      this.signBackingMat ?? (this.signBackingMat = this.makeMat("env-sign-backing", "#151214", 2));
    this.addStaticBox(
      `${id}-frame`,
      width + 0.14,
      height + 0.14,
      0.08,
      x,
      y,
      z,
      backingMat,
      0,
      rotY,
      0,
    );

    const offsetX = Math.sin(rotY) * -0.05;
    const offsetZ = Math.cos(rotY) * -0.05;
    if (showTubes) {
      this.addStaticBox(
        `${id}-tube-top`,
        width,
        0.06,
        0.05,
        x + offsetX,
        y + height * 0.44,
        z + offsetZ,
        fallbackGlowMat,
        0,
        rotY,
        0,
      );
      this.addStaticBox(
        `${id}-tube-bot`,
        width,
        0.06,
        0.05,
        x + offsetX,
        y - height * 0.44,
        z + offsetZ,
        fallbackGlowMat,
        0,
        rotY,
        0,
      );
    }

    if (this.canTexture) {
      this.pendingSigns.push({
        id,
        label,
        glowHex,
        accentHex,
        bgHex,
        x: x + offsetX * 1.15,
        y,
        z: z + offsetZ * 1.15,
        rotY,
        width: width - 0.06,
        height: height - 0.14,
      });
    }
  }

  buildPosterFrame(
    id: string,
    title: string,
    subTitle: string,
    paperHex: string,
    accentHex: string,
    x: number,
    y: number,
    z: number,
    rotY: number,
    width: number,
    height: number,
    frameMat: StandardMaterial,
    fallbackPaperMat: StandardMaterial,
  ): void {
    this.addStaticBox(`${id}-frame`, width + 0.1, height + 0.1, 0.06, x, y, z, frameMat, 0, rotY);
    const offsetX = Math.sin(rotY) * -0.036;
    const offsetZ = Math.cos(rotY) * -0.036;
    if (!this.canTexture) {
      this.addStaticBox(
        `${id}-paper`,
        width - 0.04,
        height - 0.04,
        0.02,
        x + offsetX,
        y,
        z + offsetZ,
        fallbackPaperMat,
        0,
        rotY,
      );
      return;
    }
    this.pendingPosters.push({
      id,
      title,
      subTitle,
      paperHex,
      accentHex,
      x: x + offsetX * 1.1,
      y,
      z: z + offsetZ * 1.1,
      rotY,
      width: width - 0.04,
      height: height - 0.04,
      fallbackPaperMat,
    });
  }

  private finalizeBatchedSigns(): void {
    const count = this.pendingSigns.length;
    if (count === 0) {
      return;
    }
    if (!this.canTexture) {
      this.pendingSigns.length = 0;
      return;
    }
    const bandW = 512;
    const bandH = 160;
    const tex = new DynamicTexture(
      "env-sign-atlas-tex",
      { width: bandW, height: bandH * count },
      this.scene,
      false,
    );
    const c = tex.getContext() as unknown as CanvasRenderingContext2D;
    for (let i = 0; i < count; i += 1) {
      const s = this.pendingSigns[i];
      if (!s) continue;
      const yOff = i * bandH;
      c.fillStyle = s.bgHex;
      c.fillRect(0, yOff, bandW, bandH);
      c.strokeStyle = s.accentHex;
      c.lineWidth = 8;
      c.strokeRect(10, yOff + 10, bandW - 20, bandH - 20);
      c.fillStyle = s.glowHex;
      c.font = "900 66px Impact, Arial Black, sans-serif";
      c.textAlign = "center";
      c.textBaseline = "middle";
      c.fillText(s.label, bandW * 0.5, yOff + bandH * 0.54, bandW - 44);
    }
    tex.update(true);
    this.textures.push(tex);

    const signMat = new StandardMaterial("env-sign-atlas-mat", this.scene);
    signMat.emissiveTexture = tex;
    signMat.emissiveColor = Color3.Black();
    signMat.diffuseColor = Color3.Black();
    signMat.specularColor = Color3.Black();
    signMat.disableLighting = true;
    this.materials.push(signMat);

    const planes: Mesh[] = [];
    for (let i = 0; i < count; i += 1) {
      const s = this.pendingSigns[i];
      if (!s) continue;
      const plane = CreatePlane(`${s.id}-plane`, { width: s.width, height: s.height }, this.scene);
      const v0 = 1 - (i + 1) / count;
      const v1 = 1 - i / count;
      remapPlaneAtlasUvs(plane, 0, v0, 1, v1);
      plane.position.set(s.x, s.y, s.z);
      plane.rotation.y = s.rotY;
      plane.material = signMat;
      plane.isPickable = false;
      plane.computeWorldMatrix(true);
      planes.push(plane);
    }
    this.pendingSigns.length = 0;

    if (planes.length === 1) {
      const single = planes[0];
      if (single) {
        single.freezeWorldMatrix();
        this.meshes.push(single);
      }
      return;
    }
    const merged = Mesh.MergeMeshes(planes, true, true, undefined, false, false);
    if (merged) {
      merged.name = "env-signs-batch";
      merged.material = signMat;
      merged.isPickable = false;
      merged.computeWorldMatrix(true);
      merged.freezeWorldMatrix();
      this.meshes.push(merged);
    } else {
      for (const p of planes) {
        p.freezeWorldMatrix();
        this.meshes.push(p);
      }
    }
  }

  private finalizeBatchedPosters(): void {
    const count = this.pendingPosters.length;
    if (count === 0) {
      return;
    }
    if (!this.canTexture) {
      this.pendingPosters.length = 0;
      return;
    }
    const cols = Math.min(2, count);
    const rows = Math.ceil(count / cols);
    const cellW = 256;
    const cellH = 320;
    const tex = new DynamicTexture(
      "env-poster-atlas-tex",
      { width: cols * cellW, height: rows * cellH },
      this.scene,
      false,
    );
    const c = tex.getContext() as unknown as CanvasRenderingContext2D;
    for (let i = 0; i < count; i += 1) {
      const p = this.pendingPosters[i];
      if (!p) continue;
      const col = i % cols;
      const row = Math.floor(i / cols);
      const xOff = col * cellW;
      const yOff = row * cellH;
      c.fillStyle = p.paperHex;
      c.fillRect(xOff, yOff, cellW, cellH);
      c.strokeStyle = p.accentHex;
      c.lineWidth = 10;
      c.strokeRect(xOff + 14, yOff + 14, cellW - 28, cellH - 28);
      c.fillStyle = p.accentHex;
      c.fillRect(xOff + 28, yOff + 122, cellW - 56, 76);
      c.textAlign = "center";
      c.textBaseline = "middle";
      c.fillStyle = "#1D1815";
      c.font = "900 38px Impact, Arial Black, sans-serif";
      c.fillText(p.title, xOff + cellW * 0.5, yOff + 76, cellW - 44);
      c.fillStyle = p.paperHex;
      c.font = "900 30px Impact, Arial Black, sans-serif";
      c.fillText(p.subTitle, xOff + cellW * 0.5, yOff + 160, cellW - 64);
      c.fillStyle = "#2E251E";
      c.font = "700 22px Arial, sans-serif";
      c.fillText("EST. 1974", xOff + cellW * 0.5, yOff + 248, cellW - 48);
    }
    tex.update(true);
    this.textures.push(tex);

    const posterMat = new StandardMaterial("env-poster-atlas-mat", this.scene);
    posterMat.diffuseTexture = tex;
    posterMat.diffuseColor = Color3.White();
    posterMat.specularColor = new Color3(0.05, 0.05, 0.05);
    posterMat.maxSimultaneousLights = 3;
    this.materials.push(posterMat);

    const planes: Mesh[] = [];
    for (let i = 0; i < count; i += 1) {
      const p = this.pendingPosters[i];
      if (!p) continue;
      const col = i % cols;
      const row = Math.floor(i / cols);
      const plane = CreatePlane(
        `${p.id}-poster-plane`,
        { width: p.width, height: p.height },
        this.scene,
      );
      remapPlaneAtlasUvs(plane, col / cols, 1 - (row + 1) / rows, (col + 1) / cols, 1 - row / rows);
      plane.position.set(p.x, p.y, p.z);
      plane.rotation.y = p.rotY;
      plane.material = posterMat;
      plane.isPickable = false;
      plane.computeWorldMatrix(true);
      planes.push(plane);
    }
    this.pendingPosters.length = 0;

    if (planes.length === 1) {
      const single = planes[0];
      if (single) {
        single.freezeWorldMatrix();
        this.meshes.push(single);
      }
      return;
    }
    const merged = Mesh.MergeMeshes(planes, true, true, undefined, false, false);
    if (merged) {
      merged.name = "env-posters-batch";
      merged.material = posterMat;
      merged.isPickable = false;
      merged.computeWorldMatrix(true);
      merged.freezeWorldMatrix();
      this.meshes.push(merged);
    } else {
      for (const pl of planes) {
        pl.freezeWorldMatrix();
        this.meshes.push(pl);
      }
    }
  }

  private finalizeVolumetricCones(): void {
    for (const [mat, cones] of this.volumetricConeBuckets) {
      if (cones.length === 0) {
        continue;
      }
      if (cones.length === 1) {
        const single = cones[0];
        if (single) {
          single.computeWorldMatrix(true);
          single.freezeWorldMatrix();
          this.meshes.push(single);
        }
        continue;
      }
      for (const c of cones) {
        c.computeWorldMatrix(true);
      }
      const merged = Mesh.MergeMeshes(cones, true, true, undefined, false, false);
      if (merged) {
        merged.name = `volumetric-batch-${mat.name}`;
        merged.material = mat;
        merged.isPickable = false;
        merged.computeWorldMatrix(true);
        merged.freezeWorldMatrix();
        this.meshes.push(merged);
      } else {
        for (const c of cones) {
          c.freezeWorldMatrix();
          this.meshes.push(c);
        }
      }
    }
    this.volumetricConeBuckets.clear();
  }

  private finalizeAoStrips(): void {
    if (this.aoStripMeshes.length === 0 || !this.aoStripMat) {
      return;
    }
    if (this.aoStripMeshes.length === 1) {
      const single = this.aoStripMeshes[0];
      if (single) {
        single.computeWorldMatrix(true);
        single.freezeWorldMatrix();
        this.meshes.push(single);
      }
      this.aoStripMeshes.length = 0;
      return;
    }
    for (const strip of this.aoStripMeshes) {
      strip.computeWorldMatrix(true);
    }
    const merged = Mesh.MergeMeshes(this.aoStripMeshes, true, true, undefined, false, false);
    if (merged) {
      merged.name = "env-ao-batch";
      merged.material = this.aoStripMat;
      merged.isPickable = false;
      merged.computeWorldMatrix(true);
      merged.freezeWorldMatrix();
      this.meshes.push(merged);
    } else {
      for (const strip of this.aoStripMeshes) {
        strip.freezeWorldMatrix();
        this.meshes.push(strip);
      }
    }
    this.aoStripMeshes.length = 0;
  }

  finalizeStaticGeometry(): void {
    if (this.disposed) {
      return;
    }

    this.finalizeBatchedSigns();
    this.finalizeBatchedPosters();
    this.finalizeVolumetricCones();
    this.finalizeAoStrips();

    // Merge static architectural boxes grouped by shared StandardMaterial to collapse
    // ~240-340 static draw calls down to ~18-24 frozen static batches.
    for (const [mat, boxes] of this.staticBoxBuckets) {
      if (boxes.length === 0) {
        continue;
      }
      const receivesShadow = this.receiverMaterials.has(mat);
      const castsShadow = this.casterMaterials.has(mat);

      if (boxes.length === 1) {
        const single = boxes[0];
        if (single) {
          single.computeWorldMatrix(true);
          single.freezeWorldMatrix();
          if (receivesShadow) {
            single.receiveShadows = true;
            this.shadowReceivers.push(single);
          }
          if (castsShadow) {
            this.shadowCasters.push(single);
          }
          this.meshes.push(single);
        }
        continue;
      }

      for (const box of boxes) {
        box.computeWorldMatrix(true);
      }
      const merged = Mesh.MergeMeshes(boxes, true, true, undefined, false, false);
      if (merged) {
        merged.name = `static-batch-${mat.name}`;
        merged.material = mat;
        merged.isPickable = false;
        merged.computeWorldMatrix(true);
        merged.freezeWorldMatrix();
        if (receivesShadow) {
          merged.receiveShadows = true;
          this.shadowReceivers.push(merged);
        }
        if (castsShadow) {
          this.shadowCasters.push(merged);
        }
        this.meshes.push(merged);
      } else {
        for (const box of boxes) {
          box.freezeWorldMatrix();
          if (receivesShadow) {
            box.receiveShadows = true;
            this.shadowReceivers.push(box);
          }
          if (castsShadow) {
            this.shadowCasters.push(box);
          }
          this.meshes.push(box);
        }
      }
    }
    this.staticBoxBuckets.clear();

    // Freeze all immutable environment materials to eliminate per-frame uniform/shader checks
    for (const mat of this.materials) {
      if (!this.animatedMaterials.has(mat)) {
        mat.freeze();
      }
    }

    // Bind dynamic FX light observers so frozen maxLights > 4 materials re-evaluate light defines
    // cleanly on discrete Berserk/Smite/gunshot toggles and Disco's bounce light respects the 6-light cap
    this.bindDynamicFxLightObservers();
  }

  upgradeCompiledModels(catalog: BarModelCatalog): void {
    if (this.disposed) {
      return;
    }
    for (const slot of this.propSlots) {
      if (slot.instance || !catalog.isLoaded(slot.modelId)) {
        continue;
      }
      // Omit maxSimultaneousLights so CATALOG_SPECS defaults apply without triggering doNotInstantiate
      const inst = catalog.instantiate(slot.modelId, {
        namePrefix: `static-${slot.id}`,
      });
      if (inst) {
        inst.root.parent = slot.root;
        if (slot.modelId === "disco-ball") {
          enhanceDiscoBallMaterials(inst.root.getChildMeshes(false));
        }
        if (slot.castsShadow || slot.receivesShadow) {
          const children = inst.root.getChildMeshes(false);
          if (slot.receivesShadow) {
            for (const childMesh of children) {
              childMesh.receiveShadows = true;
              this.shadowReceivers.push(childMesh);
            }
          }
          if (slot.castsShadow) {
            const primary = selectPrimaryShadowCaster(children);
            if (primary) {
              this.shadowCasters.push(primary);
            }
          }
        }
        if (slot.freezeInstance) {
          inst.freeze();
        }
        slot.instance = inst;
        if (slot.fallbackRoot) {
          const fallbackChildren = slot.fallbackRoot.getChildMeshes(false);
          for (const childMesh of fallbackChildren) {
            const idx = this.meshes.indexOf(childMesh as Mesh);
            if (idx >= 0) {
              this.meshes.splice(idx, 1);
            }
            const cIdx = this.shadowCasters.indexOf(childMesh);
            if (cIdx >= 0) {
              this.shadowCasters.splice(cIdx, 1);
            }
            const rIdx = this.shadowReceivers.indexOf(childMesh);
            if (rIdx >= 0) {
              this.shadowReceivers.splice(rIdx, 1);
            }
            childMesh.dispose(false, false);
          }
          const nodeIdx = this.nodes.indexOf(slot.fallbackRoot);
          if (nodeIdx >= 0) {
            this.nodes.splice(nodeIdx, 1);
          }
          slot.fallbackRoot.dispose(false, false);
          slot.fallbackRoot = null;
        }
      }
    }
  }

  update(animTime: number, dtSec: number): void {
    if (this.disposed) {
      return;
    }
    this.syncYieldableLightBudget();
    for (const fn of this.updaters) {
      fn(animTime, dtSec);
    }
  }

  dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    this.clearAtmosphericFog();
    this.updaters.length = 0;
    this.shadowCasters.length = 0;
    this.shadowReceivers.length = 0;
    this.pendingSigns.length = 0;
    this.pendingPosters.length = 0;

    for (const entry of this.lightObservers) {
      entry.light.onEnabledStateChangedObservable.remove(entry.observer);
    }
    this.lightObservers.length = 0;
    this.yieldableLight = null;

    for (const light of this.lights) {
      light.dispose();
    }
    this.lights.length = 0;

    for (const slot of this.propSlots) {
      if (slot.instance) {
        slot.instance.dispose();
        slot.instance = null;
      }
    }
    this.propSlots.length = 0;

    for (const [, boxes] of this.staticBoxBuckets) {
      for (const box of boxes) {
        box.dispose(false, false);
      }
    }
    this.staticBoxBuckets.clear();

    for (const [, cones] of this.volumetricConeBuckets) {
      for (const cone of cones) {
        cone.dispose(false, false);
      }
    }
    this.volumetricConeBuckets.clear();

    for (const strip of this.aoStripMeshes) {
      strip.dispose(false, false);
    }
    this.aoStripMeshes.length = 0;

    for (const mesh of this.meshes) {
      mesh.dispose(false, false);
    }
    this.meshes.length = 0;

    for (const node of this.nodes) {
      node.dispose(false, false);
    }
    this.nodes.length = 0;

    for (const tex of this.textures) {
      tex.dispose();
    }
    this.textures.length = 0;
    this.sharedFlareTex = null;
    this.sharedFlarePlaneProto = null;
    this.sharedLightShaftTex = null;
    this.sharedAoStripTex = null;

    for (const mat of this.materials) {
      mat.dispose(false, false);
    }
    this.materials.length = 0;
    this.dynamicFxLitMaterials.length = 0;
    this.flareMaterials.clear();
    this.aoStripMat = null;
    this.signBackingMat = null;
    this.animatedMaterials.clear();
    this.receiverMaterials.clear();
    this.casterMaterials.clear();
    this.matTileMeters.clear();
  }
}

// ============================================================================
// LEVEL 1 — BIKER BAR (1:1 Parity with Roadhouse Architecture — ref-01 & ref-03)
// ============================================================================

function buildBikerBarEnvironment(ctx: LevelBuilderContext): void {
  const { scene } = ctx;

  // Subtle warm roadhouse atmospheric haze (reset cleanly on dispose/level swap!)
  ctx.setAtmosphericFog(0.008, "#2A2218");

  // Palette materials (main floor/walls/counters allow maxLights: 6 so dynamic FX lights illuminate the room!)
  const concreteMat = ctx.makeMat("mat-concrete-floor", "#6E6D6B", {
    maxLights: 6,
    specular: 0.05,
    specularPower: 16,
    receivesShadow: true,
  });
  ctx.attachSurfaceTexture(
    concreteMat,
    ctx.createConcreteTexture("tex-bar-concrete", "#6E6D6B", 101, 12, true),
    3.0,
  );

  const creamWallMat = ctx.makeMat("mat-upper-wall-cream", "#B6AD87", {
    maxLights: 6,
    specular: 0.05,
    specularPower: 18,
    receivesShadow: true,
  });
  ctx.attachSurfaceTexture(
    creamWallMat,
    ctx.createPlasterTexture("tex-bar-plaster", "#B6AD87", 202, 10),
    2.4,
  );

  const wainscotMat = ctx.makeMat("mat-wainscot-olive", BAR_PALETTE.wainscotOlive, {
    maxLights: 6,
    specular: 0.08,
    specularPower: 26,
    receivesShadow: true,
  });
  ctx.attachSurfaceTexture(
    wainscotMat,
    ctx.createWoodPlankTexture(
      "tex-bar-wainscot",
      BAR_PALETTE.wainscotOlive,
      "#273123",
      303,
      8,
      true,
    ),
    1.5,
  );

  const timberDarkMat = ctx.makeMat("mat-timber-dark", BAR_PALETTE.timberDark, {
    maxLights: 6,
    specular: 0.1,
    specularPower: 28,
    receivesShadow: true,
    castsShadow: true,
  });
  ctx.attachSurfaceTexture(
    timberDarkMat,
    ctx.createWoodPlankTexture(
      "tex-bar-timber-dark",
      BAR_PALETTE.timberDark,
      "#26170D",
      404,
      6,
      false,
    ),
    1.8,
  );

  // Warm upward-bounce lit timber trusses & roof deck (ref-01 & ref-03 — rich honey-walnut joists!)
  const timberTrussMat = ctx.makeMat("mat-timber-truss", "#583A25", {
    maxLights: 2,
    specular: 0.08,
    specularPower: 22,
  });
  timberTrussMat.emissiveColor = new Color3(0.145, 0.098, 0.058);

  const timberRailMat = ctx.makeMat("mat-timber-rail", "#63462D", {
    maxLights: 4,
    specular: 0.12,
    specularPower: 32,
  });
  const oakTableMat = ctx.makeMat("mat-oak-table", "#744B2B", {
    maxLights: 6,
    specular: 0.16,
    specularPower: 40,
    receivesShadow: true,
    castsShadow: true,
  });
  ctx.attachSurfaceTexture(
    oakTableMat,
    ctx.createWoodPlankTexture("tex-bar-oak-plank", "#744B2B", "#462A14", 505, 6, false),
    1.4,
  );

  const mahoganyBarMat = ctx.makeMat("mat-mahogany-bar", "#4A2717", {
    maxLights: 6,
    specular: 0.16,
    specularPower: 42,
    receivesShadow: true,
    castsShadow: true,
  });
  ctx.attachSurfaceTexture(
    mahoganyBarMat,
    ctx.createWoodPlankTexture("tex-bar-mahogany", "#4A2717", "#2B140A", 606, 6, true),
    1.4,
  );

  const barTopMat = ctx.makeMat("mat-bar-top", "#2C180E", {
    maxLights: 6,
    specular: 0.28,
    specularPower: 64,
    receivesShadow: true,
  });
  const brassMat = ctx.makeMat("mat-brass", "#DDA942", {
    maxLights: 4,
    specular: 0.65,
    specularPower: 96,
  });
  const roofDeckMat = ctx.makeMat("mat-roof-deck", "#66452C", {
    maxLights: 2,
    specular: 0.04,
  });
  roofDeckMat.emissiveColor = new Color3(0.21, 0.145, 0.092);
  ctx.attachSurfaceTexture(
    roofDeckMat,
    ctx.createWoodPlankTexture("tex-bar-roof-deck", "#66452C", "#442B18", 701, 6, false),
    2.2,
  );

  const steelGussetMat = ctx.makeMat("mat-steel-gusset", BAR_PALETTE.steelGusset, {
    maxLights: 2,
    specular: 0.42,
    specularPower: 64,
  });
  steelGussetMat.emissiveColor = new Color3(0.09, 0.09, 0.09);
  ctx.attachSurfaceTexture(
    steelGussetMat,
    ctx.createBrushedMetalTexture("tex-bar-gusset", BAR_PALETTE.steelGusset, 707),
    0.5,
  );

  const billiardHousingMat = ctx.makeMat("mat-billiard-housing", "#0E7A49", {
    maxLights: 3,
    specular: 0.22,
    specularPower: 48,
  });
  const poolFeltMat = ctx.makeMat("mat-pool-felt", BAR_PALETTE.poolFeltEmerald, {
    maxLights: 6,
    specular: 0.05,
    specularPower: 14,
    receivesShadow: true,
  });
  ctx.attachSurfaceTexture(
    poolFeltMat,
    ctx.createPlasterTexture("tex-bar-felt", BAR_PALETTE.poolFeltEmerald, 808, 6),
    1.0,
  );

  // Backroom / Kitchen materials (ref-03 warm-lit matte plaster + charcoal concrete + subtle brick wainscot)
  const kitchenWallMat = ctx.makeMat("mat-kitchen-wall", "#63615C", {
    maxLights: 6,
    specular: 0.05,
    specularPower: 18,
    receivesShadow: true,
  });
  kitchenWallMat.emissiveColor = new Color3(0.08, 0.076, 0.068);
  ctx.attachSurfaceTexture(
    kitchenWallMat,
    ctx.createPlasterTexture("tex-kitchen-plaster", "#63615C", 909, 8),
    2.2,
  );

  const kitchenBrickMat = ctx.makeMat("mat-kitchen-brick", "#5C2A24", {
    maxLights: 6,
    specular: 0.06,
    specularPower: 20,
    receivesShadow: true,
  });
  ctx.attachSurfaceTexture(
    kitchenBrickMat,
    ctx.createBrickOrBlockTexture("tex-kitchen-brick", "#5C2A24", "#3E2A26", 951, 4, 8, 12),
    1.4,
  );

  const kitchenFloorMat = ctx.makeMat("mat-kitchen-floor", "#3B3939", {
    maxLights: 6,
    specular: 0.06,
    specularPower: 18,
    receivesShadow: true,
  });
  ctx.attachSurfaceTexture(
    kitchenFloorMat,
    ctx.createConcreteTexture("tex-kitchen-concrete", "#3B3939", 1010, 10, true),
    2.4,
  );

  const steelMat = ctx.makeMat("mat-stainless-steel", "#BCC3CA", {
    maxLights: 4,
    specular: 0.58,
    specularPower: 88,
    receivesShadow: true,
    castsShadow: true,
  });
  ctx.attachSurfaceTexture(
    steelMat,
    ctx.createBrushedMetalTexture("tex-bar-stainless", "#BCC3CA", 1111),
    1.2,
  );

  const steelBeamMat = ctx.makeMat("mat-steel-ibeam", "#949BA2", {
    maxLights: 2,
    specular: 0.34,
    specularPower: 48,
  });
  steelBeamMat.emissiveColor = new Color3(0.1, 0.105, 0.11);
  const couchTealMat = ctx.makeMat("mat-couch-teal", "#7BAEB5", {
    maxLights: 4,
    specular: 0.07,
    specularPower: 20,
    receivesShadow: true,
  });
  const darkMetalMat = ctx.makeMat("mat-dark-metal", "#25272C", {
    maxLights: 3,
    specular: 0.3,
    specularPower: 48,
  });
  const posterPaperMat = ctx.makeMat("mat-poster-paper", "#D8CCA8", {
    maxLights: 3,
    specular: 0.05,
  });
  const kitchenSupplyRedMat = ctx.makeMat("mat-kitchen-supply-red", "#962B24", { maxLights: 3 });
  const kitchenSupplyCreamMat = ctx.makeMat("mat-kitchen-supply-cream", "#D8D2C2", {
    maxLights: 3,
  });

  // Unlit emissive fixture materials (zero light-slot cost, tuned to bloom cleanly!)
  const whiteLampMat = ctx.makeEmissiveMat("mat-lamp-white", "#FFF9EC", 1.0, 1.25);
  const amberLanternMat = ctx.makeEmissiveMat(
    "mat-lamp-amber",
    BAR_PALETTE.barLanternAmber,
    1.0,
    1.2,
  );
  const greenShadeGlowMat = ctx.makeEmissiveMat("mat-lamp-green", "#1AE078", 1.0, 1.18);
  const emeraldPoolConeMat = ctx.makeVolumetricShaftMat("mat-emerald-pool-cone", "#22E078", 0.08);
  const cyanStageGlowMat = ctx.makeEmissiveMat("mat-lamp-cyan", "#00FFFF", 1.0, 1.85);
  const cyanConeMat = ctx.makeVolumetricShaftMat("mat-stage-cone", "#00E8FF", 0.09);
  const neonRedMat = ctx.makeEmissiveMat("mat-neon-red", "#FF2424", 1.0, 1.2);

  // ---- 1. Main Hall Floor (kept sole box on concreteMat -> preserves "main-floor" name!) ----
  const mainW = BAR_MAIN_MAX_X - BAR_MAIN_MIN_X;
  const mainD = BAR_MAIN_MAX_Z - BAR_MAIN_MIN_Z;
  ctx.addStaticBox("main-floor", mainW + 0.4, 0.14, mainD + 0.4, 0, -0.07, 0, concreteMat);

  // Subtle dark matte floor-wall ambient-occlusion skirting along perimeter seams
  ctx.addFloorWallAoPerimeter(
    "bar-main",
    BAR_MAIN_MIN_X,
    BAR_MAIN_MAX_X,
    BAR_MAIN_MIN_Z,
    BAR_MAIN_MAX_Z,
    0.28,
    "#18120C",
    0.48,
  );

  // ---- 2. Main Hall Perimeter Walls (Olive Wainscoting + Rail + Cream Plaster Upper) ----
  const buildLayeredWall = (
    prefix: string,
    w: number,
    d: number,
    x: number,
    z: number,
    minY = 0,
    maxY = BAR_MAIN_CEILING_Y + 0.2,
  ): void => {
    if (minY < 1.35) {
      const baseH = 0.14;
      ctx.addStaticBox(`${prefix}-base`, w, baseH, d, x, baseH * 0.5, z, timberDarkMat);
      const wainH = 1.35 - baseH;
      ctx.addStaticBox(`${prefix}-wain`, w, wainH, d, x, baseH + wainH * 0.5, z, wainscotMat);
      ctx.addStaticBox(`${prefix}-rail`, w + 0.04, 0.09, d + 0.04, x, 1.39, z, timberRailMat);
    }
    const upperStart = Math.max(minY, 1.43);
    const upperH = maxY - upperStart;
    if (upperH > 0.05) {
      ctx.addStaticBox(
        `${prefix}-upper`,
        w,
        upperH,
        d,
        x,
        upperStart + upperH * 0.5,
        z,
        creamWallMat,
      );
    }
  };

  buildLayeredWall("wall-south", mainW + 0.8, 0.4, 0, BAR_MAIN_MIN_Z - 0.2);
  buildLayeredWall("wall-west", 0.4, mainD + 0.8, BAR_MAIN_MIN_X - 0.2, 0);
  buildLayeredWall("wall-east", 0.4, mainD + 0.8, BAR_MAIN_MAX_X + 0.2, 0);

  const northSegW = BAR_MAIN_MAX_X - BAR_BACKROOM_DOOR_HALF_WIDTH;
  buildLayeredWall(
    "wall-north-west",
    northSegW + 0.4,
    0.34,
    -BAR_BACKROOM_DOOR_HALF_WIDTH - northSegW * 0.5 - 0.2,
    BAR_MAIN_MAX_Z + 0.17,
  );
  buildLayeredWall(
    "wall-north-east",
    northSegW + 0.4,
    0.34,
    BAR_BACKROOM_DOOR_HALF_WIDTH + northSegW * 0.5 + 0.2,
    BAR_MAIN_MAX_Z + 0.17,
  );
  buildLayeredWall(
    "wall-north-lintel",
    BAR_BACKROOM_DOOR_HALF_WIDTH * 2 + 0.1,
    0.34,
    0,
    BAR_MAIN_MAX_Z + 0.17,
    BAR_BACKROOM_DOOR_HEIGHT,
    BAR_MAIN_CEILING_Y + 0.2,
  );

  for (const gz of [BAR_MAIN_MIN_Z - 0.15, BAR_MAIN_MAX_Z + 0.2]) {
    ctx.addStaticBox(`gable-lower-${String(gz)}`, mainW, 0.8, 0.24, 0, 6.9, gz, roofDeckMat);
    ctx.addStaticBox(
      `gable-upper-${String(gz)}`,
      mainW * 0.56,
      0.75,
      0.24,
      0,
      7.55,
      gz,
      roofDeckMat,
    );
  }

  // South Entrance Double Doors + Glowing EXIT Sign
  ctx.addStaticBox(
    "south-door-frame",
    2.9,
    2.55,
    0.16,
    0,
    1.275,
    BAR_MAIN_MIN_Z + 0.08,
    timberDarkMat,
  );
  ctx.addStaticBox(
    "south-door-l",
    1.25,
    2.38,
    0.1,
    -0.66,
    1.2,
    BAR_MAIN_MIN_Z + 0.13,
    timberRailMat,
  );
  ctx.addStaticBox(
    "south-door-r",
    1.25,
    2.38,
    0.1,
    0.66,
    1.2,
    BAR_MAIN_MIN_Z + 0.13,
    timberRailMat,
  );
  ctx.addStaticBox("south-exit-glow", 0.75, 0.24, 0.08, 0, 2.82, BAR_MAIN_MIN_Z + 0.1, neonRedMat);

  // ---- 3. Exposed Dark-Timber Ceiling Trusses & Compact Steel Gusset Plates (ref-01!) ----
  const gussetPositions: { readonly x: number; readonly y: number; readonly z: number }[] = [];
  const trussWebTransforms: ThinTransform[] = [];
  const halfSpan = BAR_MAIN_MAX_X;
  const rise = BAR_MAIN_RIDGE_Y - BAR_MAIN_CEILING_Y;
  const rafterLen = Math.hypot(halfSpan, rise);
  const rafterAngle = Math.atan2(rise, halfSpan);

  for (let ti = 0; ti < BAR_TRUSS_Z_POSITIONS.length; ti += 1) {
    const tz = BAR_TRUSS_Z_POSITIONS[ti];
    if (tz === undefined) continue;

    ctx.addStaticBox(
      `truss-tie-${String(ti)}`,
      mainW,
      0.22,
      0.2,
      0,
      BAR_MAIN_CEILING_Y - 0.1,
      tz,
      timberTrussMat,
    );
    ctx.addStaticBox(
      `truss-rafter-l-${String(ti)}`,
      rafterLen,
      0.22,
      0.2,
      -halfSpan * 0.5,
      BAR_MAIN_CEILING_Y + rise * 0.5,
      tz,
      timberTrussMat,
      0,
      0,
      rafterAngle,
    );
    ctx.addStaticBox(
      `truss-rafter-r-${String(ti)}`,
      rafterLen,
      0.22,
      0.2,
      halfSpan * 0.5,
      BAR_MAIN_CEILING_Y + rise * 0.5,
      tz,
      timberTrussMat,
      0,
      0,
      -rafterAngle,
    );
    ctx.addStaticBox(
      `truss-king-${String(ti)}`,
      0.16,
      rise,
      0.16,
      0,
      BAR_MAIN_CEILING_Y + rise * 0.5,
      tz,
      timberTrussMat,
    );
    for (const sx of [-1, 1]) {
      for (const frac of [0.25, 0.5, 0.75]) {
        const bx = sx * halfSpan * frac;
        const topY = BAR_MAIN_CEILING_Y + rise * (1 - frac);
        const strutH = Math.max(0.25, topY - BAR_MAIN_CEILING_Y);
        trussWebTransforms.push({
          x: bx,
          y: BAR_MAIN_CEILING_Y + strutH * 0.5,
          z: tz,
          rotZ: sx * 0.36,
          sy: strutH,
        });
        gussetPositions.push({ x: bx, y: BAR_MAIN_CEILING_Y - 0.1, z: tz });
        gussetPositions.push({ x: bx, y: topY - 0.04, z: tz });
      }
    }
    gussetPositions.push({ x: 0, y: BAR_MAIN_CEILING_Y - 0.1, z: tz });
    gussetPositions.push({ x: 0, y: BAR_MAIN_RIDGE_Y - 0.12, z: tz });
  }
  ctx.addThinInstanceBoxes("truss-web-proto", 0.13, 1.0, 0.15, timberTrussMat, trussWebTransforms);

  // Authentic compact galvanized steel gusset plates (0.22 x 0.22 x 0.24m per ref-01)
  const gussetProto = CreateBox(
    "truss-gusset-proto",
    { width: 0.22, height: 0.22, depth: 0.24 },
    scene,
  );
  gussetProto.material = steelGussetMat;
  gussetProto.isPickable = false;
  const gussetBuf = new Float32Array(gussetPositions.length * 16);
  for (let i = 0; i < gussetPositions.length; i += 1) {
    const gp = gussetPositions[i];
    if (!gp) continue;
    Matrix.TranslationToRef(gp.x, gp.y, gp.z, SCRATCH_MATRIX);
    SCRATCH_MATRIX.copyToArray(gussetBuf, i * 16);
  }
  gussetProto.thinInstanceSetBuffer("matrix", gussetBuf, 16, true);
  gussetProto.freezeWorldMatrix();
  ctx.trackMesh(gussetProto);

  ctx.addStaticBox(
    "roof-deck-l",
    rafterLen + 0.5,
    0.16,
    mainD + 0.6,
    -halfSpan * 0.5,
    BAR_MAIN_CEILING_Y + rise * 0.5 + 0.22,
    0,
    roofDeckMat,
    0,
    0,
    rafterAngle,
  );
  ctx.addStaticBox(
    "roof-deck-r",
    rafterLen + 0.5,
    0.16,
    mainD + 0.6,
    halfSpan * 0.5,
    BAR_MAIN_CEILING_Y + rise * 0.5 + 0.22,
    0,
    roofDeckMat,
    0,
    0,
    -rafterAngle,
  );
  ctx.addStaticBox("roof-ridge-beam", 0.3, 0.32, mainD, 0, BAR_MAIN_RIDGE_Y, 0, timberTrussMat);

  const ceilingLamps: readonly (readonly [number, number])[] = [
    [-6.5, -5.0],
    [0.5, -5.0],
    [-6.5, 2.2],
    [2.2, 2.2],
    [0.0, 7.0],
    [-10.4, -1.0],
  ];
  for (let i = 0; i < ceilingLamps.length; i += 1) {
    const pos = ceilingLamps[i];
    if (!pos) continue;
    ctx.addStaticBox(
      `ceil-lamp-body-${String(i)}`,
      1.0,
      0.1,
      0.45,
      pos[0],
      6.08,
      pos[1],
      darkMetalMat,
    );
    ctx.addStaticBox(
      `ceil-lamp-glow-${String(i)}`,
      0.92,
      0.06,
      0.38,
      pos[0],
      6.0,
      pos[1],
      whiteLampMat,
    );
  }

  // ---- 4. Island Bar Counter (West) + Hanging Canopy + Warm Under-Glow + Liquor Racks ----
  const buildBarSegment = (
    name: string,
    minX: number,
    maxX: number,
    minZ: number,
    maxZ: number,
  ): void => {
    const w = maxX - minX;
    const d = maxZ - minZ;
    const cx = (minX + maxX) * 0.5;
    const cz = (minZ + maxZ) * 0.5;
    ctx.addStaticBox(
      `${name}-body`,
      w - 0.06,
      BAR_COUNTER_HEIGHT - 0.1,
      d - 0.06,
      cx,
      (BAR_COUNTER_HEIGHT - 0.1) * 0.5,
      cz,
      mahoganyBarMat,
    );
    ctx.addStaticBox(
      `${name}-top`,
      w + 0.06,
      0.1,
      d + 0.06,
      cx,
      BAR_COUNTER_HEIGHT - 0.05,
      cz,
      barTopMat,
    );
  };
  buildBarSegment("bar-east", -4.0, -3.2, -3.2, 2.2);
  buildBarSegment("bar-west", -8.0, -7.2, -3.2, 2.2);
  buildBarSegment("bar-south", -7.2, -4.0, -3.2, -2.4);
  buildBarSegment("bar-north", -6.0, -4.0, 1.4, 2.2);

  ctx.addStaticBox("bar-footrail-east", 0.06, 0.06, 5.5, -3.08, 0.2, -0.5, brassMat);
  ctx.addStaticBox("bar-footrail-south", 5.0, 0.06, 0.06, -5.6, 0.2, -3.32, brassMat);

  ctx.addStaticBox("bar-canopy-frame", 5.4, 0.52, 6.0, -5.6, 3.36, -0.5, timberDarkMat);
  ctx.addStaticBox("bar-canopy-trim", 5.56, 0.1, 6.16, -5.6, 3.12, -0.5, timberRailMat);
  // Warm amber tungsten under-canopy valance glow + hanging glassware rack (ref-01!)
  ctx.addStaticBox("bar-canopy-glow-e", 0.08, 0.05, 5.2, -3.38, 3.06, -0.5, amberLanternMat);
  ctx.addStaticBox("bar-canopy-glow-s", 4.5, 0.05, 0.08, -5.6, 3.06, -2.95, amberLanternMat);
  ctx.addStaticBox("bar-canopy-glow-w", 0.08, 0.05, 5.2, -7.82, 3.06, -0.5, amberLanternMat);
  ctx.addStaticBox("bar-glass-rack-frame", 3.6, 0.04, 4.2, -5.6, 2.94, -0.5, brassMat);
  for (const [rx, rz] of [
    [-8.0, -3.2],
    [-3.2, -3.2],
    [-8.0, 2.2],
    [-3.2, 2.2],
  ] as const) {
    ctx.addStaticBox(
      `bar-canopy-rod-${String(rx)}-${String(rz)}`,
      0.06,
      2.75,
      0.06,
      rx,
      4.95,
      rz,
      darkMetalMat,
    );
  }
  for (const [lx, lz] of [
    [-6.8, -1.8],
    [-4.4, -1.8],
    [-6.8, 0.8],
    [-4.4, 0.8],
  ] as const) {
    ctx.addStaticBox(
      `bar-lantern-${String(lx)}-${String(lz)}`,
      0.26,
      0.26,
      0.26,
      lx,
      2.94,
      lz,
      amberLanternMat,
    );
  }

  ctx.addStaticBox("bar-island-rack", 0.7, 0.72, 2.6, -5.6, 0.36, -0.5, mahoganyBarMat);
  ctx.addStaticBox(
    "bar-tap-tower",
    0.18,
    0.42,
    0.55,
    -3.65,
    BAR_COUNTER_HEIGHT + 0.21,
    -0.5,
    brassMat,
  );

  // Two compiled Stocked Liquor Racks flush against West wall behind the Island Bar
  for (const [idx, rz] of [
    [0, -1.45],
    [1, 0.65],
  ] as const) {
    ctx.addStaticPropSlot(
      `bar-liquor-rack-${String(idx)}`,
      "liquor-rack",
      -11.78,
      0,
      rz,
      Math.PI * 0.5,
      (p) => {
        const cab = CreateBox(
          `lr-fb-cab-${String(idx)}`,
          { width: 1.65, height: 1.48, depth: 0.34 },
          scene,
        );
        cab.parent = p;
        cab.position.y = 0.74;
        cab.material = mahoganyBarMat;
        cab.isPickable = false;
        ctx.trackMesh(cab);
      },
      true,
      { receivesShadow: true },
    );
  }

  // Thin-instanced decorative bar stools (2 draw calls total instead of ~24!)
  const stoolRedMat = ctx.makeMat("st-red-fallback", "#B81D24", 4);
  const staticStools: readonly (readonly [number, number])[] = [
    [-4.4, -3.8],
    [-6.6, -3.8],
    [-8.5, -1.8],
    [-8.5, 0.6],
  ];
  const stoolSeatXforms: ThinTransform[] = [];
  const stoolBaseXforms: ThinTransform[] = [];
  for (let i = 0; i < staticStools.length; i += 1) {
    const st = staticStools[i];
    if (!st) continue;
    stoolSeatXforms.push({ x: st[0], y: 0.72, z: st[1], rotY: i * 0.7 });
    stoolBaseXforms.push({ x: st[0], y: 0.33, z: st[1], rotY: i * 0.7 });
  }
  ctx.addThinInstanceCylinders("bar-stool-seat-proto", 0.4, 0.12, 8, stoolRedMat, stoolSeatXforms);
  ctx.addThinInstanceBoxes(
    "bar-stool-base-proto",
    0.26,
    0.66,
    0.26,
    timberRailMat,
    stoolBaseXforms,
  );

  // ---- 5. Pool Tables A & B + 3 Glowing Emerald Billiard Lamps (ref-01!) ----
  for (const [idx, px] of [
    [0, -1.6],
    [1, 2.2],
  ] as const) {
    ctx.addStaticPropSlot(
      `pool-table-${String(idx)}`,
      "pool-table",
      px,
      0,
      2.6,
      0,
      (p) => {
        const frame = CreateBox(
          `pt-frame-${String(idx)}`,
          { width: 2.6, height: 0.26, depth: 1.45 },
          scene,
        );
        frame.parent = p;
        frame.position.y = BAR_POOL_TABLE_HEIGHT - 0.13;
        frame.material = mahoganyBarMat;
        frame.isPickable = false;
        ctx.trackMesh(frame);
        const felt = CreateBox(
          `pt-felt-${String(idx)}`,
          { width: 2.38, height: 0.04, depth: 1.24 },
          scene,
        );
        felt.parent = p;
        felt.position.y = BAR_POOL_TABLE_HEIGHT + 0.01;
        felt.material = poolFeltMat;
        felt.isPickable = false;
        ctx.trackMesh(felt);
        for (const lx of [-1.05, 1.05]) {
          for (const lz of [-0.52, 0.52]) {
            const leg = CreateBox(
              `pt-leg-${String(idx)}-${String(lx)}-${String(lz)}`,
              { width: 0.16, height: 0.66, depth: 0.16 },
              scene,
            );
            leg.parent = p;
            leg.position.set(lx, 0.33, lz);
            leg.material = timberDarkMat;
            leg.isPickable = false;
            ctx.trackMesh(leg);
          }
        }
      },
      true,
      { castsShadow: true, receivesShadow: true },
    );
  }

  for (const [idx, lx] of [
    [0, -2.1],
    [1, 0.3],
    [2, 2.7],
  ] as const) {
    ctx.addStaticBox(`billiard-rod-${String(idx)}`, 0.04, 3.6, 0.04, lx, 4.45, 2.6, darkMetalMat);
    ctx.addStaticBox(
      `billiard-cap-${String(idx)}`,
      1.45,
      0.16,
      0.62,
      lx,
      2.64,
      2.6,
      billiardHousingMat,
    );
    ctx.addStaticBox(
      `billiard-shade-${String(idx)}`,
      1.68,
      0.16,
      0.78,
      lx,
      2.48,
      2.6,
      greenShadeGlowMat,
    );
    // Recessed glowing fixture bulb bar under emerald shade (ref-01!)
    ctx.addStaticBox(
      `billiard-bulb-${String(idx)}`,
      1.32,
      0.05,
      0.46,
      lx,
      2.385,
      2.6,
      whiteLampMat,
    );
    // Ultra-soft alpha-faded emerald pool-light haze (merged into 1 draw call, zero hard edges!)
    ctx.addVolumetricCone(
      `billiard-cone-${String(idx)}`,
      0.84,
      2.15,
      1.35,
      lx,
      1.7,
      2.6,
      emeraldPoolConeMat,
      0,
      0,
      0,
      14,
    );
  }

  // ---- 6. Long Wooden Tavern Tables + Compiled Beer Mug Clusters ----
  const buildWoodenTable = (
    id: string,
    minX: number,
    maxX: number,
    minZ: number,
    maxZ: number,
    baseY: number,
  ): void => {
    const w = maxX - minX;
    const d = maxZ - minZ;
    const cx = (minX + maxX) * 0.5;
    const cz = (minZ + maxZ) * 0.5;
    ctx.addStaticBox(
      `${id}-top`,
      w,
      0.09,
      d,
      cx,
      baseY + BAR_TABLE_HEIGHT - 0.045,
      cz,
      oakTableMat,
    );
    ctx.addStaticBox(
      `${id}-apron`,
      w - 0.18,
      0.09,
      d - 0.18,
      cx,
      baseY + BAR_TABLE_HEIGHT - 0.13,
      cz,
      timberRailMat,
    );
    const legOffX = w * 0.5 - 0.16;
    const legOffZ = d * 0.5 - 0.14;
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        ctx.addStaticBox(
          `${id}-leg-${String(sx)}-${String(sz)}`,
          0.1,
          BAR_TABLE_HEIGHT - 0.09,
          0.1,
          cx + sx * legOffX,
          baseY + (BAR_TABLE_HEIGHT - 0.09) * 0.5,
          cz + sz * legOffZ,
          timberDarkMat,
        );
      }
    }
  };

  buildWoodenTable("table-main-1", -5.1, -2.1, -5.525, -4.475, 0);
  buildWoodenTable("table-main-2", 0.1, 3.1, -4.925, -3.875, 0);
  buildWoodenTable("table-main-3", 4.3, 6.9, -1.125, -0.075, 0);
  buildWoodenTable("table-mezz-north", -2.0, 1.0, 6.7, 7.75, BAR_MEZZANINE_Y);
  buildWoodenTable("table-mezz-west", -11.2, -10.15, -4.2, -1.6, BAR_MEZZANINE_Y);

  // Thin-instanced Beer Mug clusters on Island Bar Counter & Tavern Tables (2 draw calls instead of ~50!)
  const beerMugMat = ctx.makeMat("bar-mug-fb", "#E09A24", {
    maxLights: 4,
    specular: 0.42,
    specularPower: 64,
  });
  const bikerMugs: readonly (readonly [number, number, number, number])[] = [
    [-3.55, BAR_COUNTER_HEIGHT, -1.45, 0.3],
    [-3.62, BAR_COUNTER_HEIGHT, 0.25, 1.4],
    [-3.52, BAR_COUNTER_HEIGHT, 1.65, -0.8],
    [-4.45, BAR_COUNTER_HEIGHT, -2.75, 0.9],
    [-6.35, BAR_COUNTER_HEIGHT, -2.72, -1.2],
    [-4.72, BAR_TABLE_HEIGHT, -4.88, 0.5],
    [-3.55, BAR_TABLE_HEIGHT, -5.12, 2.1],
    [-2.38, BAR_TABLE_HEIGHT, -4.82, -0.4],
    [0.48, BAR_TABLE_HEIGHT, -4.22, 1.1],
    [2.18, BAR_TABLE_HEIGHT, -4.58, 2.6],
    [2.62, BAR_TABLE_HEIGHT, -4.18, -0.9],
    [4.75, BAR_TABLE_HEIGHT, -0.45, 0.2],
    [6.32, BAR_TABLE_HEIGHT, -0.78, 1.8],
    [-1.42, BAR_MEZZANINE_Y + BAR_TABLE_HEIGHT, 7.22, 0.6],
    [0.48, BAR_MEZZANINE_Y + BAR_TABLE_HEIGHT, 7.12, -1.5],
  ];
  const mugBodyXforms: ThinTransform[] = [];
  const mugFoamXforms: ThinTransform[] = [];
  for (let i = 0; i < bikerMugs.length; i += 1) {
    const m = bikerMugs[i];
    if (!m) continue;
    mugBodyXforms.push({ x: m[0], y: m[1] + 0.075, z: m[2], rotY: m[3] });
    mugFoamXforms.push({ x: m[0], y: m[1] + 0.155, z: m[2], rotY: m[3] });
  }
  ctx.addThinInstanceCylinders("bar-mug-body-proto", 0.1, 0.15, 7, beerMugMat, mugBodyXforms);
  ctx.addThinInstanceCylinders(
    "bar-mug-foam-proto",
    0.104,
    0.028,
    7,
    kitchenSupplyCreamMat,
    mugFoamXforms,
  );

  // Thin-instanced decorative wooden chairs (2 draw calls instead of ~30!)
  const staticChairs: readonly {
    readonly x: number;
    readonly y: number;
    readonly z: number;
    readonly rotY: number;
  }[] = [
    { x: -2.8, y: 0, z: -6.05, rotY: 0 },
    { x: 0.7, y: 0, z: -3.35, rotY: Math.PI },
    { x: 4.8, y: 0, z: 0.45, rotY: Math.PI },
    { x: -1.1, y: BAR_MEZZANINE_Y, z: 6.15, rotY: 0 },
    { x: 0.4, y: BAR_MEZZANINE_Y, z: 8.2, rotY: Math.PI },
  ];
  const chairSeatXforms: ThinTransform[] = [];
  const chairBackXforms: ThinTransform[] = [];
  for (let i = 0; i < staticChairs.length; i += 1) {
    const ch = staticChairs[i];
    if (!ch) continue;
    chairSeatXforms.push({ x: ch.x, y: ch.y + 0.44, z: ch.z, rotY: ch.rotY });
    const backOffX = -Math.sin(ch.rotY) * 0.18;
    const backOffZ = -Math.cos(ch.rotY) * 0.18;
    chairBackXforms.push({
      x: ch.x + backOffX,
      y: ch.y + 0.68,
      z: ch.z + backOffZ,
      rotY: ch.rotY,
    });
  }
  ctx.addThinInstanceBoxes(
    "bar-chair-seat-proto",
    0.44,
    0.08,
    0.42,
    timberRailMat,
    chairSeatXforms,
  );
  ctx.addThinInstanceBoxes(
    "bar-chair-back-proto",
    0.44,
    0.52,
    0.07,
    timberDarkMat,
    chairBackXforms,
  );

  // ---- 7. Band Stage (Front-East) + Stage Amp + Mic Stand + Cyan Spotlight + Flare ----
  const stageW = BAR_STAGE_MAX_X - BAR_STAGE_MIN_X;
  const stageD = BAR_STAGE_MAX_Z - BAR_STAGE_MIN_Z;
  const stageCx = (BAR_STAGE_MIN_X + BAR_STAGE_MAX_X) * 0.5;
  const stageCz = (BAR_STAGE_MIN_Z + BAR_STAGE_MAX_Z) * 0.5;
  ctx.addStaticBox(
    "band-stage-deck",
    stageW,
    BAR_STAGE_HEIGHT,
    stageD,
    stageCx,
    BAR_STAGE_HEIGHT * 0.5,
    stageCz,
    timberDarkMat,
  );
  ctx.addStaticBox(
    "band-stage-floor",
    stageW - 0.1,
    0.025,
    stageD - 0.1,
    stageCx,
    BAR_STAGE_HEIGHT - 0.01,
    stageCz,
    oakTableMat,
  );
  ctx.addStaticBox(
    "band-stage-trim",
    stageW + 0.08,
    0.08,
    stageD + 0.08,
    stageCx,
    BAR_STAGE_HEIGHT - 0.04,
    stageCz,
    timberRailMat,
  );
  ctx.addStaticBox(
    "band-stage-step",
    0.38,
    BAR_STAGE_HEIGHT * 0.5,
    1.8,
    BAR_STAGE_MIN_X - 0.19,
    BAR_STAGE_HEIGHT * 0.25,
    stageCz,
    timberRailMat,
  );

  ctx.addStaticPropSlot(
    "stage-amp-main",
    "stage-amp",
    10.95,
    BAR_STAGE_HEIGHT,
    -6.95,
    -Math.PI * 0.35,
    (p) => {
      const cab = CreateBox("amp-fallback-cab", { width: 0.9, height: 1.2, depth: 0.5 }, scene);
      cab.parent = p;
      cab.position.y = 0.6;
      cab.material = darkMetalMat;
      cab.isPickable = false;
      ctx.trackMesh(cab);
    },
    true,
  );

  ctx.addStaticBox(
    "stage-mic-base",
    0.32,
    0.04,
    0.32,
    8.15,
    BAR_STAGE_HEIGHT + 0.02,
    -5.2,
    darkMetalMat,
  );
  ctx.addStaticBox(
    "stage-mic-pole",
    0.035,
    1.48,
    0.035,
    8.15,
    BAR_STAGE_HEIGHT + 0.76,
    -5.2,
    steelMat,
  );
  ctx.addStaticBox(
    "stage-mic-head",
    0.07,
    0.09,
    0.14,
    8.2,
    BAR_STAGE_HEIGHT + 1.5,
    -5.2,
    darkMetalMat,
  );
  ctx.addStaticBox(
    "stage-monitor-1",
    0.45,
    0.28,
    0.55,
    7.85,
    BAR_STAGE_HEIGHT + 0.14,
    -3.7,
    darkMetalMat,
    0,
    0,
    -0.32,
  );
  ctx.addStaticBox(
    "stage-monitor-2",
    0.45,
    0.28,
    0.55,
    7.85,
    BAR_STAGE_HEIGHT + 0.14,
    -6.5,
    darkMetalMat,
    0,
    0,
    -0.32,
  );

  // Iconic bright cyan stage spotlight + upper-right rafter stage spotlight & radial flares (ref-01 top-right!)
  ctx.addStaticBox("stage-spot-housing", 0.44, 0.3, 0.44, 9.4, 5.95, -5.2, darkMetalMat);
  ctx.addStaticBox("stage-spot-bulb", 0.38, 0.24, 0.38, 9.4, 5.76, -5.2, cyanStageGlowMat);
  ctx.addFlareBillboard("stage-spot-flare", "#00FFFF", 9.4, 5.68, -5.2, 1.25, 0.86, 1.45);
  ctx.addVolumetricCone(
    "stage-spot-cone",
    0.42,
    3.6,
    5.0,
    9.4,
    3.22,
    -5.2,
    cyanConeMat,
    0,
    0,
    0,
    14,
  );
  // Upper-right truss-mounted cyan spotlight visible across main hall & stairs (ref-01!)
  ctx.addStaticBox("rafter-cyan-spot-housing", 0.44, 0.3, 0.44, 4.6, 6.02, 2.4, darkMetalMat);
  ctx.addStaticBox("rafter-cyan-spot-bulb", 0.4, 0.24, 0.4, 4.6, 5.82, 2.4, cyanStageGlowMat);
  ctx.addFlareBillboard("rafter-cyan-spot-flare", "#00FFFF", 4.6, 5.76, 2.4, 1.55, 0.9, 1.65);
  ctx.addVolumetricCone(
    "rafter-cyan-spot-cone",
    0.4,
    3.2,
    4.4,
    4.6,
    3.55,
    2.4,
    cyanConeMat,
    0,
    0,
    0,
    14,
  );

  // ---- 8. Hero Roadhouse Props: Moose Head, Jukebox & Dartboards ----
  ctx.addStaticPropSlot(
    "moose-head-wall",
    "moose-head",
    MOOSE_HEAD_POS.x,
    MOOSE_HEAD_POS.y,
    MOOSE_HEAD_POS.z,
    -Math.PI * 0.5,
    (p) => {
      const plaque = CreateBox("moose-fb-plaque", { width: 0.7, height: 0.78, depth: 0.08 }, scene);
      plaque.parent = p;
      plaque.position.set(0, 0, -0.2);
      plaque.material = timberDarkMat;
      plaque.isPickable = false;
      ctx.trackMesh(plaque);
      const head = CreateBox("moose-fb-head", { width: 0.34, height: 0.36, depth: 0.55 }, scene);
      head.parent = p;
      head.position.set(0, 0.04, 0.12);
      head.material = oakTableMat;
      head.isPickable = false;
      ctx.trackMesh(head);
    },
    true,
  );

  // Retro arch-top Jukebox flush against North wall under Mezzanine (visible in shot-01!)
  ctx.addStaticPropSlot(
    "bar-jukebox-main",
    "jukebox",
    3.55,
    0,
    8.64,
    Math.PI,
    (p) => {
      const cab = CreateBox("juke-fb-cab", { width: 0.86, height: 1.54, depth: 0.56 }, scene);
      cab.parent = p;
      cab.position.y = 0.77;
      cab.material = mahoganyBarMat;
      cab.isPickable = false;
      ctx.trackMesh(cab);
      const glow = CreateBox("juke-fb-glow", { width: 0.72, height: 1.15, depth: 0.06 }, scene);
      glow.parent = p;
      glow.position.set(0, 0.92, 0.28);
      glow.material = amberLanternMat;
      glow.isPickable = false;
      ctx.trackMesh(glow);
    },
    true,
    { receivesShadow: true },
  );

  // Wall-mounted Bristle Dartboards (East wall near Moose Head + North-West wall)
  const dartboards: readonly (readonly [number, number, number, number])[] = [
    [11.94, 1.82, 2.45, -Math.PI * 0.5],
    [-3.45, 1.78, 8.94, Math.PI],
  ];
  for (let i = 0; i < dartboards.length; i += 1) {
    const db = dartboards[i];
    if (!db) continue;
    ctx.addStaticPropSlot(
      `bar-dartboard-${String(i)}`,
      "dartboard",
      db[0],
      db[1],
      db[2],
      db[3],
      (p) => {
        const disc = CreateBox(
          `db-fb-${String(i)}`,
          { width: 0.66, height: 0.66, depth: 0.06 },
          scene,
        );
        disc.parent = p;
        disc.material = darkMetalMat;
        disc.isPickable = false;
        ctx.trackMesh(disc);
      },
    );
  }

  // ---- 9. Glowing Neon Roadhouse Wall Signs & Framed Roadhouse Posters ----
  ctx.buildSignPanel(
    "neon-stage",
    "RED DEVIL",
    "#FF2424",
    "#1CA8FF",
    11.86,
    3.65,
    -5.2,
    Math.PI * 0.5,
    3.4,
    1.05,
    neonRedMat,
  );
  ctx.buildSignPanel(
    "neon-bar",
    "COLD BEER",
    "#FFA828",
    "#FF2424",
    -11.86,
    2.35,
    -0.5,
    -Math.PI * 0.5,
    2.8,
    0.88,
    amberLanternMat,
  );
  ctx.buildSignPanel(
    "neon-backroom",
    "BIKER BAR",
    "#FF2424",
    "#FFE066",
    0,
    3.42,
    BAR_MAIN_MAX_Z - 0.06,
    0,
    2.7,
    0.76,
    neonRedMat,
  );

  // Framed vintage roadhouse posters on upper plaster walls
  ctx.buildPosterFrame(
    "poster-1",
    "LIVE ROCK",
    "FRIDAYS",
    "#DDD0AC",
    "#9E1E1E",
    11.9,
    2.35,
    -1.2,
    Math.PI * 0.5,
    0.96,
    1.22,
    timberDarkMat,
    posterPaperMat,
  );
  ctx.buildPosterFrame(
    "poster-2",
    "8-BALL",
    "LEAGUE",
    "#D6CEB4",
    "#1B5E34",
    -5.4,
    2.25,
    8.9,
    0,
    0.96,
    1.2,
    timberDarkMat,
    posterPaperMat,
  );
  ctx.buildPosterFrame(
    "poster-3",
    "WHISKEY",
    "HOUSE",
    "#DFC89A",
    "#7A3214",
    -11.9,
    2.35,
    -4.6,
    -Math.PI * 0.5,
    0.92,
    1.18,
    timberDarkMat,
    posterPaperMat,
  );
  ctx.buildPosterFrame(
    "poster-4",
    "NO FIGHTS",
    "ON STAGE",
    "#DDD2B4",
    "#8A1C1C",
    5.6,
    4.95,
    8.9,
    0,
    1.05,
    1.25,
    timberDarkMat,
    posterPaperMat,
  );

  // ---- 10. Wooden Staircase & L-Shaped Mezzanine Balcony ----
  const stepCount = 14;
  const stairRun = BAR_STAIRS_START_X - BAR_STAIRS_END_X;
  const stairWidth = BAR_STAIRS_MAX_Z - BAR_STAIRS_MIN_Z;
  const stairMidZ = (BAR_STAIRS_MIN_Z + BAR_STAIRS_MAX_Z) * 0.5;
  const stepDepthX = stairRun / stepCount;
  const stepRiseY = BAR_MEZZANINE_Y / stepCount;

  for (let s = 0; s < stepCount; s += 1) {
    const sx = BAR_STAIRS_START_X - (s + 0.5) * stepDepthX;
    const sy = (s + 1) * stepRiseY;
    ctx.addStaticBox(
      `stair-tread-${String(s)}`,
      stepDepthX + 0.05,
      0.09,
      stairWidth,
      sx,
      sy - 0.045,
      stairMidZ,
      oakTableMat,
    );
    ctx.addStaticBox(
      `stair-riser-${String(s)}`,
      0.06,
      stepRiseY,
      stairWidth - 0.08,
      sx + stepDepthX * 0.45,
      sy - stepRiseY * 0.5,
      stairMidZ,
      timberDarkMat,
    );
  }

  const stringerLen = Math.hypot(stairRun, BAR_MEZZANINE_Y);
  const stringerPitch = Math.atan2(BAR_MEZZANINE_Y, stairRun);
  const stairMidX = (BAR_STAIRS_START_X + BAR_STAIRS_END_X) * 0.5;
  for (const sz of [BAR_STAIRS_MIN_Z + 0.05, BAR_STAIRS_MAX_Z - 0.05]) {
    ctx.addStaticBox(
      `stair-stringer-${String(sz)}`,
      stringerLen,
      0.24,
      0.1,
      stairMidX,
      BAR_MEZZANINE_Y * 0.5 - 0.08,
      sz,
      timberDarkMat,
      0,
      0,
      -stringerPitch,
    );
  }
  ctx.addStaticBox(
    "stair-handrail",
    stringerLen + 0.2,
    0.09,
    0.09,
    stairMidX,
    BAR_MEZZANINE_Y * 0.5 + 0.92,
    BAR_STAIRS_MIN_Z + 0.05,
    timberRailMat,
    0,
    0,
    -stringerPitch,
  );
  for (const frac of [0.05, 0.35, 0.65, 0.95]) {
    const px = BAR_STAIRS_START_X - stairRun * frac;
    const py = BAR_MEZZANINE_Y * frac;
    ctx.addStaticBox(
      `stair-post-${String(frac)}`,
      0.09,
      0.96,
      0.09,
      px,
      py + 0.48,
      BAR_STAIRS_MIN_Z + 0.05,
      timberDarkMat,
    );
  }
  ctx.addStaticBox(
    "stairs-under-enclosure",
    7.7 - BAR_STAIRS_LANDING_MIN_X,
    1.25,
    stairWidth,
    (BAR_STAIRS_LANDING_MIN_X + 7.7) * 0.5,
    0.625,
    stairMidZ,
    timberDarkMat,
  );

  const deckThick = 0.24;
  const deckY = BAR_MEZZANINE_Y - deckThick * 0.5;
  ctx.addStaticBox(
    "mezz-deck-north",
    mainW,
    deckThick,
    BAR_MAIN_MAX_Z - BAR_MEZZANINE_NORTH_MIN_Z,
    0,
    deckY,
    (BAR_MEZZANINE_NORTH_MIN_Z + BAR_MAIN_MAX_Z) * 0.5,
    timberDarkMat,
  );
  ctx.addStaticBox(
    "mezz-floor-north",
    mainW - 0.08,
    0.03,
    BAR_MAIN_MAX_Z - BAR_MEZZANINE_NORTH_MIN_Z - 0.06,
    0,
    BAR_MEZZANINE_Y - 0.015,
    (BAR_MEZZANINE_NORTH_MIN_Z + BAR_MAIN_MAX_Z) * 0.5,
    oakTableMat,
  );

  const westDeckW = BAR_MEZZANINE_WEST_MAX_X - BAR_MAIN_MIN_X;
  const westDeckD = BAR_MEZZANINE_NORTH_MIN_Z - BAR_MEZZANINE_WEST_MIN_Z;
  ctx.addStaticBox(
    "mezz-deck-west",
    westDeckW,
    deckThick,
    westDeckD,
    (BAR_MAIN_MIN_X + BAR_MEZZANINE_WEST_MAX_X) * 0.5,
    deckY,
    (BAR_MEZZANINE_WEST_MIN_Z + BAR_MEZZANINE_NORTH_MIN_Z) * 0.5,
    timberDarkMat,
  );
  ctx.addStaticBox(
    "mezz-floor-west",
    westDeckW - 0.06,
    0.03,
    westDeckD - 0.06,
    (BAR_MAIN_MIN_X + BAR_MEZZANINE_WEST_MAX_X) * 0.5,
    BAR_MEZZANINE_Y - 0.015,
    (BAR_MEZZANINE_WEST_MIN_Z + BAR_MEZZANINE_NORTH_MIN_Z) * 0.5,
    oakTableMat,
  );
  ctx.addStaticBox(
    "mezz-stair-landing",
    BAR_STAIRS_END_X - BAR_STAIRS_LANDING_MIN_X,
    deckThick,
    stairWidth,
    (BAR_STAIRS_LANDING_MIN_X + BAR_STAIRS_END_X) * 0.5,
    deckY,
    stairMidZ,
    timberDarkMat,
  );

  for (let i = 0; i < BIKER_MEZZANINE_PILLARS.length; i += 1) {
    const p = BIKER_MEZZANINE_PILLARS[i];
    if (!p) continue;
    ctx.addStaticBox(
      `mezz-pillar-${String(i)}`,
      0.28,
      BAR_MEZZANINE_Y,
      0.28,
      p.x,
      BAR_MEZZANINE_Y * 0.5,
      p.z,
      timberDarkMat,
    );
  }

  const spindlePositions: { readonly x: number; readonly z: number }[] = [];
  const railTopY = BAR_MEZZANINE_Y + BAR_MEZZANINE_RAILING_H - 0.04;
  const railBotY = BAR_MEZZANINE_Y + 0.08;
  const addRailingRun = (id: string, x0: number, z0: number, x1: number, z1: number): void => {
    const dx = x1 - x0;
    const dz = z1 - z0;
    const len = Math.hypot(dx, dz);
    const cx = (x0 + x1) * 0.5;
    const cz = (z0 + z1) * 0.5;
    const alongX = Math.abs(dx) >= Math.abs(dz);
    const w = alongX ? len : 0.1;
    const d = alongX ? 0.1 : len;
    ctx.addStaticBox(`${id}-top`, w, 0.09, d, cx, railTopY, cz, timberRailMat);
    ctx.addStaticBox(`${id}-bot`, w, 0.08, d, cx, railBotY, cz, timberDarkMat);
    ctx.addStaticBox(
      `${id}-post-a`,
      0.14,
      BAR_MEZZANINE_RAILING_H + 0.06,
      0.14,
      x0,
      BAR_MEZZANINE_Y + BAR_MEZZANINE_RAILING_H * 0.5,
      z0,
      timberDarkMat,
    );
    ctx.addStaticBox(
      `${id}-post-b`,
      0.14,
      BAR_MEZZANINE_RAILING_H + 0.06,
      0.14,
      x1,
      BAR_MEZZANINE_Y + BAR_MEZZANINE_RAILING_H * 0.5,
      z1,
      timberDarkMat,
    );

    const count = Math.max(2, Math.floor(len / 0.26));
    for (let i = 1; i < count; i += 1) {
      const t = i / count;
      spindlePositions.push({ x: x0 + dx * t, z: z0 + dz * t });
    }
  };

  addRailingRun(
    "rail-nw",
    BAR_MEZZANINE_WEST_MAX_X,
    BAR_MEZZANINE_NORTH_MIN_Z,
    BAR_STAIRS_LANDING_MIN_X,
    BAR_MEZZANINE_NORTH_MIN_Z,
  );
  addRailingRun(
    "rail-ne",
    6.2,
    BAR_MEZZANINE_NORTH_MIN_Z,
    BAR_MAIN_MAX_X - 0.15,
    BAR_MEZZANINE_NORTH_MIN_Z,
  );
  addRailingRun(
    "rail-land-w",
    BAR_STAIRS_LANDING_MIN_X,
    BAR_STAIRS_MIN_Z,
    BAR_STAIRS_LANDING_MIN_X,
    BAR_MEZZANINE_NORTH_MIN_Z,
  );
  addRailingRun(
    "rail-west",
    BAR_MEZZANINE_WEST_MAX_X,
    BAR_MEZZANINE_WEST_MIN_Z,
    BAR_MEZZANINE_WEST_MAX_X,
    BAR_MEZZANINE_NORTH_MIN_Z,
  );
  addRailingRun(
    "rail-ws",
    BAR_MAIN_MIN_X + 0.15,
    BAR_MEZZANINE_WEST_MIN_Z,
    BAR_MEZZANINE_WEST_MAX_X,
    BAR_MEZZANINE_WEST_MIN_Z,
  );

  const spindleProto = CreateBox(
    "mezz-spindle-proto",
    { width: 0.055, height: BAR_MEZZANINE_RAILING_H - 0.14, depth: 0.055 },
    scene,
  );
  spindleProto.material = timberRailMat;
  spindleProto.isPickable = false;
  const spindleBuf = new Float32Array(spindlePositions.length * 16);
  const spindleY = BAR_MEZZANINE_Y + BAR_MEZZANINE_RAILING_H * 0.5;
  for (let i = 0; i < spindlePositions.length; i += 1) {
    const sp = spindlePositions[i];
    if (!sp) continue;
    Matrix.TranslationToRef(sp.x, spindleY, sp.z, SCRATCH_MATRIX);
    SCRATCH_MATRIX.copyToArray(spindleBuf, i * 16);
  }
  spindleProto.thinInstanceSetBuffer("matrix", spindleBuf, 16, true);
  spindleProto.freezeWorldMatrix();
  ctx.trackMesh(spindleProto);

  const sconces: readonly (readonly [number, number, number])[] = [
    [-8.0, 4.9, BAR_MAIN_MAX_Z - 0.06],
    [-2.0, 4.9, BAR_MAIN_MAX_Z - 0.06],
    [4.0, 4.9, BAR_MAIN_MAX_Z - 0.06],
    [9.5, 4.9, BAR_MAIN_MAX_Z - 0.06],
    [BAR_MAIN_MIN_X + 0.08, 4.9, -4.5],
    [BAR_MAIN_MIN_X + 0.08, 4.9, 1.5],
    [BAR_MAIN_MIN_X + 0.08, 4.9, 7.0],
  ];
  for (let i = 0; i < sconces.length; i += 1) {
    const sc = sconces[i];
    if (!sc) continue;
    ctx.addStaticBox(
      `mezz-sconce-${String(i)}`,
      0.22,
      0.24,
      0.14,
      sc[0],
      sc[1],
      sc[2],
      amberLanternMat,
    );
  }

  // ---- 11. Backroom / Kitchen (ref-03: bare bulb, steel I-beam, brick trim, stocked shelves, safe, teal couch) ----
  const backW = BAR_BACKROOM_MAX_X - BAR_BACKROOM_MIN_X;
  const backD = BAR_BACKROOM_MAX_Z - BAR_BACKROOM_MIN_Z;
  const backCz = (BAR_BACKROOM_MIN_Z + BAR_BACKROOM_MAX_Z) * 0.5;

  ctx.addStaticBox(
    "backroom-floor",
    backW + 0.4,
    0.14,
    backD + 0.4,
    0,
    -0.07,
    backCz,
    kitchenFloorMat,
  );
  ctx.addFloorWallAoPerimeter(
    "bar-backroom",
    BAR_BACKROOM_MIN_X,
    BAR_BACKROOM_MAX_X,
    BAR_BACKROOM_MIN_Z,
    BAR_BACKROOM_MAX_Z,
    0.26,
    "#14100C",
    0.38,
  );
  ctx.addStaticBox(
    "backroom-ceil-deck",
    backW + 0.4,
    0.18,
    backD + 0.4,
    0,
    BAR_BACKROOM_CEILING_Y + 0.09,
    backCz,
    roofDeckMat,
  );
  ctx.addStaticBox(
    "backroom-wall-n",
    backW + 0.6,
    BAR_BACKROOM_CEILING_Y + 0.2,
    0.35,
    0,
    BAR_BACKROOM_CEILING_Y * 0.5,
    BAR_BACKROOM_MAX_Z + 0.175,
    kitchenWallMat,
  );
  ctx.addStaticBox(
    "backroom-wall-w",
    0.35,
    BAR_BACKROOM_CEILING_Y + 0.2,
    backD + 0.6,
    BAR_BACKROOM_MIN_X - 0.175,
    BAR_BACKROOM_CEILING_Y * 0.5,
    backCz,
    kitchenWallMat,
  );
  ctx.addStaticBox(
    "backroom-wall-e",
    0.35,
    BAR_BACKROOM_CEILING_Y + 0.2,
    backD + 0.6,
    BAR_BACKROOM_MAX_X + 0.175,
    BAR_BACKROOM_CEILING_Y * 0.5,
    backCz,
    kitchenWallMat,
  );
  // Dark roadhouse brick wainscot strip along kitchen prep wall & rear backroom wall
  ctx.addStaticBox(
    "backroom-brick-w",
    0.05,
    1.35,
    backD - 0.1,
    BAR_BACKROOM_MIN_X + 0.025,
    0.675,
    backCz,
    kitchenBrickMat,
  );
  ctx.addStaticBox(
    "backroom-brick-n",
    backW - 0.1,
    1.15,
    0.05,
    0,
    0.575,
    BAR_BACKROOM_MAX_Z - 0.025,
    kitchenBrickMat,
  );

  ctx.addStaticBox(
    "back-door-jamb-l",
    0.16,
    BAR_BACKROOM_DOOR_HEIGHT,
    0.38,
    -BAR_BACKROOM_DOOR_HALF_WIDTH,
    BAR_BACKROOM_DOOR_HEIGHT * 0.5,
    BAR_MAIN_MAX_Z + 0.17,
    timberDarkMat,
  );
  ctx.addStaticBox(
    "back-door-jamb-r",
    0.16,
    BAR_BACKROOM_DOOR_HEIGHT,
    0.38,
    BAR_BACKROOM_DOOR_HALF_WIDTH,
    BAR_BACKROOM_DOOR_HEIGHT * 0.5,
    BAR_MAIN_MAX_Z + 0.17,
    timberDarkMat,
  );
  ctx.addStaticBox(
    "back-door-header",
    BAR_BACKROOM_DOOR_HALF_WIDTH * 2 + 0.2,
    0.18,
    0.4,
    0,
    BAR_BACKROOM_DOOR_HEIGHT,
    BAR_MAIN_MAX_Z + 0.17,
    timberDarkMat,
  );
  ctx.addStaticBox(
    "back-door-leaf-l",
    1.35,
    2.52,
    0.08,
    -1.95,
    1.26,
    BAR_MAIN_MAX_Z + 0.78,
    timberRailMat,
    0,
    1.05,
    0,
  );
  ctx.addStaticBox(
    "back-door-leaf-r",
    1.35,
    2.52,
    0.08,
    1.95,
    1.26,
    BAR_MAIN_MAX_Z + 0.78,
    timberRailMat,
    0,
    -1.05,
    0,
  );

  for (let jz = 9.6; jz <= 14.6; jz += 0.82) {
    ctx.addStaticBox(
      `back-joist-${String(jz)}`,
      backW,
      0.16,
      0.14,
      0,
      BAR_BACKROOM_CEILING_Y - 0.08,
      jz,
      timberTrussMat,
    );
  }
  // Kept sole box on steelBeamMat -> preserves "back-steel-ibeam" name!
  ctx.addStaticBox(
    "back-steel-ibeam",
    backW,
    0.26,
    0.24,
    0,
    BAR_BACKROOM_CEILING_Y - 0.22,
    12.0,
    steelBeamMat,
  );

  // Hanging bare glowing warm-white backroom bulbs + soft additive halos (ref-03 top-left!)
  for (const [idx, bx, bz] of [
    [0, -1.6, 11.35],
    [1, 1.85, 12.85],
  ] as const) {
    ctx.addStaticBox(
      `back-bulb-cord-${String(idx)}`,
      0.03,
      0.34,
      0.03,
      bx,
      BAR_BACKROOM_CEILING_Y - 0.17,
      bz,
      darkMetalMat,
    );
    ctx.addStaticBox(
      `back-bulb-glow-${String(idx)}`,
      0.14,
      0.16,
      0.14,
      bx,
      BAR_BACKROOM_CEILING_Y - 0.38,
      bz,
      whiteLampMat,
    );
    ctx.addFlareBillboard(
      `back-bulb-flare-${String(idx)}`,
      "#FFF5D6",
      bx,
      BAR_BACKROOM_CEILING_Y - 0.38,
      bz,
      0.56,
      0.62,
      1.05,
    );
  }

  // Kitchen stainless prep counter, cutting board, stock pot, stacked plates & stainless fridge
  ctx.addStaticBox("kitchen-counter-base", 1.32, 0.88, 2.94, -4.8, 0.44, 11.7, darkMetalMat);
  ctx.addStaticBox("kitchen-counter-top", 1.4, 0.08, 3.0, -4.8, 0.92, 11.7, steelMat);
  ctx.addStaticBox("kitchen-cutting-board", 0.46, 0.035, 0.62, -4.75, 0.978, 10.65, oakTableMat);
  ctx.addStaticBox("kitchen-stock-pot", 0.32, 0.26, 0.32, -4.88, 1.09, 12.55, steelMat);
  ctx.addStaticBox("kitchen-pot-lid", 0.35, 0.03, 0.35, -4.88, 1.23, 12.55, darkMetalMat);
  ctx.addStaticBox(
    "kitchen-plate-stack",
    0.28,
    0.11,
    0.28,
    -4.85,
    1.015,
    11.98,
    kitchenSupplyCreamMat,
  );

  ctx.addStaticBox("kitchen-fridge", 1.36, 2.2, 1.36, -4.8, 1.1, 13.9, steelMat);
  ctx.addStaticBox("kitchen-fridge-seam", 0.03, 2.1, 0.04, -4.11, 1.1, 13.9, darkMetalMat);
  ctx.addStaticBox("kitchen-fridge-handle", 0.06, 0.6, 0.06, -4.08, 1.35, 13.5, darkMetalMat);

  // Stocked North backroom wooden shelving unit (cans, crates, pantry boxes per ref-03!)
  for (const sy of [0.45, 1.05, 1.65, 2.08]) {
    ctx.addStaticBox(`kitchen-shelf-${String(sy)}`, 5.4, 0.07, 0.88, -0.5, sy, 14.55, oakTableMat);
  }
  for (const sx of [-3.15, -0.5, 2.15]) {
    ctx.addStaticBox(
      `kitchen-shelf-post-${String(sx)}`,
      0.1,
      2.1,
      0.88,
      sx,
      1.05,
      14.55,
      timberDarkMat,
    );
  }
  // Enriched backroom shelf props: slatted supply crates, clustered bottles, tin cans & cartons
  // (100% merged into existing static material batches -> ZERO extra draw calls!)
  const addShelfCrate = (
    id: string,
    x: number,
    shelfTopY: number,
    z: number,
    w: number,
    h: number,
    d: number,
    bodyMat: StandardMaterial,
    trimMat: StandardMaterial,
    labelMat: StandardMaterial,
  ): void => {
    const cy = shelfTopY + h * 0.5;
    ctx.addStaticBox(`${id}-body`, w, h, d, x, cy, z, bodyMat);
    ctx.addStaticBox(
      `${id}-rim-top`,
      w + 0.02,
      0.04,
      d + 0.02,
      x,
      shelfTopY + h - 0.02,
      z,
      trimMat,
    );
    ctx.addStaticBox(`${id}-rim-bot`, w + 0.02, 0.04, d + 0.02, x, shelfTopY + 0.02, z, trimMat);
    ctx.addStaticBox(
      `${id}-label`,
      w * 0.48,
      h * 0.38,
      0.015,
      x,
      cy,
      z - d * 0.5 - 0.008,
      labelMat,
    );
  };
  const addShelfBottle = (
    id: string,
    x: number,
    shelfTopY: number,
    z: number,
    bodyMat: StandardMaterial,
    labelMat: StandardMaterial,
    capMat: StandardMaterial,
    heightScale = 1.0,
  ): void => {
    const bh = 0.22 * heightScale;
    const nh = 0.09 * heightScale;
    ctx.addStaticBox(`${id}-b`, 0.09, bh, 0.09, x, shelfTopY + bh * 0.5, z, bodyMat);
    ctx.addStaticBox(`${id}-l`, 0.094, bh * 0.38, 0.094, x, shelfTopY + bh * 0.52, z, labelMat);
    ctx.addStaticBox(`${id}-n`, 0.042, nh, 0.042, x, shelfTopY + bh + nh * 0.5, z, bodyMat);
    ctx.addStaticBox(`${id}-c`, 0.046, 0.024, 0.046, x, shelfTopY + bh + nh + 0.012, z, capMat);
  };
  const addShelfCan = (
    id: string,
    x: number,
    shelfTopY: number,
    z: number,
    bodyMat: StandardMaterial,
    labelMat: StandardMaterial,
    w = 0.13,
    h = 0.17,
  ): void => {
    ctx.addStaticBox(`${id}-can`, w, h, w, x, shelfTopY + h * 0.5, z, bodyMat);
    ctx.addStaticBox(
      `${id}-lbl`,
      w + 0.006,
      h * 0.52,
      w + 0.006,
      x,
      shelfTopY + h * 0.5,
      z,
      labelMat,
    );
    ctx.addStaticBox(`${id}-lid`, w - 0.01, 0.014, w - 0.01, x, shelfTopY + h + 0.007, z, steelMat);
  };

  // Bottom shelf (top Y = 0.485): slatted liquor/pantry crates & taped shipping cartons
  addShelfCrate(
    "ks-crate-1",
    -2.55,
    0.485,
    14.52,
    0.58,
    0.34,
    0.46,
    oakTableMat,
    timberDarkMat,
    kitchenSupplyCreamMat,
  );
  addShelfCrate(
    "ks-crate-2",
    -1.65,
    0.485,
    14.5,
    0.52,
    0.36,
    0.44,
    kitchenSupplyRedMat,
    timberDarkMat,
    kitchenSupplyCreamMat,
  );
  addShelfCrate(
    "ks-crate-3",
    0.25,
    0.485,
    14.52,
    0.6,
    0.34,
    0.48,
    wainscotMat,
    timberRailMat,
    brassMat,
  );
  addShelfCrate(
    "ks-crate-4",
    1.35,
    0.485,
    14.5,
    0.52,
    0.36,
    0.44,
    kitchenSupplyCreamMat,
    timberRailMat,
    kitchenSupplyRedMat,
  );

  // Middle shelf (top Y = 1.085): clustered green/amber bottles, stacked red/silver cans & crate
  addShelfBottle(
    "ks-bot-1",
    -2.78,
    1.085,
    14.42,
    billiardHousingMat,
    kitchenSupplyCreamMat,
    brassMat,
    1.05,
  );
  addShelfBottle(
    "ks-bot-2",
    -2.6,
    1.085,
    14.54,
    mahoganyBarMat,
    kitchenSupplyRedMat,
    darkMetalMat,
    0.96,
  );
  addShelfBottle("ks-bot-3", -2.42, 1.085, 14.44, billiardHousingMat, brassMat, darkMetalMat, 1.08);
  addShelfBottle(
    "ks-bot-4",
    -2.22,
    1.085,
    14.52,
    wainscotMat,
    kitchenSupplyCreamMat,
    brassMat,
    0.94,
  );
  addShelfCan("ks-can-1", -1.82, 1.085, 14.44, steelMat, kitchenSupplyRedMat, 0.14, 0.18);
  addShelfCan("ks-can-2", -1.62, 1.085, 14.46, steelMat, kitchenSupplyRedMat, 0.14, 0.18);
  addShelfCan("ks-can-3", -1.72, 1.275, 14.45, steelMat, kitchenSupplyCreamMat, 0.13, 0.17);
  addShelfCrate(
    "ks-crate-mid",
    -1.02,
    1.085,
    14.52,
    0.56,
    0.32,
    0.42,
    oakTableMat,
    timberDarkMat,
    kitchenSupplyRedMat,
  );
  addShelfCan("ks-can-4", 0.08, 1.085, 14.44, steelMat, brassMat, 0.15, 0.19);
  addShelfCan("ks-can-5", 0.28, 1.085, 14.46, steelMat, kitchenSupplyRedMat, 0.15, 0.19);
  addShelfCan("ks-can-6", 0.48, 1.085, 14.44, steelMat, kitchenSupplyCreamMat, 0.14, 0.18);
  addShelfBottle("ks-bot-5", 0.95, 1.085, 14.44, mahoganyBarMat, brassMat, darkMetalMat, 1.05);
  addShelfBottle(
    "ks-bot-6",
    1.14,
    1.085,
    14.52,
    billiardHousingMat,
    kitchenSupplyCreamMat,
    brassMat,
    1.0,
  );
  addShelfBottle(
    "ks-bot-7",
    1.32,
    1.085,
    14.44,
    mahoganyBarMat,
    kitchenSupplyRedMat,
    brassMat,
    0.95,
  );
  addShelfCrate(
    "ks-crate-mid-r",
    1.76,
    1.085,
    14.52,
    0.46,
    0.3,
    0.4,
    kitchenSupplyCreamMat,
    timberRailMat,
    wainscotMat,
  );

  // Upper shelf (top Y = 1.685): pantry boxes, tin canisters, bottles & folded bar-towel stacks
  addShelfCrate(
    "ks-crate-top-l",
    -2.5,
    1.685,
    14.52,
    0.54,
    0.26,
    0.42,
    kitchenSupplyCreamMat,
    timberRailMat,
    kitchenSupplyRedMat,
  );
  addShelfBottle(
    "ks-bot-8",
    -1.9,
    1.685,
    14.46,
    billiardHousingMat,
    kitchenSupplyCreamMat,
    brassMat,
    0.92,
  );
  addShelfBottle("ks-bot-9", -1.72, 1.685, 14.5, mahoganyBarMat, brassMat, darkMetalMat, 0.98);
  addShelfCan("ks-can-7", -1.35, 1.685, 14.45, steelMat, kitchenSupplyRedMat, 0.14, 0.18);
  addShelfCan("ks-can-8", -1.16, 1.685, 14.47, steelMat, kitchenSupplyCreamMat, 0.14, 0.18);
  addShelfCrate(
    "ks-crate-top-c",
    0.22,
    1.685,
    14.52,
    0.56,
    0.26,
    0.42,
    kitchenSupplyRedMat,
    timberDarkMat,
    brassMat,
  );
  addShelfCan("ks-can-9", 0.88, 1.685, 14.46, steelMat, brassMat, 0.16, 0.21);
  addShelfCan("ks-can-10", 1.1, 1.685, 14.46, steelMat, kitchenSupplyRedMat, 0.16, 0.21);
  addShelfCrate(
    "ks-crate-top-r",
    1.68,
    1.685,
    14.52,
    0.52,
    0.26,
    0.42,
    oakTableMat,
    timberDarkMat,
    kitchenSupplyCreamMat,
  );

  // Top-cap shelf (top Y = 2.115): spare cartons & stacked kitchen pans visible above fighter heads
  addShelfCrate(
    "ks-cap-1",
    -2.1,
    2.115,
    14.52,
    0.58,
    0.28,
    0.42,
    oakTableMat,
    timberRailMat,
    kitchenSupplyCreamMat,
  );
  addShelfCrate(
    "ks-cap-2",
    -1.05,
    2.115,
    14.52,
    0.48,
    0.26,
    0.38,
    kitchenSupplyCreamMat,
    timberDarkMat,
    kitchenSupplyRedMat,
  );
  addShelfCrate(
    "ks-cap-3",
    0.68,
    2.115,
    14.52,
    0.54,
    0.28,
    0.42,
    wainscotMat,
    timberDarkMat,
    brassMat,
  );
  addShelfCan("ks-cap-pot", 1.48, 2.115, 14.5, steelMat, darkMetalMat, 0.26, 0.22);

  // Steel wall/floor safe in rear NE backroom corner (ref-03 rear doorway!)
  ctx.addStaticBox("backroom-safe-body", 0.84, 0.88, 0.72, 3.6, 0.44, 14.56, darkMetalMat);
  ctx.addStaticBox("backroom-safe-door", 0.72, 0.76, 0.05, 3.6, 0.44, 14.18, steelMat);
  ctx.addStaticBox("backroom-safe-dial", 0.16, 0.16, 0.06, 3.55, 0.48, 14.14, darkMetalMat);
  ctx.addStaticBox("backroom-safe-handle", 0.05, 0.22, 0.06, 3.82, 0.44, 14.14, brassMat);

  // Iconic pale-teal boxy lounge couch (ref-03 right!)
  ctx.addStaticBox("couch-base", 1.4, 0.42, 2.95, 4.55, 0.21, 11.9, couchTealMat);
  ctx.addStaticBox("couch-back", 0.34, 0.78, 2.95, 5.1, 0.56, 11.9, couchTealMat);
  ctx.addStaticBox("couch-arm-n", 1.4, 0.58, 0.26, 4.55, 0.36, 13.25, couchTealMat);
  ctx.addStaticBox("couch-arm-s", 1.4, 0.58, 0.26, 4.55, 0.36, 10.55, couchTealMat);
}

// ============================================================================
// LEVEL 2 — THE DISCO (June 1978, Studio '78 Club — ref-04 & ref-10)
// ============================================================================

function buildDiscoEnvironment(ctx: LevelBuilderContext): void {
  const { scene } = ctx;
  const mainW = 24.0;
  const mainD = 18.0;
  const ceilY = 6.2;
  const mezzY = 3.2;
  const railH = 0.98;

  // Volumetric cyan-teal club haze (ref-04 & ref-10 — cleanly reset on dispose/level swap!)
  ctx.setAtmosphericFog(0.024, "#0D252C");

  // Lit club materials (main floors/walls/furniture allow maxLights: 6 for dynamic FX + LED bounce lights!)
  const floorSurroundMat = ctx.makeMat("disco-floor-surround", "#321E1C", {
    maxLights: 6,
    specular: 0.14,
    specularPower: 38,
    receivesShadow: true,
  });
  ctx.attachSurfaceTexture(
    floorSurroundMat,
    ctx.createTerrazzoTileTexture("tex-disco-surround-tile", "#341F1C", "#1E1211", 2101, 4),
    2.4,
  );

  const danceWoodBorderMat = ctx.makeMat("disco-dance-wood-border", "#45271C", {
    maxLights: 6,
    specular: 0.2,
    specularPower: 48,
    receivesShadow: true,
  });
  ctx.attachSurfaceTexture(
    danceWoodBorderMat,
    ctx.createWoodPlankTexture("tex-disco-wood-border", "#45271C", "#24130D", 2109, 4, false),
    1.5,
  );

  const floorCarpetPlumMat = ctx.makeMat("disco-floor-plum", "#4E1B17", {
    maxLights: 6,
    specular: 0.06,
    specularPower: 18,
    receivesShadow: true,
  });
  ctx.attachSurfaceTexture(
    floorCarpetPlumMat,
    ctx.createAcousticOrVelvetTexture("tex-disco-plum", "#4E1B17", 2102, false),
    2.0,
  );

  // Moody dark indigo-teal club walls & coffered ceiling with subtle cyan-teal club bounce (ref-04 & ref-10!)
  const wallDarkMat = ctx.makeMat("disco-wall-dark", "#14202C", {
    maxLights: 6,
    specular: 0.05,
    specularPower: 16,
    receivesShadow: true,
  });
  wallDarkMat.emissiveColor = new Color3(0.065, 0.125, 0.155);
  ctx.attachSurfaceTexture(
    wallDarkMat,
    ctx.createAcousticOrVelvetTexture("tex-disco-wall-acoustic", "#14202C", 2103, true),
    2.2,
  );

  const wallPanelMat = ctx.makeMat("disco-wall-panel", "#1A2A38", {
    maxLights: 4,
    specular: 0.07,
    specularPower: 20,
  });
  wallPanelMat.emissiveColor = new Color3(0.08, 0.145, 0.18);

  const ceilMat = ctx.makeMat("disco-ceil-dark", "#14202C", {
    maxLights: 2,
    specular: 0.05,
  });
  ceilMat.emissiveColor = new Color3(0.085, 0.14, 0.165);

  const ceilCofferMat = ctx.makeMat("disco-ceil-coffer", "#1D2C3A", {
    maxLights: 2,
    specular: 0.06,
  });
  ceilCofferMat.emissiveColor = new Color3(0.11, 0.17, 0.195);

  const silverTrussMat = ctx.makeMat("disco-truss-silver", "#C6D0DA", {
    maxLights: 3,
    specular: 0.68,
    specularPower: 96,
  });
  silverTrussMat.emissiveColor = new Color3(0.09, 0.11, 0.12);
  ctx.attachSurfaceTexture(
    silverTrussMat,
    ctx.createBrushedMetalTexture("tex-disco-truss", "#C6D0DA", 2104),
    0.8,
  );

  const chromeMat = ctx.makeMat("disco-chrome", "#D8E2EC", {
    maxLights: 4,
    specular: 0.78,
    specularPower: 112,
  });
  const darkMetalMat = ctx.makeMat("disco-dark-metal", "#222530", {
    maxLights: 4,
    specular: 0.34,
    specularPower: 52,
    castsShadow: true,
  });
  const barLacquerMat = ctx.makeMat("disco-bar-lacquer", "#2C1B2A", {
    maxLights: 6,
    specular: 0.32,
    specularPower: 64,
    receivesShadow: true,
    castsShadow: true,
  });
  const barTopMat = ctx.makeMat("disco-bar-top", "#1A1622", {
    maxLights: 6,
    specular: 0.42,
    specularPower: 80,
    receivesShadow: true,
  });
  const sofaOliveMat = ctx.makeMat("disco-sofa-olive", "#5A6C3A", {
    maxLights: 6,
    specular: 0.08,
    specularPower: 20,
    receivesShadow: true,
    castsShadow: true,
  });
  ctx.attachSurfaceTexture(
    sofaOliveMat,
    ctx.createAcousticOrVelvetTexture("tex-disco-velvet-olive", "#5A6C3A", 2105, false),
    1.2,
  );

  const sofaCrimsonMat = ctx.makeMat("disco-sofa-crimson", "#7A2036", {
    maxLights: 6,
    specular: 0.09,
    specularPower: 22,
    receivesShadow: true,
    castsShadow: true,
  });
  ctx.attachSurfaceTexture(
    sofaCrimsonMat,
    ctx.createAcousticOrVelvetTexture("tex-disco-velvet-crimson", "#7A2036", 2106, false),
    1.2,
  );

  const velvetRopeMat = ctx.makeMat("disco-velvet-rope", "#A8162C", {
    maxLights: 3,
    specular: 0.14,
  });
  const tableGlassMat = ctx.makeMat("disco-table-glass", "#242A38", {
    maxLights: 6,
    specular: 0.48,
    specularPower: 92,
    receivesShadow: true,
    castsShadow: true,
  });
  const vipCarpetMat = ctx.makeMat("disco-vip-carpet", "#3E1B46", {
    maxLights: 6,
    specular: 0.06,
    specularPower: 18,
    receivesShadow: true,
  });
  ctx.attachSurfaceTexture(
    vipCarpetMat,
    ctx.createAcousticOrVelvetTexture("tex-disco-vip-carpet", "#3E1B46", 2107, false),
    1.8,
  );

  const vipWallMat = ctx.makeMat("disco-vip-wall", "#2B2030", {
    maxLights: 6,
    specular: 0.06,
    receivesShadow: true,
  });
  vipWallMat.emissiveColor = new Color3(0.06, 0.06, 0.095);
  const deskWoodMat = ctx.makeMat("disco-desk-wood", "#3D2218", {
    maxLights: 4,
    specular: 0.18,
  });
  const goldTrimMat = ctx.makeMat("disco-gold-trim", "#E6B838", {
    maxLights: 4,
    specular: 0.68,
    specularPower: 96,
  });
  const groutMat = ctx.makeMat("disco-grout", "#0B0A10", { maxLights: 2, specular: 0.04 });

  // Vivid blooming unlit emissive neon & LED materials (ref-04 #00F5B8 ceiling strips!)
  const neonEmeraldMat = ctx.makeEmissiveMat("disco-neon-emerald", "#00F5B8", 1.0, 1.65);
  const neonCyanMat = ctx.makeEmissiveMat("disco-neon-cyan", "#00E5FF", 1.0, 1.52);
  const neonMagentaMat = ctx.makeEmissiveMat("disco-neon-magenta", "#FF44CC", 1.0, 1.48);
  const neonYellowMat = ctx.makeEmissiveMat("disco-neon-yellow", "#FFE620", 1.0, 1.42);
  const neonRedMat = ctx.makeEmissiveMat("disco-neon-red", "#FF2A3C", 1.0, 1.4);
  const warmAmberMat = ctx.makeEmissiveMat("disco-lamp-amber", "#FFBC48", 1.0, 1.45);

  // Ultra-soft alpha-faded volumetric club shafts (alpha <= 0.11, smooth gradient texture!)
  const shaftMagentaMat = ctx.makeVolumetricShaftMat("disco-shaft-magenta", "#FF44CC", 0.085);
  const shaftGreenMat = ctx.makeVolumetricShaftMat("disco-shaft-green", "#00FF66", 0.08);
  const shaftCyanMat = ctx.makeVolumetricShaftMat("disco-shaft-cyan", "#00E5FF", 0.085);

  // 4 animated LED dance floor materials: multiply frosted bezel texture via diffuseTexture
  // (NEVER emissiveTexture, which ADDS white across the tile in Babylon StandardMaterial!)
  const ledTileTex = ctx.createDiscoLedTileTexture("tex-disco-led-tile");
  const tileRing0Mat = ctx.makeEmissiveMat("disco-led-ring-0", "#381E18", 1.0, 0.85);
  const tileRing1Mat = ctx.makeEmissiveMat("disco-led-ring-1", "#00D8FE", 1.0, 1.18);
  const tileRing2Mat = ctx.makeEmissiveMat("disco-led-ring-2", "#F7EA00", 1.0, 1.14);
  const tileRing3Mat = ctx.makeEmissiveMat("disco-led-ring-3", "#221626", 1.0, 0.75);
  for (const rm of [tileRing0Mat, tileRing1Mat, tileRing2Mat, tileRing3Mat]) {
    rm.emissiveTexture = null;
    if (ledTileTex) {
      rm.diffuseTexture = ledTileTex;
    }
    ctx.markAnimatedMaterial(rm);
  }

  // ---- 1. Main Club Floor + Burgundy Perimeter Runner (kept sole box -> preserves "disco-main-floor"!) ----
  ctx.addStaticBox(
    "disco-main-floor",
    mainW + 0.4,
    0.14,
    mainD + 0.4,
    0,
    -0.07,
    0,
    floorSurroundMat,
  );
  ctx.addStaticBox("disco-east-runner", 6.2, 0.004, 16.4, 8.6, 0.001, 0, floorCarpetPlumMat);
  ctx.addFloorWallAoPerimeter("disco-main", -12.0, 12.0, -9.0, 9.0, 0.24, "#0C0A12", 0.45);

  // ---- 2. Signature 8x8 Animated Glowing Cyan & Yellow LED Dance Floor + Warm Dark-Wood Border (ref-04!) ----
  ctx.addStaticBox("disco-dance-wood-apron", 11.1, 0.005, 11.1, 0, 0.0002, 0, danceWoodBorderMat);
  ctx.addStaticBox("disco-dance-frame", 10.0, 0.006, 10.0, 0, 0.0008, 0, chromeMat);
  ctx.addStaticBox("disco-dance-grout", 9.72, 0.006, 9.72, 0, 0.0014, 0, groutMat);

  const ringCoords: [number, number][][] = [[], [], [], []];
  const tileSize = 1.2;
  for (let r = 0; r < 8; r += 1) {
    for (let c = 0; c < 8; c += 1) {
      const distFromEdge = Math.min(r, c, 7 - r, 7 - c);
      const bucket = ringCoords[Math.min(3, distFromEdge)];
      if (!bucket) continue;
      const tx = -4.8 + (c + 0.5) * tileSize;
      const tz = -4.8 + (r + 0.5) * tileSize;
      bucket.push([tx, tz]);
    }
  }

  const ringMats: readonly StandardMaterial[] = [
    tileRing0Mat,
    tileRing1Mat,
    tileRing2Mat,
    tileRing3Mat,
  ];
  for (let ri = 0; ri < ringCoords.length; ri += 1) {
    const coords = ringCoords[ri];
    const mat = ringMats[ri];
    if (!coords || !mat || coords.length === 0) continue;
    const proto = CreateBox(
      `disco-floor-ring-${String(ri)}`,
      { width: 1.12, height: 0.004, depth: 1.12 },
      scene,
    );
    proto.material = mat;
    proto.isPickable = false;
    const buf = new Float32Array(coords.length * 16);
    for (let i = 0; i < coords.length; i += 1) {
      const pair = coords[i];
      if (!pair) continue;
      Matrix.TranslationToRef(pair[0], 0.003, pair[1], SCRATCH_MATRIX);
      SCRATCH_MATRIX.copyToArray(buf, i * 16);
    }
    proto.thinInstanceSetBuffer("matrix", buf, 16, true);
    proto.freezeWorldMatrix();
    ctx.trackMesh(proto);
  }

  // Dynamic upward LED floor bounce light pulsing cyan/yellow in sync with the dance floor;
  // yields automatically whenever both transient FX lights are active so scene lights stay <= 6
  const floorBounceLight = new PointLight("disco-led-bounce-light", new Vector3(0, 0.55, 0), scene);
  floorBounceLight.diffuse = DISCO_BOUNCE_CYAN.clone();
  floorBounceLight.specular = DISCO_BOUNCE_CYAN.clone();
  floorBounceLight.intensity = 0.95;
  floorBounceLight.range = 12.5;
  ctx.trackYieldableLight(floorBounceLight);

  // Smooth 120 BPM animated LED floor cycling (strictly deterministic at animTime === 0 -> ref-04!)
  ctx.addUpdater((animTime) => {
    if (animTime <= 0.0001) {
      tileRing0Mat.emissiveColor.copyFrom(DISCO_BORDER_BASE);
      tileRing1Mat.emissiveColor.copyFrom(DISCO_CYAN);
      tileRing2Mat.emissiveColor.copyFrom(DISCO_YELLOW);
      tileRing3Mat.emissiveColor.copyFrom(DISCO_CENTER_DARK);
      floorBounceLight.diffuse.copyFrom(DISCO_BOUNCE_CYAN);
      return;
    }
    const beatPhase = animTime * Math.PI * 2;
    const pulse = 0.5 + 0.5 * Math.sin(beatPhase);
    const slowCycle = 0.5 + 0.5 * Math.sin(animTime * 0.85);
    const altCycle = 0.5 + 0.5 * Math.cos(animTime * 0.85);

    Color3.LerpToRef(
      DISCO_BORDER_BASE,
      DISCO_BORDER_PULSE,
      pulse * 0.65,
      tileRing0Mat.emissiveColor,
    );
    Color3.LerpToRef(DISCO_CYAN, DISCO_EMERALD, slowCycle * 0.35, tileRing1Mat.emissiveColor);
    Color3.LerpToRef(DISCO_YELLOW, DISCO_CYAN, altCycle * 0.25, tileRing2Mat.emissiveColor);
    Color3.LerpToRef(DISCO_CENTER_DARK, DISCO_MAGENTA, pulse * 0.7, tileRing3Mat.emissiveColor);
    Color3.LerpToRef(
      DISCO_BOUNCE_CYAN,
      DISCO_BOUNCE_YELLOW,
      pulse * 0.45,
      floorBounceLight.diffuse,
    );
  });

  // ---- 3. Dark Matte Acoustic Perimeter Walls & Recessed Coffered Ceiling (ZERO wall flecks!) ----
  ctx.addStaticBox(
    "disco-wall-s",
    mainW + 0.8,
    ceilY + 0.4,
    0.4,
    0,
    ceilY * 0.5,
    -9.2,
    wallDarkMat,
  );
  ctx.addStaticBox(
    "disco-wall-w",
    0.4,
    ceilY + 0.4,
    mainD + 0.8,
    -12.2,
    ceilY * 0.5,
    0,
    wallDarkMat,
  );
  ctx.addStaticBox(
    "disco-wall-e",
    0.4,
    ceilY + 0.4,
    mainD + 0.8,
    12.2,
    ceilY * 0.5,
    0,
    wallDarkMat,
  );

  // North partition split around VIP Office double doorway (X: -1.6..1.6, H: 2.7)
  ctx.addStaticBox("disco-wall-nw", 10.8, ceilY + 0.4, 0.35, -7.0, ceilY * 0.5, 9.175, wallDarkMat);
  ctx.addStaticBox("disco-wall-ne", 10.8, ceilY + 0.4, 0.35, 7.0, ceilY * 0.5, 9.175, wallDarkMat);
  ctx.addStaticBox(
    "disco-wall-lintel",
    3.3,
    ceilY - 2.5,
    0.35,
    0,
    2.7 + (ceilY - 2.5) * 0.5,
    9.175,
    wallDarkMat,
  );

  // Dark acoustic ceiling + recessed coffer panels (ref-04 top!)
  ctx.addStaticBox("disco-ceiling", mainW + 0.6, 0.2, mainD + 0.6, 0, ceilY + 0.1, 0, ceilMat);
  for (const cx of [-6.0, 0.0, 6.0]) {
    for (const cz of [-4.5, 4.5]) {
      ctx.addStaticBox(
        `disco-coffer-${String(cx)}-${String(cz)}`,
        4.8,
        0.16,
        5.4,
        cx,
        ceilY - 0.07,
        cz,
        ceilCofferMat,
      );
    }
  }

  // Wall acoustic ribs + subtle emerald/cyan wall accents + warm amber wall sconces (ref-04 left!)
  for (const wx of [-9.5, -4.5, 4.5, 9.5]) {
    ctx.addStaticBox(`disco-wpanel-s-${String(wx)}`, 2.2, 4.2, 0.08, wx, 2.4, -8.96, wallPanelMat);
    ctx.addStaticBox(
      `disco-wneon-s-${String(wx)}`,
      0.06,
      3.6,
      0.05,
      wx,
      2.5,
      -8.91,
      neonEmeraldMat,
    );
  }
  for (const wz of [-6.0, 0.0, 6.0]) {
    ctx.addStaticBox(`disco-wneon-e-${String(wz)}`, 0.05, 2.8, 0.06, 11.92, 4.6, wz, neonCyanMat);
  }
  // Warm amber West wall sconces (visible left-midground in ref-04!)
  for (const [idx, sz] of [
    [0, -5.6],
    [1, 5.4],
  ] as const) {
    ctx.addStaticBox(
      `disco-sconce-w-${String(idx)}`,
      0.12,
      0.24,
      0.42,
      -11.9,
      2.4,
      sz,
      warmAmberMat,
    );
    ctx.addFlareBillboard(
      `disco-sconce-flare-${String(idx)}`,
      "#FFBC48",
      -11.78,
      2.4,
      sz,
      0.52,
      0.58,
      1.0,
    );
  }

  // South club entrance doors + EXIT sign
  ctx.addStaticBox("disco-south-door-frame", 2.9, 2.55, 0.14, 0, 1.275, -8.92, darkMetalMat);
  ctx.addStaticBox("disco-south-exit", 0.78, 0.24, 0.08, 0, 2.82, -8.9, neonRedMat);

  // ---- 4. Vivid Blooming Emerald-Cyan Ceiling Neon Tube Strips (#00F5B8 — ref-04 & ref-10!) ----
  ctx.addStaticBox("disco-cneon-n", 20.6, 0.08, 0.1, 0, ceilY - 0.12, 7.6, neonEmeraldMat);
  ctx.addStaticBox("disco-cneon-s", 20.6, 0.08, 0.1, 0, ceilY - 0.12, -7.6, neonEmeraldMat);
  ctx.addStaticBox("disco-cneon-w", 0.1, 0.08, 15.2, -10.3, ceilY - 0.12, 0, neonEmeraldMat);
  ctx.addStaticBox("disco-cneon-e", 0.1, 0.08, 15.2, 10.3, ceilY - 0.12, 0, neonEmeraldMat);
  // Inner ceiling emerald neon frame framing the dancefloor coffer
  ctx.addStaticBox("disco-cneon-in-n", 11.2, 0.08, 0.1, 0, ceilY - 0.14, 4.8, neonEmeraldMat);
  ctx.addStaticBox("disco-cneon-in-s", 11.2, 0.08, 0.1, 0, ceilY - 0.14, -4.8, neonEmeraldMat);
  ctx.addStaticBox("disco-cneon-in-w", 0.1, 0.08, 9.6, -5.6, ceilY - 0.14, 0, neonEmeraldMat);
  ctx.addStaticBox("disco-cneon-in-e", 0.1, 0.08, 9.6, 5.6, ceilY - 0.14, 0, neonEmeraldMat);
  // Diagonal / cross emerald coffer accent bars
  ctx.addStaticBox(
    "disco-cneon-cross-w",
    4.4,
    0.07,
    0.09,
    -7.9,
    ceilY - 0.14,
    -1.8,
    neonEmeraldMat,
  );
  ctx.addStaticBox("disco-cneon-cross-e", 4.4, 0.07, 0.09, 7.9, ceilY - 0.14, -1.8, neonEmeraldMat);
  ctx.addStaticBox(
    "disco-cneon-cross-nw",
    4.4,
    0.07,
    0.09,
    -7.9,
    ceilY - 0.14,
    3.2,
    neonEmeraldMat,
  );
  ctx.addStaticBox("disco-cneon-cross-ne", 4.4, 0.07, 0.09, 7.9, ceilY - 0.14, 3.2, neonEmeraldMat);

  // ---- 5. Overhead Silver Open-Lattice Box Trusses + Pin-Spot Flares & Light Shafts (ref-04 & ref-10!) ----
  const trussY = 5.22;
  const trussRibXforms: ThinTransform[] = [];
  const trussDiagXforms: ThinTransform[] = [];
  const buildSilverTruss = (id: string, x0: number, z0: number, x1: number, z1: number): void => {
    const dx = x1 - x0;
    const dz = z1 - z0;
    const len = Math.hypot(dx, dz);
    const cx = (x0 + x1) * 0.5;
    const cz = (z0 + z1) * 0.5;
    const alongX = Math.abs(dx) >= Math.abs(dz);
    const w = alongX ? len : 0.055;
    const d = alongX ? 0.055 : len;
    // 4 silver aluminum box-truss chords
    for (const dy of [-0.14, 0.14]) {
      for (const side of [-0.14, 0.14]) {
        ctx.addStaticBox(
          `${id}-ch-${String(dy)}-${String(side)}`,
          w,
          0.045,
          d,
          alongX ? cx : cx + side,
          trussY + dy,
          alongX ? cz + side : cz,
          silverTrussMat,
        );
      }
    }
    // Open-lattice vertical + diagonal cross-webbing ribs (ThinInstance!)
    const ribs = Math.max(4, Math.floor(len / 0.78));
    for (let i = 0; i <= ribs; i += 1) {
      const t = i / ribs;
      const rx = x0 + dx * t;
      const rz = z0 + dz * t;
      trussRibXforms.push({ x: rx, y: trussY, z: rz, rotY: alongX ? 0 : Math.PI * 0.5 });
      if (i < ribs) {
        const tMid = (i + 0.5) / ribs;
        const mx = x0 + dx * tMid;
        const mz = z0 + dz * tMid;
        const sign = i % 2 === 0 ? 1 : -1;
        trussDiagXforms.push({
          x: mx,
          y: trussY,
          z: mz,
          rotX: 0,
          rotY: alongX ? 0 : Math.PI * 0.5,
          rotZ: sign * 0.65,
        });
      }
    }
  };

  buildSilverTruss("disco-truss-n", -11.4, 4.6, 11.4, 4.6);
  buildSilverTruss("disco-truss-s", -11.4, -4.6, 11.4, -4.6);
  buildSilverTruss("disco-truss-c", -5.0, 0.0, 5.0, 0.0);
  buildSilverTruss("disco-truss-w", -5.0, -4.6, -5.0, 4.6);
  buildSilverTruss("disco-truss-e", 5.0, -4.6, 5.0, 4.6);
  ctx.addThinInstanceBoxes(
    "disco-truss-rib-proto",
    0.035,
    0.28,
    0.28,
    silverTrussMat,
    trussRibXforms,
  );
  ctx.addThinInstanceBoxes(
    "disco-truss-diag-proto",
    0.36,
    0.03,
    0.03,
    silverTrussMat,
    trussDiagXforms,
  );

  // Truss-mounted spotlight cans with glowing lenses, starburst flares & volumetric club shafts
  const spotSpecs: readonly {
    readonly x: number;
    readonly z: number;
    readonly mat: StandardMaterial;
    readonly flareHex: string;
    readonly shaftMat: StandardMaterial | null;
    readonly tiltX: number;
    readonly tiltZ: number;
  }[] = [
    {
      x: -4.6,
      z: -4.6,
      mat: neonCyanMat,
      flareHex: "#5CF4FF",
      shaftMat: shaftCyanMat,
      tiltX: -0.26,
      tiltZ: 0.26,
    },
    {
      x: 4.6,
      z: -4.6,
      mat: neonMagentaMat,
      flareHex: "#FF44CC",
      shaftMat: shaftMagentaMat,
      tiltX: -0.26,
      tiltZ: -0.26,
    },
    {
      x: -4.6,
      z: 4.6,
      mat: neonEmeraldMat,
      flareHex: "#00FF55",
      shaftMat: shaftGreenMat,
      tiltX: 0.26,
      tiltZ: 0.26,
    },
    { x: 4.6, z: 4.6, mat: neonYellowMat, flareHex: "#FFE866", shaftMat: null, tiltX: 0, tiltZ: 0 },
    { x: 0.0, z: -4.6, mat: neonCyanMat, flareHex: "#CFFBFF", shaftMat: null, tiltX: 0, tiltZ: 0 },
    {
      x: 0.0,
      z: 4.6,
      mat: neonMagentaMat,
      flareHex: "#FF55DD",
      shaftMat: shaftMagentaMat,
      tiltX: 0.22,
      tiltZ: 0,
    },
  ];
  for (let i = 0; i < spotSpecs.length; i += 1) {
    const sp = spotSpecs[i];
    if (!sp) continue;
    ctx.addStaticBox(
      `disco-spot-can-${String(i)}`,
      0.24,
      0.24,
      0.3,
      sp.x,
      trussY - 0.26,
      sp.z,
      darkMetalMat,
    );
    ctx.addStaticBox(
      `disco-spot-lens-${String(i)}`,
      0.18,
      0.16,
      0.08,
      sp.x,
      trussY - 0.34,
      sp.z,
      sp.mat,
    );
    ctx.addFlareBillboard(
      `disco-spot-flare-${String(i)}`,
      sp.flareHex,
      sp.x,
      trussY - 0.38,
      sp.z,
      0.78,
      0.74,
      1.1,
    );
    if (sp.shaftMat) {
      ctx.addVolumetricCone(
        `disco-spot-shaft-${String(i)}`,
        0.24,
        2.25,
        4.6,
        sp.x * 0.72,
        trussY - 2.5,
        sp.z * 0.72,
        sp.shaftMat,
        sp.tiltX,
        0,
        sp.tiltZ,
        12,
      );
    }
  }

  // ---- 6. Spinning Mirror Disco Ball (Center Truss — ZERO floating wall flecks!) ----
  ctx.addStaticBox("disco-ball-rod", 0.05, 0.62, 0.05, 0, 5.15, 0, chromeMat);
  const discoBallRoot = ctx.addStaticPropSlot(
    "disco-ball-center",
    "disco-ball",
    0,
    4.65,
    0,
    0,
    (p) => {
      const core = CreateBox(
        "disco-ball-fb-core",
        { width: 0.76, height: 0.76, depth: 0.76 },
        scene,
      );
      core.parent = p;
      core.material = chromeMat;
      core.isPickable = false;
      ctx.trackMesh(core);
      const band1 = CreateBox(
        "disco-ball-fb-b1",
        { width: 0.82, height: 0.16, depth: 0.82 },
        scene,
      );
      band1.parent = p;
      band1.rotation.y = Math.PI * 0.25;
      band1.material = neonCyanMat;
      band1.isPickable = false;
      ctx.trackMesh(band1);
      const band2 = CreateBox(
        "disco-ball-fb-b2",
        { width: 0.56, height: 0.82, depth: 0.56 },
        scene,
      );
      band2.parent = p;
      band2.rotation.y = Math.PI * 0.25;
      band2.material = neonMagentaMat;
      band2.isPickable = false;
      ctx.trackMesh(band2);
    },
    false, // rotates dynamically!
  );

  // Crisp specular mirror-ball crown glints catching truss pin-spots (ref-04!)
  ctx.addFlareBillboard("disco-ball-glint", "#E8FCFF", 0.34, 4.9, -0.24, 0.82, 0.78, 1.38);
  ctx.addFlareBillboard("disco-ball-glint-2", "#CFF4FF", -0.32, 4.5, -0.34, 0.64, 0.62, 1.24);

  ctx.addUpdater((animTime) => {
    discoBallRoot.rotation.y = animTime * 0.65;
  });

  // ---- 7. Vertical Cyan Neon Columns / Balcony Support Pillars ----
  const discoPillars: readonly { readonly x: number; readonly z: number; readonly h: number }[] = [
    { x: -8.8, z: -4.5, h: ceilY },
    { x: -8.8, z: 4.5, h: ceilY },
    { x: 8.4, z: -2.0, h: mezzY },
    { x: 8.4, z: 5.0, h: mezzY },
  ];
  for (let i = 0; i < discoPillars.length; i += 1) {
    const p = discoPillars[i];
    if (!p) continue;
    ctx.addStaticBox(`disco-pillar-${String(i)}`, 0.3, p.h, 0.3, p.x, p.h * 0.5, p.z, darkMetalMat);
    const faceSign = p.x < 0 ? 1 : -1;
    ctx.addStaticBox(
      `disco-pillar-neon-${String(i)}`,
      0.07,
      p.h - 0.3,
      0.08,
      p.x + faceSign * 0.16,
      p.h * 0.5,
      p.z,
      neonCyanMat,
    );
  }

  // ---- 8. Elevated NE DJ Booth (Clean single DJ booth — doubled static speakers REMOVED!) ----
  ctx.addStaticBox("disco-dj-stage", 4.8, 0.72, 3.2, 5.4, 0.36, 7.2, darkMetalMat);
  ctx.addStaticBox("disco-dj-stage-trim-s", 4.86, 0.07, 0.06, 5.4, 0.7, 5.58, neonCyanMat);
  ctx.addStaticBox("disco-dj-stage-trim-w", 0.06, 0.07, 3.26, 2.98, 0.7, 7.2, neonEmeraldMat);
  ctx.addStaticBox("disco-dj-step", 1.8, 0.36, 0.34, 5.4, 0.18, 5.43, wallPanelMat);

  ctx.addStaticPropSlot(
    "disco-dj-booth-main",
    "dj-booth",
    5.4,
    0.72,
    6.6,
    Math.PI,
    (p) => {
      const desk = CreateBox("dj-fb-desk", { width: 1.56, height: 1.06, depth: 0.78 }, scene);
      desk.parent = p;
      desk.position.y = 0.53;
      desk.material = darkMetalMat;
      desk.isPickable = false;
      ctx.trackMesh(desk);
      const strip = CreateBox("dj-fb-neon", { width: 1.44, height: 0.09, depth: 0.05 }, scene);
      strip.parent = p;
      strip.position.set(0, 0.94, 0.41);
      strip.material = neonCyanMat;
      strip.isPickable = false;
      ctx.trackMesh(strip);
      // Fallback-only speaker towers (auto-disposed when dj-booth.glb loads its own twin speakers!)
      for (const sx of [-1.0, 1.0]) {
        const spk = CreateBox(
          `dj-fb-spk-${String(sx)}`,
          { width: 0.42, height: 1.52, depth: 0.46 },
          scene,
        );
        spk.parent = p;
        spk.position.set(sx, 0.76, 0.04);
        spk.material = darkMetalMat;
        spk.isPickable = false;
        ctx.trackMesh(spk);
      }
    },
    true,
    { castsShadow: true, receivesShadow: true },
  );

  // ---- 9. West Neon Cocktail Bar + Back-Bar Liquor Racks + Cocktail Glassware ----
  ctx.addStaticBox("disco-bar-body", 0.74, 1.02, 6.12, -8.6, 0.51, 0.0, barLacquerMat);
  ctx.addStaticBox("disco-bar-top", 0.84, 0.1, 6.26, -8.6, 1.07, 0.0, barTopMat);
  ctx.addStaticBox("disco-bar-neon-top", 0.05, 0.06, 6.1, -8.19, 0.98, 0.0, neonCyanMat);
  ctx.addStaticBox("disco-bar-neon-bot", 0.05, 0.06, 6.1, -8.19, 0.12, 0.0, neonMagentaMat);
  ctx.addStaticBox("disco-bar-footrail", 0.06, 0.06, 6.0, -8.06, 0.2, 0.0, chromeMat);
  ctx.addStaticBox("disco-backbar-base", 0.68, 0.92, 6.8, -11.66, 0.46, -0.2, barLacquerMat);
  ctx.addStaticBox("disco-backbar-neon-1", 0.05, 0.05, 6.4, -11.3, 0.92, -0.2, neonCyanMat);

  // Two stocked Liquor Racks perched cleanly atop West back-bar base
  for (const [idx, rz] of [
    [0, -1.55],
    [1, 0.95],
  ] as const) {
    ctx.addStaticPropSlot(
      `disco-liquor-rack-${String(idx)}`,
      "liquor-rack",
      -11.78,
      0.92,
      rz,
      Math.PI * 0.5,
      (p) => {
        const cab = CreateBox(
          `disco-lr-fb-${String(idx)}`,
          { width: 1.65, height: 1.48, depth: 0.34 },
          scene,
        );
        cab.parent = p;
        cab.position.y = 0.74;
        cab.material = barLacquerMat;
        cab.isPickable = false;
        ctx.trackMesh(cab);
      },
      true,
    );
  }

  // Thin-instanced cocktail bar & lounge glassware (1 draw call instead of ~24!)
  const discoGlassMat = ctx.makeMat("disco-glass-fb", "#DCECF2", {
    maxLights: 4,
    specular: 0.52,
    specularPower: 72,
  });
  const discoDrinks: readonly (readonly [number, number, number, number])[] = [
    [-8.58, 1.12, -1.65, 0.4],
    [-8.62, 1.12, 0.05, 1.9],
    [-8.58, 1.12, 1.72, -0.7],
    [-10.05, 0.68, -5.55, 0.9],
    [6.55, 0.68, -5.95, 2.2],
    [-9.15, 0.68, 5.55, -0.5],
    [10.85, mezzY + 0.8, 1.35, 1.1],
    [10.95, mezzY + 0.8, 3.05, -1.3],
  ];
  const drinkXforms: ThinTransform[] = [];
  for (let i = 0; i < discoDrinks.length; i += 1) {
    const dr = discoDrinks[i];
    if (!dr) continue;
    drinkXforms.push({ x: dr[0], y: dr[1] + 0.075, z: dr[2], rotY: dr[3] });
  }
  ctx.addThinInstanceCylinders("disco-drink-proto", 0.09, 0.15, 7, discoGlassMat, drinkXforms);

  // ---- 10. Retro 70s Velvet VIP Lounge Sofas, Cocktail Tables & Velvet Rope Stanchions ----
  const buildDiscoSofa = (
    id: string,
    minX: number,
    maxX: number,
    minZ: number,
    maxZ: number,
    backSide: "south" | "north",
    mat: StandardMaterial,
  ): void => {
    const w = maxX - minX;
    const d = maxZ - minZ;
    const cx = (minX + maxX) * 0.5;
    const cz = (minZ + maxZ) * 0.5;
    ctx.addStaticBox(`${id}-seat`, w, 0.42, d, cx, 0.21, cz, mat);
    const backZ = backSide === "south" ? minZ + 0.16 : maxZ - 0.16;
    ctx.addStaticBox(`${id}-back`, w, 0.74, 0.32, cx, 0.37, backZ, mat);
    ctx.addStaticBox(`${id}-arm-w`, 0.24, 0.58, d, minX + 0.12, 0.29, cz, mat);
    ctx.addStaticBox(`${id}-arm-e`, 0.24, 0.58, d, maxX - 0.12, 0.29, cz, mat);
  };

  buildDiscoSofa("disco-sofa-sw", -11.0, -8.6, -8.2, -6.8, "south", sofaOliveMat);
  buildDiscoSofa("disco-sofa-se", 5.8, 8.6, -8.3, -7.1, "south", sofaCrimsonMat);
  buildDiscoSofa("disco-sofa-nw", -11.0, -8.6, 6.6, 8.0, "north", sofaOliveMat);

  const buildDiscoTable = (
    id: string,
    minX: number,
    maxX: number,
    minZ: number,
    maxZ: number,
    baseY: number,
    h: number,
  ): void => {
    const w = maxX - minX;
    const d = maxZ - minZ;
    const cx = (minX + maxX) * 0.5;
    const cz = (minZ + maxZ) * 0.5;
    ctx.addStaticBox(`${id}-top`, w, 0.08, d, cx, baseY + h - 0.04, cz, tableGlassMat);
    ctx.addStaticBox(`${id}-rim`, w + 0.04, 0.04, d + 0.04, cx, baseY + h - 0.08, cz, chromeMat);
    ctx.addStaticBox(
      `${id}-ped`,
      0.22,
      h - 0.08,
      0.22,
      cx,
      baseY + (h - 0.08) * 0.5,
      cz,
      chromeMat,
    );
  };

  buildDiscoTable("disco-table-sw", -10.4, -8.8, -6.1, -5.2, 0, 0.68);
  buildDiscoTable("disco-table-se", 6.2, 7.8, -6.5, -5.6, 0, 0.68);
  buildDiscoTable("disco-table-nw", -10.4, -8.8, 5.2, 6.1, 0, 0.68);
  buildDiscoTable("disco-vip-table", 10.4, 11.4, 1.0, 3.4, mezzY, 0.8);

  // VIP velvet rope stanchions (ThinInstance posts + merged ropes!)
  const stanchionBaseXforms: ThinTransform[] = [];
  const stanchionPostXforms: ThinTransform[] = [];
  const addStanchionRun = (id: string, x0: number, z0: number, x1: number, z1: number): void => {
    for (const [px, pz] of [
      [x0, z0],
      [x1, z1],
    ] as const) {
      stanchionBaseXforms.push({ x: px, y: 0.02, z: pz });
      stanchionPostXforms.push({ x: px, y: 0.48, z: pz });
    }
    const len = Math.hypot(x1 - x0, z1 - z0);
    const angle = Math.atan2(x1 - x0, z1 - z0);
    ctx.addStaticBox(
      `${id}-rope`,
      0.045,
      0.045,
      len,
      (x0 + x1) * 0.5,
      0.74,
      (z0 + z1) * 0.5,
      velvetRopeMat,
      0,
      angle,
    );
  };
  addStanchionRun("vip-stanchion-nw", -2.65, 8.65, -1.78, 8.65);
  addStanchionRun("vip-stanchion-ne", 1.78, 8.65, 2.65, 8.65);
  addStanchionRun("vip-stanchion-stairs", 9.25, -7.25, 10.18, -7.25);
  ctx.addThinInstanceBoxes(
    "disco-stanchion-base-proto",
    0.24,
    0.04,
    0.24,
    goldTrimMat,
    stanchionBaseXforms,
  );
  ctx.addThinInstanceBoxes(
    "disco-stanchion-post-proto",
    0.055,
    0.92,
    0.055,
    goldTrimMat,
    stanchionPostXforms,
  );

  // ---- 11. East Elevated VIP Balcony (X: 8.4..12.0, Z: -2.0..5.0, Y = 3.2) + SE Stairs ----
  const deckThick = 0.22;
  const deckY = mezzY - deckThick * 0.5;
  ctx.addStaticBox("disco-vip-deck", 3.6, deckThick, 7.0, 10.2, deckY, 1.5, darkMetalMat);
  ctx.addStaticBox("disco-vip-floor", 3.5, 0.03, 6.9, 10.2, mezzY - 0.015, 1.5, vipCarpetMat);
  ctx.addStaticBox("disco-stair-landing", 3.5, deckThick, 1.0, 10.15, deckY, -2.3, darkMetalMat);
  ctx.addStaticBox("disco-balc-neon-w", 0.06, 0.06, 7.8, 8.38, mezzY - 0.14, 1.1, neonEmeraldMat);
  ctx.addStaticBox("disco-balc-neon-n", 3.6, 0.06, 0.06, 10.2, mezzY - 0.14, 5.02, neonMagentaMat);

  // SE VIP Balcony Stairs (X: 10.4..11.9, Z: -7.2..-2.8, climbing North)
  const stepCount = 14;
  const stairRun = 4.4;
  const stairW = 1.5;
  const stairMidX = 11.15;
  const stepDepthZ = stairRun / stepCount;
  const stepRiseY = mezzY / stepCount;
  for (let s = 0; s < stepCount; s += 1) {
    const sz = -7.2 + (s + 0.5) * stepDepthZ;
    const sy = (s + 1) * stepRiseY;
    ctx.addStaticBox(
      `disco-stair-tread-${String(s)}`,
      stairW,
      0.08,
      stepDepthZ + 0.04,
      stairMidX,
      sy - 0.04,
      sz,
      darkMetalMat,
    );
    ctx.addStaticBox(
      `disco-stair-nose-${String(s)}`,
      stairW - 0.06,
      0.03,
      0.03,
      stairMidX,
      sy - 0.01,
      sz - stepDepthZ * 0.48,
      neonEmeraldMat,
    );
  }
  const strLen = Math.hypot(stairRun, mezzY);
  const strPitch = Math.atan2(mezzY, stairRun);
  for (const sx of [10.44, 11.86]) {
    ctx.addStaticBox(
      `disco-stair-str-${String(sx)}`,
      0.09,
      0.22,
      strLen,
      sx,
      mezzY * 0.5 - 0.06,
      -5.0,
      darkMetalMat,
      -strPitch,
      0,
      0,
    );
  }
  ctx.addStaticBox(
    "disco-stair-rail",
    0.07,
    0.07,
    strLen + 0.15,
    10.44,
    mezzY * 0.5 + 0.9,
    -5.0,
    chromeMat,
    -strPitch,
    0,
    0,
  );
  ctx.addStaticBox("disco-stairs-under", 1.5, 1.25, 2.6, 11.15, 0.625, -3.3, darkMetalMat);

  const addDiscoRail = (id: string, x0: number, z0: number, x1: number, z1: number): void => {
    const dx = x1 - x0;
    const dz = z1 - z0;
    const len = Math.hypot(dx, dz);
    const cx = (x0 + x1) * 0.5;
    const cz = (z0 + z1) * 0.5;
    const alongX = Math.abs(dx) >= Math.abs(dz);
    const w = alongX ? len : 0.07;
    const d = alongX ? 0.07 : len;
    ctx.addStaticBox(`${id}-top`, w, 0.06, d, cx, mezzY + railH - 0.03, cz, chromeMat);
    ctx.addStaticBox(`${id}-mid`, w, 0.045, d, cx, mezzY + railH * 0.52, cz, chromeMat);
    ctx.addStaticBox(`${id}-neon`, w, 0.04, d, cx, mezzY + 0.14, cz, neonMagentaMat);
    const posts = Math.max(2, Math.round(len / 1.8) + 1);
    for (let i = 0; i < posts; i += 1) {
      const t = i / (posts - 1);
      ctx.addStaticBox(
        `${id}-p-${String(i)}`,
        0.07,
        railH,
        0.07,
        x0 + dx * t,
        mezzY + railH * 0.5,
        z0 + dz * t,
        chromeMat,
      );
    }
  };
  addDiscoRail("disco-rail-w", 8.4, -2.8, 8.4, 5.0);
  addDiscoRail("disco-rail-n", 8.4, 5.0, 11.9, 5.0);
  addDiscoRail("disco-rail-s", 8.4, -2.8, 10.35, -2.8);

  // ---- 12. Glowing 1978 Club Neon Wall Signs ----
  ctx.buildSignPanel(
    "disco-sign-studio",
    "STUDIO '78",
    "#00E5FF",
    "#FF38B8",
    0,
    4.15,
    8.92,
    0,
    3.6,
    1.0,
    neonCyanMat,
    "#0D0914",
  );
  ctx.buildSignPanel(
    "disco-sign-vip",
    "VIP LOUNGE",
    "#FF38B8",
    "#FFE620",
    11.88,
    4.75,
    1.6,
    Math.PI * 0.5,
    3.2,
    0.88,
    neonMagentaMat,
    "#0D0914",
  );
  ctx.buildSignPanel(
    "disco-sign-bar",
    "COCKTAILS",
    "#00FF88",
    "#00E5FF",
    -11.88,
    3.45,
    -0.3,
    -Math.PI * 0.5,
    3.0,
    0.84,
    neonEmeraldMat,
    "#0D0914",
  );

  // ---- 13. North VIP Office (Boss Room: X: -4.5..4.5, Z: 9.0..14.5, Y: 0..3.15) ----
  const offW = 9.0;
  const offD = 5.5;
  const offCz = 11.75;
  const offH = 3.15;
  ctx.addStaticBox(
    "disco-office-floor",
    offW + 0.4,
    0.14,
    offD + 0.4,
    0,
    -0.07,
    offCz,
    vipCarpetMat,
  );
  ctx.addStaticBox(
    "disco-office-ceil",
    offW + 0.4,
    0.18,
    offD + 0.4,
    0,
    offH + 0.09,
    offCz,
    ceilMat,
  );
  ctx.addStaticBox(
    "disco-office-wall-n",
    offW + 0.6,
    offH + 0.2,
    0.35,
    0,
    offH * 0.5,
    14.675,
    vipWallMat,
  );
  ctx.addStaticBox(
    "disco-office-wall-w",
    0.35,
    offH + 0.2,
    offD + 0.6,
    -4.675,
    offH * 0.5,
    offCz,
    vipWallMat,
  );
  ctx.addStaticBox(
    "disco-office-wall-e",
    0.35,
    offH + 0.2,
    offD + 0.6,
    4.675,
    offH * 0.5,
    offCz,
    vipWallMat,
  );

  ctx.addStaticBox("disco-off-jamb-l", 0.14, 2.7, 0.38, -1.6, 1.35, 9.17, darkMetalMat);
  ctx.addStaticBox("disco-off-jamb-r", 0.14, 2.7, 0.38, 1.6, 1.35, 9.17, darkMetalMat);
  ctx.addStaticBox("disco-off-head", 3.35, 0.16, 0.4, 0, 2.7, 9.17, neonMagentaMat);
  ctx.addStaticBox(
    "disco-off-door-l",
    1.32,
    2.52,
    0.08,
    -1.96,
    1.26,
    9.76,
    barLacquerMat,
    0,
    1.05,
    0,
  );
  ctx.addStaticBox(
    "disco-off-door-r",
    1.32,
    2.52,
    0.08,
    1.96,
    1.26,
    9.76,
    barLacquerMat,
    0,
    -1.05,
    0,
  );

  ctx.addStaticBox("disco-off-lamp-1", 1.1, 0.06, 0.45, -1.6, offH - 0.04, 11.8, warmAmberMat);
  ctx.addStaticBox("disco-off-lamp-2", 1.1, 0.06, 0.45, 1.6, offH - 0.04, 11.8, warmAmberMat);

  ctx.addStaticBox("disco-desk-body", 3.5, 0.74, 0.92, -0.6, 0.37, 13.3, deskWoodMat);
  ctx.addStaticBox("disco-desk-top", 3.64, 0.08, 1.04, -0.6, 0.78, 13.3, barTopMat);
  ctx.addStaticBox("disco-desk-trim", 3.4, 0.06, 0.05, -0.6, 0.7, 12.82, goldTrimMat);
  ctx.addStaticBox("disco-trophy-plaque", 0.08, 0.9, 1.3, 4.44, 1.15, 11.4, goldTrimMat);
}

// ============================================================================
// LEVEL 3 — THE PRISON (October 1994, Cellblock 94 — ref-07)
// ============================================================================

function buildPrisonEnvironment(ctx: LevelBuilderContext): void {
  const { scene } = ctx;
  const mainW = 26.0;
  const mainD = 20.0;
  const ceilY = 7.0;
  const mezzY = 3.2;
  const railH = 0.98;

  // Crisp, brightly lit institutional air (zero haze, ref-07!)
  ctx.clearAtmosphericFog();

  // Signature ref-07 Institutional Palette with Sleek Matte Surfaces (main surfaces maxLights: 6!)
  const mustardWallMat = ctx.makeMat("prison-wall-mustard", "#CFA038", {
    maxLights: 6,
    specular: 0.04,
    specularPower: 16,
    receivesShadow: true,
  });
  ctx.attachSurfaceTexture(
    mustardWallMat,
    ctx.createBrickOrBlockTexture("tex-prison-ochre-block", "#CFA038", "#B2862A", 3101, 4, 8, 8),
    2.4,
  );

  const baseTrimMat = ctx.makeMat("prison-base-trim", "#524E44", {
    maxLights: 4,
    specular: 0.05,
  });

  const creamFloorMat = ctx.makeMat("prison-floor-cream", "#E2D8C2", {
    maxLights: 6,
    specular: 0.05,
    specularPower: 16,
    receivesShadow: true,
  });
  ctx.attachSurfaceTexture(
    creamFloorMat,
    ctx.createTerrazzoTileTexture("tex-prison-cream-tile", "#E2D8C2", "#CEC3AC", 3102, 4),
    2.6,
  );

  const sageSlabMat = ctx.makeMat("prison-floor-sage", "#86A88A", {
    maxLights: 6,
    specular: 0.05,
    specularPower: 16,
    receivesShadow: true,
  });
  ctx.attachSurfaceTexture(
    sageSlabMat,
    ctx.createTerrazzoTileTexture("tex-prison-sage-terrazzo", "#86A88A", "#729276", 3103, 4),
    2.4,
  );

  const weightMatMat = ctx.makeMat("prison-floor-weight", "#26282E", {
    maxLights: 6,
    specular: 0.04,
    specularPower: 14,
    receivesShadow: true,
  });
  ctx.attachSurfaceTexture(
    weightMatMat,
    ctx.createConcreteTexture("tex-prison-rubber-mat", "#26282E", 3104, 8, true),
    1.8,
  );

  // Kept material name "prison-yellow-line" -> merges into "static-batch-prison-yellow-line"!
  const yellowLineMat = ctx.makeMat("prison-yellow-line", "#ECC920", {
    maxLights: 6,
    specular: 0.08,
    receivesShadow: true,
  });
  yellowLineMat.emissiveColor = new Color3(0.3, 0.25, 0.02);

  // BRIGHT institutional ceiling with warm-neutral sunlight/fluorescent bounce
  const ceilMat = ctx.makeMat("prison-ceil", "#D2D2CC", {
    maxLights: 2,
    specular: 0.04,
  });
  ceilMat.emissiveColor = Color3.FromHexString("#66645E");
  ctx.attachSurfaceTexture(
    ceilMat,
    ctx.createTerrazzoTileTexture("tex-prison-ceil-panel", "#D2D2CC", "#BEBDB6", 3105, 4),
    3.2,
  );

  const ceilBeamMat = ctx.makeMat("prison-ceil-beam", "#5E6468", {
    maxLights: 2,
    specular: 0.14,
  });
  ceilBeamMat.emissiveColor = Color3.FromHexString("#282B2D");

  const steelTealMat = ctx.makeMat("prison-steel-teal", "#2A363C", {
    maxLights: 6,
    specular: 0.26,
    specularPower: 48,
    castsShadow: true,
    receivesShadow: true,
  });
  const steelTreadMat = ctx.makeMat("prison-steel-tread", "#5A646B", {
    maxLights: 6,
    specular: 0.22,
    specularPower: 42,
    receivesShadow: true,
  });
  const cellBarMat = ctx.makeMat("prison-cell-bar", "#1E282C", {
    maxLights: 4,
    specular: 0.34,
    specularPower: 52,
  });
  const cellConcreteMat = ctx.makeMat("prison-cell-concrete", "#74787B", {
    maxLights: 3,
    specular: 0.05,
  });
  const cellBeddingMat = ctx.makeMat("prison-cell-bedding", "#C8C6BE", {
    maxLights: 3,
    specular: 0.04,
  });
  const terracottaMat = ctx.makeMat("prison-terracotta", "#BD592F", {
    maxLights: 6,
    specular: 0.12,
    receivesShadow: true,
    castsShadow: true,
  });
  const stainlessMat = ctx.makeMat("prison-stainless", "#C2CACF", {
    maxLights: 6,
    specular: 0.62,
    specularPower: 92,
    receivesShadow: true,
  });
  ctx.attachSurfaceTexture(
    stainlessMat,
    ctx.createBrushedMetalTexture("tex-prison-stainless", "#C2CACF", 3106),
    1.2,
  );

  const chromeMat = ctx.makeMat("prison-chrome", "#D4DCE2", {
    maxLights: 4,
    specular: 0.72,
    specularPower: 104,
  });
  const tableTopFallbackMat = ctx.makeMat("prison-tbl-top", "#8E9498", {
    maxLights: 6,
    specular: 0.14,
    receivesShadow: true,
  });
  const benchPadMat = ctx.makeMat("prison-bench-pad", "#1D2024", {
    maxLights: 4,
    specular: 0.1,
    castsShadow: true,
  });
  const kitchenWallMat = ctx.makeMat("prison-kitchen-wall", "#DAD7CC", {
    maxLights: 6,
    specular: 0.08,
    receivesShadow: true,
  });
  ctx.attachSurfaceTexture(
    kitchenWallMat,
    ctx.createTerrazzoTileTexture("tex-prison-kitchen-tile", "#DAD7CC", "#C6C2B6", 3107, 4),
    1.6,
  );

  const kitchenFloorMat = ctx.makeMat("prison-kitchen-floor", "#C4BFB2", {
    maxLights: 6,
    specular: 0.06,
    receivesShadow: true,
  });
  ctx.attachSurfaceTexture(
    kitchenFloorMat,
    ctx.createTerrazzoTileTexture("tex-prison-kitchen-floor", "#C4BFB2", "#B0ABA0", 3108, 4),
    2.2,
  );

  const ironPlateMat = ctx.makeMat("prison-iron-plate", "#2B2E33", {
    maxLights: 4,
    specular: 0.32,
  });
  const trayPlasticMat = ctx.makeMat("prison-tray-plastic", "#A4A8AC", {
    maxLights: 3,
    specular: 0.18,
  });
  const trayCupMat = ctx.makeMat("prison-tray-cup", "#D8822A", {
    maxLights: 3,
    specular: 0.18,
  });
  const trayFoodMat = ctx.makeMat("prison-tray-food", "#98744A", {
    maxLights: 3,
    specular: 0.08,
  });

  // Translucent sneeze guard & security office glass
  const sneezeGlassMat = ctx.makeMat("prison-sneeze-glass", "#D2E8F0", 2);
  sneezeGlassMat.alpha = 0.36;

  // Bright bloom-ready warm institutional fluorescent fixtures + security office backdrop
  const fluorMat = ctx.makeEmissiveMat("prison-fluor-light", "#FFFDF5", 1.0, 1.28);
  const fluorHaloMat = ctx.makeEmissiveMat("prison-fluor-halo", "#F0ECE0", 0.18, 1.0, true);
  const alertAmberMat = ctx.makeEmissiveMat("prison-alert-amber", "#F5C518", 1.0, 1.15);
  const guardRoomGlowMat = ctx.makeEmissiveMat("prison-guard-room-glow", "#E0D6BE", 1.0, 0.94);
  const monitorGlowMat = ctx.makeEmissiveMat("prison-monitor-glow", "#6AD4FF", 1.0, 1.12);

  // ---- 1. Signature 3-Zone Cafeteria Floor + Bold Yellow Restricted Line + Warm Floor-Wall AO (ref-07!) ----
  ctx.addStaticBox("prison-floor-base", mainW + 0.4, 0.14, mainD + 0.4, 0, -0.07, 0, creamFloorMat);
  // Kept sole box on sageSlabMat -> preserves "prison-floor-sage-slab"!
  ctx.addStaticBox("prison-floor-sage-slab", 10.8, 0.004, 15.0, -4.4, 0.001, -1.1, sageSlabMat);
  // Kept sole box on weightMatMat -> preserves "prison-floor-weight-mat"!
  ctx.addStaticBox("prison-floor-weight-mat", 5.6, 0.004, 7.4, 6.6, 0.001, -5.3, weightMatMat);
  ctx.addFloorWallAoPerimeter("prison-main", -13.0, 13.0, -10.0, 10.0, 0.26, "#1E1912", 0.52);

  // Crisp bright yellow painted restricted boundary line (merges into "static-batch-prison-yellow-line"!)
  ctx.addStaticBox("prison-yellow-line-east", 0.16, 0.005, 17.5, 9.65, 0.002, -1.05, yellowLineMat);
  ctx.addStaticBox("prison-yellow-line-north", 5.75, 0.005, 0.16, 6.84, 0.002, 7.65, yellowLineMat);
  ctx.addStaticBox("prison-yellow-line-return", 0.16, 0.005, 2.35, 4.0, 0.002, 8.82, yellowLineMat);

  // ---- 2. Tall Bright Ochre-Yellow Cinderblock Walls + Dark Baseboard Trim ----
  const buildPrisonWall = (
    prefix: string,
    w: number,
    d: number,
    x: number,
    z: number,
    minY = 0,
    maxY = ceilY + 0.2,
  ): void => {
    if (minY < 0.24) {
      ctx.addStaticBox(`${prefix}-base`, w + 0.02, 0.24, d + 0.02, x, 0.12, z, baseTrimMat);
    }
    const upperStart = Math.max(minY, 0.24);
    const upperH = maxY - upperStart;
    if (upperH > 0.05) {
      ctx.addStaticBox(
        `${prefix}-mustard`,
        w,
        upperH,
        d,
        x,
        upperStart + upperH * 0.5,
        z,
        mustardWallMat,
      );
    }
  };

  buildPrisonWall("prison-wall-s", mainW + 0.8, 0.4, 0, -10.2);
  buildPrisonWall("prison-wall-w", 0.4, mainD + 0.8, -13.2, 0);
  buildPrisonWall("prison-wall-e", 0.4, mainD + 0.8, 13.2, 0);

  // North wall with Kitchen Pass-Through Window (X: -4.4..0.2, Y: 1.15..2.35) & Open Doorway (X: 0.8..3.4)
  buildPrisonWall("prison-wall-n-farw", 8.8, 0.35, -8.8, 10.175);
  buildPrisonWall("prison-wall-n-win-bot", 4.6, 0.35, -2.1, 10.175, 0, 1.15);
  buildPrisonWall("prison-wall-n-win-top", 4.6, 0.35, -2.1, 10.175, 2.35, ceilY + 0.2);
  buildPrisonWall("prison-wall-n-pier", 0.6, 0.35, 0.5, 10.175);
  buildPrisonWall("prison-wall-n-lintel", 2.6, 0.35, 2.1, 10.175, 2.7, ceilY + 0.2);
  buildPrisonWall("prison-wall-n-fare", 9.8, 0.35, 8.3, 10.175);

  ctx.addStaticBox("prison-win-sill", 4.7, 0.08, 0.44, -2.1, 1.15, 10.175, stainlessMat);
  ctx.addStaticBox("prison-win-head", 4.7, 0.08, 0.42, -2.1, 2.35, 10.175, steelTealMat);

  // Upper East Security Office Observation Window & Console Props (ref-07 top-right!)
  const secMonitorBezelMat = ctx.makeMat("prison-sec-monitor-bezel", "#1D2228", {
    maxLights: 2,
    specular: 0.2,
  });
  ctx.addStaticBox("prison-sec-office-back", 0.06, 2.35, 5.4, 12.96, 5.25, 1.4, guardRoomGlowMat);
  ctx.addStaticBox("prison-sec-office-frame-b", 0.14, 0.12, 5.5, 12.92, 4.08, 1.4, steelTealMat);
  ctx.addStaticBox("prison-sec-office-frame-t", 0.14, 0.12, 5.5, 12.92, 6.42, 1.4, steelTealMat);
  ctx.addStaticBox(
    "prison-sec-office-mullion-1",
    0.12,
    2.35,
    0.08,
    12.92,
    5.25,
    -0.4,
    steelTealMat,
  );
  ctx.addStaticBox("prison-sec-office-mullion-2", 0.12, 2.35, 0.08, 12.92, 5.25, 3.2, steelTealMat);
  ctx.addStaticBox("prison-sec-office-desk", 0.24, 0.44, 2.6, 12.84, 4.35, 1.4, cellConcreteMat);
  ctx.addStaticBox(
    "prison-sec-office-mon-1",
    0.08,
    0.32,
    0.44,
    12.86,
    4.78,
    0.85,
    secMonitorBezelMat,
  );
  ctx.addStaticBox(
    "prison-sec-office-mon-2",
    0.08,
    0.32,
    0.44,
    12.86,
    4.78,
    1.95,
    secMonitorBezelMat,
  );
  ctx.addStaticBox("prison-sec-office-scr-1", 0.04, 0.24, 0.36, 12.81, 4.78, 0.85, monitorGlowMat);
  ctx.addStaticBox("prison-sec-office-scr-2", 0.04, 0.24, 0.36, 12.81, 4.78, 1.95, monitorGlowMat);

  // Brightly Lit Institutional Ceiling Slab + Steel Rafters + 12 Fluorescent Troffer Bays
  ctx.addStaticBox("prison-ceiling", mainW + 0.6, 0.2, mainD + 0.6, 0, ceilY + 0.1, 0, ceilMat);
  for (const bz of [-6.0, 0.0, 6.0]) {
    ctx.addStaticBox(
      `prison-beam-${String(bz)}`,
      mainW,
      0.24,
      0.22,
      0,
      ceilY - 0.12,
      bz,
      ceilBeamMat,
    );
  }
  const fluorPositions: readonly (readonly [number, number])[] = [
    [-8.5, -6.0],
    [-2.5, -6.0],
    [3.5, -6.0],
    [9.5, -6.0],
    [-8.5, 0.5],
    [-2.5, 0.5],
    [3.5, 0.5],
    [9.5, 0.5],
    [-8.5, 7.0],
    [-2.5, 7.0],
    [3.5, 7.0],
    [9.5, 7.0],
  ];
  for (let i = 0; i < fluorPositions.length; i += 1) {
    const fp = fluorPositions[i];
    if (!fp) continue;
    ctx.addStaticBox(
      `prison-fluor-box-${String(i)}`,
      2.8,
      0.09,
      0.46,
      fp[0],
      ceilY - 0.05,
      fp[1],
      steelTealMat,
    );
    ctx.addStaticBox(
      `prison-fluor-glow-${String(i)}`,
      2.65,
      0.06,
      0.38,
      fp[0],
      ceilY - 0.11,
      fp[1],
      fluorMat,
    );
    // Soft additive troffer ceiling bounce wash
    ctx.addStaticBox(
      `prison-fluor-halo-${String(i)}`,
      3.8,
      0.01,
      1.35,
      fp[0],
      ceilY - 0.01,
      fp[1],
      fluorHaloMat,
    );
  }

  // ---- 3. 6 Bolted Steel Cafeteria Tables (cafeteria-table.glb) + ThinInstance Trays & Cups ----
  const mealTrayXforms: ThinTransform[] = [];
  const mealFoodXforms: ThinTransform[] = [];
  const mealCupXforms: ThinTransform[] = [];
  for (let ti = 0; ti < PRISON_TABLE_CENTERS.length; ti += 1) {
    const t = PRISON_TABLE_CENTERS[ti];
    if (!t) continue;
    ctx.addStaticPropSlot(
      t.id,
      "cafeteria-table",
      t.x,
      0,
      t.z,
      0,
      (p) => {
        const top = CreateBox(`${t.id}-fb-top`, { width: 1.75, height: 0.07, depth: 1.25 }, scene);
        top.parent = p;
        top.position.y = 0.765;
        top.material = tableTopFallbackMat;
        top.isPickable = false;
        ctx.trackMesh(top);
        const ped = CreateBox(`${t.id}-fb-ped`, { width: 0.26, height: 0.73, depth: 0.26 }, scene);
        ped.parent = p;
        ped.position.y = 0.365;
        ped.material = steelTealMat;
        ped.isPickable = false;
        ctx.trackMesh(ped);
        for (const sx of [-0.55, 0.55]) {
          for (const sz of [-0.72, 0.72]) {
            const stool = CreateBox(
              `${t.id}-fb-st-${String(sx)}-${String(sz)}`,
              { width: 0.34, height: 0.06, depth: 0.34 },
              scene,
            );
            stool.parent = p;
            stool.position.set(sx, 0.46, sz);
            stool.material = tableTopFallbackMat;
            stool.isPickable = false;
            ctx.trackMesh(stool);
          }
        }
      },
      true,
      { castsShadow: true, receivesShadow: true },
    );

    // Decorative cafeteria food trays & plastic tumbler cups (ThinInstance, clear of center pickups!)
    const signX = ti % 2 === 0 ? -0.62 : 0.62;
    const signZ = ti % 3 === 0 ? 0.2 : -0.2;
    mealTrayXforms.push({ x: t.x + signX, y: 0.791, z: t.z + signZ, rotY: signX * 0.18 });
    mealFoodXforms.push({ x: t.x + signX - 0.08, y: 0.806, z: t.z + signZ });
    mealCupXforms.push({ x: t.x + signX + 0.24, y: 0.835, z: t.z - signZ * 0.6 });
    if (ti % 2 === 1) {
      mealCupXforms.push({ x: t.x - signX * 0.9, y: 0.835, z: t.z + signZ });
    }
  }
  ctx.addThinInstanceBoxes(
    "prison-meal-tray-proto",
    0.42,
    0.022,
    0.3,
    trayPlasticMat,
    mealTrayXforms,
  );
  ctx.addThinInstanceBoxes(
    "prison-meal-food-proto",
    0.16,
    0.024,
    0.12,
    trayFoodMat,
    mealFoodXforms,
  );
  ctx.addThinInstanceBoxes("prison-meal-cup-proto", 0.075, 0.11, 0.075, trayCupMat, mealCupXforms);

  // ---- 4. SE Weight Room Benches & Squat Rack (ref-07 bottom-right!) ----
  const buildWeightBench = (id: string, cx: number, cz: number): void => {
    ctx.addStaticBox(`${id}-pad`, 1.76, 0.1, 0.86, cx, 0.47, cz, benchPadMat);
    ctx.addStaticBox(`${id}-frame`, 1.48, 0.08, 0.52, cx, 0.38, cz, stainlessMat);
    ctx.addStaticBox(`${id}-leg-l`, 0.1, 0.38, 0.68, cx - 0.66, 0.19, cz, stainlessMat);
    ctx.addStaticBox(`${id}-leg-r`, 0.1, 0.38, 0.68, cx + 0.66, 0.19, cz, stainlessMat);
  };
  buildWeightBench("prison-bench-1", 6.3, -6.95);
  buildWeightBench("prison-bench-2", 6.3, -3.75);

  for (const rz of [-6.32, -4.48]) {
    ctx.addStaticBox(
      `prison-rack-post-f-${String(rz)}`,
      0.1,
      2.2,
      0.1,
      8.18,
      1.1,
      rz,
      stainlessMat,
    );
    ctx.addStaticBox(
      `prison-rack-post-b-${String(rz)}`,
      0.1,
      2.2,
      0.1,
      9.02,
      1.1,
      rz,
      stainlessMat,
    );
    ctx.addStaticBox(`prison-rack-base-${String(rz)}`, 0.96, 0.1, 0.1, 8.6, 0.05, rz, steelTealMat);
    ctx.addStaticBox(`prison-rack-top-${String(rz)}`, 0.96, 0.1, 0.1, 8.6, 2.15, rz, steelTealMat);
  }
  ctx.addStaticBox("prison-rack-cross-top", 0.1, 0.1, 1.94, 9.02, 2.15, -5.4, steelTealMat);
  ctx.addStaticBox("prison-rack-barbell", 0.05, 0.05, 2.35, 8.18, 1.38, -5.4, chromeMat);
  for (const pz of [-6.45, -6.34, -4.46, -4.35]) {
    ctx.addStaticBox(
      `prison-rack-plate-${String(pz)}`,
      0.42,
      0.42,
      0.06,
      8.18,
      1.38,
      pz,
      ironPlateMat,
    );
  }

  // ---- 5. North Terracotta Serving Counter + Sneeze Guard + Chrome Tray Rail ----
  ctx.addStaticBox("prison-serving-body", 5.74, 0.97, 0.84, -2.3, 0.485, 8.25, terracottaMat);
  ctx.addStaticBox("prison-serving-top", 5.84, 0.08, 0.94, -2.3, 1.01, 8.25, stainlessMat);
  for (const sx of [-4.2, -3.0, -1.8, -0.6]) {
    ctx.addStaticBox(
      `prison-steam-well-${String(sx)}`,
      0.88,
      0.04,
      0.52,
      sx,
      1.055,
      8.28,
      chromeMat,
    );
  }
  ctx.addStaticBox("prison-sneeze-front", 5.6, 0.42, 0.03, -2.3, 1.26, 7.86, sneezeGlassMat);
  ctx.addStaticBox("prison-sneeze-top", 5.6, 0.03, 0.44, -2.3, 1.47, 8.08, sneezeGlassMat);
  for (const gx of [-5.05, -2.3, 0.45]) {
    ctx.addStaticBox(
      `prison-sneeze-post-${String(gx)}`,
      0.04,
      0.44,
      0.04,
      gx,
      1.26,
      7.86,
      chromeMat,
    );
  }
  ctx.addStaticBox("prison-tray-rail-bar", 5.4, 0.05, 0.05, -2.3, 0.78, 7.56, chromeMat);
  for (const rx of [-4.8, -2.3, 0.2]) {
    ctx.addStaticBox(
      `prison-tray-rail-leg-${String(rx)}`,
      0.05,
      0.78,
      0.05,
      rx,
      0.39,
      7.56,
      chromeMat,
    );
  }

  // ---- 6. West Cellblock Bars, Bunks, Bedding & Cell Fixtures ----
  const cellDivZs: readonly number[] = [-8.6, -4.85, -1.1, 2.65, 6.4];
  for (let i = 0; i < cellDivZs.length; i += 1) {
    const dz = cellDivZs[i];
    if (dz === undefined) continue;
    ctx.addStaticBox(
      `prison-cell-div-${String(i)}`,
      1.8,
      3.15,
      0.16,
      -12.1,
      1.575,
      dz,
      cellConcreteMat,
    );
  }
  for (let i = 0; i < 4; i += 1) {
    const cz = -8.6 + (i + 0.5) * 3.75;
    // Lower & upper steel prison bunks with mattresses/pillows + stainless cell sink
    ctx.addStaticBox(
      `prison-cell-bunk-l-${String(i)}`,
      0.85,
      0.1,
      1.9,
      -12.45,
      0.62,
      cz - 0.35,
      cellConcreteMat,
    );
    ctx.addStaticBox(
      `prison-cell-matt-l-${String(i)}`,
      0.76,
      0.09,
      1.78,
      -12.45,
      0.71,
      cz - 0.35,
      cellBeddingMat,
    );
    ctx.addStaticBox(
      `prison-cell-bunk-u-${String(i)}`,
      0.85,
      0.1,
      1.9,
      -12.45,
      1.82,
      cz - 0.35,
      cellConcreteMat,
    );
    ctx.addStaticBox(
      `prison-cell-matt-u-${String(i)}`,
      0.76,
      0.09,
      1.78,
      -12.45,
      1.91,
      cz - 0.35,
      cellBeddingMat,
    );
    ctx.addStaticBox(
      `prison-cell-sink-${String(i)}`,
      0.42,
      0.48,
      0.46,
      -12.68,
      0.52,
      cz + 1.15,
      stainlessMat,
    );
  }
  ctx.addStaticBox("prison-cell-hbar-top", 0.08, 0.1, 15.0, -11.2, 3.08, -1.1, cellBarMat);
  ctx.addStaticBox("prison-cell-hbar-mid", 0.07, 0.08, 15.0, -11.2, 1.55, -1.1, cellBarMat);

  const barPositions: { readonly x: number; readonly z: number }[] = [];
  for (let bz = -8.45; bz <= 6.25; bz += 0.24) {
    barPositions.push({ x: -11.2, z: bz });
  }
  for (let bz = 11.72; bz <= 15.35; bz += 0.24) {
    barPositions.push({ x: 1.95, z: bz });
  }
  const cellBarProto = CreateBox(
    "prison-cell-bars-proto",
    { width: 0.055, height: 3.15, depth: 0.055 },
    scene,
  );
  cellBarProto.material = cellBarMat;
  cellBarProto.isPickable = false;
  const barBuf = new Float32Array(barPositions.length * 16);
  for (let i = 0; i < barPositions.length; i += 1) {
    const bp = barPositions[i];
    if (!bp) continue;
    Matrix.TranslationToRef(bp.x, 1.575, bp.z, SCRATCH_MATRIX);
    SCRATCH_MATRIX.copyToArray(barBuf, i * 16);
  }
  cellBarProto.thinInstanceSetBuffer("matrix", barBuf, 16, true);
  cellBarProto.freezeWorldMatrix();
  ctx.trackMesh(cellBarProto);

  // ---- 7. U-Shaped Elevated Guard Catwalk (Y = 3.2m) + Industrial Steel Stairs ----
  const deckThick = 0.24;
  const deckY = mezzY - deckThick * 0.5;
  ctx.addStaticBox("prison-catwalk-w", 2.8, deckThick, 18.6, -11.6, deckY, 0.7, steelTealMat);
  ctx.addStaticBox(
    "prison-catwalk-w-top",
    2.7,
    0.03,
    18.5,
    -11.6,
    mezzY - 0.015,
    0.7,
    steelTreadMat,
  );
  ctx.addStaticBox("prison-catwalk-n", 20.4, deckThick, 2.6, 0.0, deckY, 8.7, steelTealMat);
  ctx.addStaticBox("prison-catwalk-n-top", 20.3, 0.03, 2.5, 0.0, mezzY - 0.015, 8.7, steelTreadMat);
  ctx.addStaticBox("prison-catwalk-e", 2.8, deckThick, 18.6, 11.6, deckY, 0.7, steelTealMat);
  ctx.addStaticBox(
    "prison-catwalk-e-top",
    2.7,
    0.03,
    18.5,
    11.6,
    mezzY - 0.015,
    0.7,
    steelTreadMat,
  );
  ctx.addStaticBox("prison-stair-landing", 1.6, deckThick, 1.2, -9.4, deckY, 6.8, steelTealMat);

  for (let i = 0; i < PRISON_CATWALK_PILLARS.length; i += 1) {
    const p = PRISON_CATWALK_PILLARS[i];
    if (!p) continue;
    ctx.addStaticBox(
      `prison-pillar-${String(i)}`,
      0.26,
      mezzY,
      0.26,
      p.x,
      mezzY * 0.5,
      p.z,
      steelTealMat,
    );
  }

  // Industrial 3-Bar Horizontal Steel Catwalk Railings + ThinInstance Posts (ref-07!)
  const prisonRailPostXforms: ThinTransform[] = [];
  const addPrisonRail = (id: string, x0: number, z0: number, x1: number, z1: number): void => {
    const dx = x1 - x0;
    const dz = z1 - z0;
    const len = Math.hypot(dx, dz);
    const cx = (x0 + x1) * 0.5;
    const cz = (z0 + z1) * 0.5;
    const alongX = Math.abs(dx) >= Math.abs(dz);
    const w = alongX ? len : 0.06;
    const d = alongX ? 0.06 : len;
    ctx.addStaticBox(`${id}-top`, w, 0.065, d, cx, mezzY + railH - 0.03, cz, steelTealMat);
    ctx.addStaticBox(`${id}-mid1`, w, 0.045, d, cx, mezzY + railH * 0.65, cz, steelTealMat);
    ctx.addStaticBox(`${id}-mid2`, w, 0.045, d, cx, mezzY + railH * 0.32, cz, steelTealMat);
    ctx.addStaticBox(`${id}-toe`, w, 0.09, d, cx, mezzY + 0.045, cz, steelTealMat);
    const posts = Math.max(2, Math.round(len / 1.9) + 1);
    for (let i = 0; i < posts; i += 1) {
      const t = i / (posts - 1);
      prisonRailPostXforms.push({ x: x0 + dx * t, y: mezzY + railH * 0.5, z: z0 + dz * t });
    }
  };

  addPrisonRail("prison-rail-wi", -10.2, -8.6, -10.2, 6.2);
  addPrisonRail("prison-rail-ws", -12.9, -8.6, -10.2, -8.6);
  addPrisonRail("prison-rail-le", -8.6, 6.2, -8.6, 7.4);
  addPrisonRail("prison-rail-ns", -8.6, 7.4, 10.2, 7.4);
  addPrisonRail("prison-rail-ei", 10.2, -8.6, 10.2, 7.4);
  addPrisonRail("prison-rail-es", 10.2, -8.6, 12.9, -8.6);
  ctx.addThinInstanceBoxes(
    "prison-rail-post-proto",
    0.075,
    railH,
    0.075,
    steelTealMat,
    prisonRailPostXforms,
  );

  // West Industrial Steel Stairs (X: -10.2..-8.6, Z: 1.4..6.2, climbing North to Y = 3.2)
  const stepCount = 14;
  const stairRun = 4.8;
  const stairW = 1.6;
  const stairMidX = -9.4;
  const stepDepthZ = stairRun / stepCount;
  const stepRiseY = mezzY / stepCount;
  for (let s = 0; s < stepCount; s += 1) {
    const sz = 1.4 + (s + 0.5) * stepDepthZ;
    const sy = (s + 1) * stepRiseY;
    ctx.addStaticBox(
      `prison-stair-tread-${String(s)}`,
      stairW,
      0.07,
      stepDepthZ + 0.03,
      stairMidX,
      sy - 0.035,
      sz,
      steelTreadMat,
    );
  }
  const strLen = Math.hypot(stairRun, mezzY);
  const strPitch = Math.atan2(mezzY, stairRun);
  for (const sx of [-10.16, -8.64]) {
    ctx.addStaticBox(
      `prison-stair-str-${String(sx)}`,
      0.09,
      0.24,
      strLen,
      sx,
      mezzY * 0.5 - 0.06,
      3.8,
      steelTealMat,
      -strPitch,
      0,
      0,
    );
  }
  for (const ry of [0.94, 0.62, 0.32]) {
    ctx.addStaticBox(
      `prison-stair-rail-${String(ry)}`,
      0.06,
      0.055,
      strLen + 0.14,
      -8.64,
      mezzY * 0.5 + ry,
      3.8,
      steelTealMat,
      -strPitch,
      0,
      0,
    );
  }
  for (const frac of [0.05, 0.35, 0.65, 0.95]) {
    const pz = 1.4 + stairRun * frac;
    const py = mezzY * frac;
    ctx.addStaticBox(
      `prison-stair-post-${String(frac)}`,
      0.07,
      0.96,
      0.07,
      -8.64,
      py + 0.48,
      pz,
      steelTealMat,
    );
  }
  ctx.addStaticBox("prison-stairs-under", 1.6, 1.25, 3.2, -9.4, 0.625, 5.8, steelTealMat);

  // ---- 8. North Kitchen & Solitary Wing (X: -5.5..5.5, Z: 10.0..15.5, Y: 0..3.25) ----
  const backW = 11.0;
  const backD = 5.5;
  const backCz = 12.75;
  const backH = 3.25;
  ctx.addStaticBox(
    "prison-back-floor",
    backW + 0.4,
    0.14,
    backD + 0.4,
    0,
    -0.07,
    backCz,
    kitchenFloorMat,
  );
  ctx.addStaticBox(
    "prison-back-ceil",
    backW + 0.4,
    0.18,
    backD + 0.4,
    0,
    backH + 0.09,
    backCz,
    ceilMat,
  );
  ctx.addStaticBox(
    "prison-back-wall-n",
    backW + 0.6,
    backH + 0.2,
    0.35,
    0,
    backH * 0.5,
    15.675,
    kitchenWallMat,
  );
  ctx.addStaticBox(
    "prison-back-wall-w",
    0.35,
    backH + 0.2,
    backD + 0.6,
    -5.675,
    backH * 0.5,
    backCz,
    kitchenWallMat,
  );
  ctx.addStaticBox(
    "prison-back-wall-e",
    0.35,
    backH + 0.2,
    backD + 0.6,
    5.675,
    backH * 0.5,
    backCz,
    kitchenWallMat,
  );

  ctx.addStaticBox("prison-door-jamb-l", 0.12, 2.7, 0.38, 0.8, 1.35, 10.17, steelTealMat);
  ctx.addStaticBox("prison-door-jamb-r", 0.12, 2.7, 0.38, 3.4, 1.35, 10.17, steelTealMat);
  ctx.addStaticBox("prison-door-head", 2.72, 0.14, 0.4, 2.1, 2.7, 10.17, steelTealMat);

  ctx.addStaticBox("prison-back-fluor-1", 1.8, 0.06, 0.35, -2.4, backH - 0.04, 12.6, fluorMat);
  ctx.addStaticBox("prison-back-fluor-2", 1.8, 0.06, 0.35, 3.4, backH - 0.04, 13.4, fluorMat);

  // West Kitchen stainless prep counter + stacked food trays & hotel pans
  ctx.addStaticBox("prison-kitchen-base", 1.24, 0.88, 3.74, -4.85, 0.44, 12.5, steelTealMat);
  ctx.addStaticBox("prison-kitchen-top", 1.32, 0.08, 3.82, -4.85, 0.92, 12.5, stainlessMat);
  ctx.addStaticBox("prison-kitchen-pan-1", 0.52, 0.12, 0.38, -4.9, 1.02, 12.25, chromeMat);
  ctx.addStaticBox("prison-kitchen-trays", 0.44, 0.22, 0.32, -4.9, 1.07, 14.0, trayPlasticMat);

  // Stocked North kitchen storage shelves (visible through the pass-through window in ref-07!)
  for (const sy of [0.65, 1.35, 2.05]) {
    ctx.addStaticBox(
      `prison-kitchen-shelf-${String(sy)}`,
      4.6,
      0.07,
      0.6,
      -1.6,
      sy,
      15.18,
      stainlessMat,
    );
  }
  for (const sx of [-3.85, -1.6, 0.65]) {
    ctx.addStaticBox(
      `prison-kitchen-post-${String(sx)}`,
      0.08,
      2.15,
      0.58,
      sx,
      1.075,
      15.18,
      steelTealMat,
    );
  }
  const prisonKitchenStock: readonly (readonly [
    number,
    number,
    number,
    number,
    number,
    number,
    StandardMaterial,
  ])[] = [
    [-3.1, 0.86, 15.16, 0.52, 0.34, 0.42, trayFoodMat],
    [-2.05, 0.82, 15.16, 0.48, 0.26, 0.38, trayPlasticMat],
    [-0.55, 0.84, 15.16, 0.56, 0.3, 0.42, chromeMat],
    [-3.2, 1.54, 15.16, 0.46, 0.28, 0.36, chromeMat],
    [-2.1, 1.54, 15.16, 0.54, 0.3, 0.4, trayCupMat],
    [-0.85, 1.52, 15.16, 0.48, 0.26, 0.38, trayPlasticMat],
    [0.1, 1.54, 15.16, 0.42, 0.3, 0.38, trayFoodMat],
    [-2.85, 2.24, 15.16, 0.58, 0.3, 0.4, trayPlasticMat],
    [-1.1, 2.24, 15.16, 0.52, 0.3, 0.4, chromeMat],
  ];
  for (let i = 0; i < prisonKitchenStock.length; i += 1) {
    const st = prisonKitchenStock[i];
    if (!st) continue;
    ctx.addStaticBox(
      `prison-kitchen-stock-${String(i)}`,
      st[3],
      st[4],
      st[5],
      st[0],
      st[1],
      st[2],
      st[6],
    );
  }

  // Solitary Holding Cell top/mid rails & concrete bench for Boss Iron Jaw
  ctx.addStaticBox("prison-solitary-hbar-top", 0.08, 0.1, 3.9, 1.95, 3.08, 13.55, cellBarMat);
  ctx.addStaticBox("prison-solitary-hbar-mid", 0.07, 0.08, 3.9, 1.95, 1.55, 13.55, cellBarMat);
  ctx.addStaticBox("prison-solitary-header", 3.55, 0.42, 0.16, 3.72, 2.96, 11.6, steelTealMat);
  ctx.addStaticBox("prison-solitary-bench", 0.85, 0.48, 2.2, 5.02, 0.24, 13.6, cellConcreteMat);

  // Institutional Wall Signage
  ctx.buildSignPanel(
    "prison-sign-cellblock",
    "CELLBLOCK 94",
    "#F5C518",
    "#253438",
    0.0,
    5.45,
    9.9,
    0,
    3.8,
    0.86,
    alertAmberMat,
    "#1E262A",
    false,
  );
  ctx.buildSignPanel(
    "prison-sign-restricted",
    "KEEP BEHIND LINE",
    "#F5C518",
    "#D92329",
    12.88,
    4.95,
    -1.2,
    Math.PI * 0.5,
    3.8,
    0.8,
    alertAmberMat,
    "#1B1E22",
    false,
  );
}

// ============================================================================
// Factory Entry Point
// ============================================================================

export function buildLevelEnvironment(
  level: LevelDefinition,
  scene: Scene,
  catalog: BarModelCatalog,
): LevelEnvironmentInstance {
  const ctx = new LevelBuilderContext(level.id, scene, catalog);

  if (level.id === "disco") {
    buildDiscoEnvironment(ctx);
  } else if (level.id === "prison") {
    buildPrisonEnvironment(ctx);
  } else {
    buildBikerBarEnvironment(ctx);
  }

  ctx.finalizeStaticGeometry();
  ctx.upgradeCompiledModels(catalog);
  return ctx;
}
