import type { DirectionalLight } from "@babylonjs/core/Lights/directionalLight";
import type { HemisphericLight } from "@babylonjs/core/Lights/hemisphericLight";
import type { Material } from "@babylonjs/core/Materials/material";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { DynamicTexture } from "@babylonjs/core/Materials/Textures/dynamicTexture";
import { Texture } from "@babylonjs/core/Materials/Textures/texture";
import { Color3, Color4 } from "@babylonjs/core/Maths/math.color";
import { CreateBox } from "@babylonjs/core/Meshes/Builders/boxBuilder";
import { CreateCylinder } from "@babylonjs/core/Meshes/Builders/cylinderBuilder";
import { CreateDisc } from "@babylonjs/core/Meshes/Builders/discBuilder";
import { CreateGround } from "@babylonjs/core/Meshes/Builders/groundBuilder";
import { CreatePlane } from "@babylonjs/core/Meshes/Builders/planeBuilder";
import { CreateSphere } from "@babylonjs/core/Meshes/Builders/sphereBuilder";
import { CreateTorus } from "@babylonjs/core/Meshes/Builders/torusBuilder";
import "@babylonjs/core/Meshes/instancedMesh";
import type { InstancedMesh } from "@babylonjs/core/Meshes/instancedMesh";
import type { AbstractMesh } from "@babylonjs/core/Meshes/abstractMesh";
import type { Mesh } from "@babylonjs/core/Meshes/mesh";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import { Scene } from "@babylonjs/core/scene";
import type { ModelInstance } from "../../shared/modelAssets.ts";
import {
  ARENA_HALF_SIZE,
  ARENA_OBSTACLES,
  BRAZIER_PLACEMENTS,
  PALETTE,
  SENTINEL_SHRINE_POS,
} from "./constants.ts";
import type { HellbreakerModelCatalog } from "./modelCatalog.ts";
import type { ArenaObstacle, BiomeMood, SimSnapshot } from "./types.ts";

const MAX_SIMULTANEOUS_LIGHTS = 4;
const DISTANT_MAX_LIGHTS = 2;
const WALL_HEIGHT = 6.8;
const WALL_THICKNESS = 1.6;
const SHRINE_MOTE_COUNT = 8;

interface BiomeMoodPreset {
  readonly clearColor: Color4;
  readonly fogColor: Color3;
  readonly fogDensity: number;
  readonly ambientScene: Color3;
  readonly skyDiffuse: Color3;
  readonly skyGround: Color3;
  readonly skySpecular: Color3;
  readonly skyIntensity: number;
  readonly keyDiffuse: Color3;
  readonly keySpecular: Color3;
  readonly keyIntensity: number;
  readonly domeTint: Color3;
}

const BIOME_MOOD_PRESETS: Readonly<Record<BiomeMood, BiomeMoodPreset>> = {
  "siege-rain": {
    clearColor: Color4.FromHexString("#151B22FF"),
    fogColor: Color3.FromHexString("#26303A"),
    fogDensity: 0.0115,
    ambientScene: new Color3(0.08, 0.095, 0.115),
    skyDiffuse: Color3.FromHexString("#6B7E94"),
    skyGround: Color3.FromHexString("#1E1B1A"),
    skySpecular: Color3.FromHexString("#3D4B5C"),
    skyIntensity: 0.78,
    keyDiffuse: Color3.FromHexString("#FF964A"),
    keySpecular: Color3.FromHexString("#FFD18C"),
    keyIntensity: 1.18,
    domeTint: Color3.FromHexString("#26303A"),
  },
  "hell-citadel": {
    clearColor: Color4.FromHexString("#2D140BFF"),
    fogColor: Color3.FromHexString("#3E1A0E"),
    fogDensity: 0.0125,
    ambientScene: new Color3(0.11, 0.065, 0.06),
    skyDiffuse: Color3.FromHexString("#8A5C58"),
    skyGround: Color3.FromHexString("#241414"),
    skySpecular: Color3.FromHexString("#5A3530"),
    skyIntensity: 0.72,
    keyDiffuse: Color3.FromHexString("#FF6B2B"),
    keySpecular: Color3.FromHexString("#FFBA66"),
    keyIntensity: 1.32,
    domeTint: Color3.FromHexString("#421B0D"),
  },
  "boss-acid": {
    clearColor: Color4.FromHexString("#14262BFF"),
    fogColor: Color3.FromHexString("#1D3339"),
    fogDensity: 0.0135,
    ambientScene: new Color3(0.075, 0.095, 0.065),
    skyDiffuse: Color3.FromHexString("#6A845C"),
    skyGround: Color3.FromHexString("#1B2016"),
    skySpecular: Color3.FromHexString("#4B633E"),
    skyIntensity: 0.76,
    keyDiffuse: Color3.FromHexString("#D8E048"),
    keySpecular: Color3.FromHexString("#F2F785"),
    keyIntensity: 1.22,
    domeTint: Color3.FromHexString("#1B3238"),
  },
  "atlan-warfront": {
    clearColor: Color4.FromHexString("#1B1420FF"),
    fogColor: Color3.FromHexString("#321F26"),
    fogDensity: 0.0105,
    ambientScene: new Color3(0.09, 0.08, 0.1),
    skyDiffuse: Color3.FromHexString("#7A6E82"),
    skyGround: Color3.FromHexString("#261A18"),
    skySpecular: Color3.FromHexString("#564D62"),
    skyIntensity: 0.82,
    keyDiffuse: Color3.FromHexString("#FF8238"),
    keySpecular: Color3.FromHexString("#FFE0A0"),
    keyIntensity: 1.38,
    domeTint: Color3.FromHexString("#321F28"),
  },
};

interface SkyDomePalette {
  readonly zenith: readonly [number, number, number];
  readonly mid: readonly [number, number, number];
  readonly horizon: readonly [number, number, number];
  readonly cloudDark: string;
  readonly cloudLight: string;
  readonly horizonGlow: string;
  readonly nadir: string;
}

const SKY_DOME_PALETTES: Readonly<Record<BiomeMood, SkyDomePalette>> = {
  // Brooding dark-medieval storm slate: #151B22 zenith -> #26303A mid-sky -> #3D4650 horizon
  "siege-rain": {
    zenith: [21, 27, 34],
    mid: [38, 48, 58],
    horizon: [61, 70, 80],
    cloudDark: "rgba(13, 17, 23, 0.42)",
    cloudLight: "rgba(74, 86, 100, 0.18)",
    horizonGlow: "rgba(182, 68, 24, 0.14)",
    nadir: "rgba(16, 19, 24, 0.92)",
  },
  // Hell Citadel ember sky: #2D140B zenith -> #421B0D mid-sky -> #5E230F horizon
  "hell-citadel": {
    zenith: [45, 20, 11],
    mid: [66, 27, 13],
    horizon: [94, 35, 15],
    cloudDark: "rgba(24, 10, 6, 0.44)",
    cloudLight: "rgba(128, 48, 20, 0.22)",
    horizonGlow: "rgba(218, 72, 22, 0.22)",
    nadir: "rgba(24, 10, 7, 0.92)",
  },
  // Boss Acid storm teal: #14262B zenith -> #1B3238 mid-sky -> #243E45 horizon
  "boss-acid": {
    zenith: [20, 38, 43],
    mid: [27, 50, 56],
    horizon: [36, 62, 69],
    cloudDark: "rgba(10, 22, 26, 0.44)",
    cloudLight: "rgba(54, 92, 86, 0.2)",
    horizonGlow: "rgba(116, 158, 62, 0.16)",
    nadir: "rgba(12, 22, 24, 0.92)",
  },
  // Atlan Warfront charred dusk: #1B1420 zenith -> #321F28 mid-sky -> #4F2820 horizon
  "atlan-warfront": {
    zenith: [27, 20, 32],
    mid: [50, 31, 40],
    horizon: [79, 40, 32],
    cloudDark: "rgba(18, 12, 18, 0.42)",
    cloudLight: "rgba(106, 54, 52, 0.2)",
    horizonGlow: "rgba(216, 78, 28, 0.22)",
    nadir: "rgba(18, 13, 18, 0.92)",
  },
};

interface PlacementPose {
  readonly x: number;
  readonly z: number;
  readonly yaw: number;
}

const GOTHIC_ARCH_PLACEMENTS: readonly PlacementPose[] = [
  { x: -7.2, z: -22.2, yaw: 0 },
  { x: 7.2, z: -22.2, yaw: 0 },
  { x: -10.5, z: 22.4, yaw: Math.PI },
  { x: 10.5, z: 22.4, yaw: Math.PI },
  { x: -22.4, z: -8.5, yaw: Math.PI * 0.5 },
  { x: -22.4, z: 8.5, yaw: Math.PI * 0.5 },
  { x: 22.4, z: -8.5, yaw: -Math.PI * 0.5 },
  { x: 22.4, z: 8.5, yaw: -Math.PI * 0.5 },
];

const BANNER_PLACEMENTS: readonly PlacementPose[] = [
  { x: -16, z: -22.6, yaw: 0 },
  { x: -5.5, z: -22.6, yaw: 0 },
  { x: 5.5, z: -22.6, yaw: 0 },
  { x: 16, z: -22.6, yaw: 0 },
  { x: -22.6, z: -14, yaw: Math.PI * 0.5 },
  { x: 22.6, z: -14, yaw: -Math.PI * 0.5 },
  { x: -22.6, z: 14, yaw: Math.PI * 0.5 },
  { x: 22.6, z: 14, yaw: -Math.PI * 0.5 },
];

const PUDDLE_PLACEMENTS: readonly {
  readonly x: number;
  readonly z: number;
  readonly radius: number;
  readonly scaleZ: number;
  readonly yaw: number;
}[] = [
  { x: -3.6, z: -5.8, radius: 2.3, scaleZ: 0.72, yaw: 0.4 },
  { x: 4.4, z: -4.2, radius: 1.9, scaleZ: 0.85, yaw: -0.6 },
  { x: -5.4, z: 4.6, radius: 2.1, scaleZ: 0.68, yaw: 1.1 },
  { x: 5.8, z: 5.4, radius: 2.4, scaleZ: 0.76, yaw: -0.2 },
  { x: 0.4, z: -12.4, radius: 2.0, scaleZ: 0.65, yaw: 0.15 },
  { x: -12.6, z: -1.8, radius: 1.8, scaleZ: 0.8, yaw: 0.9 },
  { x: 12.8, z: 1.4, radius: 1.9, scaleZ: 0.74, yaw: -0.8 },
  { x: -1.2, z: 10.2, radius: 2.2, scaleZ: 0.7, yaw: 0.3 },
];

interface BrazierFlameRig {
  readonly inner: InstancedMesh;
  readonly outer: InstancedMesh;
  readonly baseY: number;
  readonly phase: number;
}

interface BannerRig {
  readonly fallbackRoot: TransformNode;
  readonly fallbackCloth: InstancedMesh;
  readonly pose: PlacementPose;
  readonly phase: number;
  glbNode: TransformNode | null;
}

interface DestructibleBarricadeRig {
  readonly id: string;
  readonly intactRoot: TransformNode;
  readonly rubbleRoot: TransformNode;
  broken: boolean;
}

interface ShrineMote {
  readonly mesh: InstancedMesh;
  readonly angleOffset: number;
  readonly radius: number;
  readonly speed: number;
  readonly heightOffset: number;
}

