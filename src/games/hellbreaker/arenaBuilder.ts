import "@babylonjs/core/Engines/Extensions/engine.rawTexture";
import type { DirectionalLight } from "@babylonjs/core/Lights/directionalLight";
import type { HemisphericLight } from "@babylonjs/core/Lights/hemisphericLight";
import type { Material } from "@babylonjs/core/Materials/material";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { DynamicTexture } from "@babylonjs/core/Materials/Textures/dynamicTexture";
import { RawCubeTexture } from "@babylonjs/core/Materials/Textures/rawCubeTexture";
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
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import { Scene } from "@babylonjs/core/scene";
import type { ModelInstance } from "../../shared/modelAssets.ts";
import {
  ARENA_OBSTACLES,
  BRAZIER_PLACEMENTS,
  PALETTE,
  SENTINEL_SHRINE_POS,
  ZONE_1_HALF_W,
  ZONE_1_MAX_Z,
  ZONE_2_HALF_W,
  ZONE_3_BASIN_FLOOR_Y,
  ZONE_3_HALF_W,
  ZONE_3_MIN_Z,
  ZONE_3_RAMP_END_Z,
  ZONE_3_RAMP_START_Z,
  ZONE_GATE_1_Z,
  ZONE_GATE_2_Z,
} from "./constants.ts";
import type { HellbreakerModelCatalog } from "./modelCatalog.ts";
import { getBaseFloorY } from "./simGeometry.ts";
import type {
  ArenaObstacle,
  BiomeMood,
  HellbreakerModelId,
  SiegeZoneId,
  SimSnapshot,
} from "./types.ts";

const MAX_SIMULTANEOUS_LIGHTS = 4;
const DISTANT_MAX_LIGHTS = 2;
const WALL_HEIGHT = 6.8;
const VIADUCT_PARAPET_HEIGHT = 3.2;
const WALL_THICKNESS = 1.6;
const SHRINE_MOTE_COUNT = 8;
const ZONE_2_PROP_CULL_PLAYER_Z = -27;
const TEXTURE_FORMAT_RGBA = 5;
const TEXTURE_TYPE_UNSIGNED_BYTE = 0;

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
  readonly environmentIntensity: number;
  readonly domeTint: Color3;
}

