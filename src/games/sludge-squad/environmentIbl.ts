import "@babylonjs/core/Layers/effectLayerSceneComponent";
import { Constants } from "@babylonjs/core/Engines/constants";
import { GlowLayer } from "@babylonjs/core/Layers/glowLayer";
import { ImageProcessingConfiguration } from "@babylonjs/core/Materials/imageProcessingConfiguration";
import { RawCubeTexture } from "@babylonjs/core/Materials/Textures/rawCubeTexture";
import { Texture } from "@babylonjs/core/Materials/Textures/texture";
import type { SphericalPolynomial } from "@babylonjs/core/Maths/sphericalPolynomial";
import type { AbstractMesh } from "@babylonjs/core/Meshes/abstractMesh";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import type { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import { CubeMapToSphericalPolynomialTools } from "@babylonjs/core/Misc/HighDynamicRange/cubemapToSphericalPolynomial";
import type { Scene } from "@babylonjs/core/scene";
import type { OperationId, SkyDomeBiomeId } from "./types.ts";

export interface ShadowCasterRegistrar {
  registerShadowCaster(node: TransformNode | AbstractMesh, includeDescendants?: boolean): void;
  unregisterShadowCaster(node: TransformNode | AbstractMesh, includeDescendants?: boolean): void;
}

export interface Ps3EnvironmentBundle {
  readonly envTexture: RawCubeTexture | null;
  readonly glowLayer: GlowLayer | null;
  setBiome?(biome: SkyDomeBiomeId): RawCubeTexture | null;
  dispose(): void;
}

export interface OperationGradingOptions {
  readonly hubMode?: boolean;
  readonly cataclysmActive?: boolean;
}

interface OperationGradingPreset {
  readonly exposure: number;
  readonly contrast: number;
  readonly vignetteWeight: number;
  readonly vignetteStretch: number;
  readonly vignetteR: number;
  readonly vignetteG: number;
  readonly vignetteB: number;
}

const TWILIGHT_CUBE_SIZE = 32;

const BIOME_GRADING_PRESETS: Readonly<Record<SkyDomeBiomeId, OperationGradingPreset>> = {
  "hub-sunset": {
    exposure: 1.04,
    contrast: 1.12,
    vignetteWeight: 1.12,
    vignetteStretch: 0.54,
    vignetteR: 0.08,
    vignetteG: 0.04,
    vignetteB: 0.03,
  },
  "sludge-valley": {
    exposure: 1.04,
    contrast: 1.12,
    vignetteWeight: 1.32,
    vignetteStretch: 0.52,
    vignetteR: 0.03,
    vignetteG: 0.05,
    vignetteB: 0.08,
  },
  "church-daylight": {
    exposure: 1.06,
    contrast: 1.1,
    vignetteWeight: 0.94,
    vignetteStretch: 0.58,
    vignetteR: 0.04,
    vignetteG: 0.06,
    vignetteB: 0.07,
  },
  "motel-sunrise": {
    exposure: 1.04,
    contrast: 1.14,
    vignetteWeight: 1.34,
    vignetteStretch: 0.48,
    vignetteR: 0.02,
    vignetteG: 0.05,
    vignetteB: 0.1,
  },
  "cataclysm-crimson": {
    exposure: 1.02,
    contrast: 1.16,
    vignetteWeight: 1.48,
    vignetteStretch: 0.46,
    vignetteR: 0.12,
    vignetteG: 0.04,
    vignetteB: 0.02,
  },
};

const BIOME_ENV_INTENSITY: Readonly<Record<SkyDomeBiomeId, number>> = {
  "hub-sunset": 0.85,
  "sludge-valley": 0.78,
  "church-daylight": 0.92,
  "motel-sunrise": 0.86,
  "cataclysm-crimson": 0.82,
};

/** Returns the photometrically tuned PBR environment intensity for a biome. */
export function getBiomeEnvironmentIntensity(biome: SkyDomeBiomeId): number {
  return BIOME_ENV_INTENSITY[biome];
}

function resolveGradingBiome(
  operationId: OperationId,
  options?: OperationGradingOptions,
): SkyDomeBiomeId {
  if (options?.hubMode === true) {
    return "hub-sunset";
  }
  if (options?.cataclysmActive === true) {
    return "cataclysm-crimson";
  }
  if (operationId === "red-tide") {
    return "church-daylight";
  }
  if (operationId === "slob-blitz") {
    return "motel-sunrise";
  }
  return "sludge-valley";
}

interface BiomeCubePalette {
  readonly skyHorizon: readonly [number, number, number];
  readonly skyZenith: readonly [number, number, number];
  readonly cloudLift: readonly [number, number, number];
  readonly groundHorizon: readonly [number, number, number];
  readonly groundNadir: readonly [number, number, number];
  readonly horizonBandAdd: readonly [number, number, number];
  readonly keyDir: readonly [number, number, number];
  readonly keyHalo: readonly [number, number, number];
  readonly keyGlint: readonly [number, number, number];
  readonly rimDir: readonly [number, number, number];
  readonly rimGlow: readonly [number, number, number];
}

function normalizeDir(x: number, y: number, z: number): readonly [number, number, number] {
  const inv = 1 / Math.hypot(x, y, z);
  return [x * inv, y * inv, z * inv];
}

const BIOME_CUBE_PALETTES: Readonly<
  Record<Exclude<SkyDomeBiomeId, "sludge-valley">, BiomeCubePalette>
> = {
  // Photometrically matched to sky-hub-sunset.webp (warm golden-apricot sunset with deep cool-shadow nadir bounce)
  "hub-sunset": {
    skyHorizon: [232, 168, 112],
    skyZenith: [58, 56, 86],
    cloudLift: [36, 26, 20],
    groundHorizon: [72, 56, 48],
    groundNadir: [24, 20, 24],
    horizonBandAdd: [48, 30, 16],
    keyDir: normalizeDir(-0.42, 0.36, 0.83),
    keyHalo: [104, 72, 34],
    keyGlint: [244, 198, 132],
    rimDir: normalizeDir(0.42, 0.14, -0.88),
    rimGlow: [52, 54, 78],
  },
  // Photometrically matched to sky-daylight-pnw.webp (crisp overcast PNW alpine daylight & cool-slate forest shadows)
  "church-daylight": {
    skyHorizon: [198, 212, 208],
    skyZenith: [112, 154, 168],
    cloudLift: [26, 28, 26],
    groundHorizon: [54, 66, 54],
    groundNadir: [22, 30, 26],
    horizonBandAdd: [28, 32, 30],
    keyDir: normalizeDir(-0.58, 0.66, -0.48),
    keyHalo: [82, 84, 74],
    keyGlint: [238, 236, 222],
    rimDir: normalizeDir(0.52, 0.16, 0.84),
    rimGlow: [36, 52, 58],
  },
  // Photometrically matched to sky-motel-sunrise.webp (deep cerulean zenith + blazing low golden sunrise + dark wet mud bounce)
  "motel-sunrise": {
    skyHorizon: [64, 116, 138],
    skyZenith: [18, 68, 102],
    cloudLift: [22, 32, 36],
    groundHorizon: [34, 40, 44],
    groundNadir: [14, 18, 24],
    horizonBandAdd: [34, 46, 48],
    keyDir: normalizeDir(0.22, 0.44, 0.87),
    keyHalo: [138, 108, 56],
    keyGlint: [252, 214, 144],
    rimDir: normalizeDir(-0.56, 0.14, -0.82),
    rimGlow: [44, 76, 98],
  },
  // Smoky amber-crimson sunset haze (ref-sniper-ads-goon-sunset.jpg: rich warm ochre key vs deep cool-charcoal shadow split)
  "cataclysm-crimson": {
    skyHorizon: [222, 108, 50],
    skyZenith: [52, 26, 28],
    cloudLift: [40, 22, 14],
    groundHorizon: [62, 36, 26],
    groundNadir: [22, 14, 16],
    horizonBandAdd: [52, 26, 12],
    keyDir: normalizeDir(-0.46, 0.54, 0.7),
    keyHalo: [122, 66, 26],
    keyGlint: [252, 178, 98],
    rimDir: normalizeDir(0.46, 0.1, -0.88),
    rimGlow: [64, 34, 28],
  },
};

// Normalized upper-front-left moonlight direction for crisp metallic/wet glints
const MOON_RAW_X = -0.45;
const MOON_RAW_Y = 0.72;
const MOON_RAW_Z = 0.52;
const MOON_INV_LEN = 1 / Math.hypot(MOON_RAW_X, MOON_RAW_Y, MOON_RAW_Z);
const MOON_DIR_X = MOON_RAW_X * MOON_INV_LEN;
const MOON_DIR_Y = MOON_RAW_Y * MOON_INV_LEN;
const MOON_DIR_Z = MOON_RAW_Z * MOON_INV_LEN;

// Normalized warm amber Outpost horizon pocket direction
const OUTPOST_RAW_X = 0.38;
const OUTPOST_RAW_Y = 0.06;
const OUTPOST_RAW_Z = -0.92;
const OUTPOST_INV_LEN = 1 / Math.hypot(OUTPOST_RAW_X, OUTPOST_RAW_Y, OUTPOST_RAW_Z);
const OUTPOST_DIR_X = OUTPOST_RAW_X * OUTPOST_INV_LEN;
const OUTPOST_DIR_Y = OUTPOST_RAW_Y * OUTPOST_INV_LEN;
const OUTPOST_DIR_Z = OUTPOST_RAW_Z * OUTPOST_INV_LEN;

function clampByte(value: number): number {
  if (value <= 0) {
    return 0;
  }
  if (value >= 255) {
    return 255;
  }
  return (value + 0.5) | 0;
}

function clamp01(value: number): number {
  if (value <= 0) {
    return 0;
  }
  if (value >= 1) {
    return 1;
  }
  return value;
}

function smoothstep01(t: number): number {
  const c = clamp01(t);
  return c * c * (3 - 2 * c);
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function sampleFaceDirection(
  faceIndex: number,
  u: number,
  v: number,
  out: [number, number, number],
): void {
  let dx: number;
  let dy: number;
  let dz: number;
  switch (faceIndex) {
    case 0: // +X (right)
      dx = 1;
      dy = -v;
      dz = -u;
      break;
    case 1: // -X (left)
      dx = -1;
      dy = -v;
      dz = u;
      break;
    case 2: // +Y (up / sky zenith)
      dx = u;
      dy = 1;
      dz = v;
      break;
    case 3: // -Y (down / forest floor bounce)
      dx = u;
      dy = -1;
      dz = -v;
      break;
    case 4: // +Z (front)
      dx = u;
      dy = -v;
      dz = 1;
      break;
    default: // -Z (back)
      dx = -u;
      dy = -v;
      dz = -1;
      break;
  }
  const invLen = 1 / Math.hypot(dx, dy, dz);
  out[0] = dx * invLen;
  out[1] = dy * invLen;
  out[2] = dz * invLen;
}

/**
 * Synthesizes 6 deterministic RGBA cubemap faces (+X, -X, +Y, -Y, +Z, -Z)
 * for any of the 5 biomes for zero-CDN PBR IBL & wet puddle reflections.
 */
export function buildTwilightCubeFaces(
  size: number = TWILIGHT_CUBE_SIZE,
  biome: SkyDomeBiomeId = "sludge-valley",
): readonly [Uint8Array, Uint8Array, Uint8Array, Uint8Array, Uint8Array, Uint8Array] {
  const faceSize = Math.max(2, Math.floor(size));
  const byteLength = faceSize * faceSize * 4;
  const faces: [Uint8Array, Uint8Array, Uint8Array, Uint8Array, Uint8Array, Uint8Array] = [
    new Uint8Array(byteLength),
    new Uint8Array(byteLength),
    new Uint8Array(byteLength),
    new Uint8Array(byteLength),
    new Uint8Array(byteLength),
    new Uint8Array(byteLength),
  ];

  const dir: [number, number, number] = [0, 0, 0];

  if (biome === "sludge-valley") {
    for (let faceIndex = 0; faceIndex < 6; faceIndex += 1) {
      const buffer = faces[faceIndex];
      if (!buffer) {
        continue;
      }

      let offset = 0;
      for (let py = 0; py < faceSize; py += 1) {
        const v = ((py + 0.5) / faceSize) * 2 - 1;
        for (let px = 0; px < faceSize; px += 1) {
          const u = ((px + 0.5) / faceSize) * 2 - 1;
          sampleFaceDirection(faceIndex, u, v, dir);
          const nx = dir[0];
          const ny = dir[1];
          const nz = dir[2];

          let r: number;
          let g: number;
          let b: number;

          if (ny >= 0) {
            // Upper hemisphere: luminous Pacific Northwest teal-slate mist horizon blending into brooding storm slate zenith
            const elev = Math.pow(ny, 0.56);
            r = lerp(84, 34, elev);
            g = lerp(138, 60, elev);
            b = lerp(146, 82, elev);

            // Seamless overcast silvery-teal storm cloud rifts modulated across the sky dome
            const cloudWave =
              0.5 +
              0.3 * Math.sin(nx * 4.4 + nz * 3.1 + ny * 2.2) +
              0.2 * Math.cos(nx * 7.8 - nz * 6.5 + 1.1);
            const cloudStrength = smoothstep01(ny * 3.0) * (1 - smoothstep01((ny - 0.68) / 0.32));
            const cloudLift = (cloudWave - 0.44) * 22 * cloudStrength;
            r += cloudLift * 0.76;
            g += cloudLift * 0.96;
            b += cloudLift * 1.04;
          } else {
            // Lower hemisphere: steep falloff from horizon treeline into dark muddy forest bounce
            const downT = smoothstep01(Math.pow(-ny, 0.55));
            r = lerp(42, 16, downT);
            g = lerp(58, 22, downT);
            b = lerp(66, 26, downT);

            // Subtle mossy damp soil variation so downward reflections stay textured
            const mudRipple = 0.5 + 0.5 * Math.sin(nx * 6.2 - nz * 5.4);
            r += (mudRipple - 0.5) * 4;
            g += (mudRipple - 0.5) * 5;
            b += (mudRipple - 0.5) * 4;
          }

          // Luminous Pacific Northwest teal-slate horizon mist glow right near the treeline
          const horizonBand = Math.exp(-Math.pow((ny - 0.03) / 0.17, 2));
          r += horizonBand * 22;
          g += horizonBand * 40;
          b += horizonBand * 42;

          // Crisp upper-front-left moon glint lobe + wider cold silver-teal lunar halo (calibrated to sky-swamp-twilight.webp)
          const moonDot = Math.max(0, nx * MOON_DIR_X + ny * MOON_DIR_Y + nz * MOON_DIR_Z);
          const moonHalo = Math.pow(moonDot, 5);
          const moonGlint = Math.pow(moonDot, 32);
          r += moonHalo * 40 + moonGlint * 176;
          g += moonHalo * 58 + moonGlint * 196;
          b += moonHalo * 70 + moonGlint * 210;

          // Subtle warm amber Outpost floodlight/barracks bounce along southern horizon
          const outpostDot = Math.max(
            0,
            nx * OUTPOST_DIR_X + ny * OUTPOST_DIR_Y + nz * OUTPOST_DIR_Z,
          );
          const outpostGlow = Math.pow(outpostDot, 4) * Math.exp(-Math.pow((ny - 0.02) / 0.28, 2));
          r += outpostGlow * 54;
          g += outpostGlow * 28;
          b += outpostGlow * 10;

          buffer[offset] = clampByte(r);
          buffer[offset + 1] = clampByte(g);
          buffer[offset + 2] = clampByte(b);
          buffer[offset + 3] = 255;
          offset += 4;
        }
      }
    }
    return faces;
  }

  const pal = BIOME_CUBE_PALETTES[biome];
  for (let faceIndex = 0; faceIndex < 6; faceIndex += 1) {
    const buffer = faces[faceIndex];
    if (!buffer) {
      continue;
    }

    let offset = 0;
    for (let py = 0; py < faceSize; py += 1) {
      const v = ((py + 0.5) / faceSize) * 2 - 1;
      for (let px = 0; px < faceSize; px += 1) {
        const u = ((px + 0.5) / faceSize) * 2 - 1;
        sampleFaceDirection(faceIndex, u, v, dir);
        const nx = dir[0];
        const ny = dir[1];
        const nz = dir[2];

        let r: number;
        let g: number;
        let b: number;

        if (ny >= 0) {
          const elev = Math.pow(ny, 0.56);
          r = lerp(pal.skyHorizon[0], pal.skyZenith[0], elev);
          g = lerp(pal.skyHorizon[1], pal.skyZenith[1], elev);
          b = lerp(pal.skyHorizon[2], pal.skyZenith[2], elev);

          const cloudWave =
            0.5 +
            0.3 * Math.sin(nx * 4.4 + nz * 3.1 + ny * 2.2) +
            0.2 * Math.cos(nx * 7.8 - nz * 6.5 + 1.1);
          const cloudStrength = smoothstep01(ny * 3.0) * (1 - smoothstep01((ny - 0.68) / 0.32));
          const delta = (cloudWave - 0.44) * cloudStrength;
          r += delta * pal.cloudLift[0];
          g += delta * pal.cloudLift[1];
          b += delta * pal.cloudLift[2];
        } else {
          const downT = smoothstep01(Math.pow(-ny, 0.55));
          r = lerp(pal.groundHorizon[0], pal.groundNadir[0], downT);
          g = lerp(pal.groundHorizon[1], pal.groundNadir[1], downT);
          b = lerp(pal.groundHorizon[2], pal.groundNadir[2], downT);

          const groundRipple = 0.5 + 0.5 * Math.sin(nx * 6.2 - nz * 5.4);
          r += (groundRipple - 0.5) * 4;
          g += (groundRipple - 0.5) * 5;
          b += (groundRipple - 0.5) * 4;
        }

        const horizonBand = Math.exp(-Math.pow((ny - 0.03) / 0.17, 2));
        r += horizonBand * pal.horizonBandAdd[0];
        g += horizonBand * pal.horizonBandAdd[1];
        b += horizonBand * pal.horizonBandAdd[2];

        const keyDot = Math.max(0, nx * pal.keyDir[0] + ny * pal.keyDir[1] + nz * pal.keyDir[2]);
        const keyHalo = Math.pow(keyDot, 5);
        const keyGlint = Math.pow(keyDot, 30);
        r += keyHalo * pal.keyHalo[0] + keyGlint * pal.keyGlint[0];
        g += keyHalo * pal.keyHalo[1] + keyGlint * pal.keyGlint[1];
        b += keyHalo * pal.keyHalo[2] + keyGlint * pal.keyGlint[2];

        // Controlled low-horizon golden sunrise scatter in motel-sunrise for wet puddle glints
        if (biome === "motel-sunrise") {
          const sunSpread = Math.pow(keyDot, 12) * Math.exp(-Math.pow((ny - 0.14) / 0.22, 2));
          r += sunSpread * 64;
          g += sunSpread * 52;
          b += sunSpread * 24;
        }

        const rimDot = Math.max(0, nx * pal.rimDir[0] + ny * pal.rimDir[1] + nz * pal.rimDir[2]);
        const rimGlow = Math.pow(rimDot, 4) * Math.exp(-Math.pow((ny - 0.02) / 0.28, 2));
        r += rimGlow * pal.rimGlow[0];
        g += rimGlow * pal.rimGlow[1];
        b += rimGlow * pal.rimGlow[2];

        buffer[offset] = clampByte(r);
        buffer[offset + 1] = clampByte(g);
        buffer[offset + 2] = clampByte(b);
        buffer[offset + 3] = 255;
        offset += 4;
      }
    }
  }

  return faces;
}

/**
 * Tunes ACES filmic tone mapping, exposure, contrast, and vignette tint per Operation & Biome.
 * Safe under both real WebGL engines and headless `NullEngine`.
 *
 * Pass the post-process's own configuration as `target` once it exists. Every material observes
 * `scene.imageProcessingConfiguration`, and each exposure or contrast change there makes all of them
 * walk all scene meshes (about 90 ms per change in this scene).
 */
export function applyOperationColorGrading(
  scene: Scene,
  operationId: OperationId,
  options?: OperationGradingOptions,
  target?: ImageProcessingConfiguration,
): void {
  const biome = resolveGradingBiome(operationId, options);
  const preset = BIOME_GRADING_PRESETS[biome];
  const ip = target ?? scene.imageProcessingConfiguration;
  ip.toneMappingEnabled = true;
  ip.toneMappingType = ImageProcessingConfiguration.TONEMAPPING_ACES;
  ip.exposure = preset.exposure;
  ip.contrast = preset.contrast;
  ip.vignetteEnabled = true;
  ip.vignetteWeight = preset.vignetteWeight;
  ip.vignetteStretch = preset.vignetteStretch;
  ip.vignetteColor.set(preset.vignetteR, preset.vignetteG, preset.vignetteB, 1);
}

function canUseWebGlEnvironment(scene: Scene): boolean {
  const engine = scene.getEngine();
  if (!engine.getRenderingCanvas()) {
    return false;
  }
  // Headless NullEngine can be constructed with a mock renderingCanvas in unit tests
  // while still lacking a live WebGL context (_gl === undefined).
  return Boolean(Reflect.get(engine, "_gl"));
}

const glowAllowlistByScene = new WeakMap<Scene, Set<number>>();

const NO_GLOW_SOURCES: ReadonlySet<number> = new Set();

/** Unique ids of the meshes (or instance sources) registered through `includeMeshInGlow`. */
export function getGlowSourceIds(scene: Scene): ReadonlySet<number> {
  return glowAllowlistByScene.get(scene) ?? NO_GLOW_SOURCES;
}

function resolveGlowSource(mesh: AbstractMesh): Mesh | null {
  if (mesh instanceof Mesh) {
    return mesh;
  }
  return mesh.getClassName() === "InstancedMesh"
    ? ((mesh as unknown as { readonly sourceMesh?: Mesh }).sourceMesh ?? null)
    : null;
}

/**
 * Registers an emissive mesh on all scene GlowLayers via strict allowlist (`addIncludedOnlyMesh`).
 * Handles both `Mesh` and `InstancedMesh` (registering its `sourceMesh`).
 */
export function includeMeshInGlow(scene: Scene, mesh: AbstractMesh): void {
  const target = resolveGlowSource(mesh);
  if (!target) {
    return;
  }
  let allowlist = glowAllowlistByScene.get(scene);
  if (!allowlist) {
    allowlist = new Set();
    glowAllowlistByScene.set(scene, allowlist);
  }
  allowlist.add(target.uniqueId);
  const layers = scene.effectLayers;
  for (let i = 0; i < layers.length; i += 1) {
    const layer = layers[i];
    if (
      layer &&
      "addIncludedOnlyMesh" in layer &&
      typeof (layer as { addIncludedOnlyMesh?: unknown }).addIncludedOnlyMesh === "function"
    ) {
      (layer as { addIncludedOnlyMesh: (m: Mesh) => void }).addIncludedOnlyMesh(target);
    }
  }
}

/**
 * Writes the active meshes that are on the glow allowlist (by themselves or through their instance
 * source) into `out`. Without this the glow pass prepares every active mesh just to skip most of them.
 */
export function collectGlowMeshes(
  active: readonly AbstractMesh[],
  activeLength: number,
  allowlist: ReadonlySet<number>,
  out: AbstractMesh[],
): AbstractMesh[] {
  let count = 0;
  for (let i = 0; i < activeLength; i += 1) {
    const mesh = active[i];
    const source = mesh ? resolveGlowSource(mesh) : null;
    if (mesh && source && allowlist.has(source.uniqueId)) {
      out[count] = mesh;
      count += 1;
    }
  }
  out.length = count;
  return out;
}

interface BiomeCubeData {
  readonly faces: ReturnType<typeof buildTwilightCubeFaces>;
  readonly polynomial: SphericalPolynomial | null;
}

function createBiomeCubeData(biome: SkyDomeBiomeId): BiomeCubeData {
  const faces = buildTwilightCubeFaces(TWILIGHT_CUBE_SIZE, biome);
  const [right, left, up, down, front, back] = faces;
  return {
    faces,
    polynomial: CubeMapToSphericalPolynomialTools.ConvertCubeMapToSphericalPolynomial({
      right,
      left,
      up,
      down,
      front,
      back,
      size: TWILIGHT_CUBE_SIZE,
      format: Constants.TEXTUREFORMAT_RGBA,
      type: Constants.TEXTURETYPE_UNSIGNED_BYTE,
      gammaSpace: true,
    }),
  };
}

function createBiomeCubeTexture(scene: Scene, data: BiomeCubeData): RawCubeTexture {
  const envTex = new RawCubeTexture(
    scene,
    [...data.faces],
    TWILIGHT_CUBE_SIZE,
    Constants.TEXTUREFORMAT_RGBA,
    Constants.TEXTURETYPE_UNSIGNED_BYTE,
    true,
    false,
    Texture.TRILINEAR_SAMPLINGMODE,
  );
  envTex.name = "toxic-biome-ibl";
  envTex.gammaSpace = true;
  envTex.sphericalPolynomial = data.polynomial;
  return envTex;
}

/**
 * Initializes the PS3-era PBR biome-matched IBL cubemap cache, ACES filmic color grading,
 * and selective 128px GlowLayer (RenderingGroup 0 allowlist). Safely no-ops GPU allocations under headless `NullEngine`.
 */
export function setupPs3Environment(scene: Scene): Ps3EnvironmentBundle {
  applyOperationColorGrading(scene, "sludge-valley");

  if (!canUseWebGlEnvironment(scene)) {
    return {
      envTexture: null,
      glowLayer: null,
      setBiome(): RawCubeTexture | null {
        return null;
      },
      dispose(): void {
        // Headless fallback: no GPU resources allocated.
      },
    };
  }

  // One cube texture serves all biomes and is refilled in place. Assigning a different texture to
  // `scene.environmentTexture` marks every material dirty, which froze each deploy for about 45 ms.
  const cubeCache = new Map<SkyDomeBiomeId, BiomeCubeData>();
  for (const biome of Object.keys(BIOME_ENV_INTENSITY) as SkyDomeBiomeId[]) {
    cubeCache.set(biome, createBiomeCubeData(biome));
  }
  let activeBiome: SkyDomeBiomeId = "sludge-valley";
  const envTex = createBiomeCubeTexture(
    scene,
    cubeCache.get(activeBiome) ?? createBiomeCubeData(activeBiome),
  );
  scene.environmentTexture = envTex;
  scene.environmentIntensity = BIOME_ENV_INTENSITY[activeBiome];

  const glowLayer = new GlowLayer("toxic-glow", scene, {
    mainTextureFixedSize: 128,
    blurKernelSize: 12,
  });
  glowLayer.intensity = 0.34;
  glowLayer.renderingGroupId = 0;
  const glowMeshes: AbstractMesh[] = [];
  glowLayer.mainTexture.getCustomRenderList = (_layer, renderList, renderListLength) => {
    const allowlist = glowAllowlistByScene.get(scene);
    return allowlist && renderList
      ? collectGlowMeshes(renderList, renderListLength, allowlist, glowMeshes)
      : null;
  };

  let disposed = false;
  return {
    get envTexture(): RawCubeTexture | null {
      return disposed ? null : envTex;
    },
    glowLayer,
    setBiome(biome: SkyDomeBiomeId): RawCubeTexture | null {
      if (disposed || scene.isDisposed) {
        return null;
      }
      const data = cubeCache.get(biome);
      if (biome !== activeBiome && data) {
        activeBiome = biome;
        envTex.update(
          [...data.faces],
          Constants.TEXTUREFORMAT_RGBA,
          Constants.TEXTURETYPE_UNSIGNED_BYTE,
          false,
        );
        envTex.sphericalPolynomial = data.polynomial;
      }
      scene.environmentIntensity = BIOME_ENV_INTENSITY[biome];
      return envTex;
    },
    dispose(): void {
      if (disposed) {
        return;
      }
      disposed = true;
      if (scene.environmentTexture === envTex) {
        scene.environmentTexture = null;
      }
      envTex.dispose();
      cubeCache.clear();
      glowMeshes.length = 0;
      glowAllowlistByScene.delete(scene);
      glowLayer.dispose();
    },
  };
}