function deterministicHash(seed: number): number {
  const x = Math.sin(seed * 127.1 + 311.7) * 43758.5453123;
  return x - Math.floor(x);
}

function canCreateProceduralTexture(scene: Scene): boolean {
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

function freezeStaticMesh(mesh: Mesh, unindex = true): void {
  mesh.isPickable = false;
  if (unindex && !mesh.isUnIndexed) {
    mesh.convertToUnIndexedMesh();
  }
  mesh.computeWorldMatrix(true);
  mesh.freezeWorldMatrix();
}

function createLitMaterial(
  name: string,
  scene: Scene,
  diffuseHex: string,
  options?: {
    readonly maxLights?: number;
    readonly specularHex?: string;
    readonly specularPower?: number;
    readonly emissiveHex?: string;
    readonly alpha?: number;
    readonly backFaceCulling?: boolean;
  },
): StandardMaterial {
  const mat = new StandardMaterial(name, scene);
  mat.diffuseColor = Color3.FromHexString(diffuseHex);
  mat.specularColor = Color3.FromHexString(options?.specularHex ?? "#1E1D1C");
  mat.specularPower = options?.specularPower ?? 24;
  mat.maxSimultaneousLights = Math.min(
    MAX_SIMULTANEOUS_LIGHTS,
    options?.maxLights ?? MAX_SIMULTANEOUS_LIGHTS,
  );
  if (options?.emissiveHex !== undefined) {
    mat.emissiveColor = Color3.FromHexString(options.emissiveHex);
  }
  if (options?.alpha !== undefined) {
    mat.alpha = options.alpha;
  }
  if (options?.backFaceCulling !== undefined) {
    mat.backFaceCulling = options.backFaceCulling;
  }
  return mat;
}

function createUnlitMaterial(
  name: string,
  scene: Scene,
  emissiveHex: string,
  alpha = 1,
  backFaceCulling = true,
): StandardMaterial {
  const mat = new StandardMaterial(name, scene);
  mat.disableLighting = true;
  mat.diffuseColor = Color3.Black();
  mat.specularColor = Color3.Black();
  mat.emissiveColor = Color3.FromHexString(emissiveHex);
  mat.alpha = alpha;
  mat.backFaceCulling = backFaceCulling;
  return mat;
}

function buildBasaltTexture(scene: Scene): DynamicTexture {
  const tex = new DynamicTexture("hb-basalt-tex", { width: 512, height: 512 }, scene, true);
  const ctx = tex.getContext();
  ctx.fillStyle = "#191716";
  ctx.fillRect(0, 0, 512, 512);

  const rows = 8;
  const cols = 4;
  const tileH = 512 / rows;
  const tileW = 512 / cols;

  for (let r = 0; r < rows; r += 1) {
    const rowOffset = (r % 2) * (tileW * 0.5);
    for (let c = -1; c <= cols; c += 1) {
      const h = deterministicHash(r * 31 + c * 17 + 5);
      const shade = Math.round(31 + h * 18);
      const warm = Math.round(shade + 3);
      const cool = Math.round(shade - 2);
      const x = c * tileW + rowOffset;
      const y = r * tileH;
      ctx.fillStyle = `rgb(${String(warm)}, ${String(shade)}, ${String(cool)})`;
      ctx.fillRect(x + 3, y + 3, tileW - 6, tileH - 6);

      ctx.fillStyle = `rgba(110, 124, 138, ${(0.06 + h * 0.08).toFixed(3)})`;
      ctx.fillRect(x + 4, y + 4, tileW - 8, 5);
    }
  }

  for (let i = 0; i < 420; i += 1) {
    const px = deterministicHash(i * 3 + 1) * 512;
    const py = deterministicHash(i * 3 + 2) * 512;
    const sz = 2 + deterministicHash(i * 3 + 3) * 8;
    const dark = i % 3 === 0;
    ctx.fillStyle = dark ? "rgba(12, 11, 10, 0.25)" : "rgba(85, 82, 78, 0.14)";
    ctx.fillRect(px, py, sz, sz * 0.7);
  }

  tex.wrapU = Texture.WRAP_ADDRESSMODE;
  tex.wrapV = Texture.WRAP_ADDRESSMODE;
  tex.uScale = 12;
  tex.vScale = 12;
  tex.update(true);
  return tex;
}

function buildStoneWallTexture(scene: Scene): DynamicTexture {
  const tex = new DynamicTexture("hb-wall-tex", { width: 256, height: 256 }, scene, true);
  const ctx = tex.getContext();
  ctx.fillStyle = "#22201F";
  ctx.fillRect(0, 0, 256, 256);

  const rows = 8;
  const cols = 4;
  const rowH = 256 / rows;
  const colW = 256 / cols;

  for (let r = 0; r < rows; r += 1) {
    const offset = (r % 2) * (colW * 0.5);
    for (let c = -1; c <= cols; c += 1) {
      const h = deterministicHash(r * 19 + c * 41 + 11);
      const base = Math.round(50 + h * 22);
      ctx.fillStyle = `rgb(${String(base + 3)}, ${String(base)}, ${String(base - 2)})`;
      ctx.fillRect(c * colW + offset + 2, r * rowH + 2, colW - 4, rowH - 4);
    }
  }

  for (let i = 0; i < 40; i += 1) {
    const sx = deterministicHash(i * 7 + 9) * 256;
    const sw = 1 + deterministicHash(i * 7 + 10) * 3;
    ctx.fillStyle = "rgba(16, 18, 22, 0.22)";
    ctx.fillRect(sx, 0, sw, 256);
  }

  tex.wrapU = Texture.WRAP_ADDRESSMODE;
  tex.wrapV = Texture.WRAP_ADDRESSMODE;
  tex.uScale = 6;
  tex.vScale = 2;
  tex.update(true);
  return tex;
}

function buildBannerTexture(scene: Scene): DynamicTexture {
  const tex = new DynamicTexture("hb-banner-tex", { width: 128, height: 256 }, scene, true);
  const ctx = tex.getContext();
  ctx.fillStyle = "#5F1714";
  ctx.fillRect(0, 0, 128, 256);

  ctx.fillStyle = "#A37838";
  ctx.fillRect(6, 6, 8, 244);
  ctx.fillRect(114, 6, 8, 244);
  ctx.fillRect(6, 6, 116, 10);

  ctx.strokeStyle = "#D4A455";
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.moveTo(64, 48);
  ctx.lineTo(92, 108);
  ctx.lineTo(64, 178);
  ctx.lineTo(36, 108);
  ctx.closePath();
  ctx.stroke();

  ctx.fillStyle = "#D4A455";
  ctx.fillRect(60, 42, 8, 148);

  ctx.fillStyle = "rgba(18, 10, 10, 0.55)";
  ctx.fillRect(0, 212, 128, 44);

  tex.update(true);
  return tex;
}

function lerpChannel(a: number, b: number, t: number): number {
  return Math.round(a + (b - a) * t);
}

function paintStormSkyTexture(tex: DynamicTexture, mood: BiomeMood): void {
  const ctx = tex.getContext();
  const pal = SKY_DOME_PALETTES[mood];

  // Brooding dark-medieval storm gradient: zenith (y=0) -> mid-sky (y=96) -> horizon (y=152) -> dark nadir (y=256)
  const bands = 32;
  for (let i = 0; i < bands; i += 1) {
    const t = i / (bands - 1);
    let r: number;
    let g: number;
    let b: number;
    if (t < 0.36) {
      const k = t / 0.36;
      r = lerpChannel(pal.zenith[0], pal.mid[0], k);
      g = lerpChannel(pal.zenith[1], pal.mid[1], k);
      b = lerpChannel(pal.zenith[2], pal.mid[2], k);
    } else if (t < 0.62) {
      const k = (t - 0.36) / 0.26;
      r = lerpChannel(pal.mid[0], pal.horizon[0], k);
      g = lerpChannel(pal.mid[1], pal.horizon[1], k);
      b = lerpChannel(pal.mid[2], pal.horizon[2], k);
    } else {
      const k = Math.min(1, (t - 0.62) / 0.38);
      r = lerpChannel(pal.horizon[0], Math.round(pal.zenith[0] * 0.7), k);
      g = lerpChannel(pal.horizon[1], Math.round(pal.zenith[1] * 0.7), k);
      b = lerpChannel(pal.horizon[2], Math.round(pal.zenith[2] * 0.7), k);
    }
    ctx.fillStyle = `rgb(${String(r)}, ${String(g)}, ${String(b)})`;
    ctx.fillRect(0, Math.floor((i * 256) / bands), 512, Math.ceil(256 / bands) + 1);
  }

  // Layered brooding storm cloud strata across upper sky & horizon
  for (let i = 0; i < 48; i += 1) {
    const cx = deterministicHash(i * 13 + 1) * 512;
    const cy = 12 + deterministicHash(i * 13 + 2) * 134;
    const cw = 56 + deterministicHash(i * 13 + 3) * 124;
    const ch = 8 + deterministicHash(i * 13 + 4) * 22;
    const bright = i % 4 === 0;
    ctx.fillStyle = bright ? pal.cloudLight : pal.cloudDark;
    ctx.fillRect(cx - cw * 0.5, cy, cw, ch);
  }

  // Subtle distant siege fireglow hugging the storm horizon
  ctx.fillStyle = pal.horizonGlow;
  ctx.fillRect(0, 128, 512, 34);
  ctx.fillStyle = pal.nadir;
  ctx.fillRect(0, 174, 512, 82);

  tex.update(true);
}

function buildStormSkyTexture(scene: Scene, mood: BiomeMood = "siege-rain"): DynamicTexture {
  const tex = new DynamicTexture("hb-sky-dome-tex", { width: 512, height: 256 }, scene, true);
  paintStormSkyTexture(tex, mood);
  return tex;
}

function buildRadialRiftTexture(
  scene: Scene,
  name: string,
  innerStop: string,
  midStop: string,
  outerStop: string,
  edgeStop: string,
): DynamicTexture {
  const tex = new DynamicTexture(name, { width: 256, height: 256 }, scene, true);
  const ctx = tex.getContext();
  if (typeof ctx.clearRect === "function") {
    ctx.clearRect(0, 0, 256, 256);
  }
  if (typeof ctx.createRadialGradient === "function") {
    const grad = ctx.createRadialGradient(128, 128, 4, 128, 128, 122);
    grad.addColorStop(0, innerStop);
    grad.addColorStop(0.38, midStop);
    grad.addColorStop(0.74, outerStop);
    grad.addColorStop(1, edgeStop);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 256, 256);
  } else {
    ctx.fillStyle = innerStop;
    ctx.fillRect(48, 48, 160, 160);
  }
  tex.hasAlpha = true;
  tex.wrapU = Texture.CLAMP_ADDRESSMODE;
  tex.wrapV = Texture.CLAMP_ADDRESSMODE;
  tex.update(true);
  return tex;
}

export interface ArenaLightsRig {
  readonly skyAmbient: HemisphericLight;
  readonly stormKey: DirectionalLight;
}

/**
 * Builds and animates the dark-medieval Sentinel Courtyard arena, 1:1 ARENA_OBSTACLES
 * (including destructible barricades, 2.75m battlements, and 1.45m mantle ledges),
 * instanced `.glb` gothic props, Sentinel Shrine, live Title Slayer Diorama,
 * Hell Rift skybox with colossal Atlan vs. Hell Titan silhouettes, and per-act lighting moods.
 */