const BIOME_MOOD_PRESETS: Readonly<Record<BiomeMood, BiomeMoodPreset>> = {
  "siege-rain": {
    clearColor: Color4.FromHexString("#161D26FF"),
    fogColor: Color3.FromHexString("#283440"),
    fogDensity: 0.0095,
    ambientScene: new Color3(0.14, 0.165, 0.2),
    skyDiffuse: Color3.FromHexString("#7A92AE"),
    skyGround: Color3.FromHexString("#2A2422"),
    skySpecular: Color3.FromHexString("#52667D"),
    skyIntensity: 0.92,
    keyDiffuse: Color3.FromHexString("#FFA256"),
    keySpecular: Color3.FromHexString("#FFD89E"),
    keyIntensity: 1.42,
    environmentIntensity: 0.92,
    domeTint: Color3.FromHexString("#26303A"),
  },
  "hell-citadel": {
    clearColor: Color4.FromHexString("#2F160DFF"),
    fogColor: Color3.FromHexString("#421D10"),
    fogDensity: 0.0108,
    ambientScene: new Color3(0.18, 0.11, 0.095),
    skyDiffuse: Color3.FromHexString("#9A6B64"),
    skyGround: Color3.FromHexString("#341B16"),
    skySpecular: Color3.FromHexString("#6C4238"),
    skyIntensity: 0.86,
    keyDiffuse: Color3.FromHexString("#FF7534"),
    keySpecular: Color3.FromHexString("#FFC676"),
    keyIntensity: 1.54,
    environmentIntensity: 0.98,
    domeTint: Color3.FromHexString("#421B0D"),
  },
  "boss-acid": {
    clearColor: Color4.FromHexString("#14282DFF"),
    fogColor: Color3.FromHexString("#1E363C"),
    fogDensity: 0.0116,
    ambientScene: new Color3(0.125, 0.165, 0.125),
    skyDiffuse: Color3.FromHexString("#7A986C"),
    skyGround: Color3.FromHexString("#242C1D"),
    skySpecular: Color3.FromHexString("#5B784E"),
    skyIntensity: 0.9,
    keyDiffuse: Color3.FromHexString("#E0E854"),
    keySpecular: Color3.FromHexString("#F6FA94"),
    keyIntensity: 1.44,
    environmentIntensity: 0.9,
    domeTint: Color3.FromHexString("#1B3238"),
  },
  "atlan-warfront": {
    clearColor: Color4.FromHexString("#1E1624FF"),
    fogColor: Color3.FromHexString("#36222B"),
    fogDensity: 0.0088,
    ambientScene: new Color3(0.15, 0.135, 0.175),
    skyDiffuse: Color3.FromHexString("#8A7E96"),
    skyGround: Color3.FromHexString("#32221E"),
    skySpecular: Color3.FromHexString("#6A5E78"),
    skyIntensity: 0.96,
    keyDiffuse: Color3.FromHexString("#FF8C42"),
    keySpecular: Color3.FromHexString("#FFE4AC"),
    keyIntensity: 1.58,
    environmentIntensity: 1.0,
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
  "siege-rain": {
    zenith: [21, 27, 34],
    mid: [38, 48, 58],
    horizon: [61, 70, 80],
    cloudDark: "rgba(13, 17, 23, 0.42)",
    cloudLight: "rgba(74, 86, 100, 0.18)",
    horizonGlow: "rgba(182, 68, 24, 0.16)",
    nadir: "rgba(16, 19, 24, 0.92)",
  },
  "hell-citadel": {
    zenith: [45, 20, 11],
    mid: [66, 27, 13],
    horizon: [94, 35, 15],
    cloudDark: "rgba(24, 10, 6, 0.44)",
    cloudLight: "rgba(128, 48, 20, 0.22)",
    horizonGlow: "rgba(218, 72, 22, 0.24)",
    nadir: "rgba(24, 10, 7, 0.92)",
  },
  "boss-acid": {
    zenith: [20, 38, 43],
    mid: [27, 50, 56],
    horizon: [36, 62, 69],
    cloudDark: "rgba(10, 22, 26, 0.44)",
    cloudLight: "rgba(54, 92, 86, 0.2)",
    horizonGlow: "rgba(116, 158, 62, 0.18)",
    nadir: "rgba(12, 22, 24, 0.92)",
  },
  "atlan-warfront": {
    zenith: [27, 20, 32],
    mid: [50, 31, 40],
    horizon: [79, 40, 32],
    cloudDark: "rgba(18, 12, 18, 0.42)",
    cloudLight: "rgba(106, 54, 52, 0.2)",
    horizonGlow: "rgba(216, 78, 28, 0.24)",
    nadir: "rgba(18, 13, 18, 0.92)",
  },
};

interface PlacementPose {
  readonly x: number;
  readonly z: number;
  readonly yaw: number;
  readonly y?: number;
}

const GOTHIC_ARCH_PLACEMENTS: readonly PlacementPose[] = [
  // Zone 1 — Outer Rainy Viaduct flanking gothic arches
  { x: -13.8, z: 39.5, yaw: Math.PI * 0.5, y: 0 },
  { x: 13.8, z: 39.5, yaw: -Math.PI * 0.5, y: 0 },
  { x: -13.8, z: 26.5, yaw: Math.PI * 0.5, y: 0 },
  { x: 13.8, z: 26.5, yaw: -Math.PI * 0.5, y: 0 },
  // Zone 2 — Sentinel Courtyard perimeter arches
  { x: -21.8, z: 8.5, yaw: Math.PI * 0.5, y: 0 },
  { x: 21.8, z: 8.5, yaw: -Math.PI * 0.5, y: 0 },
  { x: -21.8, z: -8.5, yaw: Math.PI * 0.5, y: 0 },
  { x: 21.8, z: -8.5, yaw: -Math.PI * 0.5, y: 0 },
  // Zone 3 — Sunken Hell Citadel Boss Pit flanking arches
  { x: -23.6, z: -36.5, yaw: Math.PI * 0.5, y: ZONE_3_BASIN_FLOOR_Y },
  { x: 23.6, z: -36.5, yaw: -Math.PI * 0.5, y: ZONE_3_BASIN_FLOOR_Y },
  { x: -23.6, z: -50.5, yaw: Math.PI * 0.5, y: ZONE_3_BASIN_FLOOR_Y },
  { x: 23.6, z: -50.5, yaw: -Math.PI * 0.5, y: ZONE_3_BASIN_FLOOR_Y },
];

const BANNER_PLACEMENTS: readonly PlacementPose[] = [
  // Zone 1 — Viaduct standards
  { x: -13.4, z: 44.0, yaw: Math.PI * 0.5, y: 0 },
  { x: 13.4, z: 44.0, yaw: -Math.PI * 0.5, y: 0 },
  { x: -13.4, z: 32.5, yaw: Math.PI * 0.5, y: 0 },
  { x: 13.4, z: 32.5, yaw: -Math.PI * 0.5, y: 0 },
  // Zone 2 — Courtyard standards
  { x: -15.5, z: -21.2, yaw: 0, y: 0 },
  { x: 15.5, z: -21.2, yaw: 0, y: 0 },
  { x: -21.4, z: 14.0, yaw: Math.PI * 0.5, y: 0 },
  { x: 21.4, z: 14.0, yaw: -Math.PI * 0.5, y: 0 },
  { x: -21.4, z: -14.0, yaw: Math.PI * 0.5, y: 0 },
  { x: 21.4, z: -14.0, yaw: -Math.PI * 0.5, y: 0 },
  // Zone 3 — Sunken Pit standards
  { x: -23.2, z: -43.5, yaw: Math.PI * 0.5, y: ZONE_3_BASIN_FLOOR_Y },
  { x: 23.2, z: -43.5, yaw: -Math.PI * 0.5, y: ZONE_3_BASIN_FLOOR_Y },
];

const PUDDLE_PLACEMENTS: readonly {
  readonly x: number;
  readonly z: number;
  readonly radius: number;
  readonly scaleZ: number;
  readonly yaw: number;
}[] = [
  // Zone 1 Viaduct wet rain pools
  { x: -3.2, z: 36.4, radius: 2.1, scaleZ: 0.72, yaw: 0.35 },
  { x: 3.8, z: 27.6, radius: 1.9, scaleZ: 0.78, yaw: -0.5 },
  // Zone 2 Sentinel Courtyard specular rain puddles
  { x: -3.6, z: -5.8, radius: 2.3, scaleZ: 0.72, yaw: 0.4 },
  { x: 4.4, z: -4.2, radius: 1.9, scaleZ: 0.85, yaw: -0.6 },
  { x: -5.4, z: 4.6, radius: 2.1, scaleZ: 0.68, yaw: 1.1 },
  { x: 5.8, z: 5.4, radius: 2.4, scaleZ: 0.76, yaw: -0.2 },
  { x: 0.4, z: -11.8, radius: 2.0, scaleZ: 0.65, yaw: 0.15 },
  { x: -1.2, z: 10.2, radius: 2.2, scaleZ: 0.7, yaw: 0.3 },
];

type ArenaPropZone = "viaduct" | "courtyard" | "citadel";

function getPropZone(z: number): ArenaPropZone {
  if (z >= ZONE_GATE_1_Z) {
    return "viaduct";
  }
  if (z <= ZONE_GATE_2_Z) {
    return "citadel";
  }
  return "courtyard";
}

interface BrazierFlameRig {
  readonly inner: InstancedMesh;
  readonly outer: InstancedMesh;
  readonly baseY: number;
  readonly phase: number;
  readonly zone: ArenaPropZone;
}

interface BannerRig {
  readonly fallbackRoot: TransformNode;
  readonly fallbackCloth: InstancedMesh;
  readonly pose: PlacementPose;
  readonly phase: number;
  readonly zone: ArenaPropZone;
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

function drawWrappedRadialPatch(
  ctx: ReturnType<DynamicTexture["getContext"]>,
  size: number,
  cx: number,
  cy: number,
  radius: number,
  innerColor: string,
  outerColor: string,
): void {
  const hasGrad = typeof ctx.createRadialGradient === "function";
  for (let ox = -1; ox <= 1; ox += 1) {
    const px = cx + ox * size;
    if (px + radius < 0 || px - radius > size) {
      continue;
    }
    for (let oy = -1; oy <= 1; oy += 1) {
      const py = cy + oy * size;
      if (py + radius < 0 || py - radius > size) {
        continue;
      }
      if (hasGrad) {
        const grad = ctx.createRadialGradient(px, py, radius * 0.12, px, py, radius);
        grad.addColorStop(0, innerColor);
        grad.addColorStop(0.58, innerColor);
        grad.addColorStop(1, outerColor);
        ctx.fillStyle = grad;
      } else {
        ctx.fillStyle = innerColor;
      }
      ctx.fillRect(px - radius, py - radius, radius * 2, radius * 2);
    }
  }
}

function buildBasaltTexture(
  scene: Scene,
  name: string,
  uScale: number,
  vScale: number,
  warmBias: number,
): DynamicTexture {
  const tex = new DynamicTexture(name, { width: 512, height: 512 }, scene, true);
  const ctx = tex.getContext();
  // Dark damp volcanic earth / soot mortar base
  ctx.fillStyle = warmBias > 0 ? "#161110" : warmBias < 0 ? "#14171A" : "#151413";
  ctx.fillRect(0, 0, 512, 512);

  // 1. Irregular broken flagstone courses (varied slab widths & eroded edges -> zero uniform grid!)
  const rows = 7;
  const rowH = 512 / rows;
  for (let r = 0; r < rows; r += 1) {
    let cursorX = -deterministicHash(r * 29 + 3 + warmBias * 7) * 74;
    let col = 0;
    while (cursorX < 540) {
      const h = deterministicHash(r * 43 + col * 19 + 11 + warmBias * 13);
      const slabW = 68 + deterministicHash(r * 23 + col * 37 + 5) * 86;
      const shade = Math.round(28 + h * 22);
      const red = clampByte(shade + 3 + warmBias * 6);
      const green = clampByte(shade + (warmBias < 0 ? 1 : warmBias));
      const blue = clampByte(shade - 2 - warmBias * 4);
      const insetX = 3 + Math.round(deterministicHash(r * 11 + col * 7 + 2) * 3);
      const insetY = 3 + Math.round(deterministicHash(r * 13 + col * 9 + 4) * 3);
      const x = Math.round(cursorX) + insetX;
      const y = Math.round(r * rowH) + insetY;
      const w = Math.max(20, Math.round(slabW) - insetX * 2);
      const ht = Math.max(18, Math.round(rowH) - insetY * 2);

      // Skip occasional shattered slab so mud/gravel breaks through naturally
      if (deterministicHash(r * 59 + col * 31 + 17) > 0.14) {
        ctx.fillStyle = `rgb(${String(red)}, ${String(green)}, ${String(blue)})`;
        ctx.fillRect(x, y, w, ht);

        // Subtle worn stone lip highlight (muted so it never looks like crisp Lego tiles)
        ctx.fillStyle = `rgba(118, 128, 140, ${(0.05 + h * 0.06).toFixed(3)})`;
        ctx.fillRect(x + 2, y + 2, w - 4, 3);
        ctx.fillStyle = "rgba(8, 8, 10, 0.28)";
        ctx.fillRect(x + 2, y + ht - 4, w - 4, 3);
      }

      cursorX += slabW;
      col += 1;
    }
  }

  // 2. Seamless organic mud, ash grime, dark wet rainwater slicks & siege moss patches
  for (let i = 0; i < 22; i += 1) {
    const cx = deterministicHash(i * 17 + 1 + warmBias * 5) * 512;
    const cy = deterministicHash(i * 17 + 2 + warmBias * 5) * 512;
    const radius = 34 + deterministicHash(i * 17 + 3) * 68;
    const kind = i % 4;
    if (kind === 0) {
      // Deep damp mud / churned siege earth
      drawWrappedRadialPatch(
        ctx,
        512,
        cx,
        cy,
        radius,
        warmBias > 0 ? "rgba(32, 20, 16, 0.56)" : "rgba(24, 21, 18, 0.54)",
        "rgba(20, 17, 15, 0)",
      );
    } else if (kind === 1) {
      // Dark rainwater slick / wet obsidian sheen
      drawWrappedRadialPatch(
        ctx,
        512,
        cx,
        cy,
        radius * 0.88,
        "rgba(11, 15, 20, 0.48)",
        "rgba(11, 15, 20, 0)",
      );
    } else if (kind === 2) {
      // Drifted volcanic ash / dust streaks
      drawWrappedRadialPatch(
        ctx,
        512,
        cx,
        cy,
        radius * 0.92,
        warmBias > 0 ? "rgba(56, 36, 28, 0.28)" : "rgba(52, 50, 48, 0.26)",
        "rgba(42, 38, 36, 0)",
      );
    } else {
      // Subtle damp moss / soot mottling
      drawWrappedRadialPatch(
        ctx,
        512,
        cx,
        cy,
        radius * 0.72,
        warmBias > 0 ? "rgba(24, 14, 12, 0.42)" : "rgba(26, 36, 26, 0.28)",
        "rgba(20, 26, 20, 0)",
      );
    }
  }

  // 3. Fractured basalt cracks cutting organically across slabs
  ctx.strokeStyle = "rgba(8, 8, 9, 0.52)";
  ctx.lineWidth = 1.6;
  for (let i = 0; i < 26; i += 1) {
    let px = deterministicHash(i * 23 + 7) * 512;
    let py = deterministicHash(i * 23 + 8) * 512;
    ctx.beginPath();
    ctx.moveTo(px, py);
    for (let seg = 0; seg < 4; seg += 1) {
      const ang = deterministicHash(i * 31 + seg * 11 + 3) * Math.PI * 2;
      const step = 12 + deterministicHash(i * 31 + seg * 11 + 5) * 24;
      px += Math.cos(ang) * step;
      py += Math.sin(ang) * step;
      ctx.lineTo(px, py);
    }
    ctx.stroke();
  }

  // 4. Scattered fine gravel, pebbles, soot grit & wet stone flecks
  for (let i = 0; i < 560; i += 1) {
    const px = deterministicHash(i * 5 + 1) * 512;
    const py = deterministicHash(i * 5 + 2) * 512;
    const sz = 1.5 + deterministicHash(i * 5 + 3) * 5.5;
    const tone = i % 5;
    if (tone === 0) {
      ctx.fillStyle = "rgba(10, 10, 11, 0.34)";
    } else if (tone === 1) {
      ctx.fillStyle = warmBias > 0 ? "rgba(76, 48, 36, 0.22)" : "rgba(84, 88, 92, 0.18)";
    } else if (tone === 2) {
      ctx.fillStyle = "rgba(32, 26, 22, 0.28)";
    } else {
      ctx.fillStyle = "rgba(110, 108, 104, 0.14)";
    }
    ctx.fillRect(px, py, sz, sz * (0.65 + deterministicHash(i * 5 + 4) * 0.6));
  }

  tex.wrapU = Texture.WRAP_ADDRESSMODE;
  tex.wrapV = Texture.WRAP_ADDRESSMODE;
  tex.uScale = uScale;
  tex.vScale = vScale;
  tex.update(true);
  return tex;
}

function buildStoneBumpTexture(
  scene: Scene,
  name: string,
  uScale: number,
  vScale: number,
): DynamicTexture {
  const tex = new DynamicTexture(name, { width: 256, height: 256 }, scene, true);
  const ctx = tex.getContext();
  // Neutral tangent-space normal (128, 128, 255)
  ctx.fillStyle = "rgb(128, 128, 255)";
  ctx.fillRect(0, 0, 256, 256);

  // Subtle weathered irregular stone courses
  const rows = 7;
  const tileH = 256 / rows;
  for (let r = 0; r < rows; r += 1) {
    let cx = -deterministicHash(r * 29 + 3) * 37;
    let c = 0;
    while (cx < 270) {
      const tileW = 34 + deterministicHash(r * 23 + c * 37 + 5) * 43;
      const x = Math.round(cx);
      const y = Math.round(r * tileH);
      const w = Math.max(12, Math.round(tileW));
      const ht = Math.round(tileH);
      ctx.fillStyle = "rgb(128, 166, 236)";
      ctx.fillRect(x + 2, y + 2, w - 4, 2);
      ctx.fillStyle = "rgb(128, 90, 236)";
      ctx.fillRect(x + 2, y + ht - 4, w - 4, 2);
      ctx.fillStyle = "rgb(166, 128, 236)";
      ctx.fillRect(x + 2, y + 2, 2, ht - 4);
      ctx.fillStyle = "rgb(90, 128, 236)";
      ctx.fillRect(x + w - 4, y + 2, 2, ht - 4);
      cx += tileW;
      c += 1;
    }
  }

  // Organic gravel & mud pitting normals so ground never catches specular light as flat plastic
  for (let i = 0; i < 240; i += 1) {
    const px = deterministicHash(i * 11 + 1) * 256;
    const py = deterministicHash(i * 11 + 2) * 256;
    const sz = 2 + deterministicHash(i * 11 + 3) * 7;
    const nx = Math.round(108 + deterministicHash(i * 11 + 4) * 40);
    const ny = Math.round(108 + deterministicHash(i * 11 + 5) * 40);
    ctx.fillStyle = `rgb(${String(nx)}, ${String(ny)}, 242)`;
    ctx.fillRect(px, py, sz, sz);
  }

  tex.wrapU = Texture.WRAP_ADDRESSMODE;
  tex.wrapV = Texture.WRAP_ADDRESSMODE;
  tex.uScale = uScale;
  tex.vScale = vScale;
  tex.level = 0.52;
  tex.update(true);
  return tex;
}

/**
 * Cracked molten magma DynamicTexture for Zone 3 Boss Pit fissures:
 * dark cooled obsidian crust islands floating over blazing #FF5A1A -> #FFE17D magma veins.
 */
function buildMoltenLavaTexture(scene: Scene): DynamicTexture {
  const tex = new DynamicTexture("hb-lava-fissure-tex", { width: 256, height: 256 }, scene, true);
  const ctx = tex.getContext();

  // Base blazing magma underlayer
  ctx.fillStyle = "#E84812";
  ctx.fillRect(0, 0, 256, 256);

  // Incandescent meandering magma rivers along fissure
  for (let v = 0; v < 10; v += 1) {
    const baseX = (v / 10) * 256 + deterministicHash(v * 13 + 2) * 22;
    ctx.strokeStyle = v % 2 === 0 ? "#FFE17D" : "#FF7A22";
    ctx.lineWidth = v % 2 === 0 ? 5.5 : 8.5;
    ctx.beginPath();
    ctx.moveTo(baseX, 0);
    for (let step = 1; step <= 8; step += 1) {
      const y = (step / 8) * 256;
      const sway = (deterministicHash(v * 29 + step * 7) - 0.5) * 34;
      ctx.lineTo(baseX + sway, y);
    }
    ctx.stroke();
  }

  // Hot white-gold magma hotspots
  for (let i = 0; i < 16; i += 1) {
    const hx = deterministicHash(i * 19 + 3) * 256;
    const hy = deterministicHash(i * 19 + 4) * 256;
    const hr = 10 + deterministicHash(i * 19 + 5) * 18;
    drawWrappedRadialPatch(
      ctx,
      256,
      hx,
      hy,
      hr,
      "rgba(255, 240, 178, 0.85)",
      "rgba(255, 110, 24, 0)",
    );
  }

  // Cooled dark volcanic obsidian crust plates rimmed by glowing ember seams
  for (let i = 0; i < 28; i += 1) {
    const cx = deterministicHash(i * 31 + 11) * 256;
    const cy = deterministicHash(i * 31 + 12) * 256;
    const rw = 14 + deterministicHash(i * 31 + 13) * 32;
    const rh = 12 + deterministicHash(i * 31 + 14) * 28;
    // Glowing ember bevel rim around each crust island
    ctx.fillStyle = "rgba(255, 92, 22, 0.72)";
    ctx.fillRect(cx - rw * 0.5 - 2, cy - rh * 0.5 - 2, rw + 4, rh + 4);
    // Dark volcanic basalt crust island
    const tone = Math.round(18 + deterministicHash(i * 31 + 15) * 18);
    ctx.fillStyle = `rgb(${String(tone + 6)}, ${String(tone)}, ${String(tone)})`;
    ctx.fillRect(cx - rw * 0.5, cy - rh * 0.5, rw, rh);
    // Darker charred center
    ctx.fillStyle = "rgba(12, 9, 10, 0.78)";
    ctx.fillRect(cx - rw * 0.34, cy - rh * 0.34, rw * 0.68, rh * 0.68);
  }

  tex.wrapU = Texture.WRAP_ADDRESSMODE;
  tex.wrapV = Texture.WRAP_ADDRESSMODE;
  tex.uScale = 1.2;
  tex.vScale = 5.5;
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
      const base = Math.round(52 + h * 24);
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

function clampByte(v: number): number {
  return Math.max(0, Math.min(255, Math.round(v)));
}

/**
 * Generates a lightweight 16x16 6-face procedural Fire-vs-Storm IBL cubemap so packed PBR
 * metallic-roughness materials (olive armor, hammered iron, bronze, chrome pistons) display
 * dramatic warm Hell Rift speculars against cool storm sky rim highlights with zero asset I/O.
 */
function buildFireStormEnvironmentCube(scene: Scene): RawCubeTexture | null {
  if (!scene.getEngine().getRenderingCanvas()) {
    return null;
  }
  const engine = scene.getEngine();
  if (typeof engine.createRawCubeTexture !== "function") {
    return null;
  }

  const size = 16;
  const faces: Uint8Array[] = [];

  for (let face = 0; face < 6; face += 1) {
    const buf = new Uint8Array(size * size * 4);
    for (let y = 0; y < size; y += 1) {
      const v = (2 * (y + 0.5)) / size - 1;
      for (let x = 0; x < size; x += 1) {
        const u = (2 * (x + 0.5)) / size - 1;
        let dx: number;
        let dy: number;
        let dz: number;
        if (face === 0) {
          dx = 1;
          dy = -v;
          dz = -u;
        } else if (face === 1) {
          dx = -1;
          dy = -v;
          dz = u;
        } else if (face === 2) {
          dx = u;
          dy = 1;
          dz = v;
        } else if (face === 3) {
          dx = u;
          dy = -1;
          dz = -v;
        } else if (face === 4) {
          dx = u;
          dy = -v;
          dz = 1;
        } else {
          dx = -u;
          dy = -v;
          dz = -1;
        }
        const invLen = 1 / Math.hypot(dx, dy, dz);
        dx *= invLen;
        dy *= invLen;
        dz *= invLen;

        // Sky-to-ground moody gradient (cool storm slate sky, warm volcanic basalt bounce)
        const skyT = Math.max(0, dy);
        const groundT = Math.max(0, -dy);
        let r = 74 + skyT * 42 - groundT * 26;
        let g = 86 + skyT * 52 - groundT * 38;
        let b = 104 + skyT * 64 - groundT * 48;

        // Warm blazing Hell Rift firelight key lobe along North (-Z) & elevated horizon
        const riftDot = Math.max(0, -dz * 0.92 + dy * 0.35 + dx * 0.16);
        const riftPow = riftDot * riftDot * riftDot;
        r += riftPow * 175;
        g += riftPow * 96;
        b += riftPow * 34;

        // Secondary warm brazier bounce from sides & subtle cool storm rim from South (+Z)
        const rimDot = Math.max(0, dz * 0.8 + dy * 0.55);
        const rimPow = rimDot * rimDot;
        r += rimPow * 32;
        g += rimPow * 48;
        b += rimPow * 72;

        const idx = (y * size + x) * 4;
        buf[idx] = clampByte(r);
        buf[idx + 1] = clampByte(g);
        buf[idx + 2] = clampByte(b);
        buf[idx + 3] = 255;
      }
    }
    faces.push(buf);
  }

  try {
    const cube = new RawCubeTexture(
      scene,
      faces,
      size,
      TEXTURE_FORMAT_RGBA,
      TEXTURE_TYPE_UNSIGNED_BYTE,
      true,
      false,
      Texture.TRILINEAR_SAMPLINGMODE,
    );
    cube.name = "hb-env-fire-storm-cube";
    return cube;
  } catch {
    return null;
  }
}

function paintStormSkyTexture(tex: DynamicTexture, mood: BiomeMood): void {
  const ctx = tex.getContext();
  const pal = SKY_DOME_PALETTES[mood];
  const nadirR = Math.round(pal.zenith[0] * 0.65);
  const nadirG = Math.round(pal.zenith[1] * 0.65);
  const nadirB = Math.round(pal.zenith[2] * 0.65);

  // Smooth continuous vertical gradient (eliminates concentric zenith banding rings!)
  if (typeof ctx.createLinearGradient === "function") {
    const grad = ctx.createLinearGradient(0, 0, 0, 256);
    grad.addColorStop(
      0,
      `rgb(${String(pal.zenith[0])}, ${String(pal.zenith[1])}, ${String(pal.zenith[2])})`,
    );
    grad.addColorStop(
      0.18,
      `rgb(${String(lerpChannel(pal.zenith[0], pal.mid[0], 0.35))}, ${String(lerpChannel(pal.zenith[1], pal.mid[1], 0.35))}, ${String(lerpChannel(pal.zenith[2], pal.mid[2], 0.35))})`,
    );
    grad.addColorStop(
      0.38,
      `rgb(${String(pal.mid[0])}, ${String(pal.mid[1])}, ${String(pal.mid[2])})`,
    );
    grad.addColorStop(
      0.58,
      `rgb(${String(pal.horizon[0])}, ${String(pal.horizon[1])}, ${String(pal.horizon[2])})`,
    );
    grad.addColorStop(0.76, `rgb(${String(nadirR)}, ${String(nadirG)}, ${String(nadirB)})`);
    grad.addColorStop(1, pal.nadir);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 512, 256);
  } else {
    // High-resolution dithered fallback when createLinearGradient is unavailable in headless mocks
    const rows = 128;
    for (let i = 0; i < rows; i += 1) {
      const t = i / (rows - 1);
      const dither = (deterministicHash(i * 19 + 7) - 0.5) * 2.2;
      let r: number;
      let g: number;
      let b: number;
      if (t < 0.38) {
        const k = t / 0.38;
        r = clampByte(lerpChannel(pal.zenith[0], pal.mid[0], k) + dither);
        g = clampByte(lerpChannel(pal.zenith[1], pal.mid[1], k) + dither);
        b = clampByte(lerpChannel(pal.zenith[2], pal.mid[2], k) + dither);
      } else if (t < 0.6) {
        const k = (t - 0.38) / 0.22;
        r = clampByte(lerpChannel(pal.mid[0], pal.horizon[0], k) + dither);
        g = clampByte(lerpChannel(pal.mid[1], pal.horizon[1], k) + dither);
        b = clampByte(lerpChannel(pal.mid[2], pal.horizon[2], k) + dither);
      } else {
        const k = Math.min(1, (t - 0.6) / 0.4);
        r = clampByte(lerpChannel(pal.horizon[0], nadirR, k) + dither);
        g = clampByte(lerpChannel(pal.horizon[1], nadirG, k) + dither);
        b = clampByte(lerpChannel(pal.horizon[2], nadirB, k) + dither);
      }
      ctx.fillStyle = `rgb(${String(r)}, ${String(g)}, ${String(b)})`;
      ctx.fillRect(0, Math.floor((i * 256) / rows), 512, Math.ceil(256 / rows) + 1);
    }
  }

  // Soft seamless storm-cloud wisps kept strictly below zenith pole (y >= 52) so zero pole rings form
  const hasRadial = typeof ctx.createRadialGradient === "function";
  for (let i = 0; i < 44; i += 1) {
    const cx = deterministicHash(i * 13 + 1) * 512;
    const cy = 54 + deterministicHash(i * 13 + 2) * 92;
    const cw = 48 + deterministicHash(i * 13 + 3) * 96;
    const ch = 12 + deterministicHash(i * 13 + 4) * 20;
    const bright = i % 4 === 0;
    const cloudColor = bright ? pal.cloudLight : pal.cloudDark;
    for (let ox = -1; ox <= 1; ox += 1) {
      const px = cx + ox * 512;
      if (px + cw < 0 || px - cw > 512) {
        continue;
      }
      if (hasRadial) {
        const g = ctx.createRadialGradient(px, cy, ch * 0.15, px, cy, cw * 0.62);
        g.addColorStop(0, cloudColor);
        g.addColorStop(1, "rgba(0, 0, 0, 0)");
        ctx.fillStyle = g;
      } else {
        ctx.fillStyle = cloudColor;
      }
      ctx.fillRect(px - cw * 0.62, cy - ch * 0.6, cw * 1.24, ch * 1.2);
    }
  }

  // Smooth horizon fire/acid glow band (soft gradient edges, zero hard cutoff line)
  if (typeof ctx.createLinearGradient === "function") {
    const glowGrad = ctx.createLinearGradient(0, 112, 0, 174);
    glowGrad.addColorStop(0, "rgba(0, 0, 0, 0)");
    glowGrad.addColorStop(0.5, pal.horizonGlow);
    glowGrad.addColorStop(1, "rgba(0, 0, 0, 0)");
    ctx.fillStyle = glowGrad;
    ctx.fillRect(0, 112, 512, 62);
  } else {
    ctx.fillStyle = pal.horizonGlow;
    ctx.fillRect(0, 128, 512, 34);
  }

  // Fine anti-banding micro-dither noise across upper dome
  for (let i = 0; i < 240; i += 1) {
    const dx = deterministicHash(i * 7 + 3) * 512;
    const dy = deterministicHash(i * 7 + 4) * 168;
    ctx.fillStyle = i % 2 === 0 ? "rgba(255, 255, 255, 0.015)" : "rgba(0, 0, 0, 0.02)";
    ctx.fillRect(dx, dy, 10, 4);
  }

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
 * Builds and animates the connected 3-Zone Gothic Siege Battlefield (1:1 with `constants.ts` & `simGeometry.ts`):
 * - Zone 1 (Outer Rainy Viaduct `x: ±14, z: +48..+18`) + Breachable Iron Siege Gate (`z = +18`)
 * - Zone 2 (Sentinel Courtyard & Shrine Keep `x: ±22, z: +18..-22`) + wet basalt puddles, 1:1 obstacles,
 *   Sentinel Shrine `(0, 0, -18.5)`, and Hell Citadel Obsidian Gate (`z = -22`)
 * - Zone 3 (Sunken Hell Citadel Boss Pit `x: ±24, z: -22..-60, y = -1.2m`) + stepped descent ramp,
 *   obsidian spire ring, grated molten lava fissures, circular blazing Hell Rift & horizon Titans
 * - Heroic Title Screen 3D Slayer Diorama + procedural Fire-vs-Storm IBL cubemap (`0` added scene lights).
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
  private readonly envCubeTex: RawCubeTexture | null;

  private readonly skyDomeMat: StandardMaterial;
  private readonly skyDomeTex: DynamicTexture | null;
  private readonly shrineHaloMat: StandardMaterial;
  private readonly gate1BreachMat: StandardMaterial;
  private readonly gate2SealMat: StandardMaterial;
  private readonly lavaFissureMat: StandardMaterial;
  private readonly lavaFissureTex: DynamicTexture | null;
  private readonly riftCoreMesh: Mesh;
  private readonly riftRuneRing: Mesh;
  private readonly riftOuterRing: Mesh;

  // Per-zone visibility culling roots (Zone 1 culled in Citadel/Warfront; Zone 3 culled in Viaduct;
  // Zone 2 decorative props culled when player is inside the sunken Zone 3 Boss Pit behind Gate 2)
  private readonly zone1Root: TransformNode;
  private readonly zone2Root: TransformNode;
  private readonly zone2PropsRoot: TransformNode;
  private readonly zone3Root: TransformNode;

  // Connected 3-Zone Siege Gates (Gate 1 at z = +18, Gate 2 at z = -22)
  private readonly zoneGate1Root: TransformNode;
  private readonly zoneGate1BreachGlow: TransformNode;
  private readonly zoneGate1Shattered: TransformNode;
  private readonly zoneGate2Root: TransformNode;
  private gate1Open = false;
  private gate1Breachable = false;
  private gate2Open = false;

  // Dynamic obstacle rigs (destructible barricades synced to brokenObstacleIds)
  private readonly barricades = new Map<string, DestructibleBarricadeRig>();
  private readonly brokenIdScratch = new Set<string>();

  // Swappable prop groups (procedural fallbacks swapped per-model to .glb instances on onModelsLoaded)
  private readonly zone1ArchFallbackRoot: TransformNode;
  private readonly archFallbackRoot: TransformNode;
  private readonly zone3ArchFallbackRoot: TransformNode;
  private readonly zone1BrazierFallbackRoot: TransformNode;
  private readonly brazierFallbackRoot: TransformNode;
  private readonly zone3BrazierFallbackRoot: TransformNode;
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
  private lastZoneCullKey: SiegeZoneId | null = null;
  private zone2PropsCulled = false;
  private readonly swappedModels = new Set<HellbreakerModelId>();
  private disposed = false;

  constructor(scene: Scene, catalog: HellbreakerModelCatalog) {
    this.scene = scene;
    this.catalog = catalog;

    const useTextures = canCreateProceduralTexture(scene);

    // Lightweight procedural Fire-vs-Storm IBL cubemap so packed PBR metallic/roughness maps POP
    this.envCubeTex = buildFireStormEnvironmentCube(scene);
    if (this.envCubeTex) {
      scene.environmentTexture = this.envCubeTex;
      scene.environmentIntensity = 0.92;
    }

    // Core lit architectural materials (strictly <= 4 simultaneous lights; 0 lights created here)
    const basaltMat = this.registerMaterial(
      createLitMaterial("hb-mat-basalt", scene, PALETTE.wetBasalt, {
        maxLights: MAX_SIMULTANEOUS_LIGHTS,
        specularHex: "#6A5A4E",
        specularPower: 36,
      }),
    );
    const viaductBasaltMat = this.registerMaterial(
      createLitMaterial("hb-mat-viaduct-basalt", scene, "#26282B", {
        maxLights: MAX_SIMULTANEOUS_LIGHTS,
        specularHex: "#7A8A9C",
        specularPower: 42,
      }),
    );
    const citadelBasaltMat = this.registerMaterial(
      createLitMaterial("hb-mat-citadel-basalt", scene, "#1B1515", {
        maxLights: MAX_SIMULTANEOUS_LIGHTS,
        specularHex: "#7A4C34",
        specularPower: 38,
      }),
    );
    const puddleMat = this.registerMaterial(
      createLitMaterial("hb-mat-puddle", scene, "#161B22", {
        maxLights: MAX_SIMULTANEOUS_LIGHTS,
        specularHex: "#AEC8DC",
        specularPower: 96,
        alpha: 0.72,
      }),
    );
    const wallMat = this.registerMaterial(
      createLitMaterial("hb-mat-wall", scene, PALETTE.stoneArch, {
        maxLights: DISTANT_MAX_LIGHTS,
        specularHex: "#2C2B2B",
        specularPower: 18,
      }),
    );
    const obsidianMat = this.registerMaterial(
      createLitMaterial("hb-mat-obsidian", scene, "#1C181C", {
        maxLights: MAX_SIMULTANEOUS_LIGHTS,
        specularHex: "#5C3D34",
        specularPower: 46,
      }),
    );
    const pillarMat = this.registerMaterial(
      createLitMaterial("hb-mat-pillar", scene, "#3A3836", {
        maxLights: MAX_SIMULTANEOUS_LIGHTS,
        specularHex: "#3C3632",
        specularPower: 24,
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
        specularHex: "#8A949E",
        specularPower: 48,
      }),
    );
    const bronzeMat = this.registerMaterial(
      createLitMaterial("hb-mat-arena-bronze", scene, PALETTE.bronze, {
        maxLights: MAX_SIMULTANEOUS_LIGHTS,
        specularHex: "#C6945F",
        specularPower: 40,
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
      createLitMaterial("hb-mat-spire", scene, "#1B1A1F", {
        maxLights: DISTANT_MAX_LIGHTS,
        specularHex: "#2A1E1E",
      }),
    );
    const deadTreeMat = this.registerMaterial(
      createLitMaterial("hb-mat-dead-tree", scene, "#1A1615", {
        maxLights: DISTANT_MAX_LIGHTS,
        specularHex: "#282220",
        specularPower: 12,
      }),
    );

    // Per-zone culling roots at world origin (0, 0, 0)
    this.zone1Root = this.trackNode(new TransformNode("hb-zone1-root", scene));
    this.zone2Root = this.trackNode(new TransformNode("hb-zone2-root", scene));
    this.zone2PropsRoot = this.trackNode(new TransformNode("hb-zone2-props-root", scene));
    this.zone2PropsRoot.parent = this.zone2Root;
    this.zone3Root = this.trackNode(new TransformNode("hb-zone3-root", scene));

    // Unlit emissive / skybox / lava / gate-rune materials (disableLighting = true)
    const riftCoreMat = this.registerMaterial(
      createUnlitMaterial("hb-mat-rift-core", scene, PALETTE.hellRiftCore, 0.96, false),
    );
    const riftGlowMat = this.registerMaterial(
      createUnlitMaterial("hb-mat-rift-glow", scene, PALETTE.hellRiftGlow, 0.72, false),
    );
    const riftCrimsonMat = this.registerMaterial(
      createUnlitMaterial("hb-mat-rift-crimson", scene, "#A61C14", 0.52, false),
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
    this.gate1BreachMat = this.registerMaterial(
      createUnlitMaterial("hb-mat-gate1-breach", scene, PALETTE.superheatAmber, 0.95, false),
    );
    this.gate2SealMat = this.registerMaterial(
      createUnlitMaterial("hb-mat-gate2-seal", scene, PALETTE.hellRiftGlow, 0.92, false),
    );
    this.lavaFissureMat = this.registerMaterial(
      createUnlitMaterial("hb-mat-lava-fissure", scene, "#FF5E1C", 0.96, false),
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
      const basaltTex = buildBasaltTexture(scene, "hb-basalt-tex", 7, 6, 0);
      const viaductTex = buildBasaltTexture(scene, "hb-viaduct-tex", 5, 6, -1);
      const citadelTex = buildBasaltTexture(scene, "hb-citadel-tex", 8, 6, 1);
      const floorBumpTex = buildStoneBumpTexture(scene, "hb-floor-bump-tex", 7, 6);
      const wallTex = buildStoneWallTexture(scene);
      const wallBumpTex = buildStoneBumpTexture(scene, "hb-wall-bump-tex", 6, 2);
      const bannerTex = buildBannerTexture(scene);
      const lavaTex = buildMoltenLavaTexture(scene);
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
        viaductTex,
        citadelTex,
        floorBumpTex,
        wallTex,
        wallBumpTex,
        bannerTex,
        lavaTex,
        skyTex,
        riftAuraTex,
        riftGlowTex,
        riftCoreTex,
      );
      this.skyDomeTex = skyTex;
      this.lavaFissureTex = lavaTex;

      basaltMat.diffuseTexture = basaltTex;
      basaltMat.bumpTexture = floorBumpTex;
      basaltMat.diffuseColor = Color3.White();

      viaductBasaltMat.diffuseTexture = viaductTex;
      viaductBasaltMat.bumpTexture = floorBumpTex;
      viaductBasaltMat.diffuseColor = Color3.White();

      citadelBasaltMat.diffuseTexture = citadelTex;
      citadelBasaltMat.bumpTexture = floorBumpTex;
      citadelBasaltMat.diffuseColor = Color3.White();

      wallMat.diffuseTexture = wallTex;
      wallMat.bumpTexture = wallBumpTex;
      wallMat.diffuseColor = Color3.White();

      obsidianMat.diffuseTexture = wallTex;
      obsidianMat.bumpTexture = wallBumpTex;
      obsidianMat.diffuseColor = Color3.FromHexString("#52464A");

      pillarMat.diffuseTexture = wallTex;
      pillarMat.bumpTexture = wallBumpTex;
      pillarMat.diffuseColor = Color3.FromHexString("#D8D2CC");

      bannerMat.diffuseTexture = bannerTex;
      bannerMat.diffuseColor = Color3.White();

      // Babylon StandardMaterial ADDS emissiveColor + emissiveTexture, so emissiveColor MUST stay Black!
      this.lavaFissureMat.emissiveTexture = lavaTex;
      this.lavaFissureMat.emissiveColor = Color3.Black();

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
      this.lavaFissureTex = null;
    }

    // 1. Storm-slate sky dome & blazing Hell Rift + Gothic Spires (merged)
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

    // 3. Connected 3-Zone floors (shadow-receiving), merged static walls/obstacles/rubble/lava grates, & dead siege trees
    this.buildThreeZoneArchitecture(
      viaductBasaltMat,
      basaltMat,
      citadelBasaltMat,
      puddleMat,
      wallMat,
      obsidianMat,
      pillarMat,
      bronzeMat,
      darkIronMat,
      barricadeWoodMat,
      cacheGlintMat,
      deadTreeMat,
    );

    // 4. Breachable Iron Siege Gate (z = +18) & Hell Citadel Obsidian Gate (z = -22)
    const gate1 = this.buildZoneGate1(darkIronMat, bronzeMat);
    this.zoneGate1Root = gate1.gateRoot;
    this.zoneGate1BreachGlow = gate1.breachGlow;
    this.zoneGate1Shattered = gate1.shatteredRoot;

    this.zoneGate2Root = this.buildZoneGate2(obsidianMat, darkIronMat);

    // 5. Vaulted gothic arches across all 3 zones (per-zone fallback roots swapped for prop-gothic-arch .glb)
    const archFallbacks = this.buildGothicArchFallbacks(pillarMat, darkIronMat);
    this.zone1ArchFallbackRoot = archFallbacks.zone1Root;
    this.archFallbackRoot = archFallbacks.zone2Root;
    this.zone3ArchFallbackRoot = archFallbacks.zone3Root;

    // 6. Flaming braziers at BRAZIER_PLACEMENTS across all 3 zones (grounded via getBaseFloorY)
    const brazierFallbacks = this.buildBraziers(pillarMat, bronzeMat, riftCoreMat, fireOrangeMat);
    this.zone1BrazierFallbackRoot = brazierFallbacks.zone1Root;
    this.brazierFallbackRoot = brazierFallbacks.zone2Root;
    this.zone3BrazierFallbackRoot = brazierFallbacks.zone3Root;

    // 7. Tattered war banners across all 3 zones
    this.buildWarBanners(darkIronMat, bannerMat);

    // 8. Interactive Sentinel Shrine at SENTINEL_SHRINE_POS (0, 0, -18.5)
    const shrine = this.buildSentinelShrine(pillarMat, bronzeMat, goldEmissiveMat);
    this.shrineRoot = shrine.root;
    this.shrineFallbackRoot = shrine.fallbackRoot;
    this.shrineHaloRing = shrine.haloRing;
    this.shrineEmblemNode = shrine.fallbackEmblem;

    // 9. Heroic Title Screen 3D Slayer Diorama (hidden until setTitleDioramaVisible(true))
    const diorama = this.buildTitleSlayerDiorama(darkIronMat, bronzeMat);
    this.dioramaRoot = diorama.root;
    this.dioramaFallbackRoot = diorama.fallbackRoot;
    this.dioramaRoot.setEnabled(false);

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

  public isZoneGate1Open(): boolean {
    return this.gate1Open;
  }

  public isZoneGate1Breachable(): boolean {
    return this.gate1Breachable;
  }

  public isZoneGate2Open(): boolean {
    return this.gate2Open;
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
    if (this.envCubeTex) {
      this.scene.environmentIntensity = preset.environmentIntensity;
    }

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
    if (this.disposed || this.catalog.getLoadedCount() === 0) {
      return;
    }

    // 1. Vaulted Gothic Arches across all 3 zones (parented to per-zone culling roots!)
    if (!this.swappedModels.has("prop-gothic-arch") && this.catalog.isLoaded("prop-gothic-arch")) {
      let placed = 0;
      for (let i = 0; i < GOTHIC_ARCH_PLACEMENTS.length; i += 1) {
        const pose = GOTHIC_ARCH_PLACEMENTS[i];
        if (!pose) {
          continue;
        }
        const zoneRoot = this.getPropZoneRoot(getPropZone(pose.z));
        const inst = this.catalog.instantiate("prop-gothic-arch", {
          namePrefix: `hb-arch-glb-${String(i)}`,
          maxSimultaneousLights: DISTANT_MAX_LIGHTS,
          parent: zoneRoot,
        });
        if (!inst) {
          continue;
        }
        inst.root.position.set(pose.x, pose.y ?? 0, pose.z);
        inst.root.rotation.y = pose.yaw;
        inst.freeze();
        this.modelInstances.push(inst);
        placed += 1;
      }
      if (placed > 0) {
        this.zone1ArchFallbackRoot.setEnabled(false);
        this.archFallbackRoot.setEnabled(false);
        this.zone3ArchFallbackRoot.setEnabled(false);
        this.swappedModels.add("prop-gothic-arch");
      }
    }

    // 2. Flaming Braziers at BRAZIER_PLACEMENTS (grounded to each zone's floorY & parented to zone roots)
    if (!this.swappedModels.has("prop-brazier") && this.catalog.isLoaded("prop-brazier")) {
      let placed = 0;
      for (let i = 0; i < BRAZIER_PLACEMENTS.length; i += 1) {
        const b = BRAZIER_PLACEMENTS[i];
        if (!b) {
          continue;
        }
        const zoneRoot = this.getPropZoneRoot(getPropZone(b.z));
        const inst = this.catalog.instantiate("prop-brazier", {
          namePrefix: `hb-brazier-glb-${String(i)}`,
          maxSimultaneousLights: MAX_SIMULTANEOUS_LIGHTS,
          parent: zoneRoot,
        });
        if (!inst) {
          continue;
        }
        const floorY = getBaseFloorY(b.z);
        const baseOffsetY = floorY + Math.max(0, b.height - 1.55);
        inst.root.position.set(b.x, baseOffsetY, b.z);
        inst.freeze();
        this.modelInstances.push(inst);
        placed += 1;
      }
      if (placed > 0) {
        this.zone1BrazierFallbackRoot.setEnabled(false);
        this.brazierFallbackRoot.setEnabled(false);
        this.zone3BrazierFallbackRoot.setEnabled(false);
        this.swappedModels.add("prop-brazier");
      }
    }

    // 3. Tattered War Banners across all 3 zones (parented to per-zone culling roots!)
    if (!this.swappedModels.has("prop-war-banner") && this.catalog.isLoaded("prop-war-banner")) {
      let placed = 0;
      for (let i = 0; i < this.banners.length; i += 1) {
        const rig = this.banners[i];
        if (!rig) {
          continue;
        }
        const inst = this.catalog.instantiate("prop-war-banner", {
          namePrefix: `hb-banner-glb-${String(i)}`,
          maxSimultaneousLights: DISTANT_MAX_LIGHTS,
          parent: this.getPropZoneRoot(rig.zone),
        });
        if (!inst) {
          continue;
        }
        inst.root.position.set(rig.pose.x, (rig.pose.y ?? 0) + 0.3, rig.pose.z);
        inst.root.rotation.y = rig.pose.yaw;
        this.modelInstances.push(inst);
        rig.glbNode = inst.root;
        rig.fallbackRoot.setEnabled(false);
        placed += 1;
      }
      if (placed > 0) {
        this.swappedModels.add("prop-war-banner");
      }
    }

    // 4. Interactive Sentinel Shrine
    if (
      !this.swappedModels.has("prop-sentinel-shrine") &&
      this.catalog.isLoaded("prop-sentinel-shrine")
    ) {
      const inst = this.catalog.instantiate("prop-sentinel-shrine", {
        namePrefix: "hb-shrine-glb",
        maxSimultaneousLights: MAX_SIMULTANEOUS_LIGHTS,
        parent: this.shrineRoot,
      });
      if (inst) {
        this.modelInstances.push(inst);
        this.shrineFallbackRoot.setEnabled(false);
        this.swappedModels.add("prop-sentinel-shrine");

        const emblem = this.findNamedChild(inst.root, "FloatingEmblem");
        if (emblem) {
          emblem.rotationQuaternion = null;
          this.shrineEmblemNode = emblem;
          this.shrineEmblemBaseY = emblem.position.y;
        }
      }
    }

    // 5. Title Screen 3D Slayer Diorama (sculpted olive armor, fur cape, Shield Saw, Flail, skull plinth)
    if (!this.swappedModels.has("slayer-diorama") && this.catalog.isLoaded("slayer-diorama")) {
      const inst = this.catalog.instantiate("slayer-diorama", {
        namePrefix: "hb-diorama-glb",
        maxSimultaneousLights: MAX_SIMULTANEOUS_LIGHTS,
        parent: this.dioramaRoot,
      });
      if (inst) {
        this.modelInstances.push(inst);
        this.dioramaFallbackRoot.setEnabled(false);
        this.swappedModels.add("slayer-diorama");
      }
    }

    // 6. Colossal Horizon Atlan vs. Hell Titan Silhouette (unlit disableLighting = true)
    if (
      !this.swappedModels.has("enemy-atlan-titan") &&
      this.catalog.isLoaded("enemy-atlan-titan")
    ) {
      const inst = this.catalog.instantiate("enemy-atlan-titan", {
        namePrefix: "hb-horizon-titan-glb",
        doNotInstantiate: true,
        parent: this.horizonTitanRoot,
      });
      if (inst) {
        this.applyUnlitHorizonSilhouette(inst.root);
        this.modelInstances.push(inst);
        this.horizonTitanFallbackRoot.setEnabled(false);
        this.swappedModels.add("enemy-atlan-titan");
      }
    }
  }

  public update(_dtSec: number, snapshot: SimSnapshot): void {
    if (this.disposed) {
      return;
    }

    const clock = snapshot.visualClockSec;

    // 0. Zone-based visibility culling (eliminates distant occluded draw calls with zero visual loss)
    if (snapshot.activeZone !== this.lastZoneCullKey) {
      this.lastZoneCullKey = snapshot.activeZone;
      const hideZone1 = snapshot.activeZone === "citadel" || snapshot.activeZone === "warfront";
      const hideZone3 = snapshot.activeZone === "viaduct";
      if (this.zone1Root.isEnabled() === hideZone1) {
        this.zone1Root.setEnabled(!hideZone1);
      }
      if (this.zone3Root.isEnabled() === hideZone3) {
        this.zone3Root.setEnabled(!hideZone3);
      }
    }
    const zone1Active = this.zone1Root.isEnabled();
    const zone3Active = this.zone3Root.isEnabled();

    // Cull off-screen Zone 2 decorative props (arches, braziers, banners, shrine, barricades)
    // once the player descends into the sunken Boss Pit behind the Obsidian Gate (z <= -27),
    // while keeping Zone 2's perimeter shell visible in case the player turns back toward the stairs.
    const hideZone2Props =
      (snapshot.activeZone === "citadel" || snapshot.activeZone === "warfront") &&
      snapshot.player.z <= ZONE_2_PROP_CULL_PLAYER_Z;
    if (hideZone2Props !== this.zone2PropsCulled) {
      this.zone2PropsCulled = hideZone2Props;
      this.zone2PropsRoot.setEnabled(!hideZone2Props);
    }
    const zone2PropsActive = !this.zone2PropsCulled;

    // 1. Sync Zone Gate 1 (Breachable Iron Siege Gate at z = +18) & Zone Gate 2 (Obsidian Gate at z = -22)
    if (snapshot.zoneGate1Open !== this.gate1Open) {
      this.gate1Open = snapshot.zoneGate1Open;
      this.zoneGate1Root.setEnabled(!this.gate1Open);
      this.zoneGate1Shattered.setEnabled(this.gate1Open);
    }
    const showBreachGlow = snapshot.zoneGate1Breachable && !snapshot.zoneGate1Open;
    if (showBreachGlow !== this.gate1Breachable) {
      this.gate1Breachable = showBreachGlow;
      this.zoneGate1BreachGlow.setEnabled(showBreachGlow);
    }
    if (showBreachGlow && zone1Active) {
      const pulse = 0.78 + Math.sin(clock * 8.5) * 0.22;
      this.gate1BreachMat.emissiveColor.set(1.0 * pulse, 0.62 * pulse, 0.18 * pulse);
      this.zoneGate1Root.position.x = Math.sin(clock * 38) * 0.035;
    } else if (!this.gate1Open && this.zoneGate1Root.position.x !== 0) {
      this.zoneGate1Root.position.x = 0;
    }

    if (snapshot.zoneGate2Open !== this.gate2Open) {
      this.gate2Open = snapshot.zoneGate2Open;
      this.zoneGate2Root.setEnabled(!this.gate2Open);
    }
    if (!this.gate2Open) {
      const sealPulse = 0.72 + Math.sin(clock * 3.8) * 0.24;
      this.gate2SealMat.emissiveColor.set(1.0 * sealPulse, 0.34 * sealPulse, 0.1 * sealPulse);
    }

    // Subtle molten pulse & slow magma drift across Zone 3 cracked obsidian lava fissures
    if (zone3Active) {
      if (this.lavaFissureTex) {
        this.lavaFissureTex.level = 0.88 + Math.sin(clock * 2.8) * 0.16;
        this.lavaFissureTex.vOffset = (clock * 0.025) % 1;
      } else {
        const lavaPulse = 0.84 + Math.sin(clock * 2.8) * 0.16;
        this.lavaFissureMat.emissiveColor.set(1.0 * lavaPulse, 0.38 * lavaPulse, 0.1 * lavaPulse);
      }
    }

    // 2. Sync destructible barricades 1:1 with snapshot.brokenObstacleIds (zero allocations)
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

    // 3. Blazing Hell Rift pulse & counter-rotating pentagram rune halos
    const riftPulse = 1 + Math.sin(clock * 3.2) * 0.08;
    this.riftCoreMesh.scaling.x = 0.22 * riftPulse;
    this.riftRuneRing.rotation.y = clock * 0.22;
    this.riftOuterRing.rotation.y = -clock * 0.14;

    // 4. Horizon Atlan vs. Hell Titan backdrop (hidden during Wave 4 Boss Pit & Wave 5 Atlan Climax)
    const showHorizonTitan =
      snapshot.simMode !== "atlan" &&
      snapshot.activeZone !== "citadel" &&
      snapshot.activeZone !== "warfront";
    if (this.horizonTitanRoot.isEnabled() !== showHorizonTitan) {
      this.horizonTitanRoot.setEnabled(showHorizonTitan);
    }
    if (showHorizonTitan) {
      this.horizonTitanRoot.rotation.z = Math.sin(clock * 0.45) * 0.015;
    }

    // 5. Flickering courtyard & citadel brazier flames (skip culled zones)
    for (let i = 0; i < this.brazierFlames.length; i += 1) {
      const f = this.brazierFlames[i];
      if (!f) {
        continue;
      }
      if (
        (f.zone === "viaduct" && !zone1Active) ||
        (f.zone === "courtyard" && !zone2PropsActive) ||
        (f.zone === "citadel" && !zone3Active)
      ) {
        continue;
      }
      const flickerA = 0.88 + Math.sin(clock * 11.5 + f.phase) * 0.14;
      const flickerB = 0.92 + Math.cos(clock * 15.2 + f.phase * 1.3) * 0.12;
      f.outer.scaling.set(flickerB, flickerA, flickerB);
      f.outer.position.y = f.baseY + (flickerA - 1) * 0.35;
      f.inner.scaling.set(flickerA, flickerB, flickerA);
    }

    // 6. Subtle wind sway on war banners (skip culled zones)
    for (let i = 0; i < this.banners.length; i += 1) {
      const b = this.banners[i];
      if (!b) {
        continue;
      }
      if (
        (b.zone === "viaduct" && !zone1Active) ||
        (b.zone === "courtyard" && !zone2PropsActive) ||
        (b.zone === "citadel" && !zone3Active)
      ) {
        continue;
      }
      const sway = Math.sin(clock * 2.1 + b.phase) * 0.06;
      if (b.glbNode) {
        b.glbNode.rotation.z = sway * 0.35;
      } else {
        b.fallbackCloth.rotation.x = 0.04 + sway;
      }
    }

    // 7. Sentinel Shrine rotating golden emblem & floating beacon motes (skip when Zone 2 props culled)
    if (zone2PropsActive) {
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
    }

    // 8. Heroic Title Screen Slayer Diorama breathing stance angled toward Title camera
    if (this.dioramaVisible && this.dioramaRoot.isEnabled()) {
      this.dioramaRoot.rotation.y = 0.24 + Math.sin(clock * 0.65) * 0.04;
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

    if (this.envCubeTex) {
      if (this.scene.environmentTexture === this.envCubeTex) {
        this.scene.environmentTexture = null;
      }
      this.envCubeTex.dispose();
    }

    for (let i = 0; i < this.materials.length; i += 1) {
      this.materials[i]?.dispose();
    }
    this.materials.length = 0;

    this.barricades.clear();
    this.swappedModels.clear();
    this.brazierFlames.length = 0;
    this.banners.length = 0;
    this.shrineMotes.length = 0;
    this.shrineEmblemNode = null;
  }

  private getZoneRoot(zone: ArenaPropZone): TransformNode {
    if (zone === "viaduct") {
      return this.zone1Root;
    }
    if (zone === "citadel") {
      return this.zone3Root;
    }
    return this.zone2Root;
  }

  private getPropZoneRoot(zone: ArenaPropZone): TransformNode {
    if (zone === "viaduct") {
      return this.zone1Root;
    }
    if (zone === "citadel") {
      return this.zone3Root;
    }
    return this.zone2PropsRoot;
  }

  private mergeStaticBatch(
    name: string,
    meshes: Mesh[],
    material: StandardMaterial,
    options?: {
      readonly parent?: TransformNode;
      readonly freeze?: boolean;
      readonly receiveShadows?: boolean;
      readonly applyFog?: boolean;
    },
  ): Mesh | null {
    if (meshes.length === 0) {
      return null;
    }
    let result: Mesh | null;
    if (meshes.length === 1) {
      result = meshes[0] ?? null;
      if (result) {
        result.name = name;
      }
    } else {
      for (let i = 0; i < meshes.length; i += 1) {
        const m = meshes[i];
        if (m) {
          m.material = material;
          m.computeWorldMatrix(true);
        }
      }
      result = Mesh.MergeMeshes(meshes, true, true, undefined, false, false);
      if (result) {
        result.name = name;
      }
    }
    if (!result) {
      return null;
    }
    result.material = material;
    result.isPickable = false;
    if (options?.receiveShadows) {
      result.receiveShadows = true;
    }
    if (options?.applyFog !== undefined) {
      result.applyFog = options.applyFog;
    }
    if (options?.parent) {
      options.parent.computeWorldMatrix(true);
      result.parent = options.parent;
    }
    if (options?.freeze !== false) {
      freezeStaticMesh(result, true);
    }
    this.disposables.push(result);
    return result;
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
        const em = (src as { readonly emissiveColor?: Color3 }).emissiveColor;
        const isGlowing = em !== undefined && (em.r > 0.25 || em.g > 0.25 || em.b > 0.25);
        if (isGlowing) {
          unlit.emissiveColor = em.clone();
        } else if (src instanceof StandardMaterial) {
          unlit.emissiveColor = new Color3(
            Math.max(0.08, src.diffuseColor.r * 0.35),
            Math.max(0.08, src.diffuseColor.g * 0.35),
            Math.max(0.1, src.diffuseColor.b * 0.4),
          );
        } else {
          unlit.emissiveColor = Color3.FromHexString("#1E222B");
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
        { diameter: 280, segments: 28, sideOrientation: 1, updatable: false },
        this.scene,
      ),
    );
    dome.position.set(0, 14, -10);
    dome.material = this.skyDomeMat;
    dome.applyFog = false;
    freezeStaticMesh(dome, true);
  }

  private buildThreeZoneArchitecture(
    viaductBasaltMat: StandardMaterial,
    basaltMat: StandardMaterial,
    citadelBasaltMat: StandardMaterial,
    puddleMat: StandardMaterial,
    wallMat: StandardMaterial,
    obsidianMat: StandardMaterial,
    pillarMat: StandardMaterial,
    bronzeMat: StandardMaterial,
    darkIronMat: StandardMaterial,
    barricadeWoodMat: StandardMaterial,
    cacheGlintMat: StandardMaterial,
    deadTreeMat: StandardMaterial,
  ): void {
    // --- ZONE 1: Outer Rainy Viaduct (x: +-14, z: +18..+48, y = 0) ---
    const viaductDepth = ZONE_1_MAX_Z - ZONE_GATE_1_Z; // 30m
    const viaductCenterZ = (ZONE_1_MAX_Z + ZONE_GATE_1_Z) * 0.5; // +33
    const viaductFloor = this.trackMesh(
      CreateGround(
        "hb-viaduct-floor",
        {
          width: ZONE_1_HALF_W * 2 + 0.8,
          height: viaductDepth + 0.6,
          subdivisions: 2,
          updatable: false,
        },
        this.scene,
      ),
    );
    viaductFloor.parent = this.zone1Root;
    viaductFloor.position.set(0, 0, viaductCenterZ);
    viaductFloor.material = viaductBasaltMat;
    viaductFloor.receiveShadows = true;
    freezeStaticMesh(viaductFloor, true);

    // --- ZONE 2: Sentinel Courtyard & Shrine Keep (x: +-22, z: -22..+18, y = 0) ---
    const courtyardDepth = ZONE_GATE_1_Z - ZONE_GATE_2_Z; // 40m
    const courtyardCenterZ = (ZONE_GATE_1_Z + ZONE_GATE_2_Z) * 0.5; // -2
    const courtyardFloor = this.trackMesh(
      CreateGround(
        "hb-courtyard-floor",
        {
          width: ZONE_2_HALF_W * 2 + 0.8,
          height: courtyardDepth + 0.8,
          subdivisions: 2,
          updatable: false,
        },
        this.scene,
      ),
    );
    courtyardFloor.parent = this.zone2Root;
    courtyardFloor.position.set(0, 0, courtyardCenterZ);
    courtyardFloor.material = basaltMat;
    courtyardFloor.receiveShadows = true;
    freezeStaticMesh(courtyardFloor, true);

    // Instanced glossy rain puddles reflecting brazier fire & storm sky (zero flat orange rings!)
    const puddleProto = this.trackMesh(
      CreateDisc("hb-puddle-proto", { radius: 1, tessellation: 14, updatable: false }, this.scene),
    );
    puddleProto.material = puddleMat;
    puddleProto.setEnabled(false);

    for (let i = 0; i < PUDDLE_PLACEMENTS.length; i += 1) {
      const p = PUDDLE_PLACEMENTS[i];
      if (!p) {
        continue;
      }
      const puddle = puddleProto.createInstance(`hb-puddle-${String(i)}`);
      puddle.parent = this.getZoneRoot(getPropZone(p.z));
      puddle.isPickable = false;
      puddle.position.set(p.x, 0.014, p.z);
      puddle.rotation.set(Math.PI * 0.5, p.yaw, 0);
      puddle.scaling.set(p.radius, p.radius * p.scaleZ, 1);
      puddle.computeWorldMatrix(true);
      puddle.freezeWorldMatrix();
      this.disposables.push(puddle);
    }

    // --- ZONE 3: Stepped Basalt Descent Ramp (z: -22 -> -28, y: 0 -> -1.2m) ---
    const rampRun = ZONE_3_RAMP_START_Z - ZONE_3_RAMP_END_Z; // 6m
    const rampDrop = Math.abs(ZONE_3_BASIN_FLOOR_Y); // 1.2m
    const rampSlopeLen = Math.hypot(rampRun, rampDrop) + 0.35;
    const rampPitch = Math.atan2(rampDrop, rampRun);
    const rampMesh = this.trackMesh(
      CreateBox(
        "hb-citadel-ramp",
        { width: ZONE_3_HALF_W * 2 + 0.8, height: 0.45, depth: rampSlopeLen, updatable: false },
        this.scene,
      ),
    );
    rampMesh.parent = this.zone3Root;
    rampMesh.position.set(
      0,
      ZONE_3_BASIN_FLOOR_Y * 0.5 - 0.22,
      (ZONE_3_RAMP_START_Z + ZONE_3_RAMP_END_Z) * 0.5,
    );
    rampMesh.rotation.x = -rampPitch;
    rampMesh.material = citadelBasaltMat;
    rampMesh.receiveShadows = true;
    freezeStaticMesh(rampMesh, true);

    // --- ZONE 3: Sunken Hell Citadel Boss Pit Floor (x: +-24, z: -28..-60, y = -1.2m) ---
    const pitDepth = ZONE_3_RAMP_END_Z - ZONE_3_MIN_Z; // 32m
    const pitCenterZ = (ZONE_3_RAMP_END_Z + ZONE_3_MIN_Z) * 0.5; // -44
    const citadelFloor = this.trackMesh(
      CreateGround(
        "hb-citadel-floor",
        {
          width: ZONE_3_HALF_W * 2 + 0.8,
          height: pitDepth + 0.8,
          subdivisions: 2,
          updatable: false,
        },
        this.scene,
      ),
    );
    citadelFloor.parent = this.zone3Root;
    citadelFloor.position.set(0, ZONE_3_BASIN_FLOOR_Y, pitCenterZ);
    citadelFloor.material = citadelBasaltMat;
    citadelFloor.receiveShadows = true;
    freezeStaticMesh(citadelFloor, true);

    // Cracked molten magma fissures running beneath forged iron floor grates (Zone 3)
    const lavaStripProto = this.trackMesh(
      CreateBox("hb-lava-fissure-proto", { width: 1.0, height: 0.04, depth: 1.0 }, this.scene),
    );
    lavaStripProto.material = this.lavaFissureMat;
    lavaStripProto.setEnabled(false);

    // Accumulate static Zone 3 iron meshes (ramp step trims + lava grates + citadel pillar plinths -> 1 draw!)
    const zone3IronBatch: Mesh[] = [];
    for (let s = 1; s <= 5; s += 1) {
      const t = s / 6;
      const zStep = ZONE_3_RAMP_START_Z - rampRun * t;
      const yStep = ZONE_3_BASIN_FLOOR_Y * t;
      const step = CreateBox(
        `hb-ramp-step-src-${String(s)}`,
        { width: ZONE_2_HALF_W * 2 - 2, height: 0.08, depth: 0.26, updatable: false },
        this.scene,
      );
      step.position.set(0, yStep - 0.01, zStep);
      zone3IronBatch.push(step);
    }

    const fissureCoords: readonly {
      readonly x: number;
      readonly z: number;
      readonly w: number;
      readonly d: number;
    }[] = [
      { x: -7.5, z: -44.0, w: 0.95, d: 24.0 },
      { x: 7.5, z: -44.0, w: 0.95, d: 24.0 },
      { x: 0, z: -36.5, w: 16.0, d: 0.85 },
      { x: 0, z: -51.5, w: 16.0, d: 0.85 },
    ];
    let grateIdx = 0;
    for (let i = 0; i < fissureCoords.length; i += 1) {
      const f = fissureCoords[i];
      if (!f) {
        continue;
      }
      const strip = lavaStripProto.createInstance(`hb-citadel-lava-fissure-${String(i)}`);
      strip.parent = this.zone3Root;
      strip.isPickable = false;
      strip.position.set(f.x, ZONE_3_BASIN_FLOOR_Y + 0.015, f.z);
      strip.scaling.set(f.w, 1, f.d);
      strip.computeWorldMatrix(true);
      strip.freezeWorldMatrix();
      this.disposables.push(strip);

      // Forged iron floor grates bridging each fissure (batched into zone3IronBatch!)
      const alongZ = f.d > f.w;
      const count = alongZ ? 8 : 5;
      for (let g = 0; g < count; g += 1) {
        const frac = (g + 0.5) / count - 0.5;
        const bar = CreateBox(
          `hb-citadel-grate-src-${String(grateIdx)}`,
          { width: 1.18, height: 0.05, depth: 0.22, updatable: false },
          this.scene,
        );
        grateIdx += 1;
        if (alongZ) {
          bar.position.set(f.x, ZONE_3_BASIN_FLOOR_Y + 0.032, f.z + frac * f.d);
        } else {
          bar.position.set(f.x + frac * f.w, ZONE_3_BASIN_FLOOR_Y + 0.032, f.z);
          bar.rotation.y = Math.PI * 0.5;
        }
        zone3IronBatch.push(bar);
      }
    }

    // Outer dark volcanic canyon floor well below the sunken pit so horizon never clips
    const outerSkirtMat = this.registerMaterial(
      createLitMaterial("hb-mat-outer-skirt", this.scene, "#131214", {
        maxLights: DISTANT_MAX_LIGHTS,
        specularHex: "#101010",
      }),
    );
    const outerSkirt = this.trackMesh(
      CreateGround(
        "hb-outer-skirt",
        { width: 240, height: 240, subdivisions: 1, updatable: false },
        this.scene,
      ),
    );
    outerSkirt.position.set(0, ZONE_3_BASIN_FLOOR_Y - 1.8, -10);
    outerSkirt.material = outerSkirtMat;
    outerSkirt.receiveShadows = true;
    freezeStaticMesh(outerSkirt, true);

    // --- PER-ZONE STATIC MERGE BATCHES (walls + merlons + buttresses + obstacles + rocky rubble!) ---
    const zone1WallBatch: Mesh[] = [];
    const zone1RubbleBatch: Mesh[] = [];
    const zone2WallBatch: Mesh[] = [];
    const zone2PillarBatch: Mesh[] = [];
    const zone2IronBatch: Mesh[] = [];
    const zone2BronzeBatch: Mesh[] = [];
    const zone2ObsidianBatch: Mesh[] = [];
    const zone3ObsidianBatch: Mesh[] = [];
    const zone3BronzeBatch: Mesh[] = [];

    const addBoxTo = (
      batch: Mesh[],
      name: string,
      x: number,
      y: number,
      z: number,
      w: number,
      h: number,
      d: number,
      rotY = 0,
      rotX = 0,
      rotZ = 0,
    ): void => {
      const box = CreateBox(name, { width: w, height: h, depth: d, updatable: false }, this.scene);
      box.position.set(x, y, z);
      if (rotX !== 0 || rotY !== 0 || rotZ !== 0) {
        box.rotation.set(rotX, rotY, rotZ);
      }
      batch.push(box);
    };

    // Zone 1 Viaduct low storm parapets, south bastion backwall & gatehouse shoulders
    addBoxTo(
      zone1WallBatch,
      "hb-z1-w",
      -(ZONE_1_HALF_W + WALL_THICKNESS * 0.5),
      VIADUCT_PARAPET_HEIGHT * 0.5,
      viaductCenterZ,
      WALL_THICKNESS,
      VIADUCT_PARAPET_HEIGHT,
      viaductDepth + WALL_THICKNESS,
    );
    addBoxTo(
      zone1WallBatch,
      "hb-z1-e",
      ZONE_1_HALF_W + WALL_THICKNESS * 0.5,
      VIADUCT_PARAPET_HEIGHT * 0.5,
      viaductCenterZ,
      WALL_THICKNESS,
      VIADUCT_PARAPET_HEIGHT,
      viaductDepth + WALL_THICKNESS,
    );
    addBoxTo(
      zone1WallBatch,
      "hb-z1-s",
      0,
      WALL_HEIGHT * 0.5,
      ZONE_1_MAX_Z + WALL_THICKNESS * 0.5,
      ZONE_1_HALF_W * 2 + WALL_THICKNESS * 2,
      WALL_HEIGHT,
      WALL_THICKNESS,
    );
    addBoxTo(
      zone1WallBatch,
      "hb-g1-sh-w",
      -(ZONE_1_HALF_W + (ZONE_2_HALF_W - ZONE_1_HALF_W + WALL_THICKNESS) * 0.5),
      WALL_HEIGHT * 0.55,
      ZONE_GATE_1_Z,
      ZONE_2_HALF_W - ZONE_1_HALF_W + WALL_THICKNESS,
      WALL_HEIGHT * 1.1,
      WALL_THICKNESS * 1.15,
    );
    addBoxTo(
      zone1WallBatch,
      "hb-g1-sh-e",
      ZONE_1_HALF_W + (ZONE_2_HALF_W - ZONE_1_HALF_W + WALL_THICKNESS) * 0.5,
      WALL_HEIGHT * 0.55,
      ZONE_GATE_1_Z,
      ZONE_2_HALF_W - ZONE_1_HALF_W + WALL_THICKNESS,
      WALL_HEIGHT * 1.1,
      WALL_THICKNESS * 1.15,
    );
    // Zone 1 Viaduct parapet merlons
    for (let z = 22; z <= 46; z += 4.8) {
      for (const side of [-1, 1] as const) {
        addBoxTo(
          zone1WallBatch,
          `hb-merlon-v-${side < 0 ? "w" : "e"}-${String(z)}`,
          side * (ZONE_1_HALF_W + 0.8),
          VIADUCT_PARAPET_HEIGHT + 0.55,
          z,
          1.75 * 0.95,
          1.35 * 0.72,
          1.9 * 0.95,
        );
      }
    }

    // Zone 2 Gate 1 lintel + Courtyard perimeter walls, merlons & buttresses
    addBoxTo(
      zone2PillarBatch,
      "hb-gate1-lintel",
      0,
      7.4,
      ZONE_GATE_1_Z,
      ZONE_1_HALF_W * 2 + 1.6,
      2.0,
      WALL_THICKNESS * 1.35,
    );
    addBoxTo(
      zone2WallBatch,
      "hb-wall-w",
      -(ZONE_2_HALF_W + WALL_THICKNESS * 0.5),
      WALL_HEIGHT * 0.5,
      courtyardCenterZ,
      WALL_THICKNESS,
      WALL_HEIGHT,
      courtyardDepth + WALL_THICKNESS,
    );
    addBoxTo(
      zone2WallBatch,
      "hb-wall-e",
      ZONE_2_HALF_W + WALL_THICKNESS * 0.5,
      WALL_HEIGHT * 0.5,
      courtyardCenterZ,
      WALL_THICKNESS,
      WALL_HEIGHT,
      courtyardDepth + WALL_THICKNESS,
    );
    for (let z = -18; z <= 14; z += 4.5) {
      for (const side of [-1, 1] as const) {
        addBoxTo(
          zone2WallBatch,
          `hb-merlon-c-${side < 0 ? "w" : "e"}-${String(z)}`,
          side * (ZONE_2_HALF_W + 0.8),
          WALL_HEIGHT + 0.62,
          z,
          1.75,
          1.35,
          1.9,
        );
      }
    }
    for (let z = -16; z <= 12; z += 9.3) {
      for (const side of [-1, 1] as const) {
        addBoxTo(
          zone2PillarBatch,
          `hb-buttress-c-${side < 0 ? "w" : "e"}-${String(z)}`,
          side * (ZONE_2_HALF_W - 0.15),
          WALL_HEIGHT * 0.5,
          z,
          1.1,
          WALL_HEIGHT + 0.4,
          1.25,
        );
      }
    }

    // Zone 2 -> Zone 3 Obsidian Gate 2 archway shoulders & lintel (kept in Zone 2 so Gate 2 stays framed!)
    addBoxTo(
      zone2ObsidianBatch,
      "hb-gate2-sh-w",
      -(ZONE_2_HALF_W + 1.8),
      WALL_HEIGHT * 0.6,
      ZONE_GATE_2_Z,
      3.6,
      WALL_HEIGHT * 1.2,
      WALL_THICKNESS * 1.25,
    );
    addBoxTo(
      zone2ObsidianBatch,
      "hb-gate2-sh-e",
      ZONE_2_HALF_W + 1.8,
      WALL_HEIGHT * 0.6,
      ZONE_GATE_2_Z,
      3.6,
      WALL_HEIGHT * 1.2,
      WALL_THICKNESS * 1.25,
    );
    addBoxTo(
      zone2ObsidianBatch,
      "hb-gate2-lintel",
      0,
      7.8,
      ZONE_GATE_2_Z,
      ZONE_2_HALF_W * 2 + 1.4,
      2.2,
      WALL_THICKNESS * 1.4,
    );

    // Zone 3 Sunken Hell Citadel obsidian perimeter walls & north crenellations
    addBoxTo(
      zone3ObsidianBatch,
      "hb-citadel-wall-w",
      -(ZONE_3_HALF_W + WALL_THICKNESS * 0.5),
      ZONE_3_BASIN_FLOOR_Y + 4.1,
      (ZONE_GATE_2_Z + ZONE_3_MIN_Z) * 0.5,
      WALL_THICKNESS,
      8.2,
      ZONE_GATE_2_Z - ZONE_3_MIN_Z + WALL_THICKNESS,
    );
    addBoxTo(
      zone3ObsidianBatch,
      "hb-citadel-wall-e",
      ZONE_3_HALF_W + WALL_THICKNESS * 0.5,
      ZONE_3_BASIN_FLOOR_Y + 4.1,
      (ZONE_GATE_2_Z + ZONE_3_MIN_Z) * 0.5,
      WALL_THICKNESS,
      8.2,
      ZONE_GATE_2_Z - ZONE_3_MIN_Z + WALL_THICKNESS,
    );
    addBoxTo(
      zone3ObsidianBatch,
      "hb-citadel-wall-n",
      0,
      ZONE_3_BASIN_FLOOR_Y + 2.6,
      ZONE_3_MIN_Z - WALL_THICKNESS * 0.5,
      ZONE_3_HALF_W * 2 + WALL_THICKNESS * 2,
      5.2,
      WALL_THICKNESS,
    );
    for (let x = -20; x <= 20; x += 5) {
      addBoxTo(
        zone3ObsidianBatch,
        `hb-merlon-z3-n-${String(x)}`,
        x,
        ZONE_3_BASIN_FLOOR_Y + 5.75,
        ZONE_3_MIN_Z - 0.8,
        1.9,
        1.35,
        1.75,
      );
    }

    // --- 1:1 ARENA_OBSTACLES (static pillars/battlements/ledges merged by material; barricades remain dynamic!) ---
    for (let i = 0; i < ARENA_OBSTACLES.length; i += 1) {
      const obs = ARENA_OBSTACLES[i];
      if (!obs) {
        continue;
      }
      const w = obs.halfW * 2;
      const d = obs.halfD * 2;
      const baseY = obs.baseY ?? 0;

      if (obs.kind === "barricade") {
        this.buildBarricadeObstacle(obs, barricadeWoodMat, darkIronMat, cacheGlintMat);
      } else if (obs.kind === "pillar") {
        const isCitadel = obs.id.startsWith("citadel-");
        const shaftBatch = isCitadel ? zone3ObsidianBatch : zone2PillarBatch;
        const ironBatch = isCitadel ? zone3IronBatch : zone2IronBatch;
        // Weathered bronze trim on both Courtyard & Citadel pillars (eliminates flat neon-orange blocks!)
        const accentBatch = isCitadel ? zone3BronzeBatch : zone2BronzeBatch;

        addBoxTo(
          shaftBatch,
          `hb-${obs.id}-shaft`,
          obs.x,
          baseY + obs.height * 0.5,
          obs.z,
          w * 0.86,
          obs.height,
          d * 0.86,
        );
        addBoxTo(ironBatch, `hb-${obs.id}-plinth`, obs.x, baseY + 0.36, obs.z, w, 0.72, d);
        addBoxTo(
          accentBatch,
          `hb-${obs.id}-capital`,
          obs.x,
          baseY + obs.height - 0.32,
          obs.z,
          w * 1.08,
          0.65,
          d * 1.08,
        );
        addBoxTo(
          accentBatch,
          `hb-${obs.id}-band`,
          obs.x,
          baseY + obs.height * 0.52,
          obs.z,
          w * 0.94,
          0.32,
          d * 0.94,
        );
      } else if (obs.kind === "battlement") {
        addBoxTo(
          zone2PillarBatch,
          `hb-${obs.id}-body`,
          obs.x,
          baseY + obs.height * 0.5,
          obs.z,
          w,
          obs.height,
          d,
        );
        addBoxTo(
          zone2IronBatch,
          `hb-${obs.id}-deck`,
          obs.x,
          baseY + obs.height - 0.08,
          obs.z,
          w + 0.16,
          0.18,
          d + 0.16,
        );
        for (let s = -1; s <= 1; s += 2) {
          addBoxTo(
            zone2BronzeBatch,
            `hb-${obs.id}-bracket-${s < 0 ? "l" : "r"}`,
            obs.x + s * (obs.halfW - 0.35),
            baseY + obs.height * 0.46,
            obs.z,
            0.45,
            obs.height * 0.92,
            d + 0.12,
          );
        }
      } else {
        addBoxTo(
          zone2PillarBatch,
          `hb-${obs.id}-body`,
          obs.x,
          baseY + obs.height * 0.5,
          obs.z,
          w,
          obs.height,
          d,
        );
        addBoxTo(
          zone2BronzeBatch,
          `hb-${obs.id}-lip`,
          obs.x,
          baseY + obs.height - 0.05,
          obs.z,
          w + 0.1,
          0.14,
          d + 0.1,
        );
        addBoxTo(
          zone2IronBatch,
          `hb-${obs.id}-base`,
          obs.x,
          baseY + 0.12,
          obs.z,
          w + 0.16,
          0.24,
          d + 0.16,
        );
      }
    }

    // --- DARK-FANTASY ENVIRONMENT DRESSING: Jagged Basalt Outcrops & Ruined Masonry Rubble Mounds ---
    const addRockOutcrop = (
      batch: Mesh[],
      tag: string,
      cx: number,
      floorY: number,
      cz: number,
      scale: number,
      seed: number,
    ): void => {
      for (let k = 0; k < 3; k += 1) {
        const ang = deterministicHash(seed * 13 + k * 7) * Math.PI * 2;
        const dist = k === 0 ? 0 : (0.55 + deterministicHash(seed * 17 + k) * 0.65) * scale;
        const h = (k === 0 ? 2.1 : 1.0 + deterministicHash(seed * 23 + k) * 1.1) * scale;
        const rBot = (k === 0 ? 1.55 : 0.85 + deterministicHash(seed * 29 + k) * 0.65) * scale;
        const crag = CreateCylinder(
          `hb-rock-${tag}-${String(k)}`,
          {
            height: h,
            diameterBottom: rBot,
            diameterTop: rBot * (0.18 + deterministicHash(seed * 31 + k) * 0.24),
            tessellation: 5,
            updatable: false,
          },
          this.scene,
        );
        crag.position.set(cx + Math.cos(ang) * dist, floorY + h * 0.42, cz + Math.sin(ang) * dist);
        crag.rotation.set(
          (deterministicHash(seed * 11 + k) - 0.5) * 0.34,
          ang,
          (deterministicHash(seed * 19 + k) - 0.5) * 0.34,
        );
        batch.push(crag);
      }
    };

    // Zone 1 Viaduct edge rubble & dramatic misty gorge outcrops (culled in Zone 3!)
    const z1Outcrops: readonly [number, number, number][] = [
      [-12.8, 45.8, 0.72],
      [12.8, 45.8, 0.78],
      [-13.0, 22.0, 0.68],
      [13.0, 22.0, 0.7],
      [-20.5, 40.0, 2.4],
      [20.5, 36.0, 2.6],
      [-21.5, 25.0, 2.1],
      [21.5, 24.5, 2.3],
    ];
    for (let i = 0; i < z1Outcrops.length; i += 1) {
      const o = z1Outcrops[i];
      if (!o) {
        continue;
      }
      const floorY = Math.abs(o[0]) > 15 ? -2.2 : 0;
      addRockOutcrop(zone1RubbleBatch, `z1-${String(i)}`, o[0], floorY, o[1], o[2], i + 10);
    }

    // Zone 2 Courtyard corner masonry rubble mounds & exterior jagged cliff outcrops (0 extra draws!)
    const z2Outcrops: readonly [number, number, number][] = [
      [-20.8, 16.0, 0.85],
      [20.8, 16.0, 0.82],
      [-20.9, -1.2, 0.74],
      [20.9, -1.2, 0.78],
      [-28.5, 9.0, 2.8],
      [28.5, 8.0, 2.9],
      [-29.5, -13.0, 3.1],
      [29.5, -14.0, 3.0],
    ];
    for (let i = 0; i < z2Outcrops.length; i += 1) {
      const o = z2Outcrops[i];
      if (!o) {
        continue;
      }
      const floorY = Math.abs(o[0]) > 23 ? -1.8 : 0;
      addRockOutcrop(zone2ObsidianBatch, `z2-${String(i)}`, o[0], floorY, o[1], o[2], i + 40);
    }
    // Ruined broken masonry blocks scattered along Courtyard corners (merged into zone2PillarBatch -> 0 extra draws!)
    const rubbleBlocks: readonly [number, number, number, number][] = [
      [-20.2, 15.2, 0.45, 0.28],
      [20.2, 15.1, -0.52, 0.24],
      [-20.3, -15.4, 0.35, 0.3],
      [20.3, -15.5, -0.4, 0.26],
    ];
    for (let i = 0; i < rubbleBlocks.length; i += 1) {
      const rb = rubbleBlocks[i];
      if (!rb) {
        continue;
      }
      addBoxTo(
        zone2PillarBatch,
        `hb-rubble-block-${String(i)}`,
        rb[0],
        0.34,
        rb[1],
        1.15,
        0.68,
        0.82,
        rb[2],
        rb[3],
        -rb[3] * 0.6,
      );
    }

    // Zone 3 Boss Pit perimeter volcanic basalt crags (merged into zone3ObsidianBatch -> 0 extra draws!)
    const z3Outcrops: readonly [number, number, number][] = [
      [-22.6, -31.5, 1.05],
      [22.6, -31.5, 1.1],
      [-22.8, -44.0, 1.15],
      [22.8, -44.0, 1.05],
      [-22.4, -57.2, 1.35],
      [22.4, -57.2, 1.35],
      [-10.5, -58.6, 1.1],
      [10.5, -58.6, 1.1],
    ];
    for (let i = 0; i < z3Outcrops.length; i += 1) {
      const o = z3Outcrops[i];
      if (!o) {
        continue;
      }
      addRockOutcrop(
        zone3ObsidianBatch,
        `z3-${String(i)}`,
        o[0],
        ZONE_3_BASIN_FLOOR_Y,
        o[1],
        o[2],
        i + 70,
      );
    }

    // --- FLUSH ALL STATIC MERGED BATCHES (reduces ~75+ static arena draw calls down to 9 frozen meshes!) ---
    this.mergeStaticBatch("hb-zone1-walls-merged", zone1WallBatch, wallMat, {
      parent: this.zone1Root,
    });
    this.mergeStaticBatch("hb-zone1-rubble-merged", zone1RubbleBatch, obsidianMat, {
      parent: this.zone1Root,
    });
    this.mergeStaticBatch("hb-zone2-walls-merged", zone2WallBatch, wallMat, {
      parent: this.zone2Root,
    });
    this.mergeStaticBatch("hb-zone2-pillar-merged", zone2PillarBatch, pillarMat, {
      parent: this.zone2Root,
      receiveShadows: true,
    });
    this.mergeStaticBatch("hb-zone2-iron-merged", zone2IronBatch, darkIronMat, {
      parent: this.zone2Root,
      receiveShadows: true,
    });
    this.mergeStaticBatch("hb-zone2-bronze-merged", zone2BronzeBatch, bronzeMat, {
      parent: this.zone2Root,
    });
    this.mergeStaticBatch("hb-zone2-obsidian-merged", zone2ObsidianBatch, obsidianMat, {
      parent: this.zone2Root,
    });
    this.mergeStaticBatch("hb-zone3-obsidian-merged", zone3ObsidianBatch, obsidianMat, {
      parent: this.zone3Root,
      receiveShadows: true,
    });
    this.mergeStaticBatch("hb-zone3-iron-merged", zone3IronBatch, darkIronMat, {
      parent: this.zone3Root,
      receiveShadows: true,
    });
    this.mergeStaticBatch("hb-zone3-bronze-merged", zone3BronzeBatch, bronzeMat, {
      parent: this.zone3Root,
    });

    // --- SILHOUETTED CHARRED DEAD SIEGE TREES (merged into 1 single frozen mesh = 1 draw call!) ---
    this.buildDeadSiegeTrees(deadTreeMat);
  }

  private buildDeadSiegeTrees(deadTreeMat: StandardMaterial): void {
    const treeBatch: Mesh[] = [];
    const placements: readonly {
      readonly x: number;
      readonly y: number;
      readonly z: number;
      readonly scale: number;
      readonly yaw: number;
    }[] = [
      // Outside Viaduct gorge
      { x: -18.2, y: -1.6, z: 38.5, scale: 1.05, yaw: 0.4 },
      { x: 18.4, y: -1.6, z: 28.0, scale: 1.15, yaw: 2.1 },
      // Outside Sentinel Courtyard battlements
      { x: -26.2, y: -0.6, z: 12.5, scale: 1.25, yaw: 1.1 },
      { x: 26.4, y: -0.6, z: 11.0, scale: 1.2, yaw: 3.7 },
      { x: -26.8, y: -0.6, z: -4.5, scale: 1.35, yaw: 2.4 },
      { x: 26.8, y: -0.6, z: -5.5, scale: 1.3, yaw: 5.0 },
      { x: -26.5, y: -0.6, z: -18.0, scale: 1.2, yaw: 0.8 },
      { x: 26.5, y: -0.6, z: -18.5, scale: 1.25, yaw: 4.1 },
      // Outside Hell Citadel ridge
      { x: -28.0, y: ZONE_3_BASIN_FLOOR_Y, z: -36.0, scale: 1.4, yaw: 1.8 },
      { x: 28.0, y: ZONE_3_BASIN_FLOOR_Y, z: -50.0, scale: 1.45, yaw: 3.3 },
    ];

    for (let i = 0; i < placements.length; i += 1) {
      const p = placements[i];
      if (!p) {
        continue;
      }
      const trunkH = 7.4 * p.scale;
      const trunk = CreateCylinder(
        `hb-dead-tree-trunk-${String(i)}`,
        {
          height: trunkH,
          diameterBottom: 0.82 * p.scale,
          diameterTop: 0.24 * p.scale,
          tessellation: 5,
          updatable: false,
        },
        this.scene,
      );
      trunk.position.set(p.x, p.y + trunkH * 0.48, p.z);
      trunk.rotation.set(
        (deterministicHash(i * 17 + 1) - 0.5) * 0.16,
        p.yaw,
        (deterministicHash(i * 17 + 2) - 0.5) * 0.16,
      );
      treeBatch.push(trunk);

      // 3 gnarled skyward forked limbs per tree
      for (let b = 0; b < 3; b += 1) {
        const bAng = p.yaw + (b / 3) * Math.PI * 2 + 0.4;
        const bLen = (2.8 + deterministicHash(i * 23 + b) * 1.6) * p.scale;
        const attachY = p.y + trunkH * (0.58 + b * 0.13);
        const branch = CreateCylinder(
          `hb-dead-tree-limb-${String(i)}-${String(b)}`,
          {
            height: bLen,
            diameterBottom: 0.28 * p.scale,
            diameterTop: 0.06 * p.scale,
            tessellation: 4,
            updatable: false,
          },
          this.scene,
        );
        const tilt = 0.58 + deterministicHash(i * 31 + b) * 0.32;
        branch.position.set(
          p.x + Math.cos(bAng) * bLen * 0.36,
          attachY + Math.cos(tilt) * bLen * 0.35,
          p.z + Math.sin(bAng) * bLen * 0.36,
        );
        branch.rotation.set(Math.sin(bAng) * tilt, bAng, -Math.cos(bAng) * tilt);
        treeBatch.push(branch);
      }
    }

    this.mergeStaticBatch("hb-env-dead-trees-merged", treeBatch, deadTreeMat);
  }

  private buildZoneGate1(
    darkIronMat: StandardMaterial,
    bronzeMat: StandardMaterial,
  ): {
    readonly gateRoot: TransformNode;
    readonly breachGlow: TransformNode;
    readonly shatteredRoot: TransformNode;
  } {
    const gateRoot = this.trackNode(new TransformNode("hb-zone-gate-1-root", this.scene));
    gateRoot.parent = this.zone1Root;
    gateRoot.position.set(0, 0, ZONE_GATE_1_Z);

    // Massive forged-iron portcullis crossbeams + vertical spears merged into 1 mesh (1 draw call!)
    const gate1IronBatch: Mesh[] = [];
    for (const yBar of [1.1, 3.2, 5.4]) {
      const beam = CreateBox(
        `hb-gate1-beam-src-${String(yBar)}`,
        { width: ZONE_1_HALF_W * 2 - 0.2, height: 0.42, depth: 0.52, updatable: false },
        this.scene,
      );
      beam.position.set(0, yBar, 0);
      gate1IronBatch.push(beam);
    }
    for (let x = -12.6; x <= 12.6; x += 1.8) {
      const bar = CreateBox(
        `hb-gate1-bar-src-${String(x)}`,
        { width: 0.24, height: 6.4, depth: 0.32, updatable: false },
        this.scene,
      );
      bar.position.set(x, 3.2, 0);
      gate1IronBatch.push(bar);
    }
    this.mergeStaticBatch("hb-gate1-iron-merged", gate1IronBatch, darkIronMat, {
      parent: gateRoot,
      freeze: false,
    });

    // Central armored siege-gate seal plate
    const sealPlate = this.trackMesh(
      CreateBox(
        "hb-gate1-seal-plate",
        { width: 5.4, height: 4.2, depth: 0.62, updatable: false },
        this.scene,
      ),
    );
    sealPlate.parent = gateRoot;
    sealPlate.position.set(0, 2.8, 0);
    sealPlate.material = bronzeMat;

    // Glowing molten breach rune cracks merged into 1 mesh (enabled only when breachable & closed)
    const breachGlow = this.trackNode(new TransformNode("hb-zone-gate-1-breach-glow", this.scene));
    breachGlow.parent = gateRoot;
    const crackAngles = [0.35, -0.42, 1.15, -1.08];
    const crackBatch: Mesh[] = [];
    for (let i = 0; i < crackAngles.length; i += 1) {
      const ang = crackAngles[i] ?? 0;
      const crack = CreateBox(
        `hb-gate1-crack-src-${String(i)}`,
        { width: 4.8, height: 0.16, depth: 0.72, updatable: false },
        this.scene,
      );
      crack.position.set(i % 2 === 0 ? -0.4 : 0.4, 2.8 + (i - 1.5) * 0.48, 0);
      crack.rotation.z = ang;
      crackBatch.push(crack);
    }
    this.mergeStaticBatch("hb-gate1-cracks-merged", crackBatch, this.gate1BreachMat, {
      parent: breachGlow,
      freeze: false,
    });
    breachGlow.setEnabled(false);

    // Low shattered iron debris flanking the open threshold (merged into 1 frozen mesh, culled with Zone 1!)
    const shatteredRoot = this.trackNode(new TransformNode("hb-zone-gate-1-shattered", this.scene));
    shatteredRoot.parent = this.zone1Root;
    shatteredRoot.position.set(0, 0, ZONE_GATE_1_Z);
    const debrisBatch: Mesh[] = [];
    for (const side of [-1, 1] as const) {
      const shard = CreateBox(
        `hb-gate1-debris-src-${side < 0 ? "w" : "e"}`,
        { width: 2.2, height: 0.36, depth: 0.85, updatable: false },
        this.scene,
      );
      shard.position.set(side * 12.6, 0.18, -0.35);
      shard.rotation.set(0.14, side * 0.35, side * 0.18);
      debrisBatch.push(shard);
    }
    this.mergeStaticBatch("hb-gate1-debris-merged", debrisBatch, darkIronMat, {
      parent: shatteredRoot,
    });
    shatteredRoot.setEnabled(false);

    return { gateRoot, breachGlow, shatteredRoot };
  }

  private buildZoneGate2(
    obsidianMat: StandardMaterial,
    darkIronMat: StandardMaterial,
  ): TransformNode {
    const gateRoot = this.trackNode(new TransformNode("hb-zone-gate-2-root", this.scene));
    gateRoot.parent = this.zone2Root;
    gateRoot.position.set(0, 0, ZONE_GATE_2_Z);

    // Monumental twin obsidian doors & iron ribs merged by material (2 draws instead of 4!)
    const slabBatch: Mesh[] = [];
    const ribBatch: Mesh[] = [];
    for (const side of [-1, 1] as const) {
      const slab = CreateBox(
        `hb-gate2-slab-src-${side < 0 ? "w" : "e"}`,
        { width: ZONE_2_HALF_W - 0.15, height: 6.7, depth: 0.95, updatable: false },
        this.scene,
      );
      slab.position.set(side * (ZONE_2_HALF_W * 0.5), 3.35, 0);
      slabBatch.push(slab);

      const rib = CreateBox(
        `hb-gate2-rib-src-${side < 0 ? "w" : "e"}`,
        { width: 0.72, height: 6.7, depth: 1.12, updatable: false },
        this.scene,
      );
      rib.position.set(side * 6.5, 3.35, 0);
      ribBatch.push(rib);
    }
    this.mergeStaticBatch("hb-gate2-slabs-merged", slabBatch, obsidianMat, { parent: gateRoot });
    this.mergeStaticBatch("hb-gate2-ribs-merged", ribBatch, darkIronMat, { parent: gateRoot });

    // Glowing Hell Citadel magma seal chevron merged into 1 mesh
    const sealV = CreateBox(
      "hb-gate2-seal-v-src",
      { width: 0.36, height: 5.2, depth: 1.16, updatable: false },
      this.scene,
    );
    sealV.position.set(0, 3.35, 0);
    const sealH = CreateBox(
      "hb-gate2-seal-h-src",
      { width: 8.4, height: 0.32, depth: 1.16, updatable: false },
      this.scene,
    );
    sealH.position.set(0, 3.9, 0);
    this.mergeStaticBatch("hb-gate2-seal-merged", [sealV, sealH], this.gate2SealMat, {
      parent: gateRoot,
    });

    return gateRoot;
  }

  private buildBarricadeObstacle(
    obs: ArenaObstacle,
    barricadeWoodMat: StandardMaterial,
    darkIronMat: StandardMaterial,
    cacheGlintMat: StandardMaterial,
  ): void {
    const w = obs.halfW * 2;
    const d = obs.halfD * 2;
    const baseY = obs.baseY ?? 0;

    const intactRoot = this.trackNode(new TransformNode(`hb-${obs.id}-intact`, this.scene));
    intactRoot.parent = this.zone2PropsRoot;
    intactRoot.position.set(obs.x, baseY, obs.z);
    intactRoot.computeWorldMatrix(true);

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

    // Merge iron cap + iron mid-band into 1 mesh per barricade (-4 draws across 4 barricades!)
    const cap = CreateBox(
      `hb-${obs.id}-cap-src`,
      { width: w + 0.14, height: 0.22, depth: d + 0.14, updatable: false },
      this.scene,
    );
    cap.position.set(0, obs.height + 0.04, 0);

    const band = CreateBox(
      `hb-${obs.id}-band-src`,
      { width: w + 0.08, height: 0.24, depth: d + 0.08, updatable: false },
      this.scene,
    );
    band.position.set(0, obs.height * 0.5, 0);
    this.mergeStaticBatch(`hb-${obs.id}-iron`, [cap, band], darkIronMat, { parent: intactRoot });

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

    const rubbleRoot = this.trackNode(new TransformNode(`hb-${obs.id}-rubble`, this.scene));
    rubbleRoot.parent = this.zone2PropsRoot;
    rubbleRoot.position.set(obs.x, baseY, obs.z);
    rubbleRoot.computeWorldMatrix(true);

    const rubbleWoodBatch: Mesh[] = [];
    for (let k = 0; k < 3; k += 1) {
      const sign = k - 1;
      const plank = CreateBox(
        `hb-${obs.id}-rubble-src-${String(k)}`,
        {
          width: w > d ? w * 0.32 : w * 0.85,
          height: 0.16,
          depth: d > w ? d * 0.32 : d * 0.85,
          updatable: false,
        },
        this.scene,
      );
      plank.position.set(
        w > d ? sign * w * 0.26 : sign * 0.22,
        0.08,
        d > w ? sign * d * 0.26 : sign * 0.18,
      );
      plank.rotation.set(sign * 0.12, sign * 0.45, sign * 0.08);
      if (k === 1) {
        plank.name = `hb-${obs.id}-rubble-iron`;
        plank.parent = rubbleRoot;
        plank.material = darkIronMat;
        this.trackMesh(plank);
        freezeStaticMesh(plank, true);
      } else {
        rubbleWoodBatch.push(plank);
      }
    }
    this.mergeStaticBatch(`hb-${obs.id}-rubble-wood`, rubbleWoodBatch, barricadeWoodMat, {
      parent: rubbleRoot,
    });
    rubbleRoot.setEnabled(false);

    this.barricades.set(obs.id, {
      id: obs.id,
      intactRoot,
      rubbleRoot,
      broken: false,
    });
  }

  private buildGothicArchFallbacks(
    pillarMat: StandardMaterial,
    darkIronMat: StandardMaterial,
  ): {
    readonly zone1Root: TransformNode;
    readonly zone2Root: TransformNode;
    readonly zone3Root: TransformNode;
  } {
    const zone1Root = this.trackNode(new TransformNode("hb-zone1-arches-fallback", this.scene));
    zone1Root.parent = this.zone1Root;
    const zone2Root = this.trackNode(new TransformNode("hb-gothic-arches-fallback", this.scene));
    zone2Root.parent = this.zone2PropsRoot;
    const zone3Root = this.trackNode(new TransformNode("hb-zone3-arches-fallback", this.scene));
    zone3Root.parent = this.zone3Root;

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
      const zone = getPropZone(pose.z);
      const bay = this.trackNode(new TransformNode(`hb-arch-fb-${String(i)}`, this.scene));
      bay.parent = zone === "viaduct" ? zone1Root : zone === "citadel" ? zone3Root : zone2Root;
      bay.position.set(pose.x, pose.y ?? 0, pose.z);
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

    return { zone1Root, zone2Root, zone3Root };
  }

  private buildBraziers(
    pillarMat: StandardMaterial,
    bronzeMat: StandardMaterial,
    coreMat: StandardMaterial,
    outerMat: StandardMaterial,
  ): {
    readonly zone1Root: TransformNode;
    readonly zone2Root: TransformNode;
    readonly zone3Root: TransformNode;
  } {
    const zone1Root = this.trackNode(new TransformNode("hb-zone1-braziers-fallback", this.scene));
    zone1Root.parent = this.zone1Root;
    const zone2Root = this.trackNode(new TransformNode("hb-braziers-fallback", this.scene));
    zone2Root.parent = this.zone2PropsRoot;
    const zone3Root = this.trackNode(new TransformNode("hb-zone3-braziers-fallback", this.scene));
    zone3Root.parent = this.zone3Root;

    const plinthProto = this.trackMesh(
      CreateCylinder(
        "hb-brazier-plinth-proto",
        { height: 1.0, diameterBottom: 1.32, diameterTop: 1.15, tessellation: 8 },
        this.scene,
      ),
    );
    plinthProto.material = pillarMat;
    plinthProto.setEnabled(false);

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
      const zone = getPropZone(b.z);
      const zoneParent = this.getPropZoneRoot(zone);
      const fbParent = zone === "viaduct" ? zone1Root : zone === "citadel" ? zone3Root : zone2Root;
      const floorY = getBaseFloorY(b.z);

      // Instanced grounding basalt plinth (parented to zone root for automatic zone culling!)
      const plinthH = Math.max(0.2, b.height - 1.55);
      const plinth = plinthProto.createInstance(`hb-brazier-plinth-${String(i)}`);
      plinth.parent = zoneParent;
      plinth.isPickable = false;
      plinth.position.set(b.x, floorY + plinthH * 0.5, b.z);
      plinth.scaling.y = plinthH;
      plinth.computeWorldMatrix(true);
      plinth.freezeWorldMatrix();
      this.disposables.push(plinth);

      // Procedural fallback shaft + bowl (hidden once prop-brazier .glb mounts)
      const pedH = Math.max(1.2, b.height - 0.35);
      const ped = pedestalProto.createInstance(`hb-brazier-ped-${String(i)}`);
      ped.parent = fbParent;
      ped.isPickable = false;
      ped.position.set(b.x, floorY + pedH * 0.5, b.z);
      ped.scaling.y = pedH / 2.0;
      ped.freezeWorldMatrix();
      this.disposables.push(ped);

      const bowl = bowlProto.createInstance(`hb-brazier-bowl-${String(i)}`);
      bowl.parent = fbParent;
      bowl.isPickable = false;
      bowl.position.set(b.x, floorY + b.height, b.z);
      bowl.freezeWorldMatrix();
      this.disposables.push(bowl);

      // Instanced flickering fire flames above bowl (parented to zone root!)
      const flameY = floorY + b.height + 0.58;
      const outer = flameOuterProto.createInstance(`hb-brazier-flame-outer-${String(i)}`);
      outer.parent = zoneParent;
      outer.isPickable = false;
      outer.position.set(b.x, flameY, b.z);
      this.disposables.push(outer);

      const inner = flameInnerProto.createInstance(`hb-brazier-flame-inner-${String(i)}`);
      inner.parent = zoneParent;
      inner.isPickable = false;
      inner.position.set(b.x, flameY - 0.1, b.z);
      this.disposables.push(inner);

      this.brazierFlames.push({ inner, outer, baseY: flameY, phase: i * 1.37, zone });
    }

    return { zone1Root, zone2Root, zone3Root };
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
      const zone = getPropZone(b.z);
      const fallbackRoot = this.trackNode(
        new TransformNode(`hb-banner-fb-${String(i)}`, this.scene),
      );
      fallbackRoot.parent = this.getPropZoneRoot(zone);
      fallbackRoot.position.set(b.x, b.y ?? 0, b.z);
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
        zone,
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
    root.parent = this.zone2PropsRoot;
    root.position.set(SENTINEL_SHRINE_POS.x, SENTINEL_SHRINE_POS.y, SENTINEL_SHRINE_POS.z);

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
    root.rotation.y = 0.24;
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
    // Positioned dramatically behind Zone 3 (-60m) so all 3 zones enjoy an unobstructed sky landmark
    const riftZ = -84;
    const riftY = 23.5;

    const spireSpecs: readonly {
      readonly x: number;
      readonly z: number;
      readonly w: number;
      readonly h: number;
    }[] = [
      { x: -20, z: -72, w: 6.5, h: 36 },
      { x: 20, z: -72, w: 6.5, h: 36 },
      { x: -36, z: -64, w: 8.0, h: 28 },
      { x: 36, z: -64, w: 8.0, h: 28 },
      { x: -42, z: -26, w: 6.5, h: 24 },
      { x: 42, z: -26, w: 6.5, h: 24 },
      // Midground ruined gothic watchtower silhouettes behind Courtyard walls (0 extra draws!)
      { x: -31, z: -30, w: 5.8, h: 18 },
      { x: 31, z: -30, w: 5.8, h: 18 },
      { x: -33, z: -4, w: 5.2, h: 15 },
      { x: 33, z: -4, w: 5.2, h: 15 },
    ];

    const spireBatch: Mesh[] = [];
    for (let i = 0; i < spireSpecs.length; i += 1) {
      const s = spireSpecs[i];
      if (!s) {
        continue;
      }
      const tower = CreateCylinder(
        `hb-spire-src-${String(i)}`,
        {
          height: s.h,
          diameterBottom: s.w,
          diameterTop: s.w * 0.2,
          tessellation: 6,
          updatable: false,
        },
        this.scene,
      );
      tower.position.set(s.x, s.h * 0.5 - 2.2, s.z);
      spireBatch.push(tower);
    }
    this.mergeStaticBatch("hb-spires-merged", spireBatch, spireMat);

    const outerAura = this.trackMesh(
      CreateDisc("hb-rift-aura", { radius: 19.5, tessellation: 32, updatable: false }, this.scene),
    );
    outerAura.position.set(0, riftY, riftZ - 1.5);
    outerAura.material = riftAuraDiscMat;
    outerAura.applyFog = false;
    freezeStaticMesh(outerAura, true);

    const midGlow = this.trackMesh(
      CreateDisc("hb-rift-glow", { radius: 13.5, tessellation: 32, updatable: false }, this.scene),
    );
    midGlow.position.set(0, riftY, riftZ - 0.8);
    midGlow.scaling.set(0.46, 1.32, 1);
    midGlow.rotation.z = 0.04;
    midGlow.material = riftGlowDiscMat;
    midGlow.applyFog = false;
    freezeStaticMesh(midGlow, true);

    const core = this.trackMesh(
      CreateDisc("hb-rift-core", { radius: 11.0, tessellation: 28 }, this.scene),
    );
    core.position.set(0, riftY, riftZ);
    core.scaling.set(0.22, 1.28, 1);
    core.material = riftCoreDiscMat;
    core.applyFog = false;

    const runeRing = this.trackMesh(
      CreateTorus(
        "hb-rift-rune-ring",
        { diameter: 18.5, thickness: 0.48, tessellation: 32 },
        this.scene,
      ),
    );
    runeRing.position.set(0, riftY, riftZ + 0.6);
    runeRing.rotation.x = Math.PI * 0.5;
    runeRing.material = riftGlowMat;
    runeRing.applyFog = false;

    // Instanced pentagram struts (1 draw call instead of 5!)
    const pentagramProto = this.trackMesh(
      CreateBox("hb-rift-pentagram-proto", { width: 16.4, height: 0.34, depth: 0.34 }, this.scene),
    );
    pentagramProto.material = riftCoreMat;
    pentagramProto.applyFog = false;
    pentagramProto.setEnabled(false);

    for (let i = 0; i < 5; i += 1) {
      const angle = (i / 5) * Math.PI * 2;
      const strut = pentagramProto.createInstance(`hb-rift-pentagram-${String(i)}`);
      strut.parent = runeRing;
      strut.isPickable = false;
      strut.applyFog = false;
      strut.rotation.y = angle;
      strut.position.set(
        Math.cos(angle + Math.PI * 0.5) * 2.8,
        0,
        Math.sin(angle + Math.PI * 0.5) * 2.8,
      );
      this.disposables.push(strut);
    }

    const outerRing = this.trackMesh(
      CreateTorus(
        "hb-rift-outer-ring",
        { diameter: 25.5, thickness: 0.32, tessellation: 32 },
        this.scene,
      ),
    );
    outerRing.position.set(0, riftY, riftZ + 0.4);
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
    root.position.set(-14, -3, -116);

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

    const atlanBody = this.trackMesh(
      CreateBox(
        "hb-horizon-atlan-body",
        { width: 15, height: 40, depth: 8, updatable: false },
        this.scene,
      ),
    );
    atlanBody.parent = fallbackRoot;
    atlanBody.position.set(-16, 20, 0);
    atlanBody.material = silhouetteMat;
    freezeStaticMesh(atlanBody, true);

    const atlanCore = this.trackMesh(
      CreateBox(
        "hb-horizon-atlan-core",
        { width: 5.0, height: 3.6, depth: 1.5, updatable: false },
        this.scene,
      ),
    );
    atlanCore.parent = fallbackRoot;
    atlanCore.position.set(-16, 28, 4.1);
    atlanCore.material = cyanCoreMat;
    freezeStaticMesh(atlanCore, true);

    const titanBody = this.trackMesh(
      CreateBox(
        "hb-horizon-titan-body",
        { width: 16, height: 44, depth: 9, updatable: false },
        this.scene,
      ),
    );
    titanBody.parent = fallbackRoot;
    titanBody.position.set(16, 22, 0);
    titanBody.material = silhouetteMat;
    freezeStaticMesh(titanBody, true);

    const titanVeins = this.trackMesh(
      CreateBox(
        "hb-horizon-titan-veins",
        { width: 2.2, height: 13.0, depth: 1.5, updatable: false },
        this.scene,
      ),
    );
    titanVeins.parent = fallbackRoot;
    titanVeins.position.set(16, 29, 4.6);
    titanVeins.material = magmaMat;
    freezeStaticMesh(titanVeins, true);

    return { root, fallbackRoot };
  }
}
