import "@babylonjs/core/Layers/effectLayerSceneComponent";
import { Constants } from "@babylonjs/core/Engines/constants";
import { GlowLayer } from "@babylonjs/core/Layers/glowLayer";
import { ImageProcessingConfiguration } from "@babylonjs/core/Materials/imageProcessingConfiguration";
import { RawCubeTexture } from "@babylonjs/core/Materials/Textures/rawCubeTexture";
import { Texture } from "@babylonjs/core/Materials/Textures/texture";
import { Color4 } from "@babylonjs/core/Maths/math.color";
import type { AbstractMesh } from "@babylonjs/core/Meshes/abstractMesh";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import type { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import { CubeMapToSphericalPolynomialTools } from "@babylonjs/core/Misc/HighDynamicRange/cubemapToSphericalPolynomial";
import type { Scene } from "@babylonjs/core/scene";

export interface ShadowCasterRegistrar {
  registerShadowCaster(node: TransformNode | AbstractMesh, includeDescendants?: boolean): void;
  unregisterShadowCaster(node: TransformNode | AbstractMesh, includeDescendants?: boolean): void;
}

export interface Ps3EnvironmentBundle {
  readonly envTexture: RawCubeTexture | null;
  readonly glowLayer: GlowLayer | null;
  dispose(): void;
}

type GradingOperationId = "sludge-valley" | "red-tide" | "slob-blitz";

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

const OPERATION_GRADING_PRESETS: Readonly<Record<GradingOperationId, OperationGradingPreset>> = {
  "sludge-valley": {
    exposure: 1.12,
    contrast: 1.14,
    vignetteWeight: 1.45,
    vignetteStretch: 0.5,
    vignetteR: 0.03,
    vignetteG: 0.05,
    vignetteB: 0.08,
  },
  "red-tide": {
    exposure: 1.08,
    contrast: 1.2,
    vignetteWeight: 1.65,
    vignetteStretch: 0.45,
    vignetteR: 0.11,
    vignetteG: 0.025,
    vignetteB: 0.02,
  },
  "slob-blitz": {
    exposure: 1.16,
    contrast: 1.24,
    vignetteWeight: 1.72,
    vignetteStretch: 0.42,
    vignetteR: 0.02,
    vignetteG: 0.03,
    vignetteB: 0.07,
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
 * representing a moody Pacific Northwest Twilight environment for zero-CDN PBR IBL.
 */
export function buildTwilightCubeFaces(
  size: number = TWILIGHT_CUBE_SIZE,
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

        // Crisp upper-front-left moon glint lobe + wider cold silver-teal lunar halo
        const moonDot = Math.max(0, nx * MOON_DIR_X + ny * MOON_DIR_Y + nz * MOON_DIR_Z);
        const moonHalo = Math.pow(moonDot, 6);
        const moonGlint = Math.pow(moonDot, 28);
        r += moonHalo * 36 + moonGlint * 158;
        g += moonHalo * 52 + moonGlint * 176;
        b += moonHalo * 64 + moonGlint * 192;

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

/**
 * Tunes ACES filmic tone mapping, exposure, contrast, and vignette tint per Operation.
 * Safe under both real WebGL engines and headless `NullEngine`.
 */
export function applyOperationColorGrading(
  scene: Scene,
  operationId: "sludge-valley" | "red-tide" | "slob-blitz",
): void {
  const preset = OPERATION_GRADING_PRESETS[operationId];
  const ip = scene.imageProcessingConfiguration;
  ip.toneMappingEnabled = true;
  ip.toneMappingType = ImageProcessingConfiguration.TONEMAPPING_ACES;
  ip.exposure = preset.exposure;
  ip.contrast = preset.contrast;
  ip.vignetteEnabled = true;
  ip.vignetteWeight = preset.vignetteWeight;
  ip.vignetteStretch = preset.vignetteStretch;
  ip.vignetteColor = new Color4(preset.vignetteR, preset.vignetteG, preset.vignetteB, 1);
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

/**
 * Registers an emissive mesh on all scene GlowLayers via strict allowlist (`addIncludedOnlyMesh`).
 * Handles both `Mesh` and `InstancedMesh` (registering its `sourceMesh`).
 */
export function includeMeshInGlow(scene: Scene, mesh: AbstractMesh): void {
  const target: Mesh | null =
    mesh instanceof Mesh
      ? mesh
      : mesh.getClassName() === "InstancedMesh"
        ? ((mesh as unknown as { readonly sourceMesh?: Mesh }).sourceMesh ?? null)
        : null;
  if (!target) {
    return;
  }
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
 * Initializes the PS3-era PBR Twilight IBL cubemap, ACES filmic color grading,
 * and selective 128px GlowLayer (RenderingGroup 0 allowlist). Safely no-ops GPU allocations under headless `NullEngine`.
 */
export function setupPs3Environment(scene: Scene): Ps3EnvironmentBundle {
  applyOperationColorGrading(scene, "sludge-valley");

  if (!canUseWebGlEnvironment(scene)) {
    return {
      envTexture: null,
      glowLayer: null,
      dispose(): void {
        // Headless fallback: no GPU resources allocated.
      },
    };
  }

  const faces = buildTwilightCubeFaces(TWILIGHT_CUBE_SIZE);
  const [right, left, up, down, front, back] = faces;

  const envTex = new RawCubeTexture(
    scene,
    [right, left, up, down, front, back],
    TWILIGHT_CUBE_SIZE,
    Constants.TEXTUREFORMAT_RGBA,
    Constants.TEXTURETYPE_UNSIGNED_BYTE,
    true,
    false,
    Texture.TRILINEAR_SAMPLINGMODE,
  );
  envTex.name = "toxic-twilight-ibl";
  envTex.gammaSpace = true;
  envTex.sphericalPolynomial =
    CubeMapToSphericalPolynomialTools.ConvertCubeMapToSphericalPolynomial({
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
    });

  scene.environmentTexture = envTex;
  scene.environmentIntensity = 0.88;

  const glowLayer = new GlowLayer("toxic-glow", scene, {
    mainTextureFixedSize: 128,
    blurKernelSize: 12,
  });
  glowLayer.intensity = 0.52;
  glowLayer.renderingGroupId = 0;

  let disposed = false;
  return {
    envTexture: envTex,
    glowLayer,
    dispose(): void {
      if (disposed) {
        return;
      }
      disposed = true;
      if (scene.environmentTexture === envTex) {
        scene.environmentTexture = null;
      }
      envTex.dispose();
      glowLayer.dispose();
    },
  };
}