export class HellbreakerArenaBuilder {
  static readonly TITLE_DIORAMA_POS = Object.freeze({ x: 2.4, y: 0, z: 7.4 });

  private readonly scene: Scene;
  private readonly catalog: HellbreakerModelCatalog;

  private readonly disposables: { dispose(): void }[] = [];
  private readonly materials: StandardMaterial[] = [];
  private readonly clonedMaterials: Material[] = [];
  private readonly textures: DynamicTexture[] = [];
  private readonly modelInstances: ModelInstance[] = [];

  private readonly skyDomeMat: StandardMaterial;
  private readonly skyDomeTex: DynamicTexture | null;
  private readonly shrineHaloMat: StandardMaterial;
  private readonly riftCoreMesh: Mesh;
  private readonly riftRuneRing: Mesh;
  private readonly riftOuterRing: Mesh;

  // Dynamic obstacle rigs (destructible barricades synced to brokenObstacleIds)
  private readonly barricades = new Map<string, DestructibleBarricadeRig>();
  private readonly brokenIdScratch = new Set<string>();

  // Swappable prop groups (procedural fallbacks swapped to .glb instances on onModelsLoaded)
  private readonly archFallbackRoot: TransformNode;
  private readonly brazierFallbackRoot: TransformNode;
  private readonly brazierFlames: BrazierFlameRig[] = [];
  private readonly banners: BannerRig[] = [];

  // Sentinel Shrine
  private readonly shrineRoot: TransformNode;
  private readonly shrineFallbackRoot: TransformNode;
  private readonly shrineHaloRing: Mesh;
  private readonly shrineMotes: ShrineMote[] = [];
  private shrineEmblemNode: TransformNode | AbstractMesh | null = null;
  private shrineEmblemBaseY = 1.98;

  // Title Screen 3D Slayer Diorama
  private readonly dioramaRoot: TransformNode;
  private readonly dioramaFallbackRoot: TransformNode;
  private dioramaVisible = false;

  // Horizon Atlan Mech vs. Hell Titan silhouettes
  private readonly horizonTitanRoot: TransformNode;
  private readonly horizonTitanFallbackRoot: TransformNode;

  private currentMood: BiomeMood | null = null;
  private modelsSwapped = false;
  private disposed = false;

  constructor(scene: Scene, catalog: HellbreakerModelCatalog) {
    this.scene = scene;
    this.catalog = catalog;

    const useTextures = canCreateProceduralTexture(scene);

    // Core lit architectural materials (strictly <= 4 simultaneous lights)
    const basaltMat = this.registerMaterial(
      createLitMaterial("hb-mat-basalt", scene, PALETTE.wetBasalt, {
        maxLights: MAX_SIMULTANEOUS_LIGHTS,
        specularHex: "#55453B",
        specularPower: 32,
      }),
    );
    const puddleMat = this.registerMaterial(
      createLitMaterial("hb-mat-puddle", scene, "#161A1F", {
        maxLights: MAX_SIMULTANEOUS_LIGHTS,
        specularHex: "#9AB4C8",
        specularPower: 96,
        alpha: 0.72,
      }),
    );
    const wallMat = this.registerMaterial(
      createLitMaterial("hb-mat-wall", scene, PALETTE.stoneArch, {
        maxLights: DISTANT_MAX_LIGHTS,
        specularHex: "#242220",
        specularPower: 16,
      }),
    );
    const pillarMat = this.registerMaterial(
      createLitMaterial("hb-mat-pillar", scene, "#363331", {
        maxLights: MAX_SIMULTANEOUS_LIGHTS,
        specularHex: "#302A26",
        specularPower: 22,
      }),
    );
    const barricadeWoodMat = this.registerMaterial(
      createLitMaterial("hb-mat-barricade-wood", scene, "#4D3322", {
        maxLights: MAX_SIMULTANEOUS_LIGHTS,
        specularHex: "#443226",
        specularPower: 18,
      }),
    );
    const darkIronMat = this.registerMaterial(
      createLitMaterial("hb-mat-arena-iron", scene, PALETTE.gunmetal, {
        maxLights: MAX_SIMULTANEOUS_LIGHTS,
        specularHex: "#7A828A",
        specularPower: 42,
      }),
    );
    const bronzeMat = this.registerMaterial(
      createLitMaterial("hb-mat-arena-bronze", scene, PALETTE.bronze, {
        maxLights: MAX_SIMULTANEOUS_LIGHTS,
        specularHex: "#BA8A58",
        specularPower: 38,
      }),
    );
    const bannerMat = this.registerMaterial(
      createLitMaterial("hb-mat-banner", scene, "#7B221D", {
        maxLights: DISTANT_MAX_LIGHTS,
        specularHex: "#221816",
        backFaceCulling: false,
      }),
    );
    const spireMat = this.registerMaterial(
      createLitMaterial("hb-mat-spire", scene, "#1B1B1E", {
        maxLights: DISTANT_MAX_LIGHTS,
        specularHex: "#201818",
      }),
    );

    // Unlit emissive / skybox / silhouette materials (disableLighting = true)
    const riftCoreMat = this.registerMaterial(
      createUnlitMaterial("hb-mat-rift-core", scene, PALETTE.hellRiftCore, 0.96, false),
    );
    const riftGlowMat = this.registerMaterial(
      createUnlitMaterial("hb-mat-rift-glow", scene, PALETTE.hellRiftGlow, 0.7, false),
    );
    const riftCrimsonMat = this.registerMaterial(
      createUnlitMaterial("hb-mat-rift-crimson", scene, "#A61C14", 0.5, false),
    );
    const fireOrangeMat = this.registerMaterial(
      createUnlitMaterial("hb-mat-arena-fire", scene, PALETTE.hellRiftGlow, 0.92, false),
    );
    const goldEmissiveMat = this.registerMaterial(
      createUnlitMaterial("hb-mat-shrine-gold", scene, PALETTE.currencyGold, 0.95, false),
    );
    this.shrineHaloMat = this.registerMaterial(
      createUnlitMaterial("hb-mat-shrine-halo", scene, PALETTE.waypointGold, 0.72, false),
    );
    const cacheGlintMat = this.registerMaterial(
      createUnlitMaterial("hb-mat-cache-glint", scene, PALETTE.moraleGold, 0.85, false),
    );
    this.skyDomeMat = this.registerMaterial(
      createUnlitMaterial("hb-mat-sky-dome", scene, "#26303A", 1, false),
    );
    const riftAuraDiscMat = this.registerMaterial(
      createUnlitMaterial("hb-mat-rift-aura-disc", scene, "#A61C14", 0.45, false),
    );
    const riftGlowDiscMat = this.registerMaterial(
      createUnlitMaterial("hb-mat-rift-glow-disc", scene, PALETTE.hellRiftGlow, 0.68, false),
    );
    const riftCoreDiscMat = this.registerMaterial(
      createUnlitMaterial("hb-mat-rift-core-disc", scene, PALETTE.hellRiftCore, 0.92, false),
    );

    if (useTextures) {
      const basaltTex = buildBasaltTexture(scene);
      const wallTex = buildStoneWallTexture(scene);
      const bannerTex = buildBannerTexture(scene);
      const skyTex = buildStormSkyTexture(scene, "siege-rain");
      const riftAuraTex = buildRadialRiftTexture(
        scene,
        "hb-rift-aura-tex",
        "rgba(255, 108, 36, 0.68)",
        "rgba(186, 32, 18, 0.40)",
        "rgba(108, 16, 12, 0.14)",
        "rgba(64, 10, 8, 0)",
      );
      const riftGlowTex = buildRadialRiftTexture(
        scene,
        "hb-rift-glow-tex",
        "rgba(255, 194, 96, 0.84)",
        "rgba(255, 96, 28, 0.48)",
        "rgba(176, 30, 14, 0.14)",
        "rgba(112, 16, 10, 0)",
      );
      const riftCoreTex = buildRadialRiftTexture(
        scene,
        "hb-rift-core-tex",
        "rgba(255, 244, 200, 0.96)",
        "rgba(255, 166, 62, 0.68)",
        "rgba(228, 72, 24, 0.18)",
        "rgba(170, 30, 12, 0)",
      );
      this.textures.push(
        basaltTex,
        wallTex,
        bannerTex,
        skyTex,
        riftAuraTex,
        riftGlowTex,
        riftCoreTex,
      );
      this.skyDomeTex = skyTex;

      basaltMat.diffuseTexture = basaltTex;
      basaltMat.diffuseColor = Color3.White();
      wallMat.diffuseTexture = wallTex;
      wallMat.diffuseColor = Color3.White();
      pillarMat.diffuseTexture = wallTex;
      pillarMat.diffuseColor = Color3.FromHexString("#D8D2CC");
      bannerMat.diffuseTexture = bannerTex;
      bannerMat.diffuseColor = Color3.White();

      // Babylon StandardMaterial ADDS emissiveColor + emissiveTexture, so emissiveColor MUST stay Black!
      this.skyDomeMat.emissiveTexture = skyTex;
      this.skyDomeMat.emissiveColor = Color3.Black();

      riftAuraDiscMat.emissiveTexture = riftAuraTex;
      riftAuraDiscMat.opacityTexture = riftAuraTex;
      riftAuraDiscMat.emissiveColor = Color3.Black();
      riftAuraDiscMat.alpha = 1;

      riftGlowDiscMat.emissiveTexture = riftGlowTex;
      riftGlowDiscMat.opacityTexture = riftGlowTex;
      riftGlowDiscMat.emissiveColor = Color3.Black();
      riftGlowDiscMat.alpha = 1;

      riftCoreDiscMat.emissiveTexture = riftCoreTex;
      riftCoreDiscMat.opacityTexture = riftCoreTex;
      riftCoreDiscMat.emissiveColor = Color3.Black();
      riftCoreDiscMat.alpha = 1;
    } else {
      this.skyDomeTex = null;
    }

    // 1. Storm-slate sky dome & blazing Hell Rift + Gothic Spires
    this.buildSkyDome();
    const rift = this.buildHellRiftSkyLandmark(
      spireMat,
      riftCoreMat,
      riftGlowMat,
      riftCrimsonMat,
      riftAuraDiscMat,
      riftGlowDiscMat,
      riftCoreDiscMat,
    );
    this.riftCoreMesh = rift.core;
    this.riftRuneRing = rift.runeRing;
    this.riftOuterRing = rift.outerRing;

    // 2. Horizon colossal Atlan Mech vs. Hell Titan silhouettes (disableLighting = true)
    const horizon = this.buildHorizonTitanSilhouettes();
    this.horizonTitanRoot = horizon.root;
    this.horizonTitanFallbackRoot = horizon.fallbackRoot;

    // 3. Courtyard floor, rain puddles, perimeter walls, crenellations, 1:1 obstacles
    this.buildCourtyardFloorAndWalls(
      basaltMat,
      puddleMat,
      wallMat,
      pillarMat,
      bronzeMat,
      darkIronMat,
    );
    this.buildObstacles(pillarMat, barricadeWoodMat, bronzeMat, darkIronMat, cacheGlintMat);

    // 4. Vaulted gothic arches (procedural fallback swapped for prop-gothic-arch .glb)
    this.archFallbackRoot = this.buildGothicArchFallbacks(pillarMat, darkIronMat);

    // 5. Flaming braziers at BRAZIER_PLACEMENTS
    this.brazierFallbackRoot = this.buildBraziers(pillarMat, bronzeMat, riftCoreMat, fireOrangeMat);

    // 6. Tattered war banners around perimeter
    this.buildWarBanners(darkIronMat, bannerMat);

    // 7. Interactive Sentinel Shrine at SENTINEL_SHRINE_POS
    const shrine = this.buildSentinelShrine(pillarMat, bronzeMat, goldEmissiveMat);
    this.shrineRoot = shrine.root;
    this.shrineFallbackRoot = shrine.fallbackRoot;
    this.shrineHaloRing = shrine.haloRing;
    this.shrineEmblemNode = shrine.fallbackEmblem;

    // 8. Heroic Title Screen 3D Slayer Diorama (hidden until setTitleDioramaVisible(true))
    const diorama = this.buildTitleSlayerDiorama(darkIronMat, bronzeMat);
    this.dioramaRoot = diorama.root;
    this.dioramaFallbackRoot = diorama.fallbackRoot;
    this.dioramaRoot.setEnabled(false);

    // If catalog already loaded synchronously (e.g. mock loader in tests), swap immediately
    if (catalog.getLoadedCount() > 0) {
      this.onModelsLoaded();
    }
  }

  public isTitleDioramaVisible(): boolean {
    return this.dioramaVisible;
  }

  public getCurrentBiomeMood(): BiomeMood | null {
    return this.currentMood;
  }

  public isBarricadeBroken(obstacleId: string): boolean {
    return this.barricades.get(obstacleId)?.broken ?? false;
  }

  public applyBiomeMood(mood: BiomeMood, lights: ArenaLightsRig): void {
    if (this.disposed || this.currentMood === mood) {
      return;
    }
    this.currentMood = mood;
    const preset = BIOME_MOOD_PRESETS[mood];

    this.scene.clearColor.copyFrom(preset.clearColor);
    this.scene.fogMode = Scene.FOGMODE_EXP2;
    this.scene.fogColor.copyFrom(preset.fogColor);
    this.scene.fogDensity = preset.fogDensity;
    this.scene.ambientColor.copyFrom(preset.ambientScene);

    lights.skyAmbient.diffuse.copyFrom(preset.skyDiffuse);
    lights.skyAmbient.groundColor.copyFrom(preset.skyGround);
    lights.skyAmbient.specular.copyFrom(preset.skySpecular);
    lights.skyAmbient.intensity = preset.skyIntensity;

    lights.stormKey.diffuse.copyFrom(preset.keyDiffuse);
    lights.stormKey.specular.copyFrom(preset.keySpecular);
    lights.stormKey.intensity = preset.keyIntensity;

    if (this.skyDomeTex) {
      paintStormSkyTexture(this.skyDomeTex, mood);
      this.skyDomeMat.emissiveColor.set(0, 0, 0);
    } else {
      this.skyDomeMat.emissiveColor.copyFrom(preset.domeTint);
    }
  }

  public setTitleDioramaVisible(visible: boolean): void {
    if (this.disposed) {
      return;
    }
    this.dioramaVisible = visible;
    if (this.dioramaRoot.isEnabled() !== visible) {
      this.dioramaRoot.setEnabled(visible);
    }
  }

  public onModelsLoaded(): void {
    if (this.disposed || this.modelsSwapped) {
      return;
    }
    if (this.catalog.getLoadedCount() === 0) {
      return;
    }
    this.modelsSwapped = true;

    // 1. Vaulted Gothic Arches around perimeter
    if (this.catalog.isLoaded("prop-gothic-arch")) {
      let placed = 0;
      for (let i = 0; i < GOTHIC_ARCH_PLACEMENTS.length; i += 1) {
        const pose = GOTHIC_ARCH_PLACEMENTS[i];
        if (!pose) {
          continue;
        }
        const inst = this.catalog.instantiate("prop-gothic-arch", {
          namePrefix: `hb-arch-glb-${String(i)}`,
          maxSimultaneousLights: DISTANT_MAX_LIGHTS,
        });
        if (!inst) {
          continue;
        }
        inst.root.position.set(pose.x, 0, pose.z);
        inst.root.rotation.y = pose.yaw;
        inst.freeze();
        this.modelInstances.push(inst);
        placed += 1;
      }
      if (placed > 0) {
        this.archFallbackRoot.setEnabled(false);
      }
    }

    // 2. Flaming Braziers at BRAZIER_PLACEMENTS
    if (this.catalog.isLoaded("prop-brazier")) {
      let placed = 0;
      for (let i = 0; i < BRAZIER_PLACEMENTS.length; i += 1) {
        const b = BRAZIER_PLACEMENTS[i];
        if (!b) {
          continue;
        }
        const inst = this.catalog.instantiate("prop-brazier", {
          namePrefix: `hb-brazier-glb-${String(i)}`,
          maxSimultaneousLights: MAX_SIMULTANEOUS_LIGHTS,
        });
        if (!inst) {
          continue;
        }
        const baseOffsetY = Math.max(0, b.height - 1.55);
        inst.root.position.set(b.x, baseOffsetY, b.z);
        inst.freeze();
        this.modelInstances.push(inst);
        placed += 1;
      }
      if (placed > 0) {
        this.brazierFallbackRoot.setEnabled(false);
      }
    }

    // 3. Tattered War Banners
    if (this.catalog.isLoaded("prop-war-banner")) {
      for (let i = 0; i < this.banners.length; i += 1) {
        const rig = this.banners[i];
        if (!rig) {
          continue;
        }
        const inst = this.catalog.instantiate("prop-war-banner", {
          namePrefix: `hb-banner-glb-${String(i)}`,
          maxSimultaneousLights: DISTANT_MAX_LIGHTS,
        });
        if (!inst) {
          continue;
        }
        inst.root.position.set(rig.pose.x, 0.3, rig.pose.z);
        inst.root.rotation.y = rig.pose.yaw;
        this.modelInstances.push(inst);
        rig.glbNode = inst.root;
        rig.fallbackRoot.setEnabled(false);
      }
    }

    // 4. Interactive Sentinel Shrine
    if (this.catalog.isLoaded("prop-sentinel-shrine")) {
      const inst = this.catalog.instantiate("prop-sentinel-shrine", {
        namePrefix: "hb-shrine-glb",
        maxSimultaneousLights: MAX_SIMULTANEOUS_LIGHTS,
        parent: this.shrineRoot,
      });
      if (inst) {
        this.modelInstances.push(inst);
        this.shrineFallbackRoot.setEnabled(false);

        const emblem = this.findNamedChild(inst.root, "FloatingEmblem");
        if (emblem) {
          emblem.rotationQuaternion = null;
          this.shrineEmblemNode = emblem;
          this.shrineEmblemBaseY = emblem.position.y;
        }
      }
    }

    // 5. Title Screen 3D Slayer Diorama
    if (this.catalog.isLoaded("slayer-diorama")) {
      const inst = this.catalog.instantiate("slayer-diorama", {
        namePrefix: "hb-diorama-glb",
        maxSimultaneousLights: MAX_SIMULTANEOUS_LIGHTS,
        parent: this.dioramaRoot,
      });
      if (inst) {
        this.modelInstances.push(inst);
        this.dioramaFallbackRoot.setEnabled(false);
      }
    }

    // 6. Colossal Horizon Atlan vs. Hell Titan Silhouette (unlit disableLighting = true)
    if (this.catalog.isLoaded("enemy-atlan-titan")) {
      const inst = this.catalog.instantiate("enemy-atlan-titan", {
        namePrefix: "hb-horizon-titan-glb",
        doNotInstantiate: true,
        parent: this.horizonTitanRoot,
      });
      if (inst) {
        this.applyUnlitHorizonSilhouette(inst.root);
        this.modelInstances.push(inst);
        this.horizonTitanFallbackRoot.setEnabled(false);
      }
    }
  }

  public update(_dtSec: number, snapshot: SimSnapshot): void {
    if (this.disposed) {
      return;
    }

    const clock = snapshot.visualClockSec;

    // 1. Sync destructible barricades 1:1 with snapshot.brokenObstacleIds (zero allocations)
    this.brokenIdScratch.clear();
    for (let i = 0; i < snapshot.brokenObstacleIds.length; i += 1) {
      const id = snapshot.brokenObstacleIds[i];
      if (id !== undefined) {
        this.brokenIdScratch.add(id);
      }
    }
    for (const rig of this.barricades.values()) {
      const isBroken = this.brokenIdScratch.has(rig.id);
      if (isBroken !== rig.broken) {
        rig.broken = isBroken;
        rig.intactRoot.setEnabled(!isBroken);
        rig.rubbleRoot.setEnabled(isBroken);
      }
    }

    // 2. Blazing Hell Rift pulse & counter-rotating pentagram rune halos
    const riftPulse = 1 + Math.sin(clock * 3.2) * 0.08;
    this.riftCoreMesh.scaling.x = 0.22 * riftPulse;
    this.riftRuneRing.rotation.y = clock * 0.22;
    this.riftOuterRing.rotation.y = -clock * 0.14;

    // 3. Horizon Atlan vs. Hell Titan backdrop (hidden during playable Wave 5 Atlan Climax)
    const showHorizonTitan = snapshot.simMode !== "atlan";
    if (this.horizonTitanRoot.isEnabled() !== showHorizonTitan) {
      this.horizonTitanRoot.setEnabled(showHorizonTitan);
    }
    if (showHorizonTitan) {
      this.horizonTitanRoot.rotation.z = Math.sin(clock * 0.45) * 0.015;
    }

    // 4. Flickering courtyard brazier flames
    for (let i = 0; i < this.brazierFlames.length; i += 1) {
      const f = this.brazierFlames[i];
      if (!f) {
        continue;
      }
      const flickerA = 0.88 + Math.sin(clock * 11.5 + f.phase) * 0.14;
      const flickerB = 0.92 + Math.cos(clock * 15.2 + f.phase * 1.3) * 0.12;
      f.outer.scaling.set(flickerB, flickerA, flickerB);
      f.outer.position.y = f.baseY + (flickerA - 1) * 0.35;
      f.inner.scaling.set(flickerA, flickerB, flickerA);
    }

    // 5. Subtle wind sway on war banners
    for (let i = 0; i < this.banners.length; i += 1) {
      const b = this.banners[i];
      if (!b) {
        continue;
      }
      const sway = Math.sin(clock * 2.1 + b.phase) * 0.06;
      if (b.glbNode) {
        b.glbNode.rotation.z = sway * 0.35;
      } else {
        b.fallbackCloth.rotation.x = 0.04 + sway;
      }
    }

    // 6. Sentinel Shrine rotating golden emblem & floating beacon motes
    const shrineActive = snapshot.shrineAvailable || snapshot.shrineNearPlayer;
    if (this.shrineEmblemNode) {
      this.shrineEmblemNode.rotation.y = clock * (shrineActive ? 1.45 : 0.75);
      this.shrineEmblemNode.position.y = this.shrineEmblemBaseY + Math.sin(clock * 2.4) * 0.09;
    }
    const haloScale = shrineActive
      ? 1.08 + Math.sin(clock * 5.2) * 0.06
      : 0.96 + Math.sin(clock * 2.0) * 0.03;
    this.shrineHaloRing.scaling.set(haloScale, 1, haloScale);
    this.shrineHaloMat.alpha = shrineActive ? 0.88 : 0.45;

    for (let i = 0; i < this.shrineMotes.length; i += 1) {
      const mote = this.shrineMotes[i];
      if (!mote) {
        continue;
      }
      const angle = mote.angleOffset + clock * (shrineActive ? 0.95 : 0.45);
      const y = 0.4 + ((clock * mote.speed + mote.heightOffset) % 3.6);
      mote.mesh.position.set(Math.cos(angle) * mote.radius, y, Math.sin(angle) * mote.radius);
      mote.mesh.rotation.y = clock * 2.5 + i;
      const mScale = shrineActive ? 1.15 : 0.75;
      mote.mesh.scaling.set(mScale, mScale, mScale);
    }

    // 7. Subtle Title Screen Slayer Diorama heroic breathing stance when visible
    if (this.dioramaVisible && this.dioramaRoot.isEnabled()) {
      this.dioramaRoot.rotation.y = -0.32 + Math.sin(clock * 0.65) * 0.04;
    }
  }

  public dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;

    for (let i = 0; i < this.modelInstances.length; i += 1) {
      this.modelInstances[i]?.dispose();
    }
    this.modelInstances.length = 0;

    for (let i = this.disposables.length - 1; i >= 0; i -= 1) {
      this.disposables[i]?.dispose();
    }
    this.disposables.length = 0;

    for (let i = 0; i < this.clonedMaterials.length; i += 1) {
      this.clonedMaterials[i]?.dispose();
    }
    this.clonedMaterials.length = 0;

    for (let i = 0; i < this.textures.length; i += 1) {
      this.textures[i]?.dispose();
    }
    this.textures.length = 0;

    for (let i = 0; i < this.materials.length; i += 1) {
      this.materials[i]?.dispose();
    }
    this.materials.length = 0;

    this.barricades.clear();
    this.brazierFlames.length = 0;
    this.banners.length = 0;
    this.shrineMotes.length = 0;
    this.shrineEmblemNode = null;
  }

  private registerMaterial(mat: StandardMaterial): StandardMaterial {
    this.materials.push(mat);
    return mat;
  }

  private trackMesh(mesh: Mesh): Mesh {
    mesh.isPickable = false;
    this.disposables.push(mesh);
    return mesh;
  }

  private trackNode(node: TransformNode): TransformNode {
    this.disposables.push(node);
    return node;
  }

  private findNamedChild(root: TransformNode, token: string): AbstractMesh | null {
    const meshes = root.getChildMeshes(false);
    for (let i = 0; i < meshes.length; i += 1) {
      const m = meshes[i];
      if (m && m.name.includes(token)) {
        return m;
      }
    }
    return null;
  }

  private applyUnlitHorizonSilhouette(root: TransformNode): void {
    const clonedBySource = new Map<Material, StandardMaterial>();
    const meshes = root.getChildMeshes(false);
    for (let i = 0; i < meshes.length; i += 1) {
      const mesh = meshes[i];
      if (!mesh) {
        continue;
      }
      mesh.isPickable = false;
      const src = mesh.material;
      if (!src) {
        continue;
      }
      let unlit = clonedBySource.get(src);
      if (!unlit) {
        unlit = new StandardMaterial(`${src.name}_horizon_unlit`, this.scene);
        unlit.disableLighting = true;
        unlit.diffuseColor = Color3.Black();
        unlit.specularColor = Color3.Black();
        if (src instanceof StandardMaterial) {
          const em = src.emissiveColor;
          const isGlowing = em.r > 0.25 || em.g > 0.25 || em.b > 0.25;
          unlit.emissiveColor = isGlowing
            ? em.clone()
            : new Color3(
                Math.max(0.08, src.diffuseColor.r * 0.35),
                Math.max(0.08, src.diffuseColor.g * 0.35),
                Math.max(0.1, src.diffuseColor.b * 0.4),
              );
        } else {
          unlit.emissiveColor = Color3.FromHexString("#1F2229");
        }
        unlit.freeze();
        clonedBySource.set(src, unlit);
        this.clonedMaterials.push(unlit);
      }
      mesh.material = unlit;
    }
  }

  private buildSkyDome(): void {
    const dome = this.trackMesh(
      CreateSphere(
        "hb-sky-dome",
        { diameter: 220, segments: 12, sideOrientation: 1, updatable: false },
        this.scene,
      ),
    );
    dome.position.set(0, 12, 0);
    dome.material = this.skyDomeMat;
    dome.applyFog = false;
    freezeStaticMesh(dome, true);
  }

  private buildCourtyardFloorAndWalls(
    basaltMat: StandardMaterial,
    puddleMat: StandardMaterial,
    wallMat: StandardMaterial,
    pillarMat: StandardMaterial,
    bronzeMat: StandardMaterial,
    darkIronMat: StandardMaterial,
  ): void {
    const arenaSpan = ARENA_HALF_SIZE * 2;

    // Main wet basalt courtyard floor
    const floor = this.trackMesh(
      CreateGround(
        "hb-courtyard-floor",
        { width: arenaSpan + 4, height: arenaSpan + 4, subdivisions: 2, updatable: false },
        this.scene,
      ),
    );
    floor.material = basaltMat;
    freezeStaticMesh(floor, true);

    // Glossy rain-puddle specular discs reflecting brazier fire & acid glow
    for (let i = 0; i < PUDDLE_PLACEMENTS.length; i += 1) {
      const p = PUDDLE_PLACEMENTS[i];
      if (!p) {
        continue;
      }
      const puddle = this.trackMesh(
        CreateDisc(
          `hb-puddle-${String(i)}`,
          { radius: p.radius, tessellation: 14, updatable: false },
          this.scene,
        ),
      );
      puddle.position.set(p.x, 0.014, p.z);
      puddle.rotation.set(Math.PI * 0.5, p.yaw, 0);
      puddle.scaling.set(1, p.scaleZ, 1);
      puddle.material = puddleMat;
      freezeStaticMesh(puddle, true);
    }

    // Outer dark volcanic skirt so horizon never shows an edge
    const outerSkirtMat = this.registerMaterial(
      createLitMaterial("hb-mat-outer-skirt", this.scene, "#151415", {
        maxLights: DISTANT_MAX_LIGHTS,
        specularHex: "#101010",
      }),
    );
    const outerSkirt = this.trackMesh(
      CreateGround(
        "hb-outer-skirt",
        { width: 170, height: 170, subdivisions: 1, updatable: false },
        this.scene,
      ),
    );
    outerSkirt.position.y = -0.18;
    outerSkirt.material = outerSkirtMat;
    freezeStaticMesh(outerSkirt, true);

    // Central Sentinel courtyard bronze medallion ring
    const centerRing = this.trackMesh(
      CreateTorus(
        "hb-courtyard-ring",
        { diameter: 11.5, thickness: 0.42, tessellation: 28, updatable: false },
        this.scene,
      ),
    );
    centerRing.position.y = 0.02;
    centerRing.scaling.y = 0.16;
    centerRing.material = bronzeMat;
    freezeStaticMesh(centerRing, true);

    // 4 perimeter gothic walls
    const wallSpan = arenaSpan + WALL_THICKNESS * 2;
    const wallSpecs: readonly {
      readonly name: string;
      readonly x: number;
      readonly z: number;
      readonly w: number;
      readonly d: number;
    }[] = [
      {
        name: "hb-wall-n",
        x: 0,
        z: -(ARENA_HALF_SIZE + WALL_THICKNESS * 0.5),
        w: wallSpan,
        d: WALL_THICKNESS,
      },
      {
        name: "hb-wall-s",
        x: 0,
        z: ARENA_HALF_SIZE + WALL_THICKNESS * 0.5,
        w: wallSpan,
        d: WALL_THICKNESS,
      },
      {
        name: "hb-wall-w",
        x: -(ARENA_HALF_SIZE + WALL_THICKNESS * 0.5),
        z: 0,
        w: WALL_THICKNESS,
        d: wallSpan,
      },
      {
        name: "hb-wall-e",
        x: ARENA_HALF_SIZE + WALL_THICKNESS * 0.5,
        z: 0,
        w: WALL_THICKNESS,
        d: wallSpan,
      },
    ];

    for (let i = 0; i < wallSpecs.length; i += 1) {
      const spec = wallSpecs[i];
      if (!spec) {
        continue;
      }
      const wall = this.trackMesh(
        CreateBox(
          spec.name,
          { width: spec.w, height: WALL_HEIGHT, depth: spec.d, updatable: false },
          this.scene,
        ),
      );
      wall.position.set(spec.x, WALL_HEIGHT * 0.5, spec.z);
      wall.material = wallMat;
      freezeStaticMesh(wall, true);
    }

    // Instanced crenellation merlons & gothic wall buttresses
    const merlonProto = this.trackMesh(
      CreateBox("hb-merlon-proto", { width: 1.9, height: 1.35, depth: 1.75 }, this.scene),
    );
    merlonProto.material = wallMat;
    merlonProto.setEnabled(false);

    const buttressProto = this.trackMesh(
      CreateBox(
        "hb-buttress-proto",
        { width: 1.25, height: WALL_HEIGHT + 0.4, depth: 1.1 },
        this.scene,
      ),
    );
    buttressProto.material = pillarMat;
    buttressProto.setEnabled(false);

    const ironTrimProto = this.trackMesh(
      CreateBox("hb-wall-trim-proto", { width: 4.8, height: 0.6, depth: 0.7 }, this.scene),
    );
    ironTrimProto.material = darkIronMat;
    ironTrimProto.setEnabled(false);

    const merlonOffset = ARENA_HALF_SIZE + WALL_THICKNESS * 0.5;
    const buttressOffset = ARENA_HALF_SIZE - 0.15;

    for (let idx = -5; idx <= 5; idx += 1) {
      const coord = idx * 4.4;
      const merlonY = WALL_HEIGHT + 0.62;

      const mN = merlonProto.createInstance(`hb-merlon-n-${String(idx)}`);
      mN.isPickable = false;
      mN.position.set(coord, merlonY, -merlonOffset);
      mN.freezeWorldMatrix();
      this.disposables.push(mN);

      const mS = merlonProto.createInstance(`hb-merlon-s-${String(idx)}`);
      mS.isPickable = false;
      mS.position.set(coord, merlonY, merlonOffset);
      mS.freezeWorldMatrix();
      this.disposables.push(mS);

      const mW = merlonProto.createInstance(`hb-merlon-w-${String(idx)}`);
      mW.isPickable = false;
      mW.position.set(-merlonOffset, merlonY, coord);
      mW.rotation.y = Math.PI * 0.5;
      mW.freezeWorldMatrix();
      this.disposables.push(mW);

      const mE = merlonProto.createInstance(`hb-merlon-e-${String(idx)}`);
      mE.isPickable = false;
      mE.position.set(merlonOffset, merlonY, coord);
      mE.rotation.y = Math.PI * 0.5;
      mE.freezeWorldMatrix();
      this.disposables.push(mE);

      if (idx % 2 === 0) {
        const bN = buttressProto.createInstance(`hb-buttress-n-${String(idx)}`);
        bN.isPickable = false;
        bN.position.set(coord, WALL_HEIGHT * 0.5, -buttressOffset);
        bN.freezeWorldMatrix();
        this.disposables.push(bN);

        const bS = buttressProto.createInstance(`hb-buttress-s-${String(idx)}`);
        bS.isPickable = false;
        bS.position.set(coord, WALL_HEIGHT * 0.5, buttressOffset);
        bS.freezeWorldMatrix();
        this.disposables.push(bS);

        const bW = buttressProto.createInstance(`hb-buttress-w-${String(idx)}`);
        bW.isPickable = false;
        bW.position.set(-buttressOffset, WALL_HEIGHT * 0.5, coord);
        bW.rotation.y = Math.PI * 0.5;
        bW.freezeWorldMatrix();
        this.disposables.push(bW);

        const bE = buttressProto.createInstance(`hb-buttress-e-${String(idx)}`);
        bE.isPickable = false;
        bE.position.set(buttressOffset, WALL_HEIGHT * 0.5, coord);
        bE.rotation.y = Math.PI * 0.5;
        bE.freezeWorldMatrix();
        this.disposables.push(bE);

        const tN = ironTrimProto.createInstance(`hb-trim-n-${String(idx)}`);
        tN.isPickable = false;
        tN.position.set(coord, WALL_HEIGHT - 1.1, -buttressOffset + 0.15);
        tN.freezeWorldMatrix();
        this.disposables.push(tN);
      }
    }
  }

  private buildObstacles(
    pillarMat: StandardMaterial,
    barricadeWoodMat: StandardMaterial,
    bronzeMat: StandardMaterial,
    darkIronMat: StandardMaterial,
    cacheGlintMat: StandardMaterial,
  ): void {
    for (let i = 0; i < ARENA_OBSTACLES.length; i += 1) {
      const obs = ARENA_OBSTACLES[i];
      if (!obs) {
        continue;
      }
      if (obs.kind === "pillar") {
        this.buildPillarObstacle(obs, pillarMat, bronzeMat, darkIronMat);
      } else if (obs.kind === "barricade") {
        this.buildBarricadeObstacle(obs, barricadeWoodMat, darkIronMat, cacheGlintMat);
      } else if (obs.kind === "battlement") {
        this.buildBattlementObstacle(obs, pillarMat, darkIronMat, bronzeMat);
      } else {
        this.buildLedgeObstacle(obs, pillarMat, bronzeMat, darkIronMat);
      }
    }
  }

  private buildPillarObstacle(
    obs: ArenaObstacle,
    pillarMat: StandardMaterial,
    bronzeMat: StandardMaterial,
    darkIronMat: StandardMaterial,
  ): void {
    const w = obs.halfW * 2;
    const d = obs.halfD * 2;

    const shaft = this.trackMesh(
      CreateBox(
        `hb-${obs.id}-shaft`,
        { width: w * 0.86, height: obs.height, depth: d * 0.86, updatable: false },
        this.scene,
      ),
    );
    shaft.position.set(obs.x, obs.height * 0.5, obs.z);
    shaft.material = pillarMat;
    freezeStaticMesh(shaft, true);

    const plinth = this.trackMesh(
      CreateBox(
        `hb-${obs.id}-plinth`,
        { width: w, height: 0.72, depth: d, updatable: false },
        this.scene,
      ),
    );
    plinth.position.set(obs.x, 0.36, obs.z);
    plinth.material = darkIronMat;
    freezeStaticMesh(plinth, true);

    const capital = this.trackMesh(
      CreateBox(
        `hb-${obs.id}-capital`,
        { width: w * 1.08, height: 0.65, depth: d * 1.08, updatable: false },
        this.scene,
      ),
    );
    capital.position.set(obs.x, obs.height - 0.32, obs.z);
    capital.material = bronzeMat;
    freezeStaticMesh(capital, true);

    const midBand = this.trackMesh(
      CreateBox(
        `hb-${obs.id}-band`,
        { width: w * 0.94, height: 0.35, depth: d * 0.94, updatable: false },
        this.scene,
      ),
    );
    midBand.position.set(obs.x, obs.height * 0.52, obs.z);
    midBand.material = bronzeMat;
    freezeStaticMesh(midBand, true);
  }

  private buildBarricadeObstacle(
    obs: ArenaObstacle,
    barricadeWoodMat: StandardMaterial,
    darkIronMat: StandardMaterial,
    cacheGlintMat: StandardMaterial,
  ): void {
    const w = obs.halfW * 2;
    const d = obs.halfD * 2;

    const intactRoot = this.trackNode(new TransformNode(`hb-${obs.id}-intact`, this.scene));
    intactRoot.position.set(obs.x, 0, obs.z);

    // Timber-and-iron reinforced smashable barricade
    const body = this.trackMesh(
      CreateBox(
        `hb-${obs.id}-body`,
        { width: w, height: obs.height, depth: d, updatable: false },
        this.scene,
      ),
    );
    body.parent = intactRoot;
    body.position.set(0, obs.height * 0.5, 0);
    body.material = barricadeWoodMat;
    freezeStaticMesh(body, true);

    const cap = this.trackMesh(
      CreateBox(
        `hb-${obs.id}-cap`,
        { width: w + 0.14, height: 0.22, depth: d + 0.14, updatable: false },
        this.scene,
      ),
    );
    cap.parent = intactRoot;
    cap.position.set(0, obs.height + 0.04, 0);
    cap.material = darkIronMat;
    freezeStaticMesh(cap, true);

    // Iron reinforcement band + Shield Charge visual cue emblem
    const band = this.trackMesh(
      CreateBox(
        `hb-${obs.id}-band`,
        { width: w + 0.08, height: 0.24, depth: d + 0.08, updatable: false },
        this.scene,
      ),
    );
    band.parent = intactRoot;
    band.position.set(0, obs.height * 0.5, 0);
    band.material = darkIronMat;
    freezeStaticMesh(band, true);

    const glint = this.trackMesh(
      CreateBox(
        `hb-${obs.id}-glint`,
        {
          width: w > d ? 0.55 : w + 0.12,
          height: 0.18,
          depth: d > w ? 0.55 : d + 0.12,
          updatable: false,
        },
        this.scene,
      ),
    );
    glint.parent = intactRoot;
    glint.position.set(0, obs.height * 0.5, 0);
    glint.material = cacheGlintMat;
    freezeStaticMesh(glint, true);

    // Crumbled low rubble pile revealed when smashed by Shield Charge
    const rubbleRoot = this.trackNode(new TransformNode(`hb-${obs.id}-rubble`, this.scene));
    rubbleRoot.position.set(obs.x, 0, obs.z);

    for (let k = 0; k < 3; k += 1) {
      const sign = k - 1;
      const plank = this.trackMesh(
        CreateBox(
          `hb-${obs.id}-rubble-${String(k)}`,
          {
            width: w > d ? w * 0.32 : w * 0.85,
            height: 0.16,
            depth: d > w ? d * 0.32 : d * 0.85,
            updatable: false,
          },
          this.scene,
        ),
      );
      plank.parent = rubbleRoot;
      plank.position.set(
        w > d ? sign * w * 0.26 : sign * 0.22,
        0.08,
        d > w ? sign * d * 0.26 : sign * 0.18,
      );
      plank.rotation.set(sign * 0.12, sign * 0.45, sign * 0.08);
      plank.material = k === 1 ? darkIronMat : barricadeWoodMat;
      freezeStaticMesh(plank, true);
    }
    rubbleRoot.setEnabled(false);

    this.barricades.set(obs.id, {
      id: obs.id,
      intactRoot,
      rubbleRoot,
      broken: false,
    });
  }

  private buildBattlementObstacle(
    obs: ArenaObstacle,
    pillarMat: StandardMaterial,
    darkIronMat: StandardMaterial,
    bronzeMat: StandardMaterial,
  ): void {
    const w = obs.halfW * 2;
    const d = obs.halfD * 2;

    const body = this.trackMesh(
      CreateBox(
        `hb-${obs.id}-body`,
        { width: w, height: obs.height, depth: d, updatable: false },
        this.scene,
      ),
    );
    body.position.set(obs.x, obs.height * 0.5, obs.z);
    body.material = pillarMat;
    freezeStaticMesh(body, true);

    // Walkable iron parapet deck lip
    const deck = this.trackMesh(
      CreateBox(
        `hb-${obs.id}-deck`,
        { width: w + 0.16, height: 0.18, depth: d + 0.16, updatable: false },
        this.scene,
      ),
    );
    deck.position.set(obs.x, obs.height - 0.08, obs.z);
    deck.material = darkIronMat;
    freezeStaticMesh(deck, true);

    // Bronze gothic corner brackets
    for (let s = -1; s <= 1; s += 2) {
      const bracket = this.trackMesh(
        CreateBox(
          `hb-${obs.id}-bracket-${s < 0 ? "l" : "r"}`,
          { width: 0.45, height: obs.height * 0.92, depth: d + 0.12, updatable: false },
          this.scene,
        ),
      );
      bracket.position.set(obs.x + s * (obs.halfW - 0.35), obs.height * 0.46, obs.z);
      bracket.material = bronzeMat;
      freezeStaticMesh(bracket, true);
    }
  }

  private buildLedgeObstacle(
    obs: ArenaObstacle,
    pillarMat: StandardMaterial,
    bronzeMat: StandardMaterial,
    darkIronMat: StandardMaterial,
  ): void {
    const w = obs.halfW * 2;
    const d = obs.halfD * 2;

    const body = this.trackMesh(
      CreateBox(
        `hb-${obs.id}-body`,
        { width: w, height: obs.height, depth: d, updatable: false },
        this.scene,
      ),
    );
    body.position.set(obs.x, obs.height * 0.5, obs.z);
    body.material = pillarMat;
    freezeStaticMesh(body, true);

    // Mantle-ready forged bronze top lip so step-ledges read immediately at 10-foot distance
    const lip = this.trackMesh(
      CreateBox(
        `hb-${obs.id}-lip`,
        { width: w + 0.1, height: 0.14, depth: d + 0.1, updatable: false },
        this.scene,
      ),
    );
    lip.position.set(obs.x, obs.height - 0.05, obs.z);
    lip.material = bronzeMat;
    freezeStaticMesh(lip, true);

    const base = this.trackMesh(
      CreateBox(
        `hb-${obs.id}-base`,
        { width: w + 0.16, height: 0.24, depth: d + 0.16, updatable: false },
        this.scene,
      ),
    );
    base.position.set(obs.x, 0.12, obs.z);
    base.material = darkIronMat;
    freezeStaticMesh(base, true);
  }

  private buildGothicArchFallbacks(
    pillarMat: StandardMaterial,
    darkIronMat: StandardMaterial,
  ): TransformNode {
    const root = this.trackNode(new TransformNode("hb-gothic-arches-fallback", this.scene));

    const pierProto = this.trackMesh(
      CreateBox("hb-arch-pier-proto", { width: 1.05, height: 6.2, depth: 1.25 }, this.scene),
    );
    pierProto.material = pillarMat;
    pierProto.setEnabled(false);

    const lintelProto = this.trackMesh(
      CreateBox("hb-arch-lintel-proto", { width: 5.8, height: 1.15, depth: 1.35 }, this.scene),
    );
    lintelProto.material = darkIronMat;
    lintelProto.setEnabled(false);

    for (let i = 0; i < GOTHIC_ARCH_PLACEMENTS.length; i += 1) {
      const pose = GOTHIC_ARCH_PLACEMENTS[i];
      if (!pose) {
        continue;
      }
      const bay = this.trackNode(new TransformNode(`hb-arch-fb-${String(i)}`, this.scene));
      bay.parent = root;
      bay.position.set(pose.x, 0, pose.z);
      bay.rotation.y = pose.yaw;

      const leftPier = pierProto.createInstance(`hb-arch-fb-l-${String(i)}`);
      leftPier.parent = bay;
      leftPier.isPickable = false;
      leftPier.position.set(-2.3, 3.1, 0);
      leftPier.freezeWorldMatrix();
      this.disposables.push(leftPier);

      const rightPier = pierProto.createInstance(`hb-arch-fb-r-${String(i)}`);
      rightPier.parent = bay;
      rightPier.isPickable = false;
      rightPier.position.set(2.3, 3.1, 0);
      rightPier.freezeWorldMatrix();
      this.disposables.push(rightPier);

      const lintel = lintelProto.createInstance(`hb-arch-fb-top-${String(i)}`);
      lintel.parent = bay;
      lintel.isPickable = false;
      lintel.position.set(0, 6.4, 0);
      lintel.freezeWorldMatrix();
      this.disposables.push(lintel);
    }

    return root;
  }

  private buildBraziers(
    pillarMat: StandardMaterial,
    bronzeMat: StandardMaterial,
    coreMat: StandardMaterial,
    outerMat: StandardMaterial,
  ): TransformNode {
    const fallbackRoot = this.trackNode(new TransformNode("hb-braziers-fallback", this.scene));

    const pedestalProto = this.trackMesh(
      CreateCylinder(
        "hb-brazier-pedestal-proto",
        { height: 2.0, diameterBottom: 0.95, diameterTop: 0.58, tessellation: 8 },
        this.scene,
      ),
    );
    pedestalProto.material = pillarMat;
    pedestalProto.setEnabled(false);

    const bowlProto = this.trackMesh(
      CreateCylinder(
        "hb-brazier-bowl-proto",
        { height: 0.52, diameterBottom: 0.55, diameterTop: 1.28, tessellation: 10 },
        this.scene,
      ),
    );
    bowlProto.material = bronzeMat;
    bowlProto.setEnabled(false);

    const flameOuterProto = this.trackMesh(
      CreateCylinder(
        "hb-brazier-flame-outer-proto",
        { height: 1.25, diameterBottom: 0.88, diameterTop: 0.08, tessellation: 6 },
        this.scene,
      ),
    );
    flameOuterProto.material = outerMat;
    flameOuterProto.setEnabled(false);

    const flameInnerProto = this.trackMesh(
      CreateCylinder(
        "hb-brazier-flame-inner-proto",
        { height: 0.85, diameterBottom: 0.48, diameterTop: 0.04, tessellation: 6 },
        this.scene,
      ),
    );
    flameInnerProto.material = coreMat;
    flameInnerProto.setEnabled(false);

    for (let i = 0; i < BRAZIER_PLACEMENTS.length; i += 1) {
      const b = BRAZIER_PLACEMENTS[i];
      if (!b) {
        continue;
      }

      // Low grounding basalt plinth (visible under .glb when b.height > 1.65)
      const plinthH = Math.max(0.2, b.height - 1.55);
      const plinth = this.trackMesh(
        CreateCylinder(
          `hb-brazier-plinth-${String(i)}`,
          { height: plinthH, diameterBottom: 1.32, diameterTop: 1.15, tessellation: 8 },
          this.scene,
        ),
      );
      plinth.position.set(b.x, plinthH * 0.5, b.z);
      plinth.material = pillarMat;
      freezeStaticMesh(plinth, true);

      // Procedural fallback shaft + bowl (hidden once prop-brazier .glb mounts)
      const pedH = Math.max(1.2, b.height - 0.35);
      const ped = pedestalProto.createInstance(`hb-brazier-ped-${String(i)}`);
      ped.parent = fallbackRoot;
      ped.isPickable = false;
      ped.position.set(b.x, pedH * 0.5, b.z);
      ped.scaling.y = pedH / 2.0;
      ped.freezeWorldMatrix();
      this.disposables.push(ped);

      const bowl = bowlProto.createInstance(`hb-brazier-bowl-${String(i)}`);
      bowl.parent = fallbackRoot;
      bowl.isPickable = false;
      bowl.position.set(b.x, b.height, b.z);
      bowl.freezeWorldMatrix();
      this.disposables.push(bowl);

      // Instanced flickering fire flames (always visible above bowl)
      const flameY = b.height + 0.58;
      const outer = flameOuterProto.createInstance(`hb-brazier-flame-outer-${String(i)}`);
      outer.isPickable = false;
      outer.position.set(b.x, flameY, b.z);
      this.disposables.push(outer);

      const inner = flameInnerProto.createInstance(`hb-brazier-flame-inner-${String(i)}`);
      inner.isPickable = false;
      inner.position.set(b.x, flameY - 0.1, b.z);
      this.disposables.push(inner);

      this.brazierFlames.push({ inner, outer, baseY: flameY, phase: i * 1.37 });
    }

    return fallbackRoot;
  }

  private buildWarBanners(darkIronMat: StandardMaterial, bannerMat: StandardMaterial): void {
    const bannerPoleProto = this.trackMesh(
      CreateCylinder(
        "hb-banner-pole-proto",
        { height: 5.4, diameter: 0.12, tessellation: 8 },
        this.scene,
      ),
    );
    bannerPoleProto.material = darkIronMat;
    bannerPoleProto.setEnabled(false);

    const bannerClothProto = this.trackMesh(
      CreatePlane("hb-banner-cloth-proto", { width: 1.25, height: 3.1 }, this.scene),
    );
    bannerClothProto.material = bannerMat;
    bannerClothProto.setEnabled(false);

    for (let i = 0; i < BANNER_PLACEMENTS.length; i += 1) {
      const b = BANNER_PLACEMENTS[i];
      if (!b) {
        continue;
      }
      const fallbackRoot = this.trackNode(
        new TransformNode(`hb-banner-fb-${String(i)}`, this.scene),
      );
      fallbackRoot.position.set(b.x, 0, b.z);
      fallbackRoot.rotation.y = b.yaw;

      const pole = bannerPoleProto.createInstance(`hb-banner-pole-${String(i)}`);
      pole.parent = fallbackRoot;
      pole.isPickable = false;
      pole.position.set(0, 3.2, 0);
      pole.freezeWorldMatrix();
      this.disposables.push(pole);

      const cloth = bannerClothProto.createInstance(`hb-banner-cloth-${String(i)}`);
      cloth.parent = fallbackRoot;
      cloth.isPickable = false;
      cloth.position.set(0, 4.1, 0.08);
      this.disposables.push(cloth);

      this.banners.push({
        fallbackRoot,
        fallbackCloth: cloth,
        pose: b,
        phase: i * 0.9,
        glbNode: null,
      });
    }
  }

  private buildSentinelShrine(
    pillarMat: StandardMaterial,
    bronzeMat: StandardMaterial,
    goldEmissiveMat: StandardMaterial,
  ): {
    readonly root: TransformNode;
    readonly fallbackRoot: TransformNode;
    readonly haloRing: Mesh;
    readonly fallbackEmblem: Mesh;
  } {
    const root = this.trackNode(new TransformNode("hb-sentinel-shrine-root", this.scene));
    root.position.set(SENTINEL_SHRINE_POS.x, SENTINEL_SHRINE_POS.y, SENTINEL_SHRINE_POS.z);

    // Procedural fallback altar + pointed arch + floating emblem
    const fallbackRoot = this.trackNode(new TransformNode("hb-sentinel-shrine-fb", this.scene));
    fallbackRoot.parent = root;

    const plinth = this.trackMesh(
      CreateCylinder(
        "hb-shrine-fb-plinth",
        { height: 0.7, diameterBottom: 2.3, diameterTop: 1.9, tessellation: 8, updatable: false },
        this.scene,
      ),
    );
    plinth.parent = fallbackRoot;
    plinth.position.y = 0.35;
    plinth.material = pillarMat;
    freezeStaticMesh(plinth, true);

    for (let s = -1; s <= 1; s += 2) {
      const col = this.trackMesh(
        CreateBox(
          `hb-shrine-fb-col-${s < 0 ? "l" : "r"}`,
          { width: 0.36, height: 2.5, depth: 0.44, updatable: false },
          this.scene,
        ),
      );
      col.parent = fallbackRoot;
      col.position.set(s * 0.82, 1.65, 0);
      col.material = bronzeMat;
      freezeStaticMesh(col, true);
    }

    const crown = this.trackMesh(
      CreateBox(
        "hb-shrine-fb-crown",
        { width: 2.1, height: 0.42, depth: 0.52, updatable: false },
        this.scene,
      ),
    );
    crown.parent = fallbackRoot;
    crown.position.set(0, 3.05, 0);
    crown.material = bronzeMat;
    freezeStaticMesh(crown, true);

    const fallbackEmblem = this.trackMesh(
      CreateCylinder(
        "hb-shrine-fb-emblem",
        { height: 0.72, diameterBottom: 0.02, diameterTop: 0.58, tessellation: 4 },
        this.scene,
      ),
    );
    fallbackEmblem.parent = fallbackRoot;
    fallbackEmblem.position.set(0, 1.98, 0);
    fallbackEmblem.material = goldEmissiveMat;

    // Ground golden rune ring (always visible around both procedural & .glb shrine)
    const haloRing = this.trackMesh(
      CreateTorus(
        "hb-shrine-halo",
        { diameter: 3.1, thickness: 0.08, tessellation: 24 },
        this.scene,
      ),
    );
    haloRing.parent = root;
    haloRing.position.y = 0.05;
    haloRing.material = this.shrineHaloMat;

    // Floating golden beacon motes rising in a slow spiral
    const moteProto = this.trackMesh(CreateBox("hb-shrine-mote-proto", { size: 0.09 }, this.scene));
    moteProto.material = goldEmissiveMat;
    moteProto.setEnabled(false);

    for (let i = 0; i < SHRINE_MOTE_COUNT; i += 1) {
      const mote = moteProto.createInstance(`hb-shrine-mote-${String(i)}`);
      mote.parent = root;
      mote.isPickable = false;
      this.disposables.push(mote);
      this.shrineMotes.push({
        mesh: mote,
        angleOffset: (i / SHRINE_MOTE_COUNT) * Math.PI * 2,
        radius: 0.75 + deterministicHash(i * 17 + 3) * 0.75,
        speed: 0.55 + deterministicHash(i * 17 + 4) * 0.45,
        heightOffset: deterministicHash(i * 17 + 5) * 3.6,
      });
    }

    return { root, fallbackRoot, haloRing, fallbackEmblem };
  }

  private buildTitleSlayerDiorama(
    darkIronMat: StandardMaterial,
    bronzeMat: StandardMaterial,
  ): { readonly root: TransformNode; readonly fallbackRoot: TransformNode } {
    const root = this.trackNode(new TransformNode("hb-title-diorama-root", this.scene));
    root.position.set(
      HellbreakerArenaBuilder.TITLE_DIORAMA_POS.x,
      HellbreakerArenaBuilder.TITLE_DIORAMA_POS.y,
      HellbreakerArenaBuilder.TITLE_DIORAMA_POS.z,
    );
    root.rotation.y = -0.32;
    root.scaling.set(1.18, 1.18, 1.18);

    const fallbackRoot = this.trackNode(new TransformNode("hb-title-diorama-fb", this.scene));
    fallbackRoot.parent = root;

    const oliveMat = this.registerMaterial(
      createLitMaterial("hb-mat-diorama-olive", this.scene, PALETTE.slayerOlive, {
        maxLights: MAX_SIMULTANEOUS_LIGHTS,
        specularHex: "#7A8460",
        specularPower: 34,
      }),
    );
    const capeMat = this.registerMaterial(
      createLitMaterial("hb-mat-diorama-cape", this.scene, "#181515", {
        maxLights: MAX_SIMULTANEOUS_LIGHTS,
        specularHex: "#201E1E",
        specularPower: 10,
      }),
    );
    const skullMat = this.registerMaterial(
      createLitMaterial("hb-mat-diorama-skull", this.scene, "#8E8170", {
        maxLights: MAX_SIMULTANEOUS_LIGHTS,
      }),
    );

    const plinth = this.trackMesh(
      CreateCylinder(
        "hb-diorama-fb-plinth",
        { height: 0.28, diameterBottom: 1.55, diameterTop: 1.28, tessellation: 10 },
        this.scene,
      ),
    );
    plinth.parent = fallbackRoot;
    plinth.position.y = 0.14;
    plinth.material = darkIronMat;

    const skull = this.trackMesh(
      CreateSphere("hb-diorama-fb-skull", { diameter: 0.24, segments: 8 }, this.scene),
    );
    skull.parent = fallbackRoot;
    skull.position.set(0.32, 0.26, 0.45);
    skull.material = skullMat;

    const torso = this.trackMesh(
      CreateBox("hb-diorama-fb-torso", { width: 0.62, height: 0.84, depth: 0.36 }, this.scene),
    );
    torso.parent = fallbackRoot;
    torso.position.set(0, 1.48, 0);
    torso.material = oliveMat;

    const helm = this.trackMesh(
      CreateSphere("hb-diorama-fb-helm", { diameter: 0.34, segments: 8 }, this.scene),
    );
    helm.parent = fallbackRoot;
    helm.position.set(0, 2.04, 0.03);
    helm.material = darkIronMat;

    for (let s = -1; s <= 1; s += 2) {
      const pauldron = this.trackMesh(
        CreateSphere(
          `hb-diorama-fb-pauldron-${s < 0 ? "l" : "r"}`,
          { diameter: 0.38, segments: 8 },
          this.scene,
        ),
      );
      pauldron.parent = fallbackRoot;
      pauldron.position.set(s * 0.42, 1.8, 0);
      pauldron.material = oliveMat;

      const leg = this.trackMesh(
        CreateBox(
          `hb-diorama-fb-leg-${s < 0 ? "l" : "r"}`,
          { width: 0.22, height: 0.92, depth: 0.24 },
          this.scene,
        ),
      );
      leg.parent = fallbackRoot;
      leg.position.set(s * 0.2, 0.72, 0);
      leg.material = oliveMat;
    }

    const cape = this.trackMesh(
      CreateBox("hb-diorama-fb-cape", { width: 0.86, height: 1.55, depth: 0.08 }, this.scene),
    );
    cape.parent = fallbackRoot;
    cape.position.set(0, 1.15, -0.26);
    cape.rotation.x = 0.12;
    cape.material = capeMat;

    const shield = this.trackMesh(
      CreateCylinder(
        "hb-diorama-fb-shield",
        { height: 0.08, diameter: 0.78, tessellation: 14 },
        this.scene,
      ),
    );
    shield.parent = fallbackRoot;
    shield.position.set(-0.5, 1.44, 0.22);
    shield.rotation.set(Math.PI * 0.5, 0.45, 0);
    shield.material = bronzeMat;

    return { root, fallbackRoot };
  }

  private buildHellRiftSkyLandmark(
    spireMat: StandardMaterial,
    riftCoreMat: StandardMaterial,
    riftGlowMat: StandardMaterial,
    riftCrimsonMat: StandardMaterial,
    riftAuraDiscMat: StandardMaterial,
    riftGlowDiscMat: StandardMaterial,
    riftCoreDiscMat: StandardMaterial,
  ): { readonly core: Mesh; readonly runeRing: Mesh; readonly outerRing: Mesh } {
    const riftZ = -48;

    // Flanking dark gothic citadel spires along North & side horizons
    const spireSpecs: readonly {
      readonly x: number;
      readonly z: number;
      readonly w: number;
      readonly h: number;
    }[] = [
      { x: -16, z: -40, w: 5.5, h: 28 },
      { x: 16, z: -40, w: 5.5, h: 28 },
      { x: -30, z: -34, w: 7.0, h: 22 },
      { x: 30, z: -34, w: 7.0, h: 22 },
      { x: -40, z: -12, w: 6.0, h: 19 },
      { x: 40, z: -12, w: 6.0, h: 19 },
    ];

    for (let i = 0; i < spireSpecs.length; i += 1) {
      const s = spireSpecs[i];
      if (!s) {
        continue;
      }
      const tower = this.trackMesh(
        CreateCylinder(
          `hb-spire-${String(i)}`,
          {
            height: s.h,
            diameterBottom: s.w,
            diameterTop: s.w * 0.22,
            tessellation: 6,
            updatable: false,
          },
          this.scene,
        ),
      );
      tower.position.set(s.x, s.h * 0.5 - 1, s.z);
      tower.material = spireMat;
      freezeStaticMesh(tower, true);
    }

    // Blazing crimson-orange Hell Rift tear using circular discs + radial alpha gradients (zero quad edges!)
    const outerAura = this.trackMesh(
      CreateDisc("hb-rift-aura", { radius: 14.5, tessellation: 32, updatable: false }, this.scene),
    );
    outerAura.position.set(0, 18.5, riftZ - 1.5);
    outerAura.material = riftAuraDiscMat;
    outerAura.applyFog = false;
    freezeStaticMesh(outerAura, true);

    const midGlow = this.trackMesh(
      CreateDisc("hb-rift-glow", { radius: 10.0, tessellation: 32, updatable: false }, this.scene),
    );
    midGlow.position.set(0, 18.5, riftZ - 0.8);
    midGlow.scaling.set(0.46, 1.32, 1);
    midGlow.rotation.z = 0.04;
    midGlow.material = riftGlowDiscMat;
    midGlow.applyFog = false;
    freezeStaticMesh(midGlow, true);

    const core = this.trackMesh(
      CreateDisc("hb-rift-core", { radius: 8.2, tessellation: 28 }, this.scene),
    );
    core.position.set(0, 18.5, riftZ);
    core.scaling.set(0.22, 1.28, 1);
    core.material = riftCoreDiscMat;
    core.applyFog = false;

    // Rotating Hell Rune Halo + 5-bar pentagram (fog-exempt skybox landmark)
    const runeRing = this.trackMesh(
      CreateTorus(
        "hb-rift-rune-ring",
        { diameter: 14, thickness: 0.42, tessellation: 32 },
        this.scene,
      ),
    );
    runeRing.position.set(0, 18.5, riftZ + 0.6);
    runeRing.rotation.x = Math.PI * 0.5;
    runeRing.material = riftGlowMat;
    runeRing.applyFog = false;

    for (let i = 0; i < 5; i += 1) {
      const angle = (i / 5) * Math.PI * 2;
      const strut = this.trackMesh(
        CreateBox(
          `hb-rift-pentagram-${String(i)}`,
          { width: 12.6, height: 0.28, depth: 0.28 },
          this.scene,
        ),
      );
      strut.parent = runeRing;
      strut.rotation.y = angle;
      strut.position.set(
        Math.cos(angle + Math.PI * 0.5) * 2.1,
        0,
        Math.sin(angle + Math.PI * 0.5) * 2.1,
      );
      strut.material = riftCoreMat;
      strut.applyFog = false;
    }

    // Counter-rotating outer arcane sigil ring
    const outerRing = this.trackMesh(
      CreateTorus(
        "hb-rift-outer-ring",
        { diameter: 19.5, thickness: 0.26, tessellation: 32 },
        this.scene,
      ),
    );
    outerRing.position.set(0, 18.5, riftZ + 0.4);
    outerRing.rotation.x = Math.PI * 0.5;
    outerRing.material = riftCrimsonMat;
    outerRing.applyFog = false;

    return { core, runeRing, outerRing };
  }

  private buildHorizonTitanSilhouettes(): {
    readonly root: TransformNode;
    readonly fallbackRoot: TransformNode;
  } {
    const root = this.trackNode(new TransformNode("hb-horizon-titan-root", this.scene));
    root.position.set(-2, -2, -76);

    const fallbackRoot = this.trackNode(new TransformNode("hb-horizon-titan-fb", this.scene));
    fallbackRoot.parent = root;

    const silhouetteMat = this.registerMaterial(
      createUnlitMaterial("hb-mat-horizon-silhouette", this.scene, "#1D1F26", 1),
    );
    const cyanCoreMat = this.registerMaterial(
      createUnlitMaterial("hb-mat-horizon-atlan-cyan", this.scene, PALETTE.plasmaBlue, 1),
    );
    const magmaMat = this.registerMaterial(
      createUnlitMaterial("hb-mat-horizon-titan-magma", this.scene, PALETTE.hellRiftGlow, 1),
    );

    // Colossal Atlan Mech silhouette (right of Hell Rift)
    const atlanBody = this.trackMesh(
      CreateBox(
        "hb-horizon-atlan-body",
        { width: 13, height: 34, depth: 7, updatable: false },
        this.scene,
      ),
    );
    atlanBody.parent = fallbackRoot;
    atlanBody.position.set(-14, 17, 0);
    atlanBody.material = silhouetteMat;
    freezeStaticMesh(atlanBody, true);

    const atlanCore = this.trackMesh(
      CreateBox(
        "hb-horizon-atlan-core",
        { width: 4.5, height: 3.2, depth: 1.5, updatable: false },
        this.scene,
      ),
    );
    atlanCore.parent = fallbackRoot;
    atlanCore.position.set(-14, 24, 3.6);
    atlanCore.material = cyanCoreMat;
    freezeStaticMesh(atlanCore, true);

    // Colossal Hell Titan silhouette (left of Hell Rift)
    const titanBody = this.trackMesh(
      CreateBox(
        "hb-horizon-titan-body",
        { width: 14, height: 38, depth: 8, updatable: false },
        this.scene,
      ),
    );
    titanBody.parent = fallbackRoot;
    titanBody.position.set(14, 19, 0);
    titanBody.material = silhouetteMat;
    freezeStaticMesh(titanBody, true);

    const titanVeins = this.trackMesh(
      CreateBox(
        "hb-horizon-titan-veins",
        { width: 2.0, height: 11.0, depth: 1.5, updatable: false },
        this.scene,
      ),
    );
    titanVeins.parent = fallbackRoot;
    titanVeins.position.set(14, 25, 4.1);
    titanVeins.material = magmaMat;
    freezeStaticMesh(titanVeins, true);

    return { root, fallbackRoot };
  }
}
