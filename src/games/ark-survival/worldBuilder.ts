import "@babylonjs/core/Engines/Extensions/engine.rawTexture";
import "@babylonjs/core/Lights/Shadows/shadowGeneratorSceneComponent";
import "@babylonjs/core/Meshes/instancedMesh";
import "@babylonjs/core/Meshes/thinInstanceMesh";
import { Constants } from "@babylonjs/core/Engines/constants";
import { DirectionalLight } from "@babylonjs/core/Lights/directionalLight";
import { HemisphericLight } from "@babylonjs/core/Lights/hemisphericLight";
import { PointLight } from "@babylonjs/core/Lights/pointLight";
import { ShadowGenerator } from "@babylonjs/core/Lights/Shadows/shadowGenerator";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import type { BaseTexture } from "@babylonjs/core/Materials/Textures/baseTexture";
import { RawCubeTexture } from "@babylonjs/core/Materials/Textures/rawCubeTexture";
import { RawTexture } from "@babylonjs/core/Materials/Textures/rawTexture";
import { Texture } from "@babylonjs/core/Materials/Textures/texture";
import { Color3, Color4 } from "@babylonjs/core/Maths/math.color";
import { Matrix, Quaternion, Vector3 } from "@babylonjs/core/Maths/math.vector";
import type { AbstractMesh } from "@babylonjs/core/Meshes/abstractMesh";
import { CreateBox } from "@babylonjs/core/Meshes/Builders/boxBuilder";
import { CreateCylinder } from "@babylonjs/core/Meshes/Builders/cylinderBuilder";
import { CreateGround } from "@babylonjs/core/Meshes/Builders/groundBuilder";
import { CreateIcoSphere } from "@babylonjs/core/Meshes/Builders/icoSphereBuilder";
import { CreatePlane } from "@babylonjs/core/Meshes/Builders/planeBuilder";
import { CreateSphere } from "@babylonjs/core/Meshes/Builders/sphereBuilder";
import { CreateTorus } from "@babylonjs/core/Meshes/Builders/torusBuilder";
import type { InstancedMesh } from "@babylonjs/core/Meshes/instancedMesh";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { VertexData } from "@babylonjs/core/Meshes/mesh.vertexData";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import { CubeMapToSphericalPolynomialTools } from "@babylonjs/core/Misc/HighDynamicRange/cubemapToSphericalPolynomial";
import { Scene } from "@babylonjs/core/scene";
import type { ModelInstance } from "../../shared/modelAssets.ts";
import {
  DAY_MINUTES,
  ISLAND_HALF_SIZE,
  OBELISK_PLATEAU_Y,
  OBELISK_POS,
  PLAYER_EYE_HEIGHT,
  SNAP_GRID_SIZE,
  SUPPLY_BEACON_COLORS,
  WATER_Y,
} from "./constants.ts";
import type { ArkModelCatalog } from "./modelCatalog.ts";
import { computeModularSnapPose, isModularStructureKind } from "./survivalSystems.ts";
import type {
  ArkModelId,
  ArkSnapshot,
  ArtifactCaveSnapshot,
  BeaconTier,
  ExplorerNoteSnapshot,
  ResourceNodeKind,
  ResourceNodeSnapshot,
  StructureKind,
  StructureSnapshot,
  StructureTier,
  SupplyBeaconSnapshot,
  WeatherKind,
} from "./types.ts";
import {
  ARTIFACT_CAVE_SPEC,
  DISTANT_OBELISKS,
  sampleBiome,
  sampleCoastRadius,
  sampleRiverCenterZ,
  sampleTerrainHeight,
} from "./worldData.ts";

interface LightingKeyframe {
  readonly minute: number;
  readonly skyZenith: Color3;
  readonly skyHorizon: Color3;
  readonly fog: Color3;
  readonly fogStart: number;
  readonly fogEnd: number;
  readonly hemiDiffuse: Color3;
  readonly hemiGround: Color3;
  readonly hemiIntensity: number;
  readonly sunDir: Vector3;
  readonly sunColor: Color3;
  readonly sunIntensity: number;
  readonly envIntensity: number;
  readonly cloudTint: Color3;
  readonly waterTint: Color3;
  readonly sunVisible: number;
  readonly moonVisible: number;
}

const LIGHTING_KEYFRAMES: readonly LightingKeyframe[] = [
  {
    // 00:00 Midnight — moonlit indigo (atmospheric yet readable on 10-foot TV)
    minute: 0,
    skyZenith: Color3.FromHexString("#071122"),
    skyHorizon: Color3.FromHexString("#142847"),
    fog: Color3.FromHexString("#10203a"),
    fogStart: 42,
    fogEnd: 175,
    hemiDiffuse: Color3.FromHexString("#4a6ea8"),
    hemiGround: Color3.FromHexString("#182436"),
    hemiIntensity: 0.42,
    sunDir: new Vector3(0.32, -0.78, -0.54).normalize(),
    sunColor: Color3.FromHexString("#8db6f2"),
    sunIntensity: 0.36,
    envIntensity: 0.4,
    cloudTint: Color3.FromHexString("#203352"),
    waterTint: Color3.FromHexString("#3c5c75"),
    sunVisible: 0,
    moonVisible: 1,
  },
  {
    // 05:30 Pre-Dawn — peach-coral tropical horizon
    minute: 330,
    skyZenith: Color3.FromHexString("#2a4270"),
    skyHorizon: Color3.FromHexString("#e49d6f"),
    fog: Color3.FromHexString("#a88376"),
    fogStart: 48,
    fogEnd: 195,
    hemiDiffuse: Color3.FromHexString("#d8a694"),
    hemiGround: Color3.FromHexString("#423940"),
    hemiIntensity: 0.46,
    sunDir: new Vector3(-0.82, -0.28, -0.5).normalize(),
    sunColor: Color3.FromHexString("#ffb478"),
    sunIntensity: 0.88,
    envIntensity: 0.58,
    cloudTint: Color3.FromHexString("#f5be9f"),
    waterTint: Color3.FromHexString("#8aaeb8"),
    sunVisible: 0.55,
    moonVisible: 0.35,
  },
  {
    // 08:30 Tropical Morning — vivid ARK cerulean & golden beach sunlight with crisp shadow contrast
    minute: 510,
    skyZenith: Color3.FromHexString("#3278cf"),
    skyHorizon: Color3.FromHexString("#9ed4f7"),
    fog: Color3.FromHexString("#96cdf0"),
    fogStart: 68,
    fogEnd: 245,
    hemiDiffuse: Color3.FromHexString("#e8f4ff"),
    hemiGround: Color3.FromHexString("#5d6c52"),
    hemiIntensity: 0.54,
    sunDir: new Vector3(-0.54, -0.72, -0.44).normalize(),
    sunColor: Color3.FromHexString("#fff4d8"),
    sunIntensity: 1.44,
    envIntensity: 0.72,
    cloudTint: Color3.FromHexString("#f7fbff"),
    waterTint: Color3.FromHexString("#c8f4f8"),
    sunVisible: 1,
    moonVisible: 0,
  },
  {
    // 13:00 High Noon — crisp vibrant sunlit turquoise island with strong sun-to-shadow contrast
    minute: 780,
    skyZenith: Color3.FromHexString("#2d74cc"),
    skyHorizon: Color3.FromHexString("#a4daf9"),
    fog: Color3.FromHexString("#9fd4f2"),
    fogStart: 74,
    fogEnd: 255,
    hemiDiffuse: Color3.FromHexString("#f2f8ff"),
    hemiGround: Color3.FromHexString("#647354"),
    hemiIntensity: 0.56,
    sunDir: new Vector3(-0.32, -0.86, -0.38).normalize(),
    sunColor: Color3.FromHexString("#fff9eb"),
    sunIntensity: 1.48,
    envIntensity: 0.75,
    cloudTint: Color3.FromHexString("#ffffff"),
    waterTint: Color3.FromHexString("#d8fbff"),
    sunVisible: 1,
    moonVisible: 0,
  },
  {
    // 18:15 Sunset Dusk — steel-blue zenith fading to warm amber-gold horizon
    minute: 1095,
    skyZenith: Color3.FromHexString("#294475"),
    skyHorizon: Color3.FromHexString("#e69350"),
    fog: Color3.FromHexString("#d48a5b"),
    fogStart: 50,
    fogEnd: 195,
    hemiDiffuse: Color3.FromHexString("#f5b687"),
    hemiGround: Color3.FromHexString("#473936"),
    hemiIntensity: 0.46,
    sunDir: new Vector3(0.84, -0.26, -0.47).normalize(),
    sunColor: Color3.FromHexString("#ff954a"),
    sunIntensity: 1.05,
    envIntensity: 0.62,
    cloudTint: Color3.FromHexString("#ffc492"),
    waterTint: Color3.FromHexString("#9eb0ba"),
    sunVisible: 0.75,
    moonVisible: 0.25,
  },
  {
    // 20:30 Nightfall — moonlit indigo settles over the Island
    minute: 1230,
    skyZenith: Color3.FromHexString("#0a162b"),
    skyHorizon: Color3.FromHexString("#162c4a"),
    fog: Color3.FromHexString("#12243f"),
    fogStart: 42,
    fogEnd: 175,
    hemiDiffuse: Color3.FromHexString("#4e72ab"),
    hemiGround: Color3.FromHexString("#1a273b"),
    hemiIntensity: 0.44,
    sunDir: new Vector3(0.35, -0.76, -0.54).normalize(),
    sunColor: Color3.FromHexString("#90b8f5"),
    sunIntensity: 0.37,
    envIntensity: 0.4,
    cloudTint: Color3.FromHexString("#243959"),
    waterTint: Color3.FromHexString("#42647d"),
    sunVisible: 0,
    moonVisible: 1,
  },
];

// Scratch objects for zero per-frame allocations inside sync()
const SCRATCH_ZENITH = new Color3();
const SCRATCH_HORIZON = new Color3();
const SCRATCH_FOG = new Color3();
const SCRATCH_HEMI_DIFF = new Color3();
const SCRATCH_HEMI_GND = new Color3();
const SCRATCH_SUN_COL = new Color3();
const SCRATCH_CLOUD = new Color3();
const SCRATCH_CLOUD_EMISSIVE = new Color3();
const SCRATCH_WATER = new Color3();
const SCRATCH_UW_FOG = new Color3();
const SCRATCH_FLASH_ZENITH = new Color3();
const SCRATCH_FLASH_HORIZON = new Color3();
const SCRATCH_SUN_DIR = new Vector3();
const SCRATCH_SCALE = new Vector3();
const SCRATCH_POS = new Vector3();
const SCRATCH_QUAT = new Quaternion();
const SCRATCH_MATRIX = new Matrix();
const SCRATCH_NODE_MATRIX = new Matrix();
const SCRATCH_TEMP_MATRIX = new Matrix();

const COLOR_BLACK = new Color3(0, 0, 0);
const COLOR_LOW_SPEC = new Color3(0.07, 0.07, 0.07);
const COLOR_TERRAIN_DRY = new Color3(1, 1, 1);
const COLOR_TERRAIN_WET = Color3.FromHexString("#c2ccd2");
const COLOR_WET_SPEC = new Color3(0.22, 0.25, 0.28);
const COLOR_CAMPFIRE_LIGHT = Color3.FromHexString("#ff9233");
const COLOR_CAMPFIRE_SPEC = Color3.FromHexString("#4e2b10");
const COLOR_TORCH_LIGHT = Color3.FromHexString("#ff922e");
const COLOR_TORCH_SPEC = Color3.FromHexString("#6b3c18");
const COLOR_GHOST_VALID = Color3.FromHexString("#3be87a");
const COLOR_GHOST_SNAPPED = Color3.FromHexString("#22f2c8");
const COLOR_GHOST_INVALID = Color3.FromHexString("#ff4b4b");
const COLOR_RAIN_SKY = Color3.FromHexString("#2a3b4c");
const COLOR_RAIN_HORIZON = Color3.FromHexString("#4e6272");
const COLOR_RAIN_SUN = Color3.FromHexString("#b5c7d6");
const COLOR_LIGHTNING_FLASH = Color3.FromHexString("#cfe8ff");
const COLOR_FOG_MIST = Color3.FromHexString("#7b96a6");
const COLOR_FOG_NIGHT = Color3.FromHexString("#1e3145");
const COLOR_UNDERWATER_SHALLOW = Color3.FromHexString("#0c4b5c");
const COLOR_UNDERWATER_DEEP = Color3.FromHexString("#062330");
const COLOR_UNDERWATER_LIGHT = Color3.FromHexString("#6fd6e6");
const COLOR_UNDERWATER_GND = Color3.FromHexString("#0a3240");
const COLOR_UNDERWATER_WATER_EMISSIVE = Color3.FromHexString("#1a6f82");
const COLOR_SURFACE_WATER_EMISSIVE = Color3.FromHexString("#082936");

const TERRAIN_SUBDIVISIONS = 96;
const OCEAN_SUBDIVISIONS = 56;
const OCEAN_SIZE = 340;
const CAMPFIRE_LIGHT_RANGE = 17.5;
const CAMPFIRE_LIGHT_RANGE_SQ = 30 * 30;
const CAMPFIRE_NIGHT_BASE_INTENSITY = 1.08;
const CAMPFIRE_DAY_BASE_INTENSITY = 0.44;
const TORCH_LIGHT_RANGE = 16;
const TORCH_NIGHT_BASE_INTENSITY = 1.04;
const TORCH_DAY_BASE_INTENSITY = 0.32;
const SHADOW_MAP_SIZE = 1024;
const SHADOW_ORTHO_HALF = 42;
const SHADOW_SNAP_GRID = 2;
const SHADOW_CASTER_MAX_DIST = 50;
const SHADOW_CASTER_MAX_DIST_SQ = SHADOW_CASTER_MAX_DIST * SHADOW_CASTER_MAX_DIST;
const SHADOW_FILTER_INTERVAL_SEC = 0.25;
const MAX_SHADOW_CASTERS = 36;
const MAX_PROP_SHADOWS = 280;
const IBL_CUBE_SIZE = 16;
const RAIN_FALL_HEIGHT = 14;
const CAMPFIRE_EMBER_COUNT = 10;
const CAMPFIRE_SMOKE_COUNT = 5;
const UNDERWATER_CAUSTIC_SIZE = 18;
const UNDERWATER_CAUSTIC_SUBDIVISIONS = 12;
const UNDERWATER_CAUSTIC_REDRAPE_DIST_SQ = 2 * 2;
const UNDERWATER_CAUSTIC_HEIGHT_OFFSET = 0.18;
const UNDERWATER_BUBBLE_COUNT = 18;
const UNDERWATER_BUBBLE_BASE_RADIUS = 0.09;
const DOOR_OPEN_ANGLE_RAD = -1.48;

type ResourceBatchKey =
  | "palm-tree"
  | "jungle-tree"
  | "island-boulder"
  | "berry-bush"
  | "beach-stone"
  | "metal-node"
  | "silica-pearl";

interface BatchedMeshPart {
  readonly mesh: Mesh;
  readonly localMat: Matrix;
  readonly invLocalMat: Matrix;
  buffer: Float32Array;
}

interface PooledShakerVisual {
  readonly root: TransformNode;
  readonly instance: ModelInstance | null;
  readonly meshes: AbstractMesh[];
  inUseByNodeId: string | null;
}

interface ResourceNodeBatch {
  readonly key: ResourceBatchKey;
  readonly modelId: ArkModelId | null;
  readonly usingCompiled: boolean;
  readonly templateInstance: ModelInstance | null;
  readonly ownedMeshes: Mesh[];
  readonly parts: BatchedMeshPart[];
  readonly shadowMeshes: AbstractMesh[];
  readonly shakers: PooledShakerVisual[];
  capacity: number;
  count: number;
  dirty: boolean;
}

interface ResourceNodeVisual {
  readonly id: string;
  readonly kind: ResourceNodeKind;
  readonly modelId: ArkModelId | null;
  readonly batchKey: ResourceBatchKey;
  slotIndex: number;
  readonly baseX: number;
  readonly baseY: number;
  readonly baseZ: number;
  readonly baseYaw: number;
  readonly baseScale: number;
  lastDepleted: boolean;
  lastShakeZero: boolean;
  activeShaker: PooledShakerVisual | null;
}

interface StructureVisual {
  readonly id: string;
  readonly kind: StructureKind;
  readonly tier: StructureTier;
  readonly baseX: number;
  readonly baseY: number;
  readonly baseZ: number;
  readonly root: TransformNode;
  instance: ModelInstance | null;
  fallbackMeshes: Mesh[];
  flameMeshes: AbstractMesh[];
  firePoolMesh: Mesh | null;
  doorPivot: TransformNode | null;
  shadowMeshes: AbstractMesh[];
  usingCompiled: boolean;
  lastLit: boolean;
  lastDoorOpen: boolean;
}

interface ExplorerNoteVisual {
  readonly id: string;
  readonly root: TransformNode;
  readonly auraMesh: Mesh;
  instance: ModelInstance | null;
  fallbackMeshes: Mesh[];
  glyphMeshes: AbstractMesh[];
  usingCompiled: boolean;
  lastDiscovered: boolean;
}

interface BeaconVisual {
  readonly id: string;
  tier: BeaconTier;
  readonly root: TransformNode;
  readonly podAnchor: TransformNode;
  readonly beamMesh: Mesh;
  readonly ringMesh: Mesh;
  instance: ModelInstance | null;
  fallbackMeshes: Mesh[];
  usingCompiled: boolean;
  lastLooted: boolean;
}

interface SoaringPteranodon {
  readonly root: TransformNode;
  readonly body: InstancedMesh;
  readonly leftWing: InstancedMesh;
  readonly rightWing: InstancedMesh;
  readonly orbitRadius: number;
  readonly altitude: number;
  readonly angularSpeed: number;
  readonly phase: number;
  readonly centerX: number;
  readonly centerZ: number;
}

function clamp01(value: number): number {
  return Math.max(0, Math.min(1, value));
}

function clampByte(value: number): number {
  if (value <= 0) {
    return 0;
  }
  if (value >= 255) {
    return 255;
  }
  return (value + 0.5) | 0;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function smoothstep01(t: number): number {
  const c = clamp01(t);
  return c * c * (3 - 2 * c);
}

function createSeededRng(seed: number): () => number {
  let state = seed >>> 0;
  return (): number => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hashGrid2D(ix: number, iy: number, period: number, seed: number): number {
  const wx = ((ix % period) + period) % period;
  const wy = ((iy % period) + period) % period;
  const n = Math.sin(wx * 127.1 + wy * 311.7 + seed * 74.7) * 43758.5453123;
  return n - Math.floor(n);
}

function periodicValueNoise(u: number, v: number, freq: number, seed: number): number {
  const fx = u * freq;
  const fy = v * freq;
  const ix = Math.floor(fx);
  const iy = Math.floor(fy);
  const tx = smoothstep01(fx - ix);
  const ty = smoothstep01(fy - iy);

  const a = hashGrid2D(ix, iy, freq, seed);
  const b = hashGrid2D(ix + 1, iy, freq, seed);
  const c = hashGrid2D(ix, iy + 1, freq, seed);
  const d = hashGrid2D(ix + 1, iy + 1, freq, seed);

  return lerp(lerp(a, b, tx), lerp(c, d, tx), ty);
}

function canUseWebGlEnvironment(scene: Scene): boolean {
  const engine = scene.getEngine();
  if (!engine.getRenderingCanvas()) {
    return false;
  }
  return Boolean(Reflect.get(engine, "_gl"));
}

function sampleCubeDirection(
  faceIndex: number,
  u: number,
  v: number,
  out: [number, number, number],
): void {
  let dx: number;
  let dy: number;
  let dz: number;
  switch (faceIndex) {
    case 0: // +X
      dx = 1;
      dy = -v;
      dz = -u;
      break;
    case 1: // -X
      dx = -1;
      dy = -v;
      dz = u;
      break;
    case 2: // +Y
      dx = u;
      dy = 1;
      dz = v;
      break;
    case 3: // -Y
      dx = u;
      dy = -1;
      dz = -v;
      break;
    case 4: // +Z
      dx = u;
      dy = -v;
      dz = 1;
      break;
    default: // -Z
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

function evaluateTropicalIblColor(
  nx: number,
  ny: number,
  nz: number,
  outRgb: [number, number, number],
): void {
  let r: number;
  let g: number;
  let b: number;

  if (ny >= 0) {
    const elev = Math.pow(ny, 0.58);
    // Warm tropical coastal horizon blending into crisp azure sky zenith
    r = lerp(202, 74, elev);
    g = lerp(230, 134, elev);
    b = lerp(248, 212, elev);

    const cloudLift =
      (0.5 + 0.5 * Math.sin(nx * 4.2 + nz * 3.1)) *
      smoothstep01(ny * 3.2) *
      (1 - smoothstep01((ny - 0.65) / 0.35));
    r += cloudLift * 24;
    g += cloudLift * 24;
    b += cloudLift * 22;
  } else {
    // Lower hemisphere: sunlit golden sand & tropical jungle bounce so overhangs never crush black
    const downT = smoothstep01(Math.pow(-ny, 0.55));
    r = lerp(188, 92, downT);
    g = lerp(176, 106, downT);
    b = lerp(142, 76, downT);
  }

  // Luminous atmospheric horizon rim so metallic Obelisk ribs & Beacons gleam cleanly
  const horizonGlow = Math.exp(-Math.pow((ny - 0.03) / 0.2, 2));
  r += horizonGlow * 28;
  g += horizonGlow * 34;
  b += horizonGlow * 36;

  // Tropical sun reflection lobe (upper south-west)
  const sunDot = Math.max(0, nx * -0.46 + ny * 0.72 + nz * -0.52);
  const sunHalo = Math.pow(sunDot, 5);
  const sunCore = Math.pow(sunDot, 24);
  r += sunHalo * 44 + sunCore * 140;
  g += sunHalo * 40 + sunCore * 130;
  b += sunHalo * 28 + sunCore * 96;

  outRgb[0] = clampByte(r);
  outRgb[1] = clampByte(g);
  outRgb[2] = clampByte(b);
}

function createIslandEnvironmentIbl(scene: Scene): BaseTexture {
  const rgb: [number, number, number] = [0, 0, 0];

  if (canUseWebGlEnvironment(scene)) {
    const faceSize = IBL_CUBE_SIZE;
    const byteLen = faceSize * faceSize * 4;
    const faces: [Uint8Array, Uint8Array, Uint8Array, Uint8Array, Uint8Array, Uint8Array] = [
      new Uint8Array(byteLen),
      new Uint8Array(byteLen),
      new Uint8Array(byteLen),
      new Uint8Array(byteLen),
      new Uint8Array(byteLen),
      new Uint8Array(byteLen),
    ];
    const dir: [number, number, number] = [0, 0, 0];

    for (let faceIdx = 0; faceIdx < 6; faceIdx += 1) {
      const buf = faces[faceIdx];
      if (!buf) continue;
      let offset = 0;
      for (let py = 0; py < faceSize; py += 1) {
        const v = ((py + 0.5) / faceSize) * 2 - 1;
        for (let px = 0; px < faceSize; px += 1) {
          const u = ((px + 0.5) / faceSize) * 2 - 1;
          sampleCubeDirection(faceIdx, u, v, dir);
          evaluateTropicalIblColor(dir[0], dir[1], dir[2], rgb);
          buf[offset] = rgb[0];
          buf[offset + 1] = rgb[1];
          buf[offset + 2] = rgb[2];
          buf[offset + 3] = 255;
          offset += 4;
        }
      }
    }

    const [right, left, up, down, front, back] = faces;
    const cubeTex = new RawCubeTexture(
      scene,
      [right, left, up, down, front, back],
      faceSize,
      Constants.TEXTUREFORMAT_RGBA,
      Constants.TEXTURETYPE_UNSIGNED_BYTE,
      true,
      false,
      Texture.TRILINEAR_SAMPLINGMODE,
    );
    cubeTex.name = "ark-island-ibl";
    cubeTex.gammaSpace = true;
    cubeTex.sphericalPolynomial =
      CubeMapToSphericalPolynomialTools.ConvertCubeMapToSphericalPolynomial({
        right,
        left,
        up,
        down,
        front,
        back,
        size: faceSize,
        format: Constants.TEXTUREFORMAT_RGBA,
        type: Constants.TEXTURETYPE_UNSIGNED_BYTE,
        gammaSpace: true,
      });
    return cubeTex;
  }

  // Headless NullEngine-safe equirectangular RawTexture fallback (zero _gl access)
  const width = 16;
  const height = 8;
  const data = new Uint8Array(width * height * 4);
  let offset = 0;
  for (let py = 0; py < height; py += 1) {
    const phi = ((py + 0.5) / height) * Math.PI; // 0 = zenith, PI = nadir
    const ny = Math.cos(phi);
    const sinPhi = Math.sin(phi);
    for (let px = 0; px < width; px += 1) {
      const theta = ((px + 0.5) / width) * Math.PI * 2;
      const nx = Math.cos(theta) * sinPhi;
      const nz = Math.sin(theta) * sinPhi;
      evaluateTropicalIblColor(nx, ny, nz, rgb);
      data[offset] = rgb[0];
      data[offset + 1] = rgb[1];
      data[offset + 2] = rgb[2];
      data[offset + 3] = 255;
      offset += 4;
    }
  }
  const eqTex = RawTexture.CreateRGBATexture(
    data,
    width,
    height,
    scene,
    false,
    false,
    Texture.BILINEAR_SAMPLINGMODE,
  );
  eqTex.name = "ark-island-ibl-headless";
  eqTex.coordinatesMode = Texture.FIXED_EQUIRECTANGULAR_MODE;
  return eqTex;
}

function createTerrainDetailTexture(scene: Scene): RawTexture {
  const size = 256;
  const data = new Uint8Array(size * size * 4);
  let offset = 0;
  for (let py = 0; py < size; py += 1) {
    const v = py / size;
    for (let px = 0; px < size; px += 1) {
      const u = px / size;
      const n1 = periodicValueNoise(u, v, 8, 1);
      const n2 = periodicValueNoise(u, v, 16, 2);
      const n3 = periodicValueNoise(u, v, 32, 3);
      const ripple = 0.5 + 0.5 * Math.sin((u * 12 + v * 4 + n1 * 1.4) * Math.PI * 2);
      const grain = hashGrid2D(px, py, size, 9);

      // Enriched natural micro-detail range (~194..255) so beach sand, jungle turf & cliffs read crisply up close
      const combined = n1 * 0.34 + n2 * 0.28 + n3 * 0.18 + ripple * 0.12 + grain * 0.08;
      const shade = 194 + combined * 61;
      const pebbleSpeck = grain > 0.962 ? -28 : grain < 0.028 ? 12 : 0;

      data[offset] = clampByte(shade + pebbleSpeck + 3);
      data[offset + 1] = clampByte(shade + pebbleSpeck);
      data[offset + 2] = clampByte(shade + pebbleSpeck - 4);
      data[offset + 3] = 255;
      offset += 4;
    }
  }

  const tex = RawTexture.CreateRGBATexture(
    data,
    size,
    size,
    scene,
    true,
    false,
    Texture.TRILINEAR_SAMPLINGMODE,
  );
  tex.name = "ark-terrain-detail-tex";
  tex.wrapU = Texture.WRAP_ADDRESSMODE;
  tex.wrapV = Texture.WRAP_ADDRESSMODE;
  tex.uScale = 36;
  tex.vScale = 36;
  return tex;
}

function createWaterRippleTexture(scene: Scene): RawTexture {
  const size = 128;
  const data = new Uint8Array(size * size * 4);
  let offset = 0;
  for (let py = 0; py < size; py += 1) {
    const v = py / size;
    for (let px = 0; px < size; px += 1) {
      const u = px / size;
      const w1 = Math.sin((u * 6 + v * 2) * Math.PI * 2);
      const w2 = Math.sin((u * 4 - v * 7) * Math.PI * 2);
      const w3 = Math.cos((u * 11 + v * 9) * Math.PI * 2);
      const n = periodicValueNoise(u, v, 8, 17);
      const crest = clamp01(0.5 + w1 * 0.22 + w2 * 0.22 + w3 * 0.12 + (n - 0.5) * 0.28);
      const caustic = Math.pow(crest, 2.8);

      data[offset] = clampByte(178 + crest * 46 + caustic * 31);
      data[offset + 1] = clampByte(205 + crest * 34 + caustic * 16);
      data[offset + 2] = clampByte(216 + crest * 28 + caustic * 11);
      data[offset + 3] = 255;
      offset += 4;
    }
  }

  const tex = RawTexture.CreateRGBATexture(
    data,
    size,
    size,
    scene,
    true,
    false,
    Texture.TRILINEAR_SAMPLINGMODE,
  );
  tex.name = "ark-water-ripple-tex";
  tex.wrapU = Texture.WRAP_ADDRESSMODE;
  tex.wrapV = Texture.WRAP_ADDRESSMODE;
  tex.uScale = 22;
  tex.vScale = 22;
  return tex;
}

function createShoreFoamTexture(scene: Scene): RawTexture {
  const width = 256;
  const height = 64;
  const data = new Uint8Array(width * height * 4);
  let offset = 0;
  for (let py = 0; py < height; py += 1) {
    const v = (py + 0.5) / height;
    for (let px = 0; px < width; px += 1) {
      const u = px / width;
      const waveShift =
        Math.sin(u * Math.PI * 4) * 0.065 +
        Math.cos(u * Math.PI * 10 + 0.7) * 0.035 +
        Math.sin(u * Math.PI * 18) * 0.018;

      // 1. Inner shoreline swash crest hugging wet beach sand (rShore + 1..2.5m)
      const innerCenter = 0.15 + waveShift * 0.65;
      const innerDist = Math.abs(v - innerCenter) / 0.13;
      const innerBand = Math.pow(clamp01(1 - innerDist), 1.15) * 0.92;

      // 2. Mid-shallows undulating lacy white surf crest (rShore + 5..6.5m)
      const midCenter = 0.44 + waveShift * 0.85;
      const midDist = Math.abs(v - midCenter) / 0.14;
      const midBand = Math.pow(clamp01(1 - midDist), 1.2) * 0.88;

      // 3. Outer breaking coastal surf wave visible over the South Beach lip (rShore + 7.5..12.5m)
      const outerCenter = 0.72 + waveShift;
      const outerDist = Math.abs(v - outerCenter) / 0.16;
      const outerBand = Math.pow(clamp01(1 - outerDist), 1.05);

      // Trailing lacy white sea-foam sheet fanning seaward behind the outer breaker
      const trailMask = smoothstep01((v - 0.54) / 0.16) * smoothstep01((0.94 - v) / 0.16);

      // Cellular sea-foam lace pattern so surf breaks organically instead of a uniform stripe
      const n1 = periodicValueNoise(u, v, 8, 29);
      const n2 = periodicValueNoise(u, v, 16, 43);
      const n3 = periodicValueNoise(u, v, 32, 71);
      const lace = smoothstep01((n1 * 0.5 + n2 * 0.34 + n3 * 0.16 - 0.18) / 0.56);
      const edgeFade = smoothstep01(v / 0.06) * smoothstep01((1 - v) / 0.09);

      const foam =
        innerBand * (0.78 + 0.22 * lace) +
        midBand * (0.68 + 0.32 * lace) +
        outerBand * (0.82 + 0.18 * lace) +
        trailMask * lace * 0.52;
      const alpha = clamp01(foam * edgeFade);
      data[offset] = 248;
      data[offset + 1] = 254;
      data[offset + 2] = 255;
      data[offset + 3] = clampByte(alpha * 255);
      offset += 4;
    }
  }

  const tex = RawTexture.CreateRGBATexture(
    data,
    width,
    height,
    scene,
    false,
    false,
    Texture.BILINEAR_SAMPLINGMODE,
  );
  tex.name = "ark-shore-foam-tex";
  tex.hasAlpha = true;
  tex.wrapU = Texture.WRAP_ADDRESSMODE;
  tex.wrapV = Texture.CLAMP_ADDRESSMODE;
  return tex;
}

function createWoodGrainTexture(scene: Scene): RawTexture {
  const size = 128;
  const data = new Uint8Array(size * size * 4);
  let offset = 0;
  for (let py = 0; py < size; py += 1) {
    const v = py / size;
    const plankMod = py % 32;
    const isSeam = plankMod <= 1 || plankMod === 31;
    const seamDarken = isSeam ? -48 : plankMod === 2 ? 12 : 0;
    for (let px = 0; px < size; px += 1) {
      const u = px / size;
      const grainLong = periodicValueNoise(u * 0.5, v * 4, 8, 61);
      const grainFine = periodicValueNoise(u, v * 8, 16, 73);
      const ring = 0.5 + 0.5 * Math.sin((v * 18 + grainLong * 2.2) * Math.PI * 2);
      const shade = 204 + grainLong * 26 + grainFine * 14 + ring * 12 + seamDarken;
      data[offset] = clampByte(shade + 4);
      data[offset + 1] = clampByte(shade);
      data[offset + 2] = clampByte(shade - 6);
      data[offset + 3] = 255;
      offset += 4;
    }
  }

  const tex = RawTexture.CreateRGBATexture(
    data,
    size,
    size,
    scene,
    true,
    false,
    Texture.TRILINEAR_SAMPLINGMODE,
  );
  tex.name = "ark-wood-grain-tex";
  tex.wrapU = Texture.WRAP_ADDRESSMODE;
  tex.wrapV = Texture.WRAP_ADDRESSMODE;
  tex.uScale = 2;
  tex.vScale = 2;
  return tex;
}

function createUnderwaterCausticTexture(scene: Scene): RawTexture {
  const size = 128;
  const data = new Uint8Array(size * size * 4);
  let offset = 0;
  for (let py = 0; py < size; py += 1) {
    const v = py / size;
    for (let px = 0; px < size; px += 1) {
      const u = px / size;
      const n1 = periodicValueNoise(u, v, 6, 31);
      const n2 = periodicValueNoise(u, v, 12, 47);
      const ridgeA = 1 - Math.abs(Math.sin((u * 4 + v * 2.5 + n1 * 1.15) * Math.PI * 2));
      const ridgeB = 1 - Math.abs(Math.sin((u * 2.5 - v * 4.5 + n2 * 1.2) * Math.PI * 2));
      const web = Math.pow(clamp01(ridgeA * 0.56 + ridgeB * 0.56), 2.5);
      data[offset] = 135;
      data[offset + 1] = 248;
      data[offset + 2] = 255;
      data[offset + 3] = clampByte(web * 245);
      offset += 4;
    }
  }
  const tex = RawTexture.CreateRGBATexture(
    data,
    size,
    size,
    scene,
    true,
    false,
    Texture.TRILINEAR_SAMPLINGMODE,
  );
  tex.name = "ark-underwater-caustic-tex";
  tex.hasAlpha = true;
  tex.wrapU = Texture.WRAP_ADDRESSMODE;
  tex.wrapV = Texture.WRAP_ADDRESSMODE;
  tex.uScale = 3.5;
  tex.vScale = 3.5;
  return tex;
}

function createRadialSoftTexture(
  scene: Scene,
  name: string,
  rByte: number,
  gByte: number,
  bByte: number,
  peakAlpha: number,
  falloffPower: number,
): RawTexture {
  const size = 32;
  const data = new Uint8Array(size * size * 4);
  let offset = 0;
  for (let py = 0; py < size; py += 1) {
    const dy = ((py + 0.5) / size) * 2 - 1;
    for (let px = 0; px < size; px += 1) {
      const dx = ((px + 0.5) / size) * 2 - 1;
      const dist = Math.hypot(dx, dy);
      const alpha = dist >= 1 ? 0 : Math.pow(1 - dist, falloffPower) * peakAlpha;
      data[offset] = rByte;
      data[offset + 1] = gByte;
      data[offset + 2] = bByte;
      data[offset + 3] = clampByte(alpha * 255);
      offset += 4;
    }
  }
  const tex = RawTexture.CreateRGBATexture(
    data,
    size,
    size,
    scene,
    false,
    false,
    Texture.BILINEAR_SAMPLINGMODE,
  );
  tex.name = name;
  tex.hasAlpha = true;
  tex.wrapU = Texture.CLAMP_ADDRESSMODE;
  tex.wrapV = Texture.CLAMP_ADDRESSMODE;
  return tex;
}

function sampleTerrainVertexColor(
  vx: number,
  vz: number,
  vy: number,
  ny: number,
  outRgb: [number, number, number],
): void {
  const biome = sampleBiome(vx, vz);
  const riverDist = Math.abs(vz - sampleRiverCenterZ(vx));
  const obeliskDist = Math.hypot(vx - OBELISK_POS.x, vz - OBELISK_POS.z);

  let r: number;
  let g: number;
  let b: number;

  if (vy < -0.55) {
    // Deep turquoise coastal seabed
    r = 0.14;
    g = 0.44;
    b = 0.5;
  } else if (vy < 0.36) {
    // Wet darkened shoreline sand (#8A7355) or smooth river stones
    if (biome === "emerald-jungle" && riverDist < 12) {
      r = 0.44;
      g = 0.51;
      b = 0.4;
    } else {
      const wetT = smoothstep01((vy + 0.55) / 0.91);
      r = lerp(0.42, 0.65, wetT);
      g = lerp(0.45, 0.56, wetT);
      b = lerp(0.4, 0.42, wetT);
    }
  } else if (obeliskDist < 15.5 || (biome === "obelisk-plateau" && vy > 13.4)) {
    // Ancient basalt Obelisk terrace with subtle ceremonial teal-stone inner ring
    const onRing = obeliskDist > 6.2 && obeliskDist < 8.4;
    r = onRing ? 0.25 : 0.32;
    g = onRing ? 0.4 : 0.35;
    b = onRing ? 0.45 : 0.34;
  } else if (ny < 0.9 && vy > 3.1) {
    // Steep coastal/ridge weathered slate cliff rock (#5B6164)
    r = 0.36;
    g = 0.39;
    b = 0.4;
  } else if (biome === "south-beach" || vy < 1.95) {
    // Warm sunlit golden South Beach sand (#C9AE86 / #D8C28C lifted for bright sun)
    const dryT = smoothstep01((vy - 0.36) / 1.2);
    r = lerp(0.71, 0.89, dryT);
    g = lerp(0.6, 0.77, dryT);
    b = lerp(0.42, 0.53, dryT);
  } else if (biome === "emerald-jungle") {
    // Multi-tone tropical jungle turf & riverside moss
    const nearRiver = riverDist < 14;
    r = nearRiver ? 0.24 : 0.29;
    g = nearRiver ? 0.49 : 0.52;
    b = nearRiver ? 0.25 : 0.22;
  } else {
    // Sunlit warm olive-gold ARK Highland Meadow (#6C7E32)
    r = 0.45;
    g = 0.53;
    b = 0.22;
  }

  const macroVar =
    (Math.sin(vx * 0.09 + vz * 0.07) * 0.5 + Math.cos(vx * 0.14 - vz * 0.11) * 0.5) * 0.036;
  outRgb[0] = clamp01(r + macroVar);
  outRgb[1] = clamp01(g + macroVar * 0.95);
  outRgb[2] = clamp01(b + macroVar * 0.78);
}

function getResourceBatchKey(kind: ResourceNodeKind, x: number, z: number): ResourceBatchKey {
  switch (kind) {
    case "palm-tree":
      return sampleBiome(x, z) === "south-beach" ? "palm-tree" : "jungle-tree";
    case "boulder":
      return "island-boulder";
    case "berry-bush":
      return "berry-bush";
    case "beach-stone":
      return "beach-stone";
    case "metal-node":
      return "metal-node";
    case "silica-pearl":
      return "silica-pearl";
  }
}

function getResourceModelId(kind: ResourceNodeKind, x: number, z: number): ArkModelId | null {
  switch (kind) {
    case "palm-tree":
      return sampleBiome(x, z) === "south-beach" ? "palm-tree" : "jungle-tree";
    case "boulder":
      return "island-boulder";
    case "berry-bush":
      return "berry-bush";
    case "beach-stone":
    case "metal-node":
    case "silica-pearl":
      return null;
  }
}

function getStructureModelId(kind: StructureKind): ArkModelId | null {
  switch (kind) {
    case "campfire":
      return "campfire";
    case "thatch-hut":
      return "thatch-hut";
    case "wood-shelter":
      return "wood-shelter";
    case "storage-box":
      return "storage-box";
    case "mortar-pestle":
      return "mortar-pestle";
    case "refining-forge":
      return "refining-forge";
    case "smithy":
      return "smithy";
    case "foundation":
    case "wall":
    case "doorframe":
    case "roof":
      return null;
  }
}

function getResourceShadowRadius(kind: ResourceNodeKind): number {
  switch (kind) {
    case "palm-tree":
      return 3.8;
    case "boulder":
      return 3.0;
    case "metal-node":
      return 3.2;
    case "berry-bush":
      return 1.85;
    case "beach-stone":
    case "silica-pearl":
      return 0;
  }
}

function getStructureShadowRadius(kind: StructureKind): number {
  switch (kind) {
    case "campfire":
      return 1.6;
    case "mortar-pestle":
      return 0.9;
    case "storage-box":
      return 1.85;
    case "smithy":
      return 2.1;
    case "refining-forge":
      return 2.35;
    case "thatch-hut":
      return 4.9;
    case "wood-shelter":
      return 5.4;
    case "foundation":
      return 4.2;
    case "wall":
    case "doorframe":
    case "roof":
      return 0;
  }
}

/**
 * Nudges any palm/jungle tree that falls directly inside the narrow title-camera -> Green Obelisk
 * sightline corridor so `01-title.png` always frames an unobstructed Obelisk landmark.
 */
function computeSightlineSafeRenderPos(
  kind: ResourceNodeKind,
  x: number,
  y: number,
  z: number,
): { readonly x: number; readonly y: number; readonly z: number } {
  if (kind !== "palm-tree" || z < -70 || z > 22) {
    return { x, y, z };
  }
  // Sightline A: shifted title camera (3.8, -69.5) -> Green Obelisk (0, 68)
  const rayAX = 3.8 * ((OBELISK_POS.z - z) / (OBELISK_POS.z - -69.5));
  // Sightline B: legacy title camera (-14, -74) -> Green Obelisk (0, 68)
  const rayBX = -14 * ((OBELISK_POS.z - z) / (OBELISK_POS.z - -74));

  const dxA = x - rayAX;
  const dxB = x - rayBX;

  if (Math.abs(dxA) < 3.6) {
    const dir = dxA >= 0 ? 1 : -1;
    const nudgedX = rayAX + dir * 4.8;
    return { x: nudgedX, y: sampleTerrainHeight(nudgedX, z), z };
  }
  if (z < -34 && Math.abs(dxB) < 2.6) {
    const dir = dxB >= 0 ? 1 : -1;
    const nudgedX = rayBX + dir * 4.4;
    return { x: nudgedX, y: sampleTerrainHeight(nudgedX, z), z };
  }
  return { x, y, z };
}

function sampleShorelineRadiusAtAngle(angle: number): number {
  const cosA = Math.cos(angle);
  const sinA = Math.sin(angle);
  const nominal = sampleCoastRadius(cosA, sinA);
  let lo = Math.max(40, nominal - 18);
  let hi = nominal + 8;
  // Refine exact WATER_Y zero-crossing along radial ray
  for (let iter = 0; iter < 6; iter += 1) {
    const mid = (lo + hi) * 0.5;
    if (sampleTerrainHeight(cosA * mid, sinA * mid) > WATER_Y) {
      lo = mid;
    } else {
      hi = mid;
    }
  }
  return (lo + hi) * 0.5;
}

function writeTrsToBuffer(
  buf: Float32Array,
  index: number,
  x: number,
  y: number,
  z: number,
  rx: number,
  ry: number,
  rz: number,
  sx: number,
  sy: number,
  sz: number,
): void {
  SCRATCH_SCALE.set(sx, sy, sz);
  Quaternion.FromEulerAnglesToRef(rx, ry, rz, SCRATCH_QUAT);
  SCRATCH_POS.set(x, y, z);
  Matrix.ComposeToRef(SCRATCH_SCALE, SCRATCH_QUAT, SCRATCH_POS, SCRATCH_MATRIX);
  SCRATCH_MATRIX.copyToArray(buf, index * 16);
}

/**
 * Builds and synchronizes the 3D Island world, procedural IBL, 24-hour Day–Night + Weather lighting rig,
 * 3-Obelisk skyline, animated ocean & organic shore foam, ThinInstance foliage & shadows,
 * compiled `.glb` resource nodes, placed structures, and beacons.
 */
export class ArkWorldBuilder {
  private readonly scene: Scene;
  private readonly catalog: ArkModelCatalog;
  private readonly worldRoot: TransformNode;

  // 4-Light Babylon budget (strictly <= 4 enabled lights simultaneously)
  private readonly hemiLight: HemisphericLight;
  private readonly sunLight: DirectionalLight;
  private readonly campfireLight: PointLight;
  private readonly torchLight: PointLight;
  private pointLightToggleGeneration = 0;

  // Player-centered 1024x1024 directional ShadowGenerator (null safely in headless NullEngine)
  private shadowGenerator: ShadowGenerator | null = null;
  private readonly staticShadowCasters = new Set<AbstractMesh>();
  private readonly shadowCasters = new Set<AbstractMesh>();
  private readonly activeDynamicShadowCasters = new Set<AbstractMesh>();
  private shadowCastersDirty = false;
  private lastShadowFilterX = Number.NaN;
  private lastShadowFilterZ = Number.NaN;
  private lastShadowFilterTime = Number.NEGATIVE_INFINITY;
  private lastShadowSnapX = Number.NaN;
  private lastShadowSnapY = Number.NaN;
  private lastShadowSnapZ = Number.NaN;

  // Procedural IBL & tracked disposables
  private readonly environmentTex: BaseTexture;
  private readonly textures: BaseTexture[] = [];
  private readonly materials: StandardMaterial[] = [];
  private readonly staticMeshes: Mesh[] = [];
  private readonly fallbackMaterials: StandardMaterial[] = [];

  // Shared environment materials & animated meshes
  private readonly skyDomeMat: StandardMaterial;
  private readonly horizonBandMat: StandardMaterial;
  private readonly cloudMat: StandardMaterial;
  private readonly cloudMesh: Mesh;
  private readonly starfieldMat: StandardMaterial;
  private readonly starfieldMesh: Mesh;
  private readonly terrainMat: StandardMaterial;
  private readonly waterMat: StandardMaterial;
  private readonly waterRippleTex: RawTexture;
  private readonly shoreFoamMat: StandardMaterial;
  private readonly shoreFoamTex: RawTexture;
  private readonly sunDiscMesh: Mesh;
  private readonly moonDiscMesh: Mesh;
  private readonly obeliskRingMeshes: Mesh[] = [];
  private readonly obeliskTerminalRing: Mesh;
  private readonly volcanoSmokePuffs: Mesh[] = [];
  private readonly pteranodons: SoaringPteranodon[] = [];

  // Underwater immersion visuals (terrain-draped 12x12 caustic mesh + forward rising breath bubbles)
  private readonly underwaterCausticsMesh: Mesh;
  private readonly underwaterCausticsTex: RawTexture;
  private readonly underwaterCausticPositions: Float32Array;
  private lastCausticAnchorX = Number.NaN;
  private lastCausticAnchorZ = Number.NaN;
  private readonly underwaterBubblesRoot: TransformNode;
  private readonly underwaterBubblesMesh: Mesh;
  private readonly underwaterBubbleMatrices: Float32Array;
  private underwaterVisualActive = false;

  // Highland Artifact Cave pedestal crystal
  private readonly artifactCaveCrystal: Mesh;
  private lastArtifactCaveReady = true;

  // Weather Rain VFX & lightning/wet-terrain state
  private readonly rainRoot: TransformNode;
  private readonly rainLayerA: Mesh;
  private readonly rainLayerB: AbstractMesh;
  private lastTerrainWet = false;
  private lastLightningActive = false;

  // Campfire fire-pool decal & batched rising ember/smoke particles
  private readonly firePoolMat: StandardMaterial;
  private readonly campfireParticlesRoot: TransformNode;
  private readonly campfireEmbersMesh: Mesh;
  private readonly campfireEmberMatrices: Float32Array;
  private readonly campfireSmokes: InstancedMesh[] = [];

  // Grounded ThinInstance contact shadow discs beneath props & structures
  private readonly propShadowsMesh: Mesh;
  private readonly propShadowMatrices: Float32Array;
  private propShadowsDirty = false;

  // Alien Obelisk visual slot
  private readonly obeliskRoot: TransformNode;
  private obeliskInstance: ModelInstance | null = null;
  private obeliskFallbacks: Mesh[] = [];
  private obeliskUsingCompiled = false;

  // Prototype meshes & disposable fallback materials (purged once .glb models load)
  private boulderProto: Mesh | null;
  private bushFoliageProto: Mesh | null;
  private bushBerryProto: Mesh | null;
  private readonly beachStoneProto: Mesh;
  private readonly metalRockProto: Mesh;
  private readonly metalVeinProto: Mesh;
  private readonly pearlShellProto: Mesh;
  private readonly pearlCoreProto: Mesh;
  private boulderFallbackMat: StandardMaterial | null = null;
  private bushFallbackMat: StandardMaterial | null = null;
  private berryFallbackMat: StandardMaterial | null = null;
  private palmFallbackTrunkMat: StandardMaterial | null;
  private palmFallbackCrownMat: StandardMaterial | null;
  private jungleFallbackTrunkMat: StandardMaterial | null;
  private jungleFallbackCrownMat: StandardMaterial | null;
  private campfireFallbackStoneMat: StandardMaterial | null;
  private campfireFallbackWoodMat: StandardMaterial | null;
  private campfireFlameMat: StandardMaterial | null;
  private hutFallbackTimberMat: StandardMaterial | null;
  private hutFallbackThatchMat: StandardMaterial | null;
  private storageBoxWoodMat: StandardMaterial | null;
  private storageBoxIronMat: StandardMaterial | null;
  private beaconFallbackHullMat: StandardMaterial | null;
  private stationFallbackStoneMat: StandardMaterial | null;
  private stationFallbackMetalMat: StandardMaterial | null;
  private stationFallbackEmberMat: StandardMaterial | null;
  private explorerNoteFallbackStoneMat: StandardMaterial | null;

  // Shared modular structure tier materials (unfrozen 4-light so campfire & torch wash walls)
  private readonly modularTierMats: Readonly<Record<StructureTier, StandardMaterial>>;
  private readonly modularTrimMat: StandardMaterial;
  private readonly modularDoorMat: StandardMaterial;
  private readonly explorerNoteAuraMat: StandardMaterial;
  private readonly beaconTierMats: Readonly<Record<BeaconTier, StandardMaterial>>;

  // Dynamic world collections reconciled with ArkSnapshot
  private readonly resourceBatches = new Map<ResourceBatchKey, ResourceNodeBatch>();
  private readonly nodeVisuals = new Map<string, ResourceNodeVisual>();
  private readonly structureVisuals = new Map<string, StructureVisual>();
  private readonly beaconVisuals = new Map<string, BeaconVisual>();
  private readonly explorerNoteVisuals = new Map<string, ExplorerNoteVisual>();
  private readonly seenStructureIds = new Set<string>();
  private lastNodesRef: readonly ResourceNodeSnapshot[] | null = null;
  private activeShakingCount = 0;

  // Death beacon & structure placement ghost (all 11 StructureKinds)
  private readonly deathBeaconRoot: TransformNode;
  private readonly deathBeaconDiamond: Mesh;
  private readonly placementRoot: TransformNode;
  private readonly placementGhostMat: StandardMaterial;
  private readonly placementGhosts: Readonly<Record<StructureKind, Mesh>>;

  private lastWorldRevision = -1;
  private lastLightingMinute = -1;
  private lastWeather: WeatherKind = "clear";
  private lastSunVisible = 1;
  private lastMoonVisible = 0;
  private lastSunEnabled: boolean | null = null;
  private lastMoonEnabled: boolean | null = null;
  private lastStarsEnabled: boolean | null = null;
  private lastRainEnabled = false;
  private lastCampfireParticlesEnabled = false;
  private lastDeathBeaconActive = false;
  private lastPlacementKind: StructureKind | null = null;
  private lastPlacementColorMode: "invalid" | "valid" | "snapped" | null = null;
  private lastPlacementYawInputX = Number.NaN;
  private lastPlacementYawInputZ = Number.NaN;
  private lastPlacementYawRaw = Number.NaN;
  private lastPlacementStructuresRef: readonly StructureSnapshot[] | null = null;
  private lastPlacementResolvedYaw = 0;
  private modelsUpgraded = false;
  private disposed = false;

  constructor(scene: Scene, catalog: ArkModelCatalog) {
    this.scene = scene;
    this.catalog = catalog;
    this.worldRoot = new TransformNode("ark-world-root", scene);

    // Procedural IBL environment texture so PBR metals & structures never render pitch-black
    this.environmentTex = createIslandEnvironmentIbl(scene);
    scene.environmentTexture = this.environmentTex;
    scene.environmentIntensity = 0.72;

    // Fog & clear color initialized to tropical morning
    scene.fogMode = Scene.FOGMODE_LINEAR;
    scene.fogStart = 68;
    scene.fogEnd = 245;
    scene.fogColor = Color3.FromHexString("#96cdf0");
    scene.clearColor = new Color4(0.196, 0.471, 0.812, 1);

    // 1. Hemispheric Sky/Ground Light (always active)
    this.hemiLight = new HemisphericLight("ark-hemi", new Vector3(0.1, 1, 0.1), scene);
    this.hemiLight.intensity = 0.54;

    // 2. Directional Sun / Moon Light (always active, with tight player-centered shadow frustum)
    this.sunLight = new DirectionalLight(
      "ark-sun",
      new Vector3(-0.54, -0.72, -0.44).normalize(),
      scene,
    );
    this.sunLight.intensity = 1.44;
    this.sunLight.shadowMinZ = 1;
    this.sunLight.shadowMaxZ = 120;
    this.sunLight.autoCalcShadowZBounds = false;
    this.sunLight.autoUpdateExtends = false;
    this.sunLight.shadowOrthoScale = 0;
    this.sunLight.orthoLeft = -SHADOW_ORTHO_HALF;
    this.sunLight.orthoRight = SHADOW_ORTHO_HALF;
    this.sunLight.orthoTop = SHADOW_ORTHO_HALF;
    this.sunLight.orthoBottom = -SHADOW_ORTHO_HALF;
    this.sunLight.position.set(30, 56, -40);

    // Create 1024x1024 PCF directional ShadowGenerator only on real WebGL2 engines (skipped safely in NullEngine)
    if (canUseWebGlEnvironment(scene)) {
      const sg = new ShadowGenerator(SHADOW_MAP_SIZE, this.sunLight);
      sg.usePercentageCloserFiltering = true;
      sg.filteringQuality = ShadowGenerator.QUALITY_LOW;
      sg.bias = 0.0008;
      sg.normalBias = 0.025;
      sg.darkness = 0.16;
      this.shadowGenerator = sg;
    }

    // 3. Dynamic Campfire / Forge PointLight (disabled unless lit fire within 30m, clamped <= 1.68)
    this.campfireLight = new PointLight("ark-campfire-light", new Vector3(0, 2, 0), scene);
    this.campfireLight.diffuse = COLOR_CAMPFIRE_LIGHT.clone();
    this.campfireLight.specular = COLOR_CAMPFIRE_SPEC.clone();
    this.campfireLight.range = CAMPFIRE_LIGHT_RANGE;
    this.campfireLight.intensity = CAMPFIRE_NIGHT_BASE_INTENSITY;
    this.campfireLight.setEnabled(false);

    // 4. Dynamic Held Torch PointLight (disabled unless player holds Torch on land, clamped <= 1.18)
    this.torchLight = new PointLight("ark-torch-light", new Vector3(0, 2, 0), scene);
    this.torchLight.diffuse = COLOR_TORCH_LIGHT.clone();
    this.torchLight.specular = COLOR_TORCH_SPEC.clone();
    this.torchLight.range = TORCH_LIGHT_RANGE;
    this.torchLight.intensity = TORCH_NIGHT_BASE_INTENSITY;
    this.torchLight.setEnabled(false);

    // Sky dome, horizon haze band, starfield, sun/moon discs, smooth drifting ThinInstance clouds
    const sky = this.buildSkyAndClouds();
    this.skyDomeMat = sky.skyDomeMat;
    this.horizonBandMat = sky.horizonBandMat;
    this.cloudMat = sky.cloudMat;
    this.cloudMesh = sky.cloudMesh;
    this.starfieldMat = sky.starfieldMat;
    this.starfieldMesh = sky.starfieldMesh;
    this.sunDiscMesh = sky.sunDisc;
    this.moonDiscMesh = sky.moonDisc;

    // Static unindexed Island terrain (receives directional shadows) + animated ocean + organic shore foam
    this.terrainMat = this.buildIslandTerrain();
    const ocean = this.buildOceanAndSeabed();
    this.waterMat = ocean.waterMat;
    this.waterRippleTex = ocean.waterRippleTex;
    this.shoreFoamMat = ocean.shoreFoamMat;
    this.shoreFoamTex = ocean.shoreFoamTex;

    // Underwater immersion terrain-draped caustic mesh & forward rising breath bubbles
    const underwater = this.buildUnderwaterVisuals();
    this.underwaterCausticsMesh = underwater.causticsMesh;
    this.underwaterCausticsTex = underwater.causticsTex;
    this.underwaterCausticPositions = underwater.causticPositions;
    this.underwaterBubblesRoot = underwater.bubblesRoot;
    this.underwaterBubblesMesh = underwater.bubblesMesh;
    this.underwaterBubbleMatrices = underwater.bubbleMatrices;

    // Horizon landmarks: smooth volcanic peak + distant Red & Blue Obelisks + soaring Pteranodons + Artifact Cave
    this.buildDistantVolcanicPeak();
    this.buildDistantObelisks();
    this.buildSoaringPteranodons();
    this.artifactCaveCrystal = this.buildArtifactCave();

    // Deterministic ThinInstance ground clutter (beach pebbles + natural olive grass/fern tufts)
    this.buildThinInstanceGroundCover();

    // Shared grounded contact shadow ThinInstance mesh
    const shadows = this.buildPropShadowBatch();
    this.propShadowsMesh = shadows.mesh;
    this.propShadowMatrices = shadows.matrices;

    // Rain weather streak volume & campfire ember/smoke pool
    const rain = this.buildRainVolume();
    this.rainRoot = rain.root;
    this.rainLayerA = rain.layerA;
    this.rainLayerB = rain.layerB;

    const firePoolTex = createRadialSoftTexture(
      scene,
      "ark-fire-pool-tex",
      255,
      138,
      44,
      0.42,
      1.75,
    );
    this.textures.push(firePoolTex);
    this.firePoolMat = this.createEmissiveMat("ark-fire-pool-mat", "#ff8c2a", false, 0.78);
    this.firePoolMat.opacityTexture = firePoolTex;
    this.firePoolMat.zOffset = -1;

    const campfireParticles = this.buildCampfireParticlePool();
    this.campfireParticlesRoot = campfireParticles.root;
    this.campfireEmbersMesh = campfireParticles.embersMesh;
    this.campfireEmberMatrices = campfireParticles.emberMatrices;

    // Disposable fallback materials (purged once compiled .glb models load)
    this.palmFallbackTrunkMat = this.createFallbackLitMat("ark-palm-fb-trunk", "#6e5840", 4);
    this.palmFallbackCrownMat = this.createFallbackLitMat("ark-palm-fb-crown", "#4d7c2b", 4);
    this.jungleFallbackTrunkMat = this.createFallbackLitMat("ark-jungle-fb-trunk", "#4d3d2c", 4);
    this.jungleFallbackCrownMat = this.createFallbackLitMat("ark-jungle-fb-crown", "#2b4d1d", 4);
    this.campfireFallbackStoneMat = this.createFallbackLitMat("ark-camp-fb-stone", "#5b6268", 4);
    this.campfireFallbackWoodMat = this.createFallbackLitMat("ark-camp-fb-wood", "#4a3322", 4);
    this.campfireFlameMat = this.createFallbackEmissiveMat("ark-camp-flame", "#ff9a2e", false);
    this.hutFallbackTimberMat = this.createFallbackLitMat("ark-hut-fb-timber", "#6e4b2f", 4);
    this.hutFallbackThatchMat = this.createFallbackLitMat("ark-hut-fb-thatch", "#b8985a", 4);
    this.storageBoxWoodMat = this.createFallbackLitMat("ark-storage-box-wood", "#825b38", 4);
    this.storageBoxIronMat = this.createFallbackLitMat("ark-storage-box-iron", "#353c42", 4);
    this.beaconFallbackHullMat = this.createFallbackLitMat("ark-beacon-fb-hull", "#25313d", 4);
    this.stationFallbackStoneMat = this.createFallbackLitMat("ark-station-fb-stone", "#636c74", 4);
    this.stationFallbackMetalMat = this.createFallbackLitMat("ark-station-fb-metal", "#4b5561", 4);
    this.stationFallbackEmberMat = this.createFallbackEmissiveMat(
      "ark-station-fb-ember",
      "#ff781c",
      false,
    );
    this.explorerNoteFallbackStoneMat = this.createFallbackLitMat(
      "ark-note-fb-stone",
      "#747b80",
      4,
    );

    // Permanent modular base building materials (unfrozen 4-light so campfire & torch illuminate walls)
    const woodGrainTex = createWoodGrainTexture(scene);
    this.textures.push(woodGrainTex);
    const thatchTierMat = this.createLitMat("ark-modular-thatch-mat", "#b59458", 4, false);
    const woodTierMat = this.createLitMat("ark-modular-wood-mat", "#8c613b", 4, false);
    woodTierMat.diffuseTexture = woodGrainTex;
    const stoneTierMat = this.createLitMat("ark-modular-stone-mat", "#747e87", 4, false);
    this.modularTierMats = {
      thatch: thatchTierMat,
      wood: woodTierMat,
      stone: stoneTierMat,
    };
    this.modularTrimMat = this.createLitMat("ark-modular-trim-mat", "#5d3e24", 4, false);
    this.modularTrimMat.diffuseTexture = woodGrainTex;
    this.modularDoorMat = this.createLitMat("ark-modular-door-mat", "#7f5532", 4, false);
    this.modularDoorMat.diffuseTexture = woodGrainTex;

    this.explorerNoteAuraMat = this.createEmissiveMat("ark-note-aura-mat", "#4fe8ff", true, 0.24);

    this.beaconTierMats = {
      white: this.createEmissiveMat("ark-beacon-white", SUPPLY_BEACON_COLORS.white, true, 0.28),
      green: this.createEmissiveMat("ark-beacon-green", SUPPLY_BEACON_COLORS.green, true, 0.3),
      blue: this.createEmissiveMat("ark-beacon-blue", SUPPLY_BEACON_COLORS.blue, true, 0.3),
      gold: this.createEmissiveMat("ark-beacon-gold", SUPPLY_BEACON_COLORS.gold, true, 0.32),
    };

    // Instanced resource prototypes (including Highland metal-node & seabed silica-pearl)
    const protos = this.buildResourcePrototypes();
    this.boulderProto = protos.boulderProto;
    this.bushFoliageProto = protos.bushFoliageProto;
    this.bushBerryProto = protos.bushBerryProto;
    this.beachStoneProto = protos.beachStoneProto;
    this.metalRockProto = protos.metalRockProto;
    this.metalVeinProto = protos.metalVeinProto;
    this.pearlShellProto = protos.pearlShellProto;
    this.pearlCoreProto = protos.pearlCoreProto;

    // Towering Alien Obelisk landmark on northern plateau
    const obelisk = this.buildObeliskLandmark();
    this.obeliskRoot = obelisk.root;
    this.obeliskTerminalRing = obelisk.terminalRing;

    // Reusable Death Beacon shaft + grounded leather survivor backpack
    const death = this.buildDeathBeacon();
    this.deathBeaconRoot = death.root;
    this.deathBeaconDiamond = death.diamond;

    // Reusable Structure Placement Ghost (all 11 structure kinds)
    const ghost = this.buildPlacementGhost();
    this.placementRoot = ghost.root;
    this.placementGhostMat = ghost.mat;
    this.placementGhosts = ghost.ghosts;

    // Apply default morning lighting
    this.applyDayNightLighting(510, "clear", 0);
  }

  private addStaticShadowCaster(mesh: AbstractMesh): void {
    if (this.disposed || mesh.isDisposed() || this.staticShadowCasters.has(mesh)) {
      return;
    }
    this.staticShadowCasters.add(mesh);
    if (this.shadowGenerator) {
      this.shadowGenerator.addShadowCaster(mesh, false);
    }
  }

  private removeStaticShadowCaster(mesh: AbstractMesh): void {
    if (!this.staticShadowCasters.delete(mesh)) {
      return;
    }
    if (this.shadowGenerator) {
      this.shadowGenerator.removeShadowCaster(mesh, true);
    }
  }

  private isDynamicCasterWithinRange(mesh: AbstractMesh, refX: number, refZ: number): boolean {
    if (mesh.isDisposed() || !mesh.isEnabled(true)) {
      return false;
    }
    if (!mesh.isWorldMatrixFrozen) {
      const p1 = mesh.parent;
      const p2 = p1?.parent ?? null;
      const p3 = p2?.parent ?? null;
      if (p3 && (!(p3 instanceof TransformNode) || !p3.isWorldMatrixFrozen)) {
        p3.computeWorldMatrix(true);
      }
      if (p2 && (!(p2 instanceof TransformNode) || !p2.isWorldMatrixFrozen)) {
        p2.computeWorldMatrix(true);
      }
      if (p1 && (!(p1 instanceof TransformNode) || !p1.isWorldMatrixFrozen)) {
        p1.computeWorldMatrix(true);
      }
      mesh.computeWorldMatrix(true);
    }
    const absPos = mesh.getAbsolutePosition();
    const dx = absPos.x - refX;
    const dz = absPos.z - refZ;
    return dx * dx + dz * dz <= SHADOW_CASTER_MAX_DIST_SQ;
  }

  private activateDynamicShadowCaster(mesh: AbstractMesh): void {
    if (this.activeDynamicShadowCasters.has(mesh)) {
      return;
    }
    this.activeDynamicShadowCasters.add(mesh);
    if (this.shadowGenerator) {
      this.shadowGenerator.addShadowCaster(mesh, mesh.getTotalVertices() === 0);
    }
  }

  private deactivateDynamicShadowCaster(mesh: AbstractMesh): void {
    if (!this.activeDynamicShadowCasters.delete(mesh)) {
      return;
    }
    if (this.shadowGenerator) {
      this.shadowGenerator.removeShadowCaster(mesh, true);
    }
  }

  private syncShadowCasterProximity(
    playerX: number,
    playerZ: number,
    elapsedSeconds: number,
  ): void {
    const dxAnchor = playerX - this.lastShadowFilterX;
    const dzAnchor = playerZ - this.lastShadowFilterZ;
    const movedEnough =
      Number.isNaN(this.lastShadowFilterX) ||
      Number.isNaN(this.lastShadowFilterZ) ||
      dxAnchor * dxAnchor + dzAnchor * dzAnchor >= 4;
    const elapsedEnough = elapsedSeconds - this.lastShadowFilterTime >= SHADOW_FILTER_INTERVAL_SEC;

    if (!this.shadowCastersDirty && !movedEnough && !elapsedEnough) {
      return;
    }
    this.shadowCastersDirty = false;
    this.lastShadowFilterX = playerX;
    this.lastShadowFilterZ = playerZ;
    this.lastShadowFilterTime = elapsedSeconds;

    // Pass 1: prune disposed casters and deactivate casters beyond 50m or disabled
    for (const mesh of this.shadowCasters) {
      if (mesh.isDisposed()) {
        this.shadowCasters.delete(mesh);
        this.deactivateDynamicShadowCaster(mesh);
        continue;
      }
      if (
        this.activeDynamicShadowCasters.has(mesh) &&
        !this.isDynamicCasterWithinRange(mesh, playerX, playerZ)
      ) {
        this.deactivateDynamicShadowCaster(mesh);
      }
    }

    // Pass 2: activate in-range casters up to MAX_SHADOW_CASTERS cap
    for (const mesh of this.shadowCasters) {
      if (this.activeDynamicShadowCasters.size >= MAX_SHADOW_CASTERS) {
        break;
      }
      if (this.activeDynamicShadowCasters.has(mesh)) {
        continue;
      }
      if (this.isDynamicCasterWithinRange(mesh, playerX, playerZ)) {
        this.activateDynamicShadowCaster(mesh);
      }
    }
  }

  addShadowCaster(mesh: AbstractMesh): void {
    if (this.disposed || mesh.isDisposed() || this.shadowCasters.has(mesh)) {
      return;
    }
    this.shadowCasters.add(mesh);
    this.shadowCastersDirty = true;
    if (
      !Number.isNaN(this.lastShadowFilterX) &&
      !Number.isNaN(this.lastShadowFilterZ) &&
      this.activeDynamicShadowCasters.size < MAX_SHADOW_CASTERS &&
      this.isDynamicCasterWithinRange(mesh, this.lastShadowFilterX, this.lastShadowFilterZ)
    ) {
      this.activateDynamicShadowCaster(mesh);
    }
  }

  removeShadowCaster(mesh: AbstractMesh): void {
    if (!this.shadowCasters.delete(mesh)) {
      return;
    }
    this.deactivateDynamicShadowCaster(mesh);
    this.shadowCastersDirty = true;
  }

  getActiveShadowCasterCount(): number {
    return this.staticShadowCasters.size + this.activeDynamicShadowCasters.size;
  }

  getActiveDynamicShadowCasterCount(): number {
    return this.activeDynamicShadowCasters.size;
  }

  getStaticShadowCasterCount(): number {
    return this.staticShadowCasters.size;
  }

  isShadowCasterActive(mesh: AbstractMesh): boolean {
    return this.activeDynamicShadowCasters.has(mesh) || this.staticShadowCasters.has(mesh);
  }

  hasShadowGenerator(): boolean {
    return this.shadowGenerator !== null;
  }

  isUnderwaterVisualActive(): boolean {
    return this.underwaterVisualActive;
  }

  getPointLightToggleGeneration(): number {
    return this.pointLightToggleGeneration;
  }

  getActiveLightCount(): number {
    let count = 0;
    if (this.hemiLight.isEnabled()) count += 1;
    if (this.sunLight.isEnabled()) count += 1;
    if (this.campfireLight.isEnabled()) count += 1;
    if (this.torchLight.isEnabled()) count += 1;
    return count;
  }

  isCampfireLightEnabled(): boolean {
    return this.campfireLight.isEnabled();
  }

  isTorchLightEnabled(): boolean {
    return this.torchLight.isEnabled();
  }

  getResourceNodeCount(): number {
    return this.nodeVisuals.size;
  }

  getStructureCount(): number {
    return this.structureVisuals.size;
  }

  getBeaconCount(): number {
    return this.beaconVisuals.size;
  }

  /**
   * Upgrades procedural fallback meshes (Obelisk, Palm/Jungle Trees, Boulders, Berry Bushes,
   * Campfires, Thatch Huts, Storage Boxes, Supply Beacons) to compiled `.glb` instances once
   * `ArkModelCatalog` finishes loading.
   */
  rebuildFromModels(): void {
    if (this.disposed) {
      return;
    }

    // 1. Upgrade Alien Obelisk
    if (!this.obeliskUsingCompiled && this.catalog.isLoaded("alien-obelisk")) {
      const inst = this.catalog.instantiate("alien-obelisk", {
        namePrefix: "ark-obelisk-glb",
        freezeWorldMatrix: false,
      });
      if (inst) {
        inst.root.parent = this.obeliskRoot;
        inst.root.position.set(0, 0, 0);
        inst.freeze();
        this.obeliskInstance = inst;
        this.obeliskUsingCompiled = true;
        for (const fb of this.obeliskFallbacks) {
          fb.dispose();
        }
        this.obeliskFallbacks = [];
        for (const mat of this.fallbackMaterials) {
          mat.dispose();
        }
        this.fallbackMaterials.length = 0;
      }
    }

    // 2. Upgrade Resource Node ThinInstance Batches (palm-tree, jungle-tree, island-boulder, berry-bush)
    const upgradeKeys = [
      "palm-tree",
      "jungle-tree",
      "island-boulder",
      "berry-bush",
    ] as const satisfies readonly (ResourceBatchKey & ArkModelId)[];
    for (const key of upgradeKeys) {
      if (!this.catalog.isLoaded(key)) {
        continue;
      }
      const existing = this.resourceBatches.get(key);
      if (existing && existing.usingCompiled) {
        continue;
      }
      this.upgradeResourceBatch(key, key);
    }
    this.lastNodesRef = null;

    // 3. Upgrade existing placed Structures
    for (const st of this.structureVisuals.values()) {
      const modelId = getStructureModelId(st.kind);
      if (st.usingCompiled || !modelId || !this.catalog.isLoaded(modelId)) {
        continue;
      }
      this.upgradeStructureVisual(st);
    }

    // 4. Upgrade existing Supply Beacons
    if (this.catalog.isLoaded("supply-beacon")) {
      for (const beacon of this.beaconVisuals.values()) {
        if (beacon.usingCompiled) {
          continue;
        }
        const inst = this.catalog.instantiate("supply-beacon", {
          namePrefix: `ark-${beacon.id}`,
        });
        if (!inst) {
          continue;
        }
        for (const fb of beacon.fallbackMeshes) {
          fb.dispose();
        }
        beacon.fallbackMeshes = [];
        inst.root.parent = beacon.podAnchor;
        inst.root.position.set(0, 0, 0);
        beacon.instance = inst;
        beacon.usingCompiled = true;
      }
    }

    // 4b. Upgrade existing Explorer Note ruin chests
    if (this.catalog.isLoaded("explorer-note")) {
      for (const note of this.explorerNoteVisuals.values()) {
        if (!note.usingCompiled) {
          this.upgradeExplorerNoteVisual(note);
        }
      }
    }

    // 5. Purge unused procedural fallback prototypes & materials once compiled .glb models replace them
    this.disposeUpgradedFallbackResources();

    // 6. Resync active dynamic lights onto all newly loaded AssetContainer source meshes
    this.catalog.resyncContainerLights();

    if (this.catalog.areModelsReady() && this.catalog.getLoadedCount() > 0) {
      this.modelsUpgraded = true;
    }
  }

  private disposeUpgradedFallbackResources(): void {
    const palmLoaded = this.catalog.isLoaded("palm-tree");
    const jungleLoaded = this.catalog.isLoaded("jungle-tree");
    const boulderLoaded = this.catalog.isLoaded("island-boulder");
    const bushLoaded = this.catalog.isLoaded("berry-bush");
    const campfireLoaded = this.catalog.isLoaded("campfire");
    const hutLoaded = this.catalog.isLoaded("thatch-hut");
    const woodShelterLoaded = this.catalog.isLoaded("wood-shelter");
    const boxLoaded = this.catalog.isLoaded("storage-box");
    const beaconLoaded = this.catalog.isLoaded("supply-beacon");
    const stationsLoaded =
      this.catalog.isLoaded("mortar-pestle") &&
      this.catalog.isLoaded("refining-forge") &&
      this.catalog.isLoaded("smithy");
    const noteLoaded = this.catalog.isLoaded("explorer-note");

    if (palmLoaded && this.palmFallbackTrunkMat) {
      this.palmFallbackTrunkMat.dispose();
      this.palmFallbackTrunkMat = null;
    }
    if (palmLoaded && jungleLoaded && this.palmFallbackCrownMat) {
      this.palmFallbackCrownMat.dispose();
      this.palmFallbackCrownMat = null;
    }
    if (jungleLoaded && this.jungleFallbackTrunkMat) {
      this.jungleFallbackTrunkMat.dispose();
      this.jungleFallbackTrunkMat = null;
    }
    if (jungleLoaded && this.jungleFallbackCrownMat) {
      this.jungleFallbackCrownMat.dispose();
      this.jungleFallbackCrownMat = null;
    }
    if (boulderLoaded) {
      if (this.boulderProto) {
        this.boulderProto.dispose();
        this.boulderProto = null;
      }
      if (this.boulderFallbackMat) {
        this.boulderFallbackMat.dispose();
        this.boulderFallbackMat = null;
      }
    }
    if (bushLoaded) {
      if (this.bushFoliageProto) {
        this.bushFoliageProto.dispose();
        this.bushFoliageProto = null;
      }
      if (this.bushBerryProto) {
        this.bushBerryProto.dispose();
        this.bushBerryProto = null;
      }
      if (this.bushFallbackMat) {
        this.bushFallbackMat.dispose();
        this.bushFallbackMat = null;
      }
      if (this.berryFallbackMat) {
        this.berryFallbackMat.dispose();
        this.berryFallbackMat = null;
      }
    }
    if (campfireLoaded) {
      if (this.campfireFallbackStoneMat) {
        this.campfireFallbackStoneMat.dispose();
        this.campfireFallbackStoneMat = null;
      }
      if (this.campfireFallbackWoodMat) {
        this.campfireFallbackWoodMat.dispose();
        this.campfireFallbackWoodMat = null;
      }
      if (this.campfireFlameMat) {
        this.campfireFlameMat.dispose();
        this.campfireFlameMat = null;
      }
    }
    if (hutLoaded && woodShelterLoaded) {
      if (this.hutFallbackTimberMat) {
        this.hutFallbackTimberMat.dispose();
        this.hutFallbackTimberMat = null;
      }
      if (this.hutFallbackThatchMat) {
        this.hutFallbackThatchMat.dispose();
        this.hutFallbackThatchMat = null;
      }
    }
    if (boxLoaded) {
      if (this.storageBoxWoodMat) {
        this.storageBoxWoodMat.dispose();
        this.storageBoxWoodMat = null;
      }
      if (this.storageBoxIronMat) {
        this.storageBoxIronMat.dispose();
        this.storageBoxIronMat = null;
      }
    }
    if (beaconLoaded && this.beaconFallbackHullMat) {
      this.beaconFallbackHullMat.dispose();
      this.beaconFallbackHullMat = null;
    }
    if (stationsLoaded) {
      if (this.stationFallbackStoneMat) {
        this.stationFallbackStoneMat.dispose();
        this.stationFallbackStoneMat = null;
      }
      if (this.stationFallbackMetalMat) {
        this.stationFallbackMetalMat.dispose();
        this.stationFallbackMetalMat = null;
      }
      if (this.stationFallbackEmberMat) {
        this.stationFallbackEmberMat.dispose();
        this.stationFallbackEmberMat = null;
      }
    }
    if (noteLoaded && this.explorerNoteFallbackStoneMat) {
      this.explorerNoteFallbackStoneMat.dispose();
      this.explorerNoteFallbackStoneMat = null;
    }
  }

  /**
   * Synchronizes the 3D Island with the current simulation snapshot using zero per-frame allocations.
   */
  sync(snapshot: ArkSnapshot, elapsedSeconds: number): void {
    if (this.disposed) {
      return;
    }

    if (snapshot.worldRevision !== this.lastWorldRevision) {
      this.resetDynamicWorld(snapshot.worldRevision);
    }

    if (
      !this.modelsUpgraded &&
      this.catalog.areModelsReady() &&
      this.catalog.getLoadedCount() > 0
    ) {
      this.rebuildFromModels();
    }

    // 1. Atmosphere: Underwater teal immersion OR 24-hour Day–Night + Weather + Storm Lightning
    this.syncAtmosphereAndUnderwater(snapshot, elapsedSeconds);

    // 1b. Update player-centered snapped directional shadow frustum
    this.updateSunShadowFrustum(snapshot.player);

    // 2. Animate sky elements: drifting clouds, twinkling stars, ocean ripples, shore foam, volcano smoke, Pteranodons
    this.cloudMesh.rotation.y = elapsedSeconds * 0.0065;
    if (this.lastStarsEnabled && !this.underwaterVisualActive) {
      const baseStarAlpha = clamp01((this.lastMoonVisible - 0.12) * 1.15);
      this.starfieldMat.alpha = baseStarAlpha * (0.82 + Math.sin(elapsedSeconds * 2.1) * 0.18);
    }

    this.waterRippleTex.uOffset = (elapsedSeconds * 0.022) % 1;
    this.waterRippleTex.vOffset =
      (elapsedSeconds * 0.015 + Math.sin(elapsedSeconds * 0.4) * 0.008) % 1;
    this.shoreFoamTex.uOffset = (elapsedSeconds * 0.014) % 1;
    this.shoreFoamTex.vOffset = Math.sin(elapsedSeconds * 1.1) * 0.035;
    const foamNightScale = 1 - this.lastMoonVisible * 0.42;
    this.shoreFoamMat.alpha = (0.9 + Math.sin(elapsedSeconds * 1.45) * 0.06) * foamNightScale;

    this.animateVolcanoAndPteranodons(elapsedSeconds);
    this.syncWeatherVfx(snapshot, elapsedSeconds);

    // 3. Animate Obelisk rotating cyan energy rings & terminal pulse
    for (let i = 0; i < this.obeliskRingMeshes.length; i += 1) {
      const ring = this.obeliskRingMeshes[i];
      if (!ring) {
        continue;
      }
      const dir = i % 2 === 0 ? 1 : -1;
      ring.rotation.y = elapsedSeconds * (0.45 + i * 0.18) * dir;
      ring.rotation.x = Math.sin(elapsedSeconds * 0.65 + i * 1.4) * 0.16;
    }
    const pulseScale = 1 + Math.sin(elapsedSeconds * 2.6) * 0.08;
    this.obeliskTerminalRing.scaling.set(pulseScale, pulseScale, pulseScale);

    // 4. Reconcile & update resource nodes (frozen when idle, unfrozen only while shaking)
    this.syncResourceNodes(snapshot.nodes, elapsedSeconds);

    // 5. Reconcile & update placed structures + nearest campfire/forge point light & rising embers/smoke
    this.syncStructuresAndCampfireLight(snapshot.structures, snapshot.player, elapsedSeconds);

    // 5b. Filter dynamic shadow casters to <= 50m around player (saving out-of-frustum shadow draw calls)
    this.syncShadowCasterProximity(snapshot.player.x, snapshot.player.z, elapsedSeconds);

    // 6. Refresh ThinInstance contact shadows only when nodes or structures changed
    if (this.propShadowsDirty) {
      this.rebuildPropShadowMatrices();
    }

    // 7. Update held Torch point light (only enabled when holding Torch on foot & above water)
    this.syncTorchLight(snapshot, elapsedSeconds);

    // 8. Reconcile & animate descending Supply Beacons, Explorer Notes & Artifact Cave pedestal
    this.syncBeacons(snapshot.beacons, elapsedSeconds);
    this.syncExplorerNotes(snapshot.explorerNotes, elapsedSeconds);
    this.syncArtifactCave(snapshot.artifactCave, elapsedSeconds);

    // 9. Update Death Beacon + dropped backpack
    const deathActive = snapshot.deathBeacon.active;
    if (deathActive !== this.lastDeathBeaconActive) {
      this.deathBeaconRoot.setEnabled(deathActive);
      this.lastDeathBeaconActive = deathActive;
    }
    if (deathActive) {
      this.deathBeaconRoot.position.set(
        snapshot.deathBeacon.x,
        snapshot.deathBeacon.y,
        snapshot.deathBeacon.z,
      );
      this.deathBeaconDiamond.rotation.y = elapsedSeconds * 2.2;
      this.deathBeaconDiamond.position.y = 2.4 + Math.sin(elapsedSeconds * 3.1) * 0.35;
    }

    // 10. Update rotatable & snapped Structure Placement Ghost
    this.syncPlacementGhost(snapshot);
  }

  private createLitMat(
    name: string,
    hex: string,
    maxLights: number,
    freeze = maxLights <= 2,
  ): StandardMaterial {
    const mat = new StandardMaterial(name, this.scene);
    mat.diffuseColor = Color3.FromHexString(hex);
    mat.specularColor = COLOR_LOW_SPEC.clone();
    mat.specularPower = 18;
    mat.maxSimultaneousLights = maxLights;
    // Never freeze 4-light materials while dynamic PointLights (campfire/torch) are initially disabled,
    // otherwise Babylon permanently compiles their shaders without point-light uniforms.
    if (freeze && maxLights <= 2) {
      mat.freeze();
    }
    this.materials.push(mat);
    return mat;
  }

  private createFallbackLitMat(name: string, hex: string, maxLights: number): StandardMaterial {
    const mat = new StandardMaterial(name, this.scene);
    mat.diffuseColor = Color3.FromHexString(hex);
    mat.specularColor = COLOR_LOW_SPEC.clone();
    mat.specularPower = 18;
    mat.maxSimultaneousLights = maxLights;
    if (maxLights <= 2) {
      mat.freeze();
    }
    return mat;
  }

  private createFallbackEmissiveMat(name: string, hex: string, freeze = true): StandardMaterial {
    const mat = new StandardMaterial(name, this.scene);
    mat.disableLighting = true;
    mat.diffuseColor = COLOR_BLACK.clone();
    mat.specularColor = COLOR_BLACK.clone();
    mat.emissiveColor = Color3.FromHexString(hex);
    if (freeze) {
      mat.freeze();
    }
    return mat;
  }

  private createEmissiveMat(
    name: string,
    hex: string,
    freeze = true,
    alpha = 1,
    fogEnabled = true,
  ): StandardMaterial {
    const mat = new StandardMaterial(name, this.scene);
    mat.disableLighting = true;
    mat.diffuseColor = COLOR_BLACK.clone();
    mat.specularColor = COLOR_BLACK.clone();
    mat.emissiveColor = Color3.FromHexString(hex);
    mat.fogEnabled = fogEnabled;
    if (alpha < 1) {
      mat.alpha = alpha;
      mat.backFaceCulling = false;
    }
    if (freeze) {
      mat.freeze();
    }
    this.materials.push(mat);
    return mat;
  }

  private buildSkyAndClouds(): {
    readonly skyDomeMat: StandardMaterial;
    readonly horizonBandMat: StandardMaterial;
    readonly cloudMat: StandardMaterial;
    readonly cloudMesh: Mesh;
    readonly starfieldMat: StandardMaterial;
    readonly starfieldMesh: Mesh;
    readonly sunDisc: Mesh;
    readonly moonDisc: Mesh;
  } {
    const skyDomeMat = this.createEmissiveMat("ark-sky-dome-mat", "#3278cf", false, 1, false);
    skyDomeMat.backFaceCulling = false;

    const skyDome = CreateSphere("ark-sky-dome", { diameter: 380, segments: 14 }, this.scene);
    skyDome.material = skyDomeMat;
    skyDome.isPickable = false;
    skyDome.parent = this.worldRoot;
    skyDome.computeWorldMatrix(true);
    skyDome.freezeWorldMatrix();
    this.staticMeshes.push(skyDome);

    // Smooth vertical horizon-to-zenith gradient texture (eliminates hard sky-dome seam)
    const gradRows = 64;
    const gradData = new Uint8Array(gradRows * 4);
    for (let row = 0; row < gradRows; row += 1) {
      const v = row / (gradRows - 1);
      const fade = v <= 0.22 ? 1 : Math.pow(Math.max(0, 1 - (v - 0.22) / 0.78), 2.1);
      const alphaByte = Math.round(fade * 224);
      const idx = row * 4;
      gradData[idx] = 255;
      gradData[idx + 1] = 255;
      gradData[idx + 2] = 255;
      gradData[idx + 3] = alphaByte;
    }
    const horizonOpacityTex = RawTexture.CreateRGBATexture(
      gradData,
      1,
      gradRows,
      this.scene,
      false,
      false,
    );
    horizonOpacityTex.name = "ark-horizon-gradient-tex";
    horizonOpacityTex.hasAlpha = true;
    horizonOpacityTex.wrapU = RawTexture.CLAMP_ADDRESSMODE;
    horizonOpacityTex.wrapV = RawTexture.CLAMP_ADDRESSMODE;
    this.textures.push(horizonOpacityTex);

    const horizonBandMat = this.createEmissiveMat(
      "ark-horizon-band-mat",
      "#9ed4f7",
      false,
      0.99,
      false,
    );
    horizonBandMat.opacityTexture = horizonOpacityTex;
    const horizonBand = CreateCylinder(
      "ark-horizon-band",
      { height: 140, diameterTop: 344, diameterBottom: 344, tessellation: 24, cap: Mesh.NO_CAP },
      this.scene,
    );
    horizonBand.position.y = 40;
    horizonBand.material = horizonBandMat;
    horizonBand.isPickable = false;
    horizonBand.parent = this.worldRoot;
    horizonBand.computeWorldMatrix(true);
    horizonBand.freezeWorldMatrix();
    this.staticMeshes.push(horizonBand);

    // Twinkling night starfield dome (160 ThinInstance stars in 1 draw call, disabled during daytime)
    const starfieldMat = this.createEmissiveMat("ark-starfield-mat", "#e2f0ff", false, 0.9, false);
    const starfieldMesh = CreateIcoSphere(
      "ark-starfield",
      { radius: 0.42, subdivisions: 0, flat: true },
      this.scene,
    );
    starfieldMesh.material = starfieldMat;
    starfieldMesh.isPickable = false;
    starfieldMesh.parent = this.worldRoot;

    const starCount = 160;
    const starBuf = new Float32Array(starCount * 16);
    const starRng = createSeededRng(0x53544152);
    for (let i = 0; i < starCount; i += 1) {
      const azimuth = starRng() * Math.PI * 2;
      const elev = 0.16 + starRng() * 1.25; // upper dome well above horizon
      const dist = 166 + starRng() * 8;
      const cosE = Math.cos(elev);
      const sx = Math.cos(azimuth) * cosE * dist;
      const sy = Math.sin(elev) * dist;
      const sz = Math.sin(azimuth) * cosE * dist;
      const size = 0.55 + starRng() * 1.25;
      writeTrsToBuffer(starBuf, i, sx, sy, sz, 0, azimuth, 0, size, size, size);
    }
    starfieldMesh.thinInstanceSetBuffer("matrix", starBuf, 16, true);
    starfieldMesh.thinInstanceRefreshBoundingInfo(false);
    starfieldMesh.computeWorldMatrix(true);
    starfieldMesh.freezeWorldMatrix();
    starfieldMesh.setEnabled(false);
    this.staticMeshes.push(starfieldMesh);

    // Sun & Moon discs (disable fog BEFORE freezing so shader defines compile without fog)
    const sunMat = this.createEmissiveMat("ark-sun-disc-mat", "#fff3c4", true, 1, false);
    const sunDisc = CreateSphere("ark-sun-disc", { diameter: 16, segments: 10 }, this.scene);
    sunDisc.material = sunMat;
    sunDisc.isPickable = false;
    sunDisc.parent = this.worldRoot;
    this.staticMeshes.push(sunDisc);

    const moonMat = this.createEmissiveMat("ark-moon-disc-mat", "#d8e9ff", true, 1, false);
    const moonDisc = CreateSphere("ark-moon-disc", { diameter: 11, segments: 10 }, this.scene);
    moonDisc.material = moonMat;
    moonDisc.isPickable = false;
    moonDisc.parent = this.worldRoot;
    this.staticMeshes.push(moonDisc);

    // Slow-drifting softly shaded cumulus clouds (12 clusters × 4 puffs in 1 ThinInstance draw call)
    const cloudMat = new StandardMaterial("ark-cloud-mat", this.scene);
    cloudMat.disableLighting = false;
    cloudMat.maxSimultaneousLights = 2;
    cloudMat.diffuseColor = Color3.FromHexString("#fffaf2");
    cloudMat.specularColor = COLOR_BLACK.clone();
    cloudMat.emissiveColor = Color3.FromHexString("#8fb4d8");
    cloudMat.alpha = 0.85;
    cloudMat.fogEnabled = false;
    cloudMat.backFaceCulling = true;
    this.materials.push(cloudMat);

    const cloudMesh = CreateIcoSphere(
      "ark-clouds",
      { radius: 1, subdivisions: 2, flat: false },
      this.scene,
    );
    // Shape flat-bottomed tropical cumulus domes with warm sunlit crown -> cool sky-tinted underside
    const cloudPositions = cloudMesh.getVerticesData("position");
    if (cloudPositions) {
      const cloudColors = new Float32Array((cloudPositions.length / 3) * 4);
      let colorIdx = 0;
      for (let i = 0; i < cloudPositions.length; i += 3) {
        const py = cloudPositions[i + 1] ?? 0;
        if (py < 0) {
          cloudPositions[i + 1] = py * 0.62;
        }
        const heightT = smoothstep01((py + 1) * 0.5);
        cloudColors[colorIdx] = lerp(0.66, 1.0, heightT);
        cloudColors[colorIdx + 1] = lerp(0.74, 0.99, heightT);
        cloudColors[colorIdx + 2] = lerp(0.88, 0.96, heightT);
        cloudColors[colorIdx + 3] = 1;
        colorIdx += 4;
      }
      cloudMesh.updateVerticesData("position", cloudPositions, false, false);
      cloudMesh.setVerticesData("color", cloudColors, false);
    }
    cloudMesh.material = cloudMat;
    cloudMesh.isPickable = false;
    cloudMesh.parent = this.worldRoot;

    const puffOffsets: readonly {
      readonly ox: number;
      readonly oy: number;
      readonly oz: number;
      readonly sx: number;
      readonly sy: number;
      readonly sz: number;
    }[] = [
      { ox: 0, oy: 1.25, oz: 0, sx: 10.6, sy: 5.0, sz: 7.4 },
      { ox: -7.4, oy: -0.25, oz: 1.4, sx: 8.0, sy: 3.6, sz: 6.0 },
      { ox: 8.1, oy: -0.1, oz: -1.2, sx: 8.6, sy: 3.9, sz: 6.4 },
      { ox: -1.4, oy: -0.45, oz: -3.0, sx: 7.6, sy: 3.1, sz: 5.8 },
    ];

    const clusterCount = 12;
    const cloudBuf = new Float32Array(clusterCount * puffOffsets.length * 16);
    let cIdx = 0;
    for (let i = 0; i < clusterCount; i += 1) {
      const angle = (i / clusterCount) * Math.PI * 2 + 0.22;
      const dist = 124 + (i % 3) * 18;
      const cx = Math.cos(angle) * dist;
      const cz = Math.sin(angle) * dist;
      const cy = 54 + (i % 4) * 7.5;
      const cosA = Math.cos(angle);
      const sinA = Math.sin(angle);
      for (let p = 0; p < puffOffsets.length; p += 1) {
        const puff = puffOffsets[p];
        if (!puff) continue;
        const wx = cx + puff.ox * cosA - puff.oz * sinA;
        const wz = cz + puff.ox * sinA + puff.oz * cosA;
        writeTrsToBuffer(
          cloudBuf,
          cIdx,
          wx,
          cy + puff.oy,
          wz,
          0,
          angle,
          0,
          puff.sx,
          puff.sy,
          puff.sz,
        );
        cIdx += 1;
      }
    }
    cloudMesh.thinInstanceSetBuffer("matrix", cloudBuf, 16, true);
    cloudMesh.thinInstanceRefreshBoundingInfo(false);
    cloudMesh.alwaysSelectAsActiveMesh = true;
    this.staticMeshes.push(cloudMesh);

    return {
      skyDomeMat,
      horizonBandMat,
      cloudMat,
      cloudMesh,
      starfieldMat,
      starfieldMesh,
      sunDisc,
      moonDisc,
    };
  }

  private buildIslandTerrain(): StandardMaterial {
    const subs = TERRAIN_SUBDIVISIONS;
    const size = ISLAND_HALF_SIZE * 2;
    const step = size / subs;
    const gridVerts = subs + 1;

    // Pre-sample heightfield grid once
    const heights = new Float32Array(gridVerts * gridVerts);
    for (let iz = 0; iz <= subs; iz += 1) {
      const z = -ISLAND_HALF_SIZE + iz * step;
      for (let ix = 0; ix <= subs; ix += 1) {
        const x = -ISLAND_HALF_SIZE + ix * step;
        heights[iz * gridVerts + ix] = sampleTerrainHeight(x, z);
      }
    }

    const triCount = subs * subs * 2;
    const vertCount = triCount * 3;
    const positions = new Float32Array(vertCount * 3);
    const normals = new Float32Array(vertCount * 3);
    const uvs = new Float32Array(vertCount * 2);
    const colors = new Float32Array(vertCount * 4);
    const rgb0: [number, number, number] = [0, 0, 0];
    const rgb1: [number, number, number] = [0, 0, 0];
    const rgb2: [number, number, number] = [0, 0, 0];

    let pIdx = 0;
    let uvIdx = 0;
    let cIdx = 0;

    const pushTriangle = (
      x0: number,
      y0: number,
      z0: number,
      x1: number,
      y1: number,
      z1: number,
      x2: number,
      y2: number,
      z2: number,
    ): void => {
      const ux = x1 - x0;
      const uy = y1 - y0;
      const uz = z1 - z0;
      const vx = x2 - x0;
      const vy = y2 - y0;
      const vz = z2 - z0;

      let nx = uy * vz - uz * vy;
      let ny = uz * vx - ux * vz;
      let nz = ux * vy - uy * vx;
      if (ny < 0) {
        nx = -nx;
        ny = -ny;
        nz = -nz;
      }
      const len = Math.hypot(nx, ny, nz) || 1;
      nx /= len;
      ny /= len;
      nz /= len;

      // Smooth per-vertex biome colors prevent flat-triangle checkerboard artifacts
      sampleTerrainVertexColor(x0, z0, y0, ny, rgb0);
      sampleTerrainVertexColor(x1, z1, y1, ny, rgb1);
      sampleTerrainVertexColor(x2, z2, y2, ny, rgb2);

      positions[pIdx] = x0;
      positions[pIdx + 1] = y0;
      positions[pIdx + 2] = z0;
      positions[pIdx + 3] = x1;
      positions[pIdx + 4] = y1;
      positions[pIdx + 5] = z1;
      positions[pIdx + 6] = x2;
      positions[pIdx + 7] = y2;
      positions[pIdx + 8] = z2;

      normals[pIdx] = nx;
      normals[pIdx + 1] = ny;
      normals[pIdx + 2] = nz;
      normals[pIdx + 3] = nx;
      normals[pIdx + 4] = ny;
      normals[pIdx + 5] = nz;
      normals[pIdx + 6] = nx;
      normals[pIdx + 7] = ny;
      normals[pIdx + 8] = nz;
      pIdx += 9;

      uvs[uvIdx] = (x0 + ISLAND_HALF_SIZE) / size;
      uvs[uvIdx + 1] = (z0 + ISLAND_HALF_SIZE) / size;
      uvs[uvIdx + 2] = (x1 + ISLAND_HALF_SIZE) / size;
      uvs[uvIdx + 3] = (z1 + ISLAND_HALF_SIZE) / size;
      uvs[uvIdx + 4] = (x2 + ISLAND_HALF_SIZE) / size;
      uvs[uvIdx + 5] = (z2 + ISLAND_HALF_SIZE) / size;
      uvIdx += 6;

      colors[cIdx] = rgb0[0];
      colors[cIdx + 1] = rgb0[1];
      colors[cIdx + 2] = rgb0[2];
      colors[cIdx + 3] = 1;
      colors[cIdx + 4] = rgb1[0];
      colors[cIdx + 5] = rgb1[1];
      colors[cIdx + 6] = rgb1[2];
      colors[cIdx + 7] = 1;
      colors[cIdx + 8] = rgb2[0];
      colors[cIdx + 9] = rgb2[1];
      colors[cIdx + 10] = rgb2[2];
      colors[cIdx + 11] = 1;
      cIdx += 12;
    };

    for (let iz = 0; iz < subs; iz += 1) {
      const z0 = -ISLAND_HALF_SIZE + iz * step;
      const z1 = z0 + step;
      const row0 = iz * gridVerts;
      const row1 = (iz + 1) * gridVerts;
      for (let ix = 0; ix < subs; ix += 1) {
        const x0 = -ISLAND_HALF_SIZE + ix * step;
        const x1 = x0 + step;
        const y00 = heights[row0 + ix] ?? 0;
        const y10 = heights[row0 + ix + 1] ?? 0;
        const y01 = heights[row1 + ix] ?? 0;
        const y11 = heights[row1 + ix + 1] ?? 0;

        pushTriangle(x0, y00, z0, x1, y10, z0, x0, y01, z1);
        pushTriangle(x1, y10, z0, x1, y11, z1, x0, y01, z1);
      }
    }

    const terrain = new Mesh("ark-island-terrain", this.scene);
    const vertexData = new VertexData();
    vertexData.positions = positions;
    vertexData.normals = normals;
    vertexData.uvs = uvs;
    vertexData.colors = colors;
    vertexData.applyToMesh(terrain, false);
    terrain.isUnIndexed = true;

    const terrainDetailTex = createTerrainDetailTexture(this.scene);
    this.textures.push(terrainDetailTex);

    const terrainMat = new StandardMaterial("ark-terrain-mat", this.scene);
    terrainMat.diffuseColor = Color3.White();
    terrainMat.diffuseTexture = terrainDetailTex;
    terrainMat.specularColor = COLOR_LOW_SPEC.clone();
    terrainMat.specularPower = 14;
    terrainMat.maxSimultaneousLights = 4;
    // Keep terrainMat unfrozen so dynamic campfireLight & torchLight shader defines bind at night
    this.materials.push(terrainMat);

    terrain.material = terrainMat;
    terrain.receiveShadows = true;
    terrain.isPickable = false;
    terrain.parent = this.worldRoot;
    terrain.computeWorldMatrix(true);
    terrain.freezeWorldMatrix();
    this.staticMeshes.push(terrain);
    return terrainMat;
  }

  private buildUnderwaterVisuals(): {
    readonly causticsMesh: Mesh;
    readonly causticsTex: RawTexture;
    readonly causticPositions: Float32Array;
    readonly bubblesRoot: TransformNode;
    readonly bubblesMesh: Mesh;
    readonly bubbleMatrices: Float32Array;
  } {
    const causticsTex = createUnderwaterCausticTexture(this.scene);
    this.textures.push(causticsTex);
    const causticsMat = this.createEmissiveMat(
      "ark-underwater-caustics-mat",
      "#7af4ff",
      false,
      0.48,
    );
    causticsMat.opacityTexture = causticsTex;
    causticsMat.alphaMode = Constants.ALPHA_ADD;
    causticsMat.zOffset = -2;
    causticsMat.backFaceCulling = false;
    causticsMat.disableDepthWrite = true;

    const causticsMesh = CreateGround(
      "ark-underwater-caustics",
      {
        width: UNDERWATER_CAUSTIC_SIZE,
        height: UNDERWATER_CAUSTIC_SIZE,
        subdivisions: UNDERWATER_CAUSTIC_SUBDIVISIONS,
        updatable: true,
      },
      this.scene,
    );
    const rawPositions = causticsMesh.getVerticesData("position");
    const causticPositions = rawPositions ? new Float32Array(rawPositions) : new Float32Array(0);
    causticsMesh.material = causticsMat;
    causticsMesh.isPickable = false;
    causticsMesh.alwaysSelectAsActiveMesh = true;
    causticsMesh.alphaIndex = 0;
    causticsMesh.parent = this.worldRoot;
    causticsMesh.setEnabled(false);
    this.staticMeshes.push(causticsMesh);

    const bubblesRoot = new TransformNode("ark-underwater-bubbles-root", this.scene);
    bubblesRoot.parent = this.worldRoot;
    const bubbleMat = new StandardMaterial("ark-underwater-bubble-mat", this.scene);
    bubbleMat.diffuseColor = Color3.FromHexString("#a8ecff");
    bubbleMat.emissiveColor = Color3.FromHexString("#c8faff");
    bubbleMat.specularColor = Color3.FromHexString("#ffffff");
    bubbleMat.specularPower = 96;
    bubbleMat.alpha = 0.36;
    bubbleMat.maxSimultaneousLights = 2;
    bubbleMat.disableDepthWrite = true;
    bubbleMat.freeze();
    this.materials.push(bubbleMat);
    const bubblesMesh = CreateIcoSphere(
      "ark-underwater-bubbles",
      { radius: UNDERWATER_BUBBLE_BASE_RADIUS, subdivisions: 2, flat: false },
      this.scene,
    );
    bubblesMesh.material = bubbleMat;
    bubblesMesh.isPickable = false;
    bubblesMesh.alwaysSelectAsActiveMesh = true;
    bubblesMesh.parent = bubblesRoot;

    const bubbleMatrices = new Float32Array(UNDERWATER_BUBBLE_COUNT * 16);
    for (let i = 0; i < UNDERWATER_BUBBLE_COUNT; i += 1) {
      writeTrsToBuffer(bubbleMatrices, i, 0, 0, 0, 0, 0, 0, 1, 1, 1);
    }
    bubblesMesh.thinInstanceSetBuffer("matrix", bubbleMatrices, 16, false);
    bubblesMesh.thinInstanceCount = UNDERWATER_BUBBLE_COUNT;
    this.staticMeshes.push(bubblesMesh);
    bubblesRoot.setEnabled(false);

    return {
      causticsMesh,
      causticsTex,
      causticPositions,
      bubblesRoot,
      bubblesMesh,
      bubbleMatrices,
    };
  }

  private drapeUnderwaterCaustics(anchorX: number, anchorZ: number): void {
    this.lastCausticAnchorX = anchorX;
    this.lastCausticAnchorZ = anchorZ;
    this.underwaterCausticsMesh.position.set(anchorX, 0, anchorZ);
    const pos = this.underwaterCausticPositions;
    for (let i = 0; i < pos.length; i += 3) {
      const lx = pos[i] ?? 0;
      const lz = pos[i + 2] ?? 0;
      const groundY = sampleTerrainHeight(anchorX + lx, anchorZ + lz);
      pos[i + 1] =
        groundY >= WATER_Y - 0.12
          ? groundY - 0.35
          : Math.min(WATER_Y - 0.12, groundY + UNDERWATER_CAUSTIC_HEIGHT_OFFSET);
    }
    this.underwaterCausticsMesh.updateVerticesData("position", pos, false, false);
  }

  private buildOceanAndSeabed(): {
    readonly waterMat: StandardMaterial;
    readonly waterRippleTex: RawTexture;
    readonly shoreFoamMat: StandardMaterial;
    readonly shoreFoamTex: RawTexture;
  } {
    const seabedMat = this.createLitMat("ark-seabed-mat", "#0e3148", 2);
    const seabed = CreateGround(
      "ark-seabed",
      { width: OCEAN_SIZE, height: OCEAN_SIZE, subdivisions: 2, updatable: false },
      this.scene,
    );
    seabed.position.y = -2.65;
    seabed.material = seabedMat;
    seabed.isPickable = false;
    seabed.parent = this.worldRoot;
    seabed.computeWorldMatrix(true);
    seabed.freezeWorldMatrix();
    this.staticMeshes.push(seabed);

    const waterRippleTex = createWaterRippleTexture(this.scene);
    this.textures.push(waterRippleTex);

    const waterMat = new StandardMaterial("ark-water-mat", this.scene);
    waterMat.diffuseColor = Color3.FromHexString("#c8f4f8");
    waterMat.diffuseTexture = waterRippleTex;
    waterMat.emissiveColor = Color3.FromHexString("#082936");
    waterMat.specularColor = Color3.FromHexString("#c8f0ff");
    waterMat.specularPower = 64;
    waterMat.alpha = 0.78;
    waterMat.maxSimultaneousLights = 2;
    this.materials.push(waterMat);

    // Custom depth-tinted ocean grid: translucent tropical turquoise shallows -> deep cobalt sea
    const subs = OCEAN_SUBDIVISIONS;
    const half = OCEAN_SIZE * 0.5;
    const step = OCEAN_SIZE / subs;
    const gridVerts = subs + 1;
    const vertCount = gridVerts * gridVerts;
    const positions = new Float32Array(vertCount * 3);
    const normals = new Float32Array(vertCount * 3);
    const uvs = new Float32Array(vertCount * 2);
    const colors = new Float32Array(vertCount * 4);
    const indices = new Uint32Array(subs * subs * 6);

    let vIdx = 0;
    for (let iz = 0; iz <= subs; iz += 1) {
      const z = -half + iz * step;
      for (let ix = 0; ix <= subs; ix += 1) {
        const x = -half + ix * step;
        const dist = Math.hypot(x, z);
        const coastR = sampleCoastRadius(x, z);
        const terrainY = sampleTerrainHeight(x, z);

        // Shallow turquoise along coastline shelf & Emerald Jungle river -> deep cobalt offshore
        const shelfDepth = clamp01((dist - (coastR - 4)) / 32);
        const depthT = terrainY > -0.95 ? 0 : smoothstep01(shelfDepth);
        const r = lerp(0.24, 0.08, depthT);
        const g = lerp(0.76, 0.25, depthT);
        const b = lerp(0.79, 0.4, depthT);

        const p3 = vIdx * 3;
        positions[p3] = x;
        positions[p3 + 1] = WATER_Y;
        positions[p3 + 2] = z;
        normals[p3] = 0;
        normals[p3 + 1] = 1;
        normals[p3 + 2] = 0;

        const p2 = vIdx * 2;
        uvs[p2] = ix / subs;
        uvs[p2 + 1] = iz / subs;

        const p4 = vIdx * 4;
        colors[p4] = r;
        colors[p4 + 1] = g;
        colors[p4 + 2] = b;
        colors[p4 + 3] = 1;
        vIdx += 1;
      }
    }

    let iIdx = 0;
    for (let iz = 0; iz < subs; iz += 1) {
      const row0 = iz * gridVerts;
      const row1 = (iz + 1) * gridVerts;
      for (let ix = 0; ix < subs; ix += 1) {
        const a = row0 + ix;
        const b = row0 + ix + 1;
        const c = row1 + ix;
        const d = row1 + ix + 1;
        indices[iIdx] = a;
        indices[iIdx + 1] = b;
        indices[iIdx + 2] = c;
        indices[iIdx + 3] = b;
        indices[iIdx + 4] = d;
        indices[iIdx + 5] = c;
        iIdx += 6;
      }
    }

    const water = new Mesh("ark-ocean-water", this.scene);
    const waterData = new VertexData();
    waterData.positions = positions;
    waterData.normals = normals;
    waterData.uvs = uvs;
    waterData.colors = colors;
    waterData.indices = indices;
    waterData.applyToMesh(water, false);
    water.material = waterMat;
    water.isPickable = false;
    water.alphaIndex = 1;
    water.parent = this.worldRoot;
    water.computeWorldMatrix(true);
    water.freezeWorldMatrix();
    this.staticMeshes.push(water);

    // Organic coastline foam ribbon tracing sampleCoastRadius & exact WATER_Y shoreline
    const shoreFoamTex = createShoreFoamTexture(this.scene);
    this.textures.push(shoreFoamTex);
    const shoreFoamMat = this.createEmissiveMat("ark-shore-foam-mat", "#f6feff", false, 0.92);
    shoreFoamMat.opacityTexture = shoreFoamTex;
    shoreFoamMat.zOffset = -3;

    const segs = 128;
    const foamVerts = (segs + 1) * 2;
    const fPos = new Float32Array(foamVerts * 3);
    const fNorm = new Float32Array(foamVerts * 3);
    const fUvs = new Float32Array(foamVerts * 2);
    const fIndices = new Uint32Array(segs * 6);

    for (let s = 0; s <= segs; s += 1) {
      const frac = s / segs;
      const angle = frac * Math.PI * 2;
      const cosA = Math.cos(angle);
      const sinA = Math.sin(angle);
      const rShore = sampleShorelineRadiusAtAngle(angle);
      // Span cleanly from wet beach lip (rShore - 0.5) out into turquoise coastal shallows (rShore + 13.5)
      // so crisp white surf reads both at water's edge and from the South Beach overlook above the convex crest.
      const rInner = rShore - 0.5;
      const rOuter = rShore + 13.5;
      const innerTerrainY = sampleTerrainHeight(cosA * rInner, sinA * rInner);
      const innerY = Math.max(WATER_Y + 0.095, innerTerrainY + 0.095);

      const i0 = s * 2;
      const i1 = i0 + 1;

      fPos[i0 * 3] = cosA * rInner;
      fPos[i0 * 3 + 1] = innerY;
      fPos[i0 * 3 + 2] = sinA * rInner;
      fNorm[i0 * 3] = 0;
      fNorm[i0 * 3 + 1] = 1;
      fNorm[i0 * 3 + 2] = 0;
      fUvs[i0 * 2] = frac * 28;
      fUvs[i0 * 2 + 1] = 0;

      fPos[i1 * 3] = cosA * rOuter;
      fPos[i1 * 3 + 1] = WATER_Y + 0.085;
      fPos[i1 * 3 + 2] = sinA * rOuter;
      fNorm[i1 * 3] = 0;
      fNorm[i1 * 3 + 1] = 1;
      fNorm[i1 * 3 + 2] = 0;
      fUvs[i1 * 2] = frac * 28;
      fUvs[i1 * 2 + 1] = 1;
    }

    let fi = 0;
    for (let s = 0; s < segs; s += 1) {
      const a = s * 2;
      const b = a + 1;
      const c = a + 2;
      const d = a + 3;
      fIndices[fi] = a;
      fIndices[fi + 1] = b;
      fIndices[fi + 2] = c;
      fIndices[fi + 3] = b;
      fIndices[fi + 4] = d;
      fIndices[fi + 5] = c;
      fi += 6;
    }

    const foamRibbon = new Mesh("ark-shore-foam", this.scene);
    const foamData = new VertexData();
    foamData.positions = fPos;
    foamData.normals = fNorm;
    foamData.uvs = fUvs;
    foamData.indices = fIndices;
    foamData.applyToMesh(foamRibbon, false);
    foamRibbon.material = shoreFoamMat;
    foamRibbon.isPickable = false;
    foamRibbon.alphaIndex = 2;
    foamRibbon.parent = this.worldRoot;
    foamRibbon.computeWorldMatrix(true);
    foamRibbon.freezeWorldMatrix();
    this.staticMeshes.push(foamRibbon);

    return { waterMat, waterRippleTex, shoreFoamMat, shoreFoamTex };
  }

  private buildDistantVolcanicPeak(): void {
    const peakMat = this.createLitMat("ark-volcano-mat", "#4b5761", 2);
    const darkCragMat = this.createLitMat("ark-volcano-crag-mat", "#363f47", 2);

    const peak = CreateCylinder(
      "ark-distant-volcano",
      { height: 44, diameterTop: 10, diameterBottom: 58, tessellation: 16 },
      this.scene,
    );
    peak.position.set(78, 19.5, 98);
    peak.material = peakMat;
    peak.isPickable = false;
    peak.parent = this.worldRoot;
    peak.computeWorldMatrix(true);
    peak.freezeWorldMatrix();
    this.staticMeshes.push(peak);

    // Jagged rocky volcanic flank crags
    const cragSpecs: readonly {
      readonly name: string;
      readonly x: number;
      readonly y: number;
      readonly z: number;
      readonly h: number;
      readonly db: number;
      readonly dt: number;
    }[] = [
      { name: "ark-volcano-crag-1", x: 64, y: 12.5, z: 92, h: 28, db: 30, dt: 4 },
      { name: "ark-volcano-crag-2", x: 92, y: 11.0, z: 88, h: 25, db: 26, dt: 3.5 },
      { name: "ark-distant-ridge", x: -86, y: 10.5, z: 94, h: 26, db: 44, dt: 6 },
    ];
    for (const crag of cragSpecs) {
      const m = CreateCylinder(
        crag.name,
        { height: crag.h, diameterTop: crag.dt, diameterBottom: crag.db, tessellation: 12 },
        this.scene,
      );
      m.position.set(crag.x, crag.y, crag.z);
      m.material = crag.name === "ark-distant-ridge" ? peakMat : darkCragMat;
      m.isPickable = false;
      m.parent = this.worldRoot;
      m.computeWorldMatrix(true);
      m.freezeWorldMatrix();
      this.staticMeshes.push(m);
    }

    // Subtle crimson volcanic caldera rim glow
    const calderaMat = this.createEmissiveMat("ark-volcano-caldera-mat", "#ff5428", true, 0.72);
    const caldera = CreateTorus(
      "ark-volcano-caldera",
      { diameter: 8.4, thickness: 1.25, tessellation: 16 },
      this.scene,
    );
    caldera.position.set(78, 41.2, 98);
    caldera.material = calderaMat;
    caldera.isPickable = false;
    caldera.parent = this.worldRoot;
    caldera.computeWorldMatrix(true);
    caldera.freezeWorldMatrix();
    this.staticMeshes.push(caldera);

    // 3 slow-drifting smooth translucent volcanic smoke puffs
    const smokeMat = this.createEmissiveMat("ark-volcano-smoke-mat", "#6b737c", true, 0.22);
    for (let i = 0; i < 3; i += 1) {
      const puff = CreateIcoSphere(
        `ark-volcano-smoke-${String(i)}`,
        { radius: 3.6, subdivisions: 2, flat: false },
        this.scene,
      );
      puff.position.set(78, 44 + i * 7, 98);
      puff.material = smokeMat;
      puff.isPickable = false;
      puff.parent = this.worldRoot;
      this.volcanoSmokePuffs.push(puff);
      this.staticMeshes.push(puff);
    }
  }

  private buildArtifactCave(): Mesh {
    const caveRockMat = this.createLitMat("ark-artifact-cave-rock-mat", "#4b545d", 4, false);
    const cavePedestalMat = this.createLitMat(
      "ark-artifact-cave-pedestal-mat",
      "#5f6a73",
      4,
      false,
    );
    const crystalGlowMat = this.createEmissiveMat("ark-artifact-cave-crystal-mat", "#45f2d8", true);
    const artifactMat = this.createEmissiveMat("ark-artifact-orb-mat", "#6bf7ff", true);

    const ex = ARTIFACT_CAVE_SPEC.entranceX;
    const ez = ARTIFACT_CAVE_SPEC.entranceZ;
    const px = ARTIFACT_CAVE_SPEC.pedestalX;
    const pz = ARTIFACT_CAVE_SPEC.pedestalZ;
    const py = sampleTerrainHeight(px, pz);

    // Compute axis from entrance toward interior pedestal
    const dx = px - ex;
    const dz = pz - ez;
    const len = Math.hypot(dx, dz) || 1;
    const fx = dx / len;
    const fz = dz / len;
    const rx = -fz;
    const rz = fx;
    const yaw = Math.atan2(fx, fz);

    // 1. Massive basalt entrance archway + subterranean vaulted cavern walls & roof (1 merged mesh)
    const rockParts: Mesh[] = [];
    const pillarOffsets: readonly {
      readonly along: number;
      readonly side: number;
      readonly h: number;
      readonly rad: number;
    }[] = [
      { along: 0, side: -3.2, h: 6.2, rad: 1.9 },
      { along: 0, side: 3.2, h: 6.2, rad: 1.9 },
      { along: 4.0, side: -4.4, h: 6.6, rad: 2.2 },
      { along: 4.0, side: 4.4, h: 6.6, rad: 2.2 },
      { along: 8.6, side: -5.0, h: 6.8, rad: 2.4 },
      { along: 8.6, side: 5.0, h: 6.8, rad: 2.4 },
      { along: 13.0, side: -3.4, h: 6.4, rad: 2.4 },
      { along: 13.0, side: 3.4, h: 6.4, rad: 2.4 },
      { along: 14.6, side: 0, h: 6.8, rad: 3.1 },
    ];
    for (let i = 0; i < pillarOffsets.length; i += 1) {
      const p = pillarOffsets[i];
      if (!p) continue;
      const wx = ex + fx * p.along + rx * p.side;
      const wz = ez + fz * p.along + rz * p.side;
      const wy = sampleTerrainHeight(wx, wz);
      const col = CreateCylinder(
        `ark-cave-pillar-${String(i)}`,
        {
          height: p.h,
          diameterTop: p.rad * 1.45,
          diameterBottom: p.rad * 2.0,
          tessellation: 7,
        },
        this.scene,
      );
      col.position.set(wx, wy + p.h * 0.44, wz);
      col.computeWorldMatrix(true);
      rockParts.push(col);
    }

    // Overhanging rocky arch keystone & vaulted ceiling domes
    const archLintels: readonly {
      readonly along: number;
      readonly lift: number;
      readonly w: number;
      readonly h: number;
      readonly d: number;
    }[] = [
      { along: 0.4, lift: 5.6, w: 8.2, h: 2.2, d: 3.2 },
      { along: 4.8, lift: 6.1, w: 10.6, h: 2.6, d: 5.6 },
      { along: 9.8, lift: 6.4, w: 11.4, h: 2.8, d: 6.2 },
    ];
    for (let i = 0; i < archLintels.length; i += 1) {
      const l = archLintels[i];
      if (!l) continue;
      const wx = ex + fx * l.along;
      const wz = ez + fz * l.along;
      const wy = sampleTerrainHeight(wx, wz);
      const slab = CreateIcoSphere(
        `ark-cave-vault-${String(i)}`,
        { radius: 1, subdivisions: 1, flat: true },
        this.scene,
      );
      slab.scaling.set(l.w * 0.55, l.h * 0.55, l.d * 0.55);
      slab.rotation.y = yaw;
      slab.position.set(wx, wy + l.lift, wz);
      slab.computeWorldMatrix(true);
      rockParts.push(slab);
    }

    const mergedCave = Mesh.MergeMeshes(rockParts, true, true, undefined, false, false);
    if (mergedCave) {
      mergedCave.name = "ark-artifact-cave-shell";
      mergedCave.material = caveRockMat;
      mergedCave.receiveShadows = true;
      mergedCave.isPickable = false;
      mergedCave.parent = this.worldRoot;
      mergedCave.computeWorldMatrix(true);
      mergedCave.freezeWorldMatrix();
      this.staticMeshes.push(mergedCave);
    }

    // 2. Glowing interior teal crystal clusters lining the entrance & cavern chamber (1 merged mesh)
    const crystalParts: Mesh[] = [];
    const crystalSpots: readonly {
      readonly along: number;
      readonly side: number;
      readonly h: number;
      readonly tilt: number;
    }[] = [
      { along: -0.6, side: -2.5, h: 1.9, tilt: 0.25 },
      { along: -0.4, side: 2.5, h: 1.7, tilt: -0.22 },
      { along: 4.2, side: -3.4, h: 2.1, tilt: 0.3 },
      { along: 4.5, side: 3.4, h: 1.9, tilt: -0.28 },
      { along: 9.2, side: -3.8, h: 2.3, tilt: 0.24 },
      { along: 9.4, side: 3.8, h: 2.2, tilt: -0.24 },
      { along: 12.2, side: -1.8, h: 2.0, tilt: 0.18 },
      { along: 12.2, side: 1.8, h: 2.0, tilt: -0.18 },
    ];
    for (let i = 0; i < crystalSpots.length; i += 1) {
      const sp = crystalSpots[i];
      if (!sp) continue;
      const wx = ex + fx * sp.along + rx * sp.side;
      const wz = ez + fz * sp.along + rz * sp.side;
      const wy = sampleTerrainHeight(wx, wz);
      const shard = CreateCylinder(
        `ark-cave-crystal-shard-${String(i)}`,
        { height: sp.h, diameterTop: 0.06, diameterBottom: 0.42, tessellation: 5 },
        this.scene,
      );
      shard.position.set(wx, wy + sp.h * 0.42, wz);
      shard.rotation.z = sp.tilt;
      shard.rotation.y = yaw + i * 0.7;
      shard.computeWorldMatrix(true);
      crystalParts.push(shard);
    }
    const mergedCrystals = Mesh.MergeMeshes(crystalParts, true, true, undefined, false, false);
    if (mergedCrystals) {
      mergedCrystals.name = "ark-artifact-cave-crystals";
      mergedCrystals.material = crystalGlowMat;
      mergedCrystals.isPickable = false;
      mergedCrystals.parent = this.worldRoot;
      mergedCrystals.computeWorldMatrix(true);
      mergedCrystals.freezeWorldMatrix();
      this.staticMeshes.push(mergedCrystals);
    }

    // 3. Stepped ancient Artifact Pedestal inside the chamber
    const pedestalParts: Mesh[] = [];
    const baseStep = CreateCylinder(
      "ark-cave-pedestal-base",
      { height: 0.42, diameterTop: 1.8, diameterBottom: 2.2, tessellation: 6 },
      this.scene,
    );
    baseStep.position.set(px, py + 0.21, pz);
    baseStep.computeWorldMatrix(true);
    pedestalParts.push(baseStep);

    const altarPillar = CreateCylinder(
      "ark-cave-pedestal-pillar",
      { height: 0.72, diameterTop: 1.05, diameterBottom: 1.35, tessellation: 6 },
      this.scene,
    );
    altarPillar.position.set(px, py + 0.74, pz);
    altarPillar.computeWorldMatrix(true);
    pedestalParts.push(altarPillar);

    const mergedPedestal = Mesh.MergeMeshes(pedestalParts, true, true, undefined, false, false);
    if (mergedPedestal) {
      mergedPedestal.name = "ark-artifact-cave-pedestal";
      mergedPedestal.material = cavePedestalMat;
      mergedPedestal.receiveShadows = true;
      mergedPedestal.isPickable = false;
      mergedPedestal.parent = this.worldRoot;
      mergedPedestal.computeWorldMatrix(true);
      mergedPedestal.freezeWorldMatrix();
      this.staticMeshes.push(mergedPedestal);
    }

    // 4. Floating rotating Artifact Crystal hovering cleanly over the Pedestal
    const artifactCrystal = CreateIcoSphere(
      "ark-artifact-cave-crystal",
      { radius: 0.44, subdivisions: 0, flat: true },
      this.scene,
    );
    artifactCrystal.scaling.set(0.85, 1.38, 0.85);
    artifactCrystal.position.set(px, py + 1.68, pz);
    artifactCrystal.material = artifactMat;
    artifactCrystal.isPickable = false;
    artifactCrystal.parent = this.worldRoot;
    this.staticMeshes.push(artifactCrystal);

    return artifactCrystal;
  }

  private buildDistantObelisks(): void {
    const hullMat = this.createLitMat("ark-distant-obelisk-hull", "#3d4e5e", 2, false);
    hullMat.emissiveColor = Color3.FromHexString("#16202b");
    hullMat.fogEnabled = false;
    hullMat.freeze();

    const plinthMat = this.createLitMat("ark-distant-obelisk-plinth", "#3a454f", 2, false);
    plinthMat.emissiveColor = Color3.FromHexString("#0e151c");
    plinthMat.freeze();

    for (const ob of DISTANT_OBELISKS) {
      const coreMat = this.createEmissiveMat(
        `ark-distant-obelisk-core-${ob.id}`,
        ob.colorHex,
        true,
        0.96,
        false,
      );
      const beamInnerMat = this.createEmissiveMat(
        `ark-distant-obelisk-beam-inner-${ob.id}`,
        ob.colorHex,
        true,
        0.74,
        false,
      );
      const beamOuterMat = this.createEmissiveMat(
        `ark-distant-obelisk-beam-${ob.id}`,
        ob.colorHex,
        true,
        0.34,
        false,
      );

      // 1. Grounded coastal cliff island plinth & stepped basalt terrace rising out of the sea
      const plinthParts: Mesh[] = [];
      const islandH = ob.y + 5.5;
      const islandBase = CreateCylinder(
        `ark-distant-obelisk-isle-${ob.id}`,
        { height: islandH, diameterTop: 20, diameterBottom: 46, tessellation: 8 },
        this.scene,
      );
      islandBase.position.set(ob.x, islandH * 0.5 - 2.2, ob.z);
      islandBase.computeWorldMatrix(true);
      plinthParts.push(islandBase);

      const terrace = CreateCylinder(
        `ark-distant-obelisk-terrace-${ob.id}`,
        { height: 3.6, diameterTop: 12.5, diameterBottom: 17.5, tessellation: 6 },
        this.scene,
      );
      terrace.position.set(ob.x, ob.y + 4.2, ob.z);
      terrace.computeWorldMatrix(true);
      plinthParts.push(terrace);

      const mergedPlinth = Mesh.MergeMeshes(plinthParts, true, true, undefined, false, false);
      if (mergedPlinth) {
        mergedPlinth.name = `ark-distant-obelisk-plinth-${ob.id}`;
        mergedPlinth.material = plinthMat;
        mergedPlinth.isPickable = false;
        mergedPlinth.parent = this.worldRoot;
        mergedPlinth.computeWorldMatrix(true);
        mergedPlinth.freezeWorldMatrix();
        this.staticMeshes.push(mergedPlinth);
      }

      // 2. Iconic ARK floating monolith ribs framing an open glowing core waist (merged into 1 mesh)
      const hullParts: Mesh[] = [];
      const lowerKeel = CreateCylinder(
        `ark-distant-obelisk-keel-${ob.id}`,
        { height: 11, diameterTop: 5.8, diameterBottom: 1.4, tessellation: 4 },
        this.scene,
      );
      lowerKeel.position.set(ob.x, ob.y + 13.5, ob.z);
      lowerKeel.computeWorldMatrix(true);
      hullParts.push(lowerKeel);

      const upperCrown = CreateCylinder(
        `ark-distant-obelisk-crown-${ob.id}`,
        { height: 15, diameterTop: 0.75, diameterBottom: 4.8, tessellation: 4 },
        this.scene,
      );
      upperCrown.position.set(ob.x, ob.y + 39.5, ob.z);
      upperCrown.computeWorldMatrix(true);
      hullParts.push(upperCrown);

      // 4 separated vertical monolith armor ribs leaving wide sightlines straight into the plasma core
      for (let i = 0; i < 4; i += 1) {
        const ang = (i / 4) * Math.PI * 2 + Math.PI * 0.25;
        const ca = Math.cos(ang);
        const sa = Math.sin(ang);
        const rib = CreateCylinder(
          `ark-distant-obelisk-rib-${ob.id}-${String(i)}`,
          { height: 28, diameterTop: 1.05, diameterBottom: 1.85, tessellation: 4 },
          this.scene,
        );
        rib.position.set(ob.x + ca * 4.4, ob.y + 26.5, ob.z + sa * 4.4);
        rib.rotation.z = ca * 0.08;
        rib.rotation.x = -sa * 0.08;
        rib.computeWorldMatrix(true);
        hullParts.push(rib);

        // Outward-leaning plaza standing stone flanking the grounded terrace
        const stone = CreateCylinder(
          `ark-distant-obelisk-monolith-${ob.id}-${String(i)}`,
          { height: 7.5, diameterTop: 0.65, diameterBottom: 2.1, tessellation: 4 },
          this.scene,
        );
        stone.position.set(ob.x + ca * 7.6, ob.y + 7.4, ob.z + sa * 7.6);
        stone.rotation.z = -ca * 0.22;
        stone.rotation.x = sa * 0.22;
        stone.computeWorldMatrix(true);
        hullParts.push(stone);
      }

      const spire = Mesh.MergeMeshes(hullParts, true, true, undefined, false, false);
      if (spire) {
        spire.name = `ark-distant-obelisk-${ob.id}`;
        spire.material = hullMat;
        spire.isPickable = false;
        spire.parent = this.worldRoot;
        spire.computeWorldMatrix(true);
        spire.freezeWorldMatrix();
        this.staticMeshes.push(spire);
      }

      // 3. Exposed glowing Red/Blue diamond plasma crystal core + glowing halo ring
      const coreParts: Mesh[] = [];
      const coreTop = CreateCylinder(
        `ark-distant-obelisk-core-top-${ob.id}`,
        { height: 11.5, diameterTop: 0.35, diameterBottom: 5.2, tessellation: 4 },
        this.scene,
      );
      coreTop.position.set(ob.x, ob.y + 30.2, ob.z);
      coreTop.computeWorldMatrix(true);
      coreParts.push(coreTop);

      const coreBot = CreateCylinder(
        `ark-distant-obelisk-core-bot-${ob.id}`,
        { height: 10.5, diameterTop: 5.2, diameterBottom: 0.4, tessellation: 4 },
        this.scene,
      );
      coreBot.position.set(ob.x, ob.y + 19.2, ob.z);
      coreBot.computeWorldMatrix(true);
      coreParts.push(coreBot);

      const waistHalo = CreateTorus(
        `ark-distant-obelisk-halo-${ob.id}`,
        { diameter: 13.5, thickness: 0.65, tessellation: 12 },
        this.scene,
      );
      waistHalo.position.set(ob.x, ob.y + 25.0, ob.z);
      waistHalo.rotation.x = 0.24;
      waistHalo.computeWorldMatrix(true);
      coreParts.push(waistHalo);

      const core = Mesh.MergeMeshes(coreParts, true, true, undefined, false, false);
      if (core) {
        core.name = `ark-distant-obelisk-core-mesh-${ob.id}`;
        core.material = coreMat;
        core.isPickable = false;
        core.parent = this.worldRoot;
        core.computeWorldMatrix(true);
        core.freezeWorldMatrix();
        this.staticMeshes.push(core);
      }

      // 4. Crisp double-layer vertical skybeam (bright plasma core + soft outer aura, fog disabled)
      const innerBeam = CreateCylinder(
        `ark-distant-obelisk-beam-inner-mesh-${ob.id}`,
        { height: 185, diameterTop: 1.5, diameterBottom: 2.6, tessellation: 8 },
        this.scene,
      );
      innerBeam.position.set(ob.x, ob.y + 98, ob.z);
      innerBeam.material = beamInnerMat;
      innerBeam.isPickable = false;
      innerBeam.parent = this.worldRoot;
      innerBeam.computeWorldMatrix(true);
      innerBeam.freezeWorldMatrix();
      this.staticMeshes.push(innerBeam);

      const beam = CreateCylinder(
        `ark-distant-obelisk-beam-mesh-${ob.id}`,
        { height: 185, diameterTop: 4.0, diameterBottom: 6.8, tessellation: 8 },
        this.scene,
      );
      beam.position.set(ob.x, ob.y + 98, ob.z);
      beam.material = beamOuterMat;
      beam.isPickable = false;
      beam.parent = this.worldRoot;
      beam.computeWorldMatrix(true);
      beam.freezeWorldMatrix();
      this.staticMeshes.push(beam);
    }
  }

  private buildSoaringPteranodons(): void {
    const bodyMat = this.createLitMat("ark-pteranodon-mat", "#2c3842", 2);

    // 2 hidden instanced prototypes batch all 4 Pteranodons (12 meshes -> 2 GPU draw calls)
    const bodyProto = CreateCylinder(
      "ark-ptera-body-proto",
      { height: 2.2, diameterTop: 0.12, diameterBottom: 0.44, tessellation: 5 },
      this.scene,
    );
    bodyProto.material = bodyMat;
    bodyProto.isPickable = false;
    bodyProto.setEnabled(false);
    bodyProto.parent = this.worldRoot;
    this.staticMeshes.push(bodyProto);

    const wingProto = CreateBox(
      "ark-ptera-wing-proto",
      { width: 2.8, height: 0.08, depth: 0.9 },
      this.scene,
    );
    // Bake +1.4 X offset so origin sits at the shoulder hinge for symmetric left/right instancing
    wingProto.bakeTransformIntoVertices(Matrix.Translation(1.4, 0, 0));
    wingProto.material = bodyMat;
    wingProto.isPickable = false;
    wingProto.setEnabled(false);
    wingProto.parent = this.worldRoot;
    this.staticMeshes.push(wingProto);

    const configs: readonly {
      readonly radius: number;
      readonly altitude: number;
      readonly speed: number;
      readonly phase: number;
      readonly cx: number;
      readonly cz: number;
    }[] = [
      { radius: 52, altitude: 34, speed: 0.095, phase: 0.2, cx: -6, cz: -14 },
      { radius: 66, altitude: 41, speed: -0.078, phase: 1.9, cx: 10, cz: 8 },
      { radius: 44, altitude: 37, speed: 0.11, phase: 3.6, cx: 4, cz: -28 },
      { radius: 74, altitude: 46, speed: -0.068, phase: 5.1, cx: -12, cz: 22 },
    ];

    for (let i = 0; i < configs.length; i += 1) {
      const cfg = configs[i];
      if (!cfg) continue;
      const root = new TransformNode(`ark-pteranodon-${String(i)}`, this.scene);
      root.parent = this.worldRoot;

      const body = bodyProto.createInstance(`ark-ptera-body-${String(i)}`);
      body.rotation.x = Math.PI * 0.5;
      body.isPickable = false;
      body.parent = root;

      const leftWing = wingProto.createInstance(`ark-ptera-lwing-${String(i)}`);
      leftWing.position.set(0, 0.04, -0.1);
      leftWing.rotation.y = Math.PI + 0.2;
      leftWing.isPickable = false;
      leftWing.parent = root;

      const rightWing = wingProto.createInstance(`ark-ptera-rwing-${String(i)}`);
      rightWing.position.set(0, 0.04, -0.1);
      rightWing.rotation.y = -0.2;
      rightWing.isPickable = false;
      rightWing.parent = root;

      this.pteranodons.push({
        root,
        body,
        leftWing,
        rightWing,
        orbitRadius: cfg.radius,
        altitude: cfg.altitude,
        angularSpeed: cfg.speed,
        phase: cfg.phase,
        centerX: cfg.cx,
        centerZ: cfg.cz,
      });
    }
  }

  private buildThinInstanceGroundCover(): void {
    const rng = createSeededRng(0x41524b47);

    // 1. ~220 South Beach smooth pebbles (1 ThinInstance draw call, unfrozen 4-light so firelight warms beach pebbles)
    const pebbleMat = this.createLitMat("ark-beach-pebbles-mat", "#948a7a", 4, false);
    const pebbleMesh = CreateIcoSphere(
      "ark-beach-pebbles",
      { radius: 0.16, subdivisions: 0, flat: true },
      this.scene,
    );
    pebbleMesh.material = pebbleMat;
    pebbleMesh.isPickable = false;
    pebbleMesh.parent = this.worldRoot;

    const targetPebbles = 220;
    const pebbleMatrices = new Float32Array(targetPebbles * 16);
    let pebbleCount = 0;
    let attempts = 0;
    while (pebbleCount < targetPebbles && attempts < targetPebbles * 14) {
      attempts += 1;
      const x = (rng() * 2 - 1) * 78;
      const z = -86 + rng() * 54;
      if (Math.hypot(x, z) > 86) continue;
      const y = sampleTerrainHeight(x, z);
      if (y < 0.18 || y > 2.65) continue;
      const sx = 0.65 + rng() * 1.15;
      const sy = 0.34 + rng() * 0.28;
      const sz = 0.65 + rng() * 1.05;
      writeTrsToBuffer(
        pebbleMatrices,
        pebbleCount,
        x,
        y + sy * 0.05,
        z,
        0,
        rng() * Math.PI * 2,
        0,
        sx,
        sy,
        sz,
      );
      pebbleCount += 1;
    }
    pebbleMesh.thinInstanceSetBuffer(
      "matrix",
      pebbleMatrices.subarray(0, pebbleCount * 16),
      16,
      true,
    );
    pebbleMesh.thinInstanceRefreshBoundingInfo(false);
    pebbleMesh.computeWorldMatrix(true);
    pebbleMesh.freezeWorldMatrix();
    this.staticMeshes.push(pebbleMesh);

    // 2. ~320 natural coastal-olive tropical grass & jungle fern tufts (1 ThinInstance draw call, unfrozen 4-light)
    const grassMat = this.createLitMat("ark-grass-tufts-mat", "#ffffff", 4, false);
    grassMat.backFaceCulling = false;

    const tuftMesh = new Mesh("ark-grass-tufts", this.scene);
    const tuftData = new VertexData();
    // 3 crossed tapered triangular blades with earthy-root -> sunlit-olive tip vertex gradient (18 verts, 6 tris)
    const tPos: number[] = [];
    const tNorm: number[] = [];
    const tCol: number[] = [];
    const tIdx: number[] = [];
    const bladeAngles = [0, (Math.PI * 2) / 3, (Math.PI * 4) / 3];
    for (let b = 0; b < bladeAngles.length; b += 1) {
      const a = bladeAngles[b] ?? 0;
      const cosA = Math.cos(a);
      const sinA = Math.sin(a);
      const base = b * 6;
      const w = 0.22;
      const h = 0.56;
      const lean = 0.25;
      // Front-leaning blade
      tPos.push(-w * sinA, 0, w * cosA, w * sinA, 0, -w * cosA, cosA * lean, h, sinA * lean);
      // Opposite-leaning frond blade
      tPos.push(
        -w * 0.8 * sinA,
        0,
        w * 0.8 * cosA,
        w * 0.8 * sinA,
        0,
        -w * 0.8 * cosA,
        -cosA * lean * 1.15,
        h * 0.86,
        -sinA * lean * 1.15,
      );
      for (let k = 0; k < 6; k += 1) {
        tNorm.push(0, 1, 0);
      }
      // Root vertices darker earthy moss (#2f471e), tips warm coastal olive (#667e36)
      tCol.push(
        0.19,
        0.29,
        0.12,
        1,
        0.19,
        0.29,
        0.12,
        1,
        0.4,
        0.5,
        0.21,
        1,
        0.17,
        0.27,
        0.11,
        1,
        0.17,
        0.27,
        0.11,
        1,
        0.37,
        0.47,
        0.19,
        1,
      );
      tIdx.push(base, base + 1, base + 2, base + 3, base + 4, base + 5);
    }
    tuftData.positions = tPos;
    tuftData.normals = tNorm;
    tuftData.colors = tCol;
    tuftData.indices = tIdx;
    tuftData.applyToMesh(tuftMesh, false);
    tuftMesh.material = grassMat;
    tuftMesh.isPickable = false;
    tuftMesh.parent = this.worldRoot;

    const targetTufts = 320;
    const tuftMatrices = new Float32Array(targetTufts * 16);
    let tuftCount = 0;
    attempts = 0;
    const caveEx = ARTIFACT_CAVE_SPEC.entranceX;
    const caveEz = ARTIFACT_CAVE_SPEC.entranceZ;
    const cavePx = ARTIFACT_CAVE_SPEC.pedestalX;
    const cavePz = ARTIFACT_CAVE_SPEC.pedestalZ;
    const caveDx = cavePx - caveEx;
    const caveDz = cavePz - caveEz;
    const caveLenSq = caveDx * caveDx + caveDz * caveDz || 1;
    const caveClearanceSq = 9.0 * 9.0;
    while (tuftCount < targetTufts && attempts < targetTufts * 14) {
      attempts += 1;
      const x = (rng() * 2 - 1) * 82;
      const z = -56 + rng() * 112;
      if (Math.hypot(x, z) > 84) continue;
      if (Math.hypot(x - OBELISK_POS.x, z - OBELISK_POS.z) < 16.5) continue;
      // Exclude Artifact Cave entrance-to-pedestal basalt corridor (9m clearance)
      const tSeg = clamp01(((x - caveEx) * caveDx + (z - caveEz) * caveDz) / caveLenSq);
      const caveDistX = x - (caveEx + caveDx * tSeg);
      const caveDistZ = z - (caveEz + caveDz * tSeg);
      if (caveDistX * caveDistX + caveDistZ * caveDistZ < caveClearanceSq) continue;
      const y = sampleTerrainHeight(x, z);
      if (y < 1.15) continue;
      const s = 0.72 + rng() * 0.78;
      writeTrsToBuffer(
        tuftMatrices,
        tuftCount,
        x,
        y - 0.02,
        z,
        0,
        rng() * Math.PI * 2,
        0,
        s,
        s * (0.85 + rng() * 0.45),
        s,
      );
      tuftCount += 1;
    }
    tuftMesh.thinInstanceSetBuffer("matrix", tuftMatrices.subarray(0, tuftCount * 16), 16, true);
    tuftMesh.thinInstanceRefreshBoundingInfo(false);
    tuftMesh.computeWorldMatrix(true);
    tuftMesh.freezeWorldMatrix();
    this.staticMeshes.push(tuftMesh);
  }

  private buildPropShadowBatch(): { readonly mesh: Mesh; readonly matrices: Float32Array } {
    const shadowTex = createRadialSoftTexture(
      this.scene,
      "ark-contact-shadow-tex",
      0,
      0,
      0,
      0.38,
      1.75,
    );
    this.textures.push(shadowTex);

    const shadowMat = this.createEmissiveMat("ark-contact-shadow-mat", "#000000", false, 0.92);
    shadowMat.opacityTexture = shadowTex;
    shadowMat.zOffset = -1;
    shadowMat.freeze();

    const mesh = CreateGround(
      "ark-prop-shadows",
      { width: 1, height: 1, subdivisions: 1, updatable: false },
      this.scene,
    );
    mesh.material = shadowMat;
    mesh.isPickable = false;
    mesh.parent = this.worldRoot;
    mesh.alwaysSelectAsActiveMesh = true;

    const matrices = new Float32Array(MAX_PROP_SHADOWS * 16);
    mesh.thinInstanceSetBuffer("matrix", matrices, 16, false);
    mesh.thinInstanceCount = 0;
    mesh.computeWorldMatrix(true);
    mesh.freezeWorldMatrix();
    this.staticMeshes.push(mesh);
    return { mesh, matrices };
  }

  private rebuildPropShadowMatrices(): void {
    this.propShadowsDirty = false;
    let count = 0;

    for (const node of this.nodeVisuals.values()) {
      if (node.lastDepleted || count >= MAX_PROP_SHADOWS) continue;
      const baseDiam = getResourceShadowRadius(node.kind);
      if (baseDiam <= 0) continue;
      const diam = baseDiam * node.baseScale;
      writeTrsToBuffer(
        this.propShadowMatrices,
        count,
        node.baseX,
        node.baseY + 0.04,
        node.baseZ,
        0,
        0,
        0,
        diam,
        1,
        diam,
      );
      count += 1;
    }

    for (const st of this.structureVisuals.values()) {
      if (count >= MAX_PROP_SHADOWS) break;
      const diam = getStructureShadowRadius(st.kind);
      if (diam <= 0) continue;
      writeTrsToBuffer(
        this.propShadowMatrices,
        count,
        st.baseX,
        st.baseY + 0.04,
        st.baseZ,
        0,
        0,
        0,
        diam,
        1,
        diam,
      );
      count += 1;
    }

    this.propShadowsMesh.thinInstanceCount = count;
    if (count > 0) {
      this.propShadowsMesh.thinInstanceBufferUpdated("matrix");
    }
  }

  private buildRainVolume(): {
    readonly root: TransformNode;
    readonly layerA: Mesh;
    readonly layerB: AbstractMesh;
  } {
    const root = new TransformNode("ark-rain-root", this.scene);
    root.parent = this.worldRoot;

    const rainMat = this.createEmissiveMat("ark-rain-mat", "#bfd8ee", true, 0.34, false);
    const rng = createSeededRng(0x5241494e);
    const dropCount = 84;
    const pos = new Float32Array(dropCount * 4 * 3);
    const norm = new Float32Array(dropCount * 4 * 3);
    const indices = new Uint32Array(dropCount * 6);

    for (let i = 0; i < dropCount; i += 1) {
      const angle = rng() * Math.PI * 2;
      const radius = 2.6 + rng() * 17.5;
      const cx = Math.cos(angle) * radius;
      const cz = Math.sin(angle) * radius;
      const cy = rng() * RAIN_FALL_HEIGHT;
      const len = 1.15 + rng() * 0.7;
      const w = 0.018;
      const slantX = 0.22;
      // Orient quad perpendicular to radial direction so streaks read from all camera angles
      const tx = -Math.sin(angle) * w;
      const tz = Math.cos(angle) * w;

      const vBase = i * 4;
      const p = vBase * 3;
      // Bottom-left, bottom-right, top-right, top-left
      pos[p] = cx - tx;
      pos[p + 1] = cy;
      pos[p + 2] = cz - tz;
      pos[p + 3] = cx + tx;
      pos[p + 4] = cy;
      pos[p + 5] = cz + tz;
      pos[p + 6] = cx + slantX + tx;
      pos[p + 7] = cy + len;
      pos[p + 8] = cz + tz;
      pos[p + 9] = cx + slantX - tx;
      pos[p + 10] = cy + len;
      pos[p + 11] = cz - tz;

      for (let k = 0; k < 12; k += 3) {
        norm[p + k] = 0;
        norm[p + k + 1] = 1;
        norm[p + k + 2] = 0;
      }

      const idx = i * 6;
      indices[idx] = vBase;
      indices[idx + 1] = vBase + 1;
      indices[idx + 2] = vBase + 2;
      indices[idx + 3] = vBase;
      indices[idx + 4] = vBase + 2;
      indices[idx + 5] = vBase + 3;
    }

    const layerA = new Mesh("ark-rain-streaks", this.scene);
    const vData = new VertexData();
    vData.positions = pos;
    vData.normals = norm;
    vData.indices = indices;
    vData.applyToMesh(layerA, false);
    layerA.material = rainMat;
    layerA.isPickable = false;
    layerA.parent = root;
    this.staticMeshes.push(layerA);

    const layerB = layerA.createInstance("ark-rain-streaks-2");
    layerB.rotation.y = 1.9;
    layerB.isPickable = false;
    layerB.parent = root;

    root.setEnabled(false);
    return { root, layerA, layerB };
  }

  private buildCampfireParticlePool(): {
    readonly root: TransformNode;
    readonly embersMesh: Mesh;
    readonly emberMatrices: Float32Array;
  } {
    const root = new TransformNode("ark-campfire-particles-root", this.scene);
    root.parent = this.worldRoot;

    const emberMat = this.createEmissiveMat("ark-campfire-ember-mat", "#ffbe42", true);
    const smokeTex = createRadialSoftTexture(
      this.scene,
      "ark-campfire-smoke-tex",
      222,
      228,
      238,
      0.55,
      2.1,
    );
    this.textures.push(smokeTex);
    const smokeMat = this.createEmissiveMat("ark-campfire-smoke-mat", "#d6e0ea", false, 0.3);
    smokeMat.opacityTexture = smokeTex;
    smokeMat.disableDepthWrite = true;
    smokeMat.freeze();

    // ThinInstance-batched rising embers (10 embers in 1 draw call, zero per-frame allocations)
    const embersMesh = CreateBox("ark-campfire-embers", { size: 0.058 }, this.scene);
    embersMesh.material = emberMat;
    embersMesh.isPickable = false;
    embersMesh.alwaysSelectAsActiveMesh = true;
    embersMesh.parent = root;
    const emberMatrices = new Float32Array(CAMPFIRE_EMBER_COUNT * 16);
    for (let i = 0; i < CAMPFIRE_EMBER_COUNT; i += 1) {
      writeTrsToBuffer(emberMatrices, i, 0, 0.4, 0, 0, 0, 0, 1, 1, 1);
    }
    embersMesh.thinInstanceSetBuffer("matrix", emberMatrices, 16, false);
    embersMesh.thinInstanceCount = CAMPFIRE_EMBER_COUNT;
    this.staticMeshes.push(embersMesh);

    // Instanced billboarded smoke wisps (5 puffs in 1 GPU draw call)
    const smokeProto = CreatePlane("ark-campfire-smoke-proto", { size: 0.46 }, this.scene);
    smokeProto.material = smokeMat;
    smokeProto.isPickable = false;
    smokeProto.setEnabled(false);
    smokeProto.parent = root;
    this.staticMeshes.push(smokeProto);

    for (let i = 0; i < CAMPFIRE_SMOKE_COUNT; i += 1) {
      const smoke = smokeProto.createInstance(`ark-campfire-smoke-${String(i)}`);
      smoke.billboardMode = Mesh.BILLBOARDMODE_ALL;
      smoke.isPickable = false;
      smoke.parent = root;
      this.campfireSmokes.push(smoke);
    }

    root.setEnabled(false);
    return { root, embersMesh, emberMatrices };
  }

  private buildResourcePrototypes(): {
    readonly boulderProto: Mesh;
    readonly bushFoliageProto: Mesh;
    readonly bushBerryProto: Mesh;
    readonly beachStoneProto: Mesh;
    readonly metalRockProto: Mesh;
    readonly metalVeinProto: Mesh;
    readonly pearlShellProto: Mesh;
    readonly pearlCoreProto: Mesh;
  } {
    const boulderMat = this.createFallbackLitMat("ark-boulder-mat", "#596066", 4);
    this.boulderFallbackMat = boulderMat;
    const boulderProto = CreateIcoSphere(
      "ark-boulder-proto",
      { radius: 1.05, subdivisions: 1, flat: true },
      this.scene,
    );
    boulderProto.scaling.set(1.18, 0.86, 1.04);
    boulderProto.material = boulderMat;
    boulderProto.isPickable = false;
    boulderProto.setEnabled(false);
    boulderProto.parent = this.worldRoot;

    const bushMat = this.createFallbackLitMat("ark-bush-mat", "#2f7832", 4);
    this.bushFallbackMat = bushMat;
    const bushFoliageProto = CreateIcoSphere(
      "ark-bush-foliage-proto",
      { radius: 0.72, subdivisions: 1, flat: true },
      this.scene,
    );
    bushFoliageProto.scaling.set(1.24, 0.78, 1.18);
    bushFoliageProto.material = bushMat;
    bushFoliageProto.isPickable = false;
    bushFoliageProto.setEnabled(false);
    bushFoliageProto.parent = this.worldRoot;

    const berryMat = this.createFallbackEmissiveMat("ark-bush-berry-mat", "#c95eff", true);
    this.berryFallbackMat = berryMat;
    const bushBerryProto = CreateIcoSphere(
      "ark-bush-berry-proto",
      { radius: 0.14, subdivisions: 0, flat: true },
      this.scene,
    );
    bushBerryProto.material = berryMat;
    bushBerryProto.isPickable = false;
    bushBerryProto.setEnabled(false);
    bushBerryProto.parent = this.worldRoot;

    const stoneMat = this.createLitMat("ark-beach-stone-mat", "#7d848a", 4, false);
    const beachStoneProto = CreateIcoSphere(
      "ark-beach-stone-proto",
      { radius: 0.36, subdivisions: 1, flat: true },
      this.scene,
    );
    beachStoneProto.scaling.set(1.3, 0.56, 1.05);
    beachStoneProto.material = stoneMat;
    beachStoneProto.isPickable = false;
    beachStoneProto.setEnabled(false);
    beachStoneProto.parent = this.worldRoot;
    this.staticMeshes.push(beachStoneProto);

    // Highland metal-node boulder: dark iron-basalt rock + gleaming gold-bronze metallic ore veins
    const metalRockMat = this.createLitMat("ark-metal-node-rock-mat", "#464d54", 4, false);
    metalRockMat.specularColor = Color3.FromHexString("#7b838c");
    metalRockMat.specularPower = 26;
    const metalRockProto = CreateIcoSphere(
      "ark-metal-node-rock-proto",
      { radius: 1.08, subdivisions: 1, flat: true },
      this.scene,
    );
    metalRockProto.scaling.set(1.22, 0.92, 1.08);
    metalRockProto.material = metalRockMat;
    metalRockProto.isPickable = false;
    metalRockProto.setEnabled(false);
    metalRockProto.parent = this.worldRoot;
    this.staticMeshes.push(metalRockProto);

    const metalVeinMat = this.createLitMat("ark-metal-node-vein-mat", "#d4ae58", 4, false);
    metalVeinMat.specularColor = Color3.FromHexString("#ffe6a0");
    metalVeinMat.specularPower = 48;
    metalVeinMat.emissiveColor = Color3.FromHexString("#2e2108");
    const veinParts: Mesh[] = [];
    const veinOffsets: readonly [number, number, number, number, number, number][] = [
      [0.48, 0.42, 0.36, 0.44, 0.24, 0.34],
      [-0.52, 0.34, 0.28, 0.38, 0.22, 0.42],
      [0.14, 0.72, -0.34, 0.42, 0.2, 0.36],
      [-0.18, 0.22, -0.58, 0.36, 0.24, 0.32],
    ];
    for (let i = 0; i < veinOffsets.length; i += 1) {
      const vo = veinOffsets[i];
      if (!vo) continue;
      const chunk = CreateIcoSphere(
        `ark-metal-vein-part-${String(i)}`,
        { radius: 1, subdivisions: 0, flat: true },
        this.scene,
      );
      chunk.position.set(vo[0], vo[1], vo[2]);
      chunk.scaling.set(vo[3], vo[4], vo[5]);
      chunk.computeWorldMatrix(true);
      veinParts.push(chunk);
    }
    const mergedVein = Mesh.MergeMeshes(veinParts, true, true, undefined, false, false);
    const metalVeinProto =
      mergedVein ??
      CreateIcoSphere(
        "ark-metal-node-vein-proto",
        { radius: 0.42, subdivisions: 0, flat: true },
        this.scene,
      );
    metalVeinProto.name = "ark-metal-node-vein-proto";
    metalVeinProto.material = metalVeinMat;
    metalVeinProto.isPickable = false;
    metalVeinProto.setEnabled(false);
    metalVeinProto.parent = this.worldRoot;
    this.staticMeshes.push(metalVeinProto);

    // Seabed silica-pearl giant clam: fluted pale-teal bivalve shell + luminous emissive pearl core
    const pearlShellMat = this.createLitMat("ark-silica-pearl-shell-mat", "#7c949c", 4, false);
    const shellParts: Mesh[] = [];
    const lowerShell = CreateIcoSphere(
      "ark-pearl-shell-lower",
      { radius: 0.56, subdivisions: 1, flat: true },
      this.scene,
    );
    lowerShell.scaling.set(1.22, 0.32, 1.05);
    lowerShell.position.set(0, 0.16, 0);
    lowerShell.computeWorldMatrix(true);
    shellParts.push(lowerShell);

    const upperShell = CreateIcoSphere(
      "ark-pearl-shell-upper",
      { radius: 0.54, subdivisions: 1, flat: true },
      this.scene,
    );
    upperShell.scaling.set(1.18, 0.28, 1.0);
    upperShell.position.set(0, 0.52, -0.22);
    upperShell.rotation.x = -0.68;
    upperShell.computeWorldMatrix(true);
    shellParts.push(upperShell);

    const mergedShell = Mesh.MergeMeshes(shellParts, true, true, undefined, false, false);
    const pearlShellProto =
      mergedShell ??
      CreateIcoSphere(
        "ark-silica-pearl-shell-proto",
        { radius: 0.52, subdivisions: 1, flat: true },
        this.scene,
      );
    pearlShellProto.name = "ark-silica-pearl-shell-proto";
    pearlShellProto.material = pearlShellMat;
    pearlShellProto.isPickable = false;
    pearlShellProto.setEnabled(false);
    pearlShellProto.parent = this.worldRoot;
    this.staticMeshes.push(pearlShellProto);

    const pearlCoreMat = this.createEmissiveMat("ark-silica-pearl-core-mat", "#dff7ff", true);
    const pearlCoreProto = CreateSphere(
      "ark-silica-pearl-core-proto",
      { diameter: 0.34, segments: 8 },
      this.scene,
    );
    pearlCoreProto.material = pearlCoreMat;
    pearlCoreProto.isPickable = false;
    pearlCoreProto.setEnabled(false);
    pearlCoreProto.parent = this.worldRoot;
    this.staticMeshes.push(pearlCoreProto);

    return {
      boulderProto,
      bushFoliageProto,
      bushBerryProto,
      beachStoneProto,
      metalRockProto,
      metalVeinProto,
      pearlShellProto,
      pearlCoreProto,
    };
  }

  private buildObeliskLandmark(): { readonly root: TransformNode; readonly terminalRing: Mesh } {
    const root = new TransformNode("ark-obelisk-root", this.scene);
    root.position.set(OBELISK_POS.x, OBELISK_PLATEAU_Y, OBELISK_POS.z);
    root.parent = this.worldRoot;

    // Towering translucent emerald-cyan vertical sky beam (visible from South Beach spawn!)
    const beamMat = this.createEmissiveMat("ark-obelisk-beam-mat", "#52f0b8", true, 0.25, false);
    const beam = CreateCylinder(
      "ark-obelisk-sky-beam",
      { height: 135, diameterTop: 1.4, diameterBottom: 2.8, tessellation: 12 },
      this.scene,
    );
    beam.position.y = 76;
    beam.material = beamMat;
    beam.isPickable = false;
    beam.parent = root;
    beam.computeWorldMatrix(true);
    beam.freezeWorldMatrix();
    this.staticMeshes.push(beam);

    // 3 slowly counter-rotating glowing energy rings (alien-obelisk.glb has zero static rings)
    const ringMat = this.createEmissiveMat("ark-obelisk-ring-mat", "#4be8cc", true);
    const ringConfigs: readonly {
      readonly y: number;
      readonly diameter: number;
      readonly thickness: number;
    }[] = [
      { y: 12.5, diameter: 8.6, thickness: 0.26 },
      { y: 16.5, diameter: 6.6, thickness: 0.22 },
      { y: 20.5, diameter: 4.8, thickness: 0.18 },
    ];
    for (let i = 0; i < ringConfigs.length; i += 1) {
      const cfg = ringConfigs[i];
      if (!cfg) continue;
      const ring = CreateTorus(
        `ark-obelisk-halo-${String(i)}`,
        { diameter: cfg.diameter, thickness: cfg.thickness, tessellation: 6 },
        this.scene,
      );
      ring.position.y = cfg.y;
      ring.material = ringMat;
      ring.isPickable = false;
      ring.parent = root;
      this.obeliskRingMeshes.push(ring);
      this.staticMeshes.push(ring);
    }

    // Glowing Tribute Terminal console ring on south front of pedestal
    const terminalRing = CreateTorus(
      "ark-obelisk-terminal-ring",
      { diameter: 2.2, thickness: 0.14, tessellation: 6 },
      this.scene,
    );
    terminalRing.position.set(0, 1.3, -4.4);
    terminalRing.rotation.x = Math.PI * 0.25;
    terminalRing.material = ringMat;
    terminalRing.isPickable = false;
    terminalRing.parent = root;
    this.staticMeshes.push(terminalRing);

    const compiled = this.catalog.instantiate("alien-obelisk", {
      namePrefix: "ark-obelisk-glb",
    });
    if (compiled) {
      compiled.root.parent = root;
      compiled.freeze();
      this.obeliskInstance = compiled;
      this.obeliskUsingCompiled = true;
    } else {
      const obsidianMat = new StandardMaterial("ark-obelisk-fb-obsidian", this.scene);
      obsidianMat.diffuseColor = Color3.FromHexString("#384754");
      obsidianMat.specularColor = Color3.FromHexString("#6aa8c4");
      obsidianMat.specularPower = 36;
      obsidianMat.maxSimultaneousLights = 4;
      this.fallbackMaterials.push(obsidianMat);

      const pedestal = CreateCylinder(
        "ark-obelisk-fb-pedestal",
        { height: 2.4, diameterTop: 7.4, diameterBottom: 9.2, tessellation: 6 },
        this.scene,
      );
      pedestal.position.y = 1.2;
      pedestal.material = obsidianMat;
      pedestal.isPickable = false;
      pedestal.parent = root;

      const spire = CreateCylinder(
        "ark-obelisk-fb-spire",
        { height: 21, diameterTop: 0.35, diameterBottom: 4.8, tessellation: 6 },
        this.scene,
      );
      spire.position.y = 13.5;
      spire.material = obsidianMat;
      spire.isPickable = false;
      spire.parent = root;

      this.obeliskFallbacks.push(pedestal, spire);
    }

    return { root, terminalRing };
  }

  private buildDeathBeacon(): { readonly root: TransformNode; readonly diamond: Mesh } {
    const root = new TransformNode("ark-death-beacon-root", this.scene);
    root.parent = this.worldRoot;

    const beamMat = this.createEmissiveMat("ark-death-beam-mat", "#38f28b", true, 0.34);
    const beam = CreateCylinder(
      "ark-death-beam",
      { height: 90, diameterTop: 0.45, diameterBottom: 0.9, tessellation: 8 },
      this.scene,
    );
    beam.position.y = 45;
    beam.material = beamMat;
    beam.isPickable = false;
    beam.parent = root;
    this.staticMeshes.push(beam);

    const diamondMat = this.createEmissiveMat("ark-death-diamond-mat", "#80ffba", true);
    const diamond = CreateIcoSphere(
      "ark-death-diamond",
      { radius: 0.48, subdivisions: 0, flat: true },
      this.scene,
    );
    diamond.scaling.set(0.75, 1.35, 0.75);
    diamond.position.y = 2.4;
    diamond.material = diamondMat;
    diamond.isPickable = false;
    diamond.parent = root;
    this.staticMeshes.push(diamond);

    // Grounded leather survivor backpack / death cache bag resting cleanly beneath the beam
    const leatherMat = this.createLitMat("ark-death-backpack-leather-mat", "#6b472c", 4, false);
    const buckleMat = this.createLitMat("ark-death-backpack-buckle-mat", "#c9a452", 4, false);
    const packParts: Mesh[] = [];

    const mainBag = CreateBox(
      "ark-death-pack-body",
      { width: 0.62, height: 0.44, depth: 0.42 },
      this.scene,
    );
    mainBag.position.set(0, 0.22, 0);
    mainBag.rotation.z = 0.08;
    mainBag.computeWorldMatrix(true);
    packParts.push(mainBag);

    const topFlap = CreateBox(
      "ark-death-pack-flap",
      { width: 0.64, height: 0.14, depth: 0.44 },
      this.scene,
    );
    topFlap.position.set(0.02, 0.45, 0.03);
    topFlap.rotation.x = 0.14;
    topFlap.computeWorldMatrix(true);
    packParts.push(topFlap);

    const bedroll = CreateCylinder(
      "ark-death-pack-bedroll",
      { height: 0.68, diameter: 0.2, tessellation: 8 },
      this.scene,
    );
    bedroll.rotation.z = Math.PI * 0.5;
    bedroll.position.set(0, 0.54, -0.14);
    bedroll.computeWorldMatrix(true);
    packParts.push(bedroll);

    const mergedPack = Mesh.MergeMeshes(packParts, true, true, undefined, false, false);
    if (mergedPack) {
      mergedPack.name = "ark-death-backpack";
      mergedPack.material = leatherMat;
      mergedPack.isPickable = false;
      mergedPack.parent = root;
      this.staticMeshes.push(mergedPack);
    }

    const buckleParts: Mesh[] = [];
    for (const bx of [-0.16, 0.16]) {
      const buckle = CreateBox(
        `ark-death-pack-buckle-${String(bx)}`,
        { width: 0.08, height: 0.1, depth: 0.04 },
        this.scene,
      );
      buckle.position.set(bx, 0.34, 0.23);
      buckle.computeWorldMatrix(true);
      buckleParts.push(buckle);
    }
    const mergedBuckles = Mesh.MergeMeshes(buckleParts, true, true, undefined, false, false);
    if (mergedBuckles) {
      mergedBuckles.name = "ark-death-backpack-buckles";
      mergedBuckles.material = buckleMat;
      mergedBuckles.isPickable = false;
      mergedBuckles.parent = root;
      this.staticMeshes.push(mergedBuckles);
    }

    root.setEnabled(false);
    return { root, diamond };
  }

  private buildPlacementGhost(): {
    readonly root: TransformNode;
    readonly mat: StandardMaterial;
    readonly ghosts: Readonly<Record<StructureKind, Mesh>>;
  } {
    const root = new TransformNode("ark-placement-ghost-root", this.scene);
    root.parent = this.worldRoot;

    const mat = this.createEmissiveMat("ark-placement-ghost-mat", "#3be87a", false, 0.42);
    const registerGhost = (mesh: Mesh, yPos: number): Mesh => {
      mesh.position.y = yPos;
      mesh.material = mat;
      mesh.isPickable = false;
      mesh.setEnabled(false);
      mesh.parent = root;
      this.staticMeshes.push(mesh);
      return mesh;
    };

    const campfire = registerGhost(
      CreateCylinder(
        "ark-placement-ghost-campfire",
        { height: 0.7, diameterTop: 0.85, diameterBottom: 1.1, tessellation: 10 },
        this.scene,
      ),
      0.35,
    );
    const thatchHut = registerGhost(
      CreateBox("ark-placement-ghost-hut", { width: 3.5, height: 3.1, depth: 3.6 }, this.scene),
      1.55,
    );
    const storageBox = registerGhost(
      CreateBox(
        "ark-placement-ghost-storage-box",
        { width: 1.32, height: 0.85, depth: 0.86 },
        this.scene,
      ),
      0.425,
    );
    const woodShelter = registerGhost(
      CreateBox(
        "ark-placement-ghost-wood-shelter",
        { width: 3.9, height: 3.45, depth: 4.3 },
        this.scene,
      ),
      1.725,
    );
    const mortarPestle = registerGhost(
      CreateCylinder(
        "ark-placement-ghost-mortar-pestle",
        { height: 0.56, diameterTop: 0.64, diameterBottom: 0.54, tessellation: 10 },
        this.scene,
      ),
      0.28,
    );
    const refiningForge = registerGhost(
      CreateCylinder(
        "ark-placement-ghost-refining-forge",
        { height: 2.15, diameterTop: 0.75, diameterBottom: 1.8, tessellation: 10 },
        this.scene,
      ),
      1.075,
    );
    const smithy = registerGhost(
      CreateBox(
        "ark-placement-ghost-smithy",
        { width: 1.68, height: 1.45, depth: 0.96 },
        this.scene,
      ),
      0.725,
    );
    const foundation = registerGhost(
      CreateBox(
        "ark-placement-ghost-foundation",
        { width: SNAP_GRID_SIZE, height: 0.36, depth: SNAP_GRID_SIZE },
        this.scene,
      ),
      0.18,
    );
    const wall = registerGhost(
      CreateBox(
        "ark-placement-ghost-wall",
        { width: SNAP_GRID_SIZE, height: 2.86, depth: 0.24 },
        this.scene,
      ),
      1.43,
    );
    const doorframe = registerGhost(
      CreateBox(
        "ark-placement-ghost-doorframe",
        { width: SNAP_GRID_SIZE, height: 2.86, depth: 0.28 },
        this.scene,
      ),
      1.43,
    );
    const roof = registerGhost(
      CreateBox(
        "ark-placement-ghost-roof",
        { width: SNAP_GRID_SIZE + 0.1, height: 0.24, depth: SNAP_GRID_SIZE + 0.1 },
        this.scene,
      ),
      0.12,
    );

    const ghosts: Readonly<Record<StructureKind, Mesh>> = {
      campfire,
      "thatch-hut": thatchHut,
      "storage-box": storageBox,
      "wood-shelter": woodShelter,
      "mortar-pestle": mortarPestle,
      "refining-forge": refiningForge,
      smithy,
      foundation,
      wall,
      doorframe,
      roof,
    };

    root.setEnabled(false);
    return { root, mat, ghosts };
  }

  private updateSunShadowFrustum(player: ArkSnapshot["player"]): void {
    const snapX = Math.round(player.x / SHADOW_SNAP_GRID) * SHADOW_SNAP_GRID;
    const snapY = Math.round(player.y / SHADOW_SNAP_GRID) * SHADOW_SNAP_GRID;
    const snapZ = Math.round(player.z / SHADOW_SNAP_GRID) * SHADOW_SNAP_GRID;
    if (
      snapX === this.lastShadowSnapX &&
      snapY === this.lastShadowSnapY &&
      snapZ === this.lastShadowSnapZ
    ) {
      return;
    }
    this.lastShadowSnapX = snapX;
    this.lastShadowSnapY = snapY;
    this.lastShadowSnapZ = snapZ;

    const dir = this.sunLight.direction;
    this.sunLight.position.set(snapX - dir.x * 58, snapY - dir.y * 58, snapZ - dir.z * 58);
  }

  private syncAtmosphereAndUnderwater(snapshot: ArkSnapshot, elapsedSeconds: number): void {
    const underwater = snapshot.player.underwater;

    if (underwater !== this.underwaterVisualActive) {
      this.underwaterVisualActive = underwater;
      this.underwaterCausticsMesh.setEnabled(underwater);
      this.underwaterBubblesRoot.setEnabled(underwater);
      this.waterMat.backFaceCulling = !underwater;
      if (underwater) {
        this.waterMat.emissiveColor.copyFrom(COLOR_UNDERWATER_WATER_EMISSIVE);
        if (this.lastSunEnabled !== false) {
          this.sunDiscMesh.setEnabled(false);
          this.lastSunEnabled = false;
        }
        if (this.lastMoonEnabled !== false) {
          this.moonDiscMesh.setEnabled(false);
          this.lastMoonEnabled = false;
        }
        if (this.lastStarsEnabled !== false) {
          this.starfieldMesh.setEnabled(false);
          this.lastStarsEnabled = false;
        }
        if (this.shadowGenerator) {
          this.shadowGenerator.darkness = 0.85;
        }
      } else {
        this.waterMat.emissiveColor.copyFrom(COLOR_SURFACE_WATER_EMISSIVE);
        this.lastCausticAnchorX = Number.NaN;
        this.lastCausticAnchorZ = Number.NaN;
        // Force immediate surface sky/fog/light re-application on surfacing
        this.lastLightingMinute = -1;
      }
    }

    if (underwater) {
      const depthT = clamp01((WATER_Y - snapshot.player.y) / 4.5);
      Color3.LerpToRef(COLOR_UNDERWATER_SHALLOW, COLOR_UNDERWATER_DEEP, depthT, SCRATCH_UW_FOG);
      this.scene.fogStart = 4;
      this.scene.fogEnd = 38;
      this.scene.fogColor.copyFrom(SCRATCH_UW_FOG);
      this.scene.clearColor.set(SCRATCH_UW_FOG.r, SCRATCH_UW_FOG.g, SCRATCH_UW_FOG.b, 1);
      this.skyDomeMat.emissiveColor.copyFrom(SCRATCH_UW_FOG);
      this.horizonBandMat.emissiveColor.copyFrom(SCRATCH_UW_FOG);
      this.scene.environmentIntensity = 0.42;

      this.hemiLight.diffuse.copyFrom(COLOR_UNDERWATER_LIGHT);
      this.hemiLight.groundColor.copyFrom(COLOR_UNDERWATER_GND);
      this.hemiLight.intensity = lerp(0.68, 0.46, depthT);

      this.sunLight.diffuse.copyFrom(COLOR_UNDERWATER_LIGHT);
      this.sunLight.specular.copyFrom(COLOR_UNDERWATER_LIGHT);
      this.sunLight.intensity = lerp(0.55, 0.3, depthT);

      // Terrain-draped 12x12 seabed caustic lace (re-draped in-place whenever diver swims > 2m)
      const sinYaw = Math.sin(snapshot.player.yaw);
      const cosYaw = Math.cos(snapshot.player.yaw);
      const causticAnchorX = snapshot.player.x + sinYaw * 3.5;
      const causticAnchorZ = snapshot.player.z + cosYaw * 3.5;
      const cdx = causticAnchorX - this.lastCausticAnchorX;
      const cdz = causticAnchorZ - this.lastCausticAnchorZ;
      if (
        Number.isNaN(this.lastCausticAnchorX) ||
        Number.isNaN(this.lastCausticAnchorZ) ||
        cdx * cdx + cdz * cdz > UNDERWATER_CAUSTIC_REDRAPE_DIST_SQ
      ) {
        this.drapeUnderwaterCaustics(causticAnchorX, causticAnchorZ);
      }
      this.underwaterCausticsTex.uOffset = (elapsedSeconds * 0.065) % 1;
      this.underwaterCausticsTex.vOffset =
        (elapsedSeconds * 0.048 + Math.sin(elapsedSeconds * 0.7) * 0.02) % 1;

      // Rising pearlescent breath bubbles forward of camera eye (1.65–4.5m ahead, zero allocations)
      const eyeY = Math.max(
        sampleTerrainHeight(snapshot.player.x, snapshot.player.z) + 0.35,
        snapshot.player.y + PLAYER_EYE_HEIGHT,
      );
      this.underwaterBubblesRoot.position.set(snapshot.player.x, eyeY, snapshot.player.z);

      const cosPitch = Math.cos(snapshot.player.pitch);
      const fwdX = sinYaw * cosPitch;
      const fwdY = Math.sin(snapshot.player.pitch);
      const fwdZ = cosYaw * cosPitch;
      const rightX = cosYaw;
      const rightZ = -sinYaw;
      const surfaceCeiling = WATER_Y - 0.08 - eyeY;

      for (let i = 0; i < UNDERWATER_BUBBLE_COUNT; i += 1) {
        const life = (elapsedSeconds * 0.38 + i / UNDERWATER_BUBBLE_COUNT) % 1;
        const distT = ((i * 7) % UNDERWATER_BUBBLE_COUNT) / (UNDERWATER_BUBBLE_COUNT - 1);
        const ahead = 1.65 + distT * 2.85;
        const sideRatio = ((i % 6) - 2.5) / 2.5;
        const side =
          sideRatio * (0.45 + ahead * 0.3) + Math.sin(elapsedSeconds * 2.3 + i * 1.7) * 0.09;
        const bx = fwdX * ahead + rightX * side;
        const bz = fwdZ * ahead + rightZ * side;

        const startBy = fwdY * ahead - 0.72;
        const riseSpan = Math.min(1.85, Math.max(0.55, surfaceCeiling - startBy));
        const floorLocal =
          sampleTerrainHeight(snapshot.player.x + bx, snapshot.player.z + bz) + 0.15 - eyeY;
        const by = Math.min(surfaceCeiling, Math.max(floorLocal, startBy + life * riseSpan));

        const fade = life > 0.85 ? 1 - (life - 0.85) * 2.5 : 1;
        const s = (0.84 + (i % 4) * 0.125) * fade;
        writeTrsToBuffer(this.underwaterBubbleMatrices, i, bx, by, bz, 0, 0, 0, s, s, s);
      }
      this.underwaterBubblesMesh.thinInstanceBufferUpdated("matrix");
      return;
    }

    this.applyDayNightLighting(snapshot.timeMinutes, snapshot.weather, elapsedSeconds);
  }

  private applyDayNightLighting(
    timeMinutes: number,
    weather: WeatherKind,
    elapsedSeconds: number,
  ): void {
    const wrapped = ((timeMinutes % DAY_MINUTES) + DAY_MINUTES) % DAY_MINUTES;
    const wetNow = weather === "rain";
    if (wetNow !== this.lastTerrainWet) {
      this.lastTerrainWet = wetNow;
      if (wetNow) {
        this.terrainMat.diffuseColor.copyFrom(COLOR_TERRAIN_WET);
        this.terrainMat.specularColor.copyFrom(COLOR_WET_SPEC);
        this.terrainMat.specularPower = 28;
      } else {
        this.terrainMat.diffuseColor.copyFrom(COLOR_TERRAIN_DRY);
        this.terrainMat.specularColor.copyFrom(COLOR_LOW_SPEC);
        this.terrainMat.specularPower = 14;
      }
    }

    const stormCycle = ((elapsedSeconds % 11.5) + 11.5) % 11.5;
    const lightningFlash =
      weather === "rain"
        ? stormCycle < 0.12
          ? Math.sin((stormCycle / 0.12) * Math.PI)
          : stormCycle > 0.18 && stormCycle < 0.34
            ? Math.sin(((stormCycle - 0.18) / 0.16) * Math.PI) * 0.72
            : 0
        : 0;
    const lightningNow = lightningFlash > 0.01;

    if (
      weather === this.lastWeather &&
      Math.abs(wrapped - this.lastLightingMinute) < 0.05 &&
      !lightningNow &&
      !this.lastLightningActive
    ) {
      return;
    }
    this.lastLightingMinute = wrapped;
    this.lastWeather = weather;
    this.lastLightningActive = lightningNow;

    const frames = LIGHTING_KEYFRAMES;
    const count = frames.length;
    const firstFrame = frames[0];
    if (!firstFrame) {
      return;
    }
    let idxA = count - 1;
    let idxB = 0;

    for (let i = 0; i < count; i += 1) {
      const curr = frames[i];
      const next = frames[(i + 1) % count];
      if (!curr || !next) continue;
      const nextMin = i === count - 1 ? next.minute + DAY_MINUTES : next.minute;
      const sampleMin =
        i === count - 1 && wrapped < firstFrame.minute ? wrapped + DAY_MINUTES : wrapped;
      if (sampleMin >= curr.minute && sampleMin <= nextMin) {
        idxA = i;
        idxB = (i + 1) % count;
        break;
      }
    }

    const a = frames[idxA];
    const b = frames[idxB];
    if (!a || !b) {
      return;
    }
    const span = idxB === 0 ? b.minute + DAY_MINUTES - a.minute : b.minute - a.minute;
    const rawDelta =
      idxB === 0 && wrapped < a.minute ? wrapped + DAY_MINUTES - a.minute : wrapped - a.minute;
    const t = span > 0 ? clamp01(rawDelta / span) : 0;

    Color3.LerpToRef(a.skyZenith, b.skyZenith, t, SCRATCH_ZENITH);
    Color3.LerpToRef(a.skyHorizon, b.skyHorizon, t, SCRATCH_HORIZON);
    Color3.LerpToRef(a.fog, b.fog, t, SCRATCH_FOG);
    Color3.LerpToRef(a.hemiDiffuse, b.hemiDiffuse, t, SCRATCH_HEMI_DIFF);
    Color3.LerpToRef(a.hemiGround, b.hemiGround, t, SCRATCH_HEMI_GND);
    Color3.LerpToRef(a.sunColor, b.sunColor, t, SCRATCH_SUN_COL);
    Color3.LerpToRef(a.cloudTint, b.cloudTint, t, SCRATCH_CLOUD);
    Color3.LerpToRef(a.waterTint, b.waterTint, t, SCRATCH_WATER);
    Vector3.LerpToRef(a.sunDir, b.sunDir, t, SCRATCH_SUN_DIR);
    SCRATCH_SUN_DIR.normalize();

    let fogStart = lerp(a.fogStart, b.fogStart, t);
    let fogEnd = lerp(a.fogEnd, b.fogEnd, t);
    let hemiIntensity = lerp(a.hemiIntensity, b.hemiIntensity, t);
    let sunIntensity = lerp(a.sunIntensity, b.sunIntensity, t);
    let envIntensity = lerp(a.envIntensity, b.envIntensity, t);
    const sunVis = lerp(a.sunVisible, b.sunVisible, t);
    const moonVis = lerp(a.moonVisible, b.moonVisible, t);
    this.lastSunVisible = sunVis;
    this.lastMoonVisible = moonVis;

    if (weather === "rain") {
      const stormMix = 0.58 * (1 - moonVis * 0.45);
      Color3.LerpToRef(SCRATCH_ZENITH, COLOR_RAIN_SKY, stormMix, SCRATCH_ZENITH);
      Color3.LerpToRef(SCRATCH_HORIZON, COLOR_RAIN_HORIZON, stormMix, SCRATCH_HORIZON);
      Color3.LerpToRef(SCRATCH_FOG, COLOR_RAIN_HORIZON, stormMix, SCRATCH_FOG);
      Color3.LerpToRef(SCRATCH_SUN_COL, COLOR_RAIN_SUN, 0.5, SCRATCH_SUN_COL);
      Color3.LerpToRef(SCRATCH_CLOUD, COLOR_RAIN_HORIZON, 0.65, SCRATCH_CLOUD);
      fogStart *= 0.58;
      fogEnd *= 0.68;
      sunIntensity *= 0.54;
      hemiIntensity *= 0.85;
      envIntensity *= 0.78;
    } else if (weather === "fog") {
      const mistTarget = moonVis > 0.5 ? COLOR_FOG_NIGHT : COLOR_FOG_MIST;
      Color3.LerpToRef(SCRATCH_HORIZON, mistTarget, 0.65, SCRATCH_HORIZON);
      Color3.LerpToRef(SCRATCH_FOG, mistTarget, 0.72, SCRATCH_FOG);
      Color3.LerpToRef(SCRATCH_CLOUD, mistTarget, 0.5, SCRATCH_CLOUD);
      fogStart = 12;
      fogEnd = 74;
      sunIntensity *= 0.72;
      envIntensity *= 0.86;
    }

    if (lightningNow) {
      const skyFlash = lightningFlash * 0.65;
      Color3.LerpToRef(SCRATCH_ZENITH, COLOR_LIGHTNING_FLASH, skyFlash, SCRATCH_FLASH_ZENITH);
      Color3.LerpToRef(
        SCRATCH_HORIZON,
        COLOR_LIGHTNING_FLASH,
        lightningFlash * 0.55,
        SCRATCH_FLASH_HORIZON,
      );
      this.scene.clearColor.set(
        SCRATCH_FLASH_ZENITH.r,
        SCRATCH_FLASH_ZENITH.g,
        SCRATCH_FLASH_ZENITH.b,
        1,
      );
      this.skyDomeMat.emissiveColor.copyFrom(SCRATCH_FLASH_ZENITH);
      this.horizonBandMat.emissiveColor.copyFrom(SCRATCH_FLASH_HORIZON);
      hemiIntensity += lightningFlash * 0.52;
      sunIntensity += lightningFlash * 0.7;
    } else {
      this.scene.clearColor.set(SCRATCH_ZENITH.r, SCRATCH_ZENITH.g, SCRATCH_ZENITH.b, 1);
      this.skyDomeMat.emissiveColor.copyFrom(SCRATCH_ZENITH);
      this.horizonBandMat.emissiveColor.copyFrom(SCRATCH_HORIZON);
    }

    this.scene.fogColor.copyFrom(SCRATCH_FOG);
    this.scene.fogStart = fogStart;
    this.scene.fogEnd = fogEnd;
    this.scene.environmentIntensity = envIntensity;

    this.cloudMat.diffuseColor.copyFrom(SCRATCH_CLOUD);
    const cloudNightBlend = clamp01(moonVis);
    Color3.LerpToRef(SCRATCH_HORIZON, SCRATCH_CLOUD, 0.55, SCRATCH_CLOUD_EMISSIVE);
    SCRATCH_CLOUD_EMISSIVE.scaleToRef(
      lerp(0.42, 0.24, cloudNightBlend),
      this.cloudMat.emissiveColor,
    );
    this.cloudMat.alpha = lerp(0.85, 0.44, cloudNightBlend);
    this.waterMat.diffuseColor.copyFrom(SCRATCH_WATER);

    this.hemiLight.diffuse.copyFrom(SCRATCH_HEMI_DIFF);
    this.hemiLight.groundColor.copyFrom(SCRATCH_HEMI_GND);
    this.hemiLight.intensity = hemiIntensity;

    this.sunLight.direction.copyFrom(SCRATCH_SUN_DIR);
    this.sunLight.diffuse.copyFrom(SCRATCH_SUN_COL);
    this.sunLight.specular.copyFrom(SCRATCH_SUN_COL);
    this.sunLight.intensity = sunIntensity;
    this.lastShadowSnapX = Number.NaN;
    if (this.shadowGenerator) {
      this.shadowGenerator.darkness = lerp(0.16, 0.56, clamp01(1 - sunVis));
    }

    // Position sun & moon opposite directional light vector
    const sunEnabled = sunVis > 0.05 && weather !== "rain";
    if (sunEnabled !== this.lastSunEnabled) {
      this.sunDiscMesh.setEnabled(sunEnabled);
      this.lastSunEnabled = sunEnabled;
    }
    if (sunEnabled) {
      this.sunDiscMesh.position.set(
        -SCRATCH_SUN_DIR.x * 162,
        Math.max(12, -SCRATCH_SUN_DIR.y * 162),
        -SCRATCH_SUN_DIR.z * 162,
      );
    }

    const moonEnabled = moonVis > 0.05;
    if (moonEnabled !== this.lastMoonEnabled) {
      this.moonDiscMesh.setEnabled(moonEnabled);
      this.lastMoonEnabled = moonEnabled;
    }
    if (moonEnabled) {
      this.moonDiscMesh.position.set(
        -SCRATCH_SUN_DIR.x * 160,
        Math.max(24, -SCRATCH_SUN_DIR.y * 160),
        -SCRATCH_SUN_DIR.z * 160,
      );
    }

    const starsEnabled = moonVis > 0.12 && weather === "clear";
    if (starsEnabled !== this.lastStarsEnabled) {
      this.starfieldMesh.setEnabled(starsEnabled);
      this.lastStarsEnabled = starsEnabled;
    }
  }

  private animateVolcanoAndPteranodons(elapsedSeconds: number): void {
    // Gentle volcanic smoke puffs rising & drifting northeast
    for (let i = 0; i < this.volcanoSmokePuffs.length; i += 1) {
      const puff = this.volcanoSmokePuffs[i];
      if (!puff) continue;
      const cycle = (((elapsedSeconds * 0.055 + i / this.volcanoSmokePuffs.length) % 1) + 1) % 1;
      puff.position.set(78 + cycle * 11, 42.5 + cycle * 22, 98 + cycle * 6);
      const scale = 0.8 + cycle * 1.45;
      puff.scaling.set(scale, scale * 0.72, scale);
    }

    // 4 soaring distant Pteranodon silhouettes circling high above the Island
    for (let i = 0; i < this.pteranodons.length; i += 1) {
      const p = this.pteranodons[i];
      if (!p) continue;
      const theta = p.phase + elapsedSeconds * p.angularSpeed;
      const x = p.centerX + Math.cos(theta) * p.orbitRadius;
      const z = p.centerZ + Math.sin(theta) * p.orbitRadius;
      const y = p.altitude + Math.sin(elapsedSeconds * 0.65 + p.phase) * 2.2;
      p.root.position.set(x, y, z);

      // Face tangent to circular orbit (+Z forward in local space)
      const dirSign = p.angularSpeed >= 0 ? 1 : -1;
      const vx = -Math.sin(theta) * dirSign;
      const vz = Math.cos(theta) * dirSign;
      p.root.rotation.y = Math.atan2(vx, vz);
      p.root.rotation.z = -dirSign * 0.16;

      // Natural soaring rhythm: brief 2-flap pulse followed by long serene glide
      const flapCycle = (elapsedSeconds * 0.38 + p.phase) % 1;
      const flapEnv = flapCycle < 0.3 ? Math.sin((flapCycle / 0.3) * Math.PI) : 0;
      const flapAngle = Math.sin(elapsedSeconds * 7.2 + p.phase) * 0.38 * flapEnv;
      p.leftWing.rotation.z = -flapAngle;
      p.rightWing.rotation.z = -flapAngle;
    }
  }

  private syncWeatherVfx(snapshot: ArkSnapshot, elapsedSeconds: number): void {
    const raining = snapshot.weather === "rain" && !snapshot.player.underwater;
    if (raining !== this.lastRainEnabled) {
      this.rainRoot.setEnabled(raining);
      this.lastRainEnabled = raining;
    }
    if (raining) {
      this.rainRoot.position.set(snapshot.player.x, snapshot.player.y - 2, snapshot.player.z);
      const fallA = (elapsedSeconds * 24) % RAIN_FALL_HEIGHT;
      const fallB = (elapsedSeconds * 24 + RAIN_FALL_HEIGHT * 0.5) % RAIN_FALL_HEIGHT;
      this.rainLayerA.position.y = RAIN_FALL_HEIGHT * 0.5 - fallA;
      this.rainLayerB.position.y = RAIN_FALL_HEIGHT * 0.5 - fallB;
    }
  }

  private disposeStructureVisual(visual: StructureVisual): void {
    for (const sm of visual.shadowMeshes) {
      this.removeShadowCaster(sm);
    }
    visual.shadowMeshes.length = 0;
    visual.instance?.dispose();
    for (const m of visual.fallbackMeshes) {
      m.dispose();
    }
    visual.doorPivot?.dispose();
    visual.firePoolMesh?.dispose();
    visual.root.dispose();
  }

  private resetDynamicWorld(worldRevision: number): void {
    this.lastWorldRevision = worldRevision;
    this.lastNodesRef = null;
    this.activeShakingCount = 0;

    for (const batch of this.resourceBatches.values()) {
      this.disposeResourceBatch(batch);
    }
    this.resourceBatches.clear();
    this.nodeVisuals.clear();

    for (const st of this.structureVisuals.values()) {
      this.disposeStructureVisual(st);
    }
    this.structureVisuals.clear();
    this.seenStructureIds.clear();

    for (const beacon of this.beaconVisuals.values()) {
      beacon.instance?.dispose();
      for (const m of beacon.fallbackMeshes) {
        m.dispose();
      }
      beacon.beamMesh.dispose();
      beacon.ringMesh.dispose();
      beacon.podAnchor.dispose();
      beacon.root.dispose();
    }
    this.beaconVisuals.clear();

    for (const note of this.explorerNoteVisuals.values()) {
      note.instance?.dispose();
      for (const m of note.fallbackMeshes) {
        m.dispose();
      }
      note.auraMesh.dispose();
      note.root.dispose();
    }
    this.explorerNoteVisuals.clear();

    this.propShadowsMesh.thinInstanceCount = 0;
    this.propShadowsDirty = true;
    this.shadowCastersDirty = true;
    this.lastShadowFilterX = Number.NaN;
    this.lastShadowFilterZ = Number.NaN;
    this.lastShadowFilterTime = Number.NEGATIVE_INFINITY;
    this.lastCausticAnchorX = Number.NaN;
    this.lastCausticAnchorZ = Number.NaN;
    this.lastPlacementYawInputX = Number.NaN;
    this.lastPlacementYawInputZ = Number.NaN;
    this.lastPlacementYawRaw = Number.NaN;
    this.lastPlacementStructuresRef = null;
  }

  private getInitialBatchCapacity(key: ResourceBatchKey): number {
    switch (key) {
      case "palm-tree":
        return 32;
      case "jungle-tree":
        return 48;
      case "island-boulder":
        return 40;
      case "berry-bush":
        return 48;
      case "beach-stone":
        return 32;
      case "metal-node":
        return 16;
      case "silica-pearl":
        return 16;
    }
  }

  private registerResourceBatchShadowCasters(batch: ResourceNodeBatch): void {
    const maxParts =
      batch.key === "palm-tree" || batch.key === "jungle-tree"
        ? 3
        : batch.key === "island-boulder"
          ? 1
          : 0;
    if (maxParts <= 0 || batch.parts.length === 0) {
      return;
    }
    const sorted = [...batch.parts].sort(
      (a, b) => b.mesh.getTotalVertices() - a.mesh.getTotalVertices(),
    );
    const limit = Math.min(maxParts, sorted.length);
    for (let i = 0; i < limit; i += 1) {
      const part = sorted[i];
      if (!part) continue;
      this.addStaticShadowCaster(part.mesh);
      batch.shadowMeshes.push(part.mesh);
    }
  }

  private disposeResourceBatch(batch: ResourceNodeBatch): void {
    for (const sm of batch.shadowMeshes) {
      this.removeStaticShadowCaster(sm);
    }
    batch.shadowMeshes.length = 0;

    for (const shaker of batch.shakers) {
      shaker.instance?.dispose();
      for (const m of shaker.meshes) {
        m.dispose();
      }
      shaker.root.dispose();
    }
    batch.shakers.length = 0;

    if (batch.templateInstance) {
      batch.templateInstance.dispose();
    }
    for (const m of batch.ownedMeshes) {
      m.dispose();
    }
    batch.ownedMeshes.length = 0;

    // Prototype meshes not owned by the batch (e.g. beachStoneProto) are reset & hidden cleanly
    for (const part of batch.parts) {
      if (!part.mesh.isDisposed()) {
        part.mesh.thinInstanceCount = 0;
        part.mesh.setEnabled(false);
      }
    }
  }

  private makeBatchedPart(mesh: Mesh, capacity: number): BatchedMeshPart {
    mesh.isPickable = false;
    mesh.alwaysSelectAsActiveMesh = true;
    mesh.computeWorldMatrix(true);
    const localMat = mesh.getWorldMatrix().clone();
    const invLocalMat =
      Math.abs(localMat.determinant()) > 1e-8 ? localMat.clone().invert() : Matrix.Identity();
    mesh.freezeWorldMatrix();

    const buffer = new Float32Array(capacity * 16);
    mesh.thinInstanceSetBuffer("matrix", buffer, 16, false);
    mesh.thinInstanceCount = 0;
    mesh.setEnabled(false);
    return { mesh, localMat, invLocalMat, buffer };
  }

  private createResourceBatch(key: ResourceBatchKey): ResourceNodeBatch {
    const capacity = this.getInitialBatchCapacity(key);
    const modelId: ArkModelId | null =
      key === "beach-stone" || key === "metal-node" || key === "silica-pearl" ? null : key;

    // Prefer compiled .glb ThinInstance batch when loaded
    if (modelId && this.catalog.isLoaded(modelId)) {
      const templateInstance = this.catalog.instantiate(modelId, {
        namePrefix: `ark-batch-${key}`,
        doNotInstantiate: true,
      });
      if (templateInstance) {
        templateInstance.root.parent = this.worldRoot;
        templateInstance.root.position.set(0, 0, 0);
        templateInstance.root.rotation.set(0, 0, 0);
        templateInstance.root.scaling.set(1, 1, 1);
        templateInstance.root.computeWorldMatrix(true);
        for (const tn of templateInstance.root.getChildTransformNodes(false)) {
          tn.computeWorldMatrix(true);
        }

        const allChildMeshes = templateInstance.root
          .getChildMeshes(false)
          .filter((m): m is Mesh => m instanceof Mesh);
        const withVerts = allChildMeshes.filter((m) => m.getTotalVertices() > 0);
        const renderMeshes =
          withVerts.length > 0
            ? withVerts
            : allChildMeshes.filter((m) => !m.name.endsWith("__root__"));

        const parts: BatchedMeshPart[] = [];
        for (const m of renderMeshes) {
          parts.push(this.makeBatchedPart(m, capacity));
        }
        templateInstance.freeze();

        const batch: ResourceNodeBatch = {
          key,
          modelId,
          usingCompiled: true,
          templateInstance,
          ownedMeshes: [],
          parts,
          shadowMeshes: [],
          shakers: [],
          capacity,
          count: 0,
          dirty: false,
        };
        this.registerResourceBatchShadowCasters(batch);
        return batch;
      }
    }

    // Procedural fallback ThinInstance batch (used for beach-stone always, or before .glb finishes loading)
    const ownedMeshes: Mesh[] = [];
    const parts: BatchedMeshPart[] = [];

    if (key === "beach-stone") {
      this.beachStoneProto.position.set(0, 0.16, 0);
      this.beachStoneProto.scaling.set(1.3, 0.56, 1.05);
      parts.push(this.makeBatchedPart(this.beachStoneProto, capacity));
    } else if (key === "metal-node") {
      this.metalRockProto.position.set(0, 0.62, 0);
      this.metalRockProto.scaling.set(1.22, 0.92, 1.08);
      parts.push(this.makeBatchedPart(this.metalRockProto, capacity));

      this.metalVeinProto.position.set(0, 0.62, 0);
      this.metalVeinProto.scaling.set(1, 1, 1);
      parts.push(this.makeBatchedPart(this.metalVeinProto, capacity));
    } else if (key === "silica-pearl") {
      this.pearlShellProto.position.set(0, 0, 0);
      this.pearlShellProto.scaling.set(1, 1, 1);
      parts.push(this.makeBatchedPart(this.pearlShellProto, capacity));

      this.pearlCoreProto.position.set(0, 0.28, 0.04);
      this.pearlCoreProto.scaling.set(1, 1, 1);
      parts.push(this.makeBatchedPart(this.pearlCoreProto, capacity));
    } else if (key === "island-boulder" && this.boulderProto) {
      this.boulderProto.position.set(0, 0.58, 0);
      this.boulderProto.scaling.set(1.18, 0.86, 1.04);
      parts.push(this.makeBatchedPart(this.boulderProto, capacity));
    } else if (key === "berry-bush" && this.bushFoliageProto && this.bushBerryProto) {
      this.bushFoliageProto.position.set(0, 0.44, 0);
      this.bushFoliageProto.scaling.set(1.24, 0.78, 1.18);
      parts.push(this.makeBatchedPart(this.bushFoliageProto, capacity));

      this.bushBerryProto.position.set(0.32, 0.72, 0.24);
      parts.push(this.makeBatchedPart(this.bushBerryProto, capacity));
    } else if (key === "jungle-tree") {
      const trunk = CreateCylinder(
        "ark-batch-fb-jungle-trunk",
        { height: 6.4, diameterTop: 0.44, diameterBottom: 0.78, tessellation: 6 },
        this.scene,
      );
      trunk.position.y = 3.2;
      trunk.material = this.jungleFallbackTrunkMat;
      trunk.parent = this.worldRoot;

      const lowerCanopy = CreateIcoSphere(
        "ark-batch-fb-jungle-canopy-a",
        { radius: 2.45, subdivisions: 1, flat: true },
        this.scene,
      );
      lowerCanopy.position.set(0.25, 6.2, 0.1);
      lowerCanopy.scaling.set(1.25, 0.68, 1.2);
      lowerCanopy.material = this.jungleFallbackCrownMat;
      lowerCanopy.parent = this.worldRoot;

      const upperCanopy = CreateIcoSphere(
        "ark-batch-fb-jungle-canopy-b",
        { radius: 1.85, subdivisions: 1, flat: true },
        this.scene,
      );
      upperCanopy.position.set(-0.35, 7.6, -0.2);
      upperCanopy.scaling.set(1.15, 0.72, 1.15);
      upperCanopy.material = this.palmFallbackCrownMat;
      upperCanopy.parent = this.worldRoot;

      ownedMeshes.push(trunk, lowerCanopy, upperCanopy);
      parts.push(
        this.makeBatchedPart(trunk, capacity),
        this.makeBatchedPart(lowerCanopy, capacity),
        this.makeBatchedPart(upperCanopy, capacity),
      );
    } else {
      const trunk = CreateCylinder(
        "ark-batch-fb-palm-trunk",
        { height: 5.8, diameterTop: 0.34, diameterBottom: 0.56, tessellation: 6 },
        this.scene,
      );
      trunk.position.y = 2.9;
      trunk.rotation.z = 0.08;
      trunk.material = this.palmFallbackTrunkMat;
      trunk.parent = this.worldRoot;

      const crown = CreateIcoSphere(
        "ark-batch-fb-palm-crown",
        { radius: 1.85, subdivisions: 1, flat: true },
        this.scene,
      );
      crown.position.set(-0.22, 6.0, 0);
      crown.scaling.set(1.25, 0.55, 1.25);
      crown.material = this.palmFallbackCrownMat;
      crown.parent = this.worldRoot;

      ownedMeshes.push(trunk, crown);
      parts.push(this.makeBatchedPart(trunk, capacity), this.makeBatchedPart(crown, capacity));
    }

    const batch: ResourceNodeBatch = {
      key,
      modelId,
      usingCompiled: false,
      templateInstance: null,
      ownedMeshes,
      parts,
      shadowMeshes: [],
      shakers: [],
      capacity,
      count: 0,
      dirty: false,
    };
    this.registerResourceBatchShadowCasters(batch);
    return batch;
  }

  private getOrCreateResourceBatch(key: ResourceBatchKey): ResourceNodeBatch {
    let batch = this.resourceBatches.get(key);
    if (!batch) {
      batch = this.createResourceBatch(key);
      this.resourceBatches.set(key, batch);
    }
    return batch;
  }

  private ensureBatchCapacity(batch: ResourceNodeBatch, neededCount: number): void {
    if (neededCount <= batch.capacity) {
      return;
    }
    let nextCap = batch.capacity;
    while (nextCap < neededCount) {
      nextCap *= 2;
    }
    for (const part of batch.parts) {
      const nextBuf = new Float32Array(nextCap * 16);
      nextBuf.set(part.buffer);
      part.buffer = nextBuf;
      part.mesh.thinInstanceSetBuffer("matrix", nextBuf, 16, false);
    }
    batch.capacity = nextCap;
  }

  private writeBatchSlotMatrix(
    batch: ResourceNodeBatch,
    slotIndex: number,
    visual: ResourceNodeVisual,
    visible: boolean,
  ): void {
    const offset = slotIndex * 16;
    if (!visible) {
      for (const part of batch.parts) {
        part.buffer.fill(0, offset, offset + 16);
      }
      batch.dirty = true;
      return;
    }

    const yOffset =
      batch.usingCompiled && batch.modelId === "island-boulder" ? -0.08 * visual.baseScale : 0;
    SCRATCH_SCALE.set(visual.baseScale, visual.baseScale, visual.baseScale);
    Quaternion.FromEulerAnglesToRef(0, visual.baseYaw, 0, SCRATCH_QUAT);
    SCRATCH_POS.set(visual.baseX, visual.baseY + yOffset, visual.baseZ);
    Matrix.ComposeToRef(SCRATCH_SCALE, SCRATCH_QUAT, SCRATCH_POS, SCRATCH_NODE_MATRIX);

    for (const part of batch.parts) {
      // M_thin = M_local * M_node * inv(M_local) preserves glTF handedness & local offsets identically
      part.localMat.multiplyToRef(SCRATCH_NODE_MATRIX, SCRATCH_TEMP_MATRIX);
      SCRATCH_TEMP_MATRIX.multiplyToRef(part.invLocalMat, SCRATCH_MATRIX);
      SCRATCH_MATRIX.copyToArray(part.buffer, offset);
    }
    batch.dirty = true;
  }

  private flushDirtyResourceBatches(): void {
    for (const batch of this.resourceBatches.values()) {
      if (!batch.dirty) {
        continue;
      }
      batch.dirty = false;
      const enabled = batch.count > 0;
      for (const part of batch.parts) {
        part.mesh.setEnabled(enabled);
        if (enabled) {
          part.mesh.thinInstanceCount = batch.count;
          part.mesh.thinInstanceBufferUpdated("matrix");
        }
      }
    }
  }

  private upgradeResourceBatch(key: ResourceBatchKey, modelId: ArkModelId): void {
    const oldBatch = this.resourceBatches.get(key);
    // Clear active shaker references for nodes belonging to this batch before disposing old batch
    for (const visual of this.nodeVisuals.values()) {
      if (visual.batchKey === key) {
        visual.activeShaker = null;
      }
    }
    if (oldBatch) {
      this.disposeResourceBatch(oldBatch);
      this.resourceBatches.delete(key);
    }

    if (!this.catalog.isLoaded(modelId)) {
      return;
    }

    const nextBatch = this.createResourceBatch(key);
    this.resourceBatches.set(key, nextBatch);

    // Repopulate every existing node of this batchKey into the new compiled ThinInstance batch
    for (const visual of this.nodeVisuals.values()) {
      if (visual.batchKey !== key) {
        continue;
      }
      const slot = nextBatch.count;
      nextBatch.count += 1;
      this.ensureBatchCapacity(nextBatch, nextBatch.count);
      visual.slotIndex = slot;

      const isVisibleStatic = !visual.lastDepleted && visual.lastShakeZero;
      this.writeBatchSlotMatrix(nextBatch, slot, visual, isVisibleStatic);

      if (!visual.lastDepleted && !visual.lastShakeZero) {
        const shaker = this.acquireShaker(nextBatch, visual);
        visual.activeShaker = shaker;
      }
    }
    this.flushDirtyResourceBatches();
  }

  private createPooledShaker(batch: ResourceNodeBatch, poolIndex: number): PooledShakerVisual {
    const root = new TransformNode(`ark-shaker-${batch.key}-${String(poolIndex)}`, this.scene);
    root.parent = this.worldRoot;

    let instance: ModelInstance | null = null;
    const meshes: AbstractMesh[] = [];

    if (batch.usingCompiled && batch.modelId && this.catalog.isLoaded(batch.modelId)) {
      const compiled = this.catalog.instantiate(batch.modelId, {
        namePrefix: `ark-shake-${batch.key}-${String(poolIndex)}`,
      });
      if (compiled) {
        compiled.root.parent = root;
        compiled.root.position.set(0, batch.modelId === "island-boulder" ? -0.08 : 0, 0);
        instance = compiled;
      }
    }

    if (!instance) {
      if (batch.key === "beach-stone") {
        const stone = this.beachStoneProto.createInstance(`ark-shake-stone-${String(poolIndex)}`);
        stone.position.y = 0.16;
        stone.isPickable = false;
        stone.parent = root;
        meshes.push(stone);
      } else if (batch.key === "metal-node") {
        const rock = this.metalRockProto.createInstance(`ark-shake-metal-${String(poolIndex)}`);
        rock.position.y = 0.62;
        rock.isPickable = false;
        rock.parent = root;
        const vein = this.metalVeinProto.createInstance(`ark-shake-vein-${String(poolIndex)}`);
        vein.position.y = 0.62;
        vein.isPickable = false;
        vein.parent = root;
        meshes.push(rock, vein);
      } else if (batch.key === "silica-pearl") {
        const shell = this.pearlShellProto.createInstance(`ark-shake-pearl-${String(poolIndex)}`);
        shell.isPickable = false;
        shell.parent = root;
        const core = this.pearlCoreProto.createInstance(
          `ark-shake-pearl-core-${String(poolIndex)}`,
        );
        core.position.set(0, 0.28, 0.04);
        core.isPickable = false;
        core.parent = root;
        meshes.push(shell, core);
      } else if (batch.key === "island-boulder" && this.boulderProto) {
        const b = this.boulderProto.createInstance(`ark-shake-boulder-${String(poolIndex)}`);
        b.position.y = 0.58;
        b.isPickable = false;
        b.parent = root;
        meshes.push(b);
      } else if (batch.key === "berry-bush" && this.bushFoliageProto) {
        const bush = this.bushFoliageProto.createInstance(`ark-shake-bush-${String(poolIndex)}`);
        bush.position.y = 0.44;
        bush.isPickable = false;
        bush.parent = root;
        meshes.push(bush);
      } else {
        const trunk = CreateCylinder(
          `ark-shake-trunk-${batch.key}-${String(poolIndex)}`,
          { height: 5.8, diameterTop: 0.34, diameterBottom: 0.56, tessellation: 6 },
          this.scene,
        );
        trunk.position.y = 2.9;
        trunk.material =
          batch.key === "jungle-tree" ? this.jungleFallbackTrunkMat : this.palmFallbackTrunkMat;
        trunk.isPickable = false;
        trunk.parent = root;
        meshes.push(trunk);
      }
    }

    root.setEnabled(false);
    return { root, instance, meshes, inUseByNodeId: null };
  }

  private acquireShaker(batch: ResourceNodeBatch, visual: ResourceNodeVisual): PooledShakerVisual {
    let shaker: PooledShakerVisual | undefined;
    for (let i = 0; i < batch.shakers.length; i += 1) {
      const candidate = batch.shakers[i];
      if (candidate && candidate.inUseByNodeId === null) {
        shaker = candidate;
        break;
      }
    }
    if (!shaker) {
      shaker = this.createPooledShaker(batch, batch.shakers.length);
      batch.shakers.push(shaker);
    }
    shaker.inUseByNodeId = visual.id;
    shaker.root.position.set(visual.baseX, visual.baseY, visual.baseZ);
    shaker.root.rotation.set(0, visual.baseYaw, 0);
    shaker.root.scaling.set(visual.baseScale, visual.baseScale, visual.baseScale);
    shaker.root.setEnabled(true);
    return shaker;
  }

  private releaseShaker(visual: ResourceNodeVisual): void {
    const shaker = visual.activeShaker;
    if (!shaker) {
      return;
    }
    shaker.root.rotation.z = 0;
    shaker.root.setEnabled(false);
    shaker.inUseByNodeId = null;
    visual.activeShaker = null;
  }

  private registerResourceNodeVisual(node: ResourceNodeSnapshot): ResourceNodeVisual {
    const modelId = getResourceModelId(node.kind, node.x, node.z);
    const batchKey = getResourceBatchKey(node.kind, node.x, node.z);
    const batch = this.getOrCreateResourceBatch(batchKey);
    const slotIndex = batch.count;
    batch.count += 1;
    this.ensureBatchCapacity(batch, batch.count);
    const renderPos = computeSightlineSafeRenderPos(node.kind, node.x, node.y, node.z);

    const visual: ResourceNodeVisual = {
      id: node.id,
      kind: node.kind,
      modelId,
      batchKey,
      slotIndex,
      baseX: renderPos.x,
      baseY: renderPos.y,
      baseZ: renderPos.z,
      baseYaw: node.yaw,
      baseScale: node.scale,
      lastDepleted: node.depleted,
      lastShakeZero: node.hitShake <= 0.001,
      activeShaker: null,
    };

    const showStatic = !node.depleted && visual.lastShakeZero;
    this.writeBatchSlotMatrix(batch, slotIndex, visual, showStatic);
    if (!node.depleted && !visual.lastShakeZero) {
      visual.activeShaker = this.acquireShaker(batch, visual);
      this.activeShakingCount += 1;
    }

    return visual;
  }

  private syncResourceNodes(nodes: readonly ResourceNodeSnapshot[], elapsedSeconds: number): void {
    if (nodes === this.lastNodesRef && this.activeShakingCount === 0) {
      return;
    }
    this.lastNodesRef = nodes;

    let shakingNow = 0;
    for (let i = 0; i < nodes.length; i += 1) {
      const node = nodes[i];
      if (!node) continue;

      let visual = this.nodeVisuals.get(node.id);
      if (!visual) {
        visual = this.registerResourceNodeVisual(node);
        this.nodeVisuals.set(node.id, visual);
        this.propShadowsDirty = true;
      }

      const batch = this.resourceBatches.get(visual.batchKey);
      if (!batch) {
        continue;
      }

      if (node.depleted !== visual.lastDepleted) {
        visual.lastDepleted = node.depleted;
        if (node.depleted) {
          this.releaseShaker(visual);
          visual.lastShakeZero = true;
          this.writeBatchSlotMatrix(batch, visual.slotIndex, visual, false);
        } else {
          visual.lastShakeZero = node.hitShake <= 0.001;
          this.writeBatchSlotMatrix(batch, visual.slotIndex, visual, visual.lastShakeZero);
        }
        this.propShadowsDirty = true;
      }

      if (!node.depleted) {
        if (node.hitShake > 0.001) {
          shakingNow += 1;
          if (visual.lastShakeZero) {
            this.writeBatchSlotMatrix(batch, visual.slotIndex, visual, false);
            visual.activeShaker = this.acquireShaker(batch, visual);
            visual.lastShakeZero = false;
          }
          if (visual.activeShaker) {
            const wobble = Math.sin(elapsedSeconds * 46) * node.hitShake * 0.15;
            visual.activeShaker.root.rotation.z = wobble;
          }
        } else if (!visual.lastShakeZero) {
          this.releaseShaker(visual);
          this.writeBatchSlotMatrix(batch, visual.slotIndex, visual, true);
          visual.lastShakeZero = true;
        }
      }
    }

    this.activeShakingCount = shakingNow;
    this.flushDirtyResourceBatches();
  }

  private upgradeStructureVisual(visual: StructureVisual): void {
    const modelId = getStructureModelId(visual.kind);
    if (!modelId) {
      return;
    }
    const compiled = this.catalog.instantiate(modelId, { namePrefix: `ark-${visual.id}` });
    if (!compiled) {
      return;
    }
    for (const sm of visual.shadowMeshes) {
      this.removeShadowCaster(sm);
    }
    visual.shadowMeshes.length = 0;
    for (const fb of visual.fallbackMeshes) {
      fb.dispose();
    }
    visual.fallbackMeshes = [];
    visual.flameMeshes = [];
    compiled.root.parent = visual.root;
    compiled.root.position.set(0, 0, 0);
    visual.instance = compiled;
    visual.usingCompiled = true;

    const childMeshes = compiled.root.getChildMeshes(false);
    const shadowCandidates: AbstractMesh[] = [];
    for (const mesh of childMeshes) {
      mesh.receiveShadows = true;
      if (visual.kind === "campfire" && mesh.name.includes("CampfireFlame")) {
        visual.flameMeshes.push(mesh);
        mesh.setEnabled(visual.lastLit);
      } else if (visual.kind === "refining-forge" && mesh.name.includes("ForgeEmber")) {
        visual.flameMeshes.push(mesh);
        mesh.setEnabled(visual.lastLit);
      } else if (mesh.getTotalVertices() > 0) {
        shadowCandidates.push(mesh);
      }
    }
    const maxStructCasters = visual.kind === "thatch-hut" || visual.kind === "wood-shelter" ? 3 : 2;
    shadowCandidates.sort((a, b) => b.getTotalVertices() - a.getTotalVertices());
    const casterCount = Math.min(maxStructCasters, shadowCandidates.length);
    for (let i = 0; i < casterCount; i += 1) {
      const caster = shadowCandidates[i];
      if (!caster) continue;
      this.addShadowCaster(caster);
      visual.shadowMeshes.push(caster);
    }

    if (visual.kind !== "campfire" && visual.kind !== "refining-forge") {
      visual.root.computeWorldMatrix(true);
      compiled.freeze();
    }
  }

  private createStructureVisual(structure: StructureSnapshot): StructureVisual {
    const root = new TransformNode(`ark-struct-${structure.id}`, this.scene);
    root.position.set(structure.x, structure.y, structure.z);
    root.rotation.y = structure.yaw;
    root.parent = this.worldRoot;

    let firePoolMesh: Mesh | null = null;
    if (structure.kind === "campfire") {
      firePoolMesh = CreateGround(
        `ark-fire-pool-${structure.id}`,
        { width: 5.2, height: 5.2, subdivisions: 1, updatable: false },
        this.scene,
      );
      firePoolMesh.position.y = 0.06;
      firePoolMesh.material = this.firePoolMat;
      firePoolMesh.isPickable = false;
      firePoolMesh.setEnabled(structure.lit);
      firePoolMesh.parent = root;
    }

    const visual: StructureVisual = {
      id: structure.id,
      kind: structure.kind,
      tier: structure.tier,
      baseX: structure.x,
      baseY: structure.y,
      baseZ: structure.z,
      root,
      instance: null,
      fallbackMeshes: [],
      flameMeshes: [],
      firePoolMesh,
      doorPivot: null,
      shadowMeshes: [],
      usingCompiled: false,
      lastLit: structure.lit,
      lastDoorOpen: structure.doorOpen,
    };

    const modelId = getStructureModelId(structure.kind);
    if (modelId && this.catalog.isLoaded(modelId)) {
      this.upgradeStructureVisual(visual);
      return visual;
    }

    const registerPart = (mesh: Mesh, castShadow = false, freeze = true): void => {
      mesh.isPickable = false;
      mesh.receiveShadows = true;
      mesh.parent = root;
      if (freeze) {
        mesh.computeWorldMatrix(true);
        mesh.freezeWorldMatrix();
      }
      visual.fallbackMeshes.push(mesh);
      if (castShadow && visual.shadowMeshes.length < 2) {
        this.addShadowCaster(mesh);
        visual.shadowMeshes.push(mesh);
      }
    };

    if (structure.kind === "campfire") {
      const ring = CreateTorus(
        `ark-fb-camp-stones-${structure.id}`,
        { diameter: 0.96, thickness: 0.22, tessellation: 8 },
        this.scene,
      );
      ring.position.y = 0.11;
      ring.material = this.campfireFallbackStoneMat;
      ring.isPickable = false;
      ring.parent = root;

      const log = CreateCylinder(
        `ark-fb-camp-log-${structure.id}`,
        { height: 0.72, diameter: 0.16, tessellation: 6 },
        this.scene,
      );
      log.position.y = 0.18;
      log.rotation.z = Math.PI * 0.42;
      log.material = this.campfireFallbackWoodMat;
      log.isPickable = false;
      log.parent = root;

      const flame = CreateCylinder(
        `ark-fb-camp-flame-${structure.id}`,
        { height: 0.56, diameterTop: 0.04, diameterBottom: 0.34, tessellation: 6 },
        this.scene,
      );
      flame.position.y = 0.44;
      flame.material = this.campfireFlameMat;
      flame.isPickable = false;
      flame.setEnabled(structure.lit);
      flame.parent = root;

      visual.fallbackMeshes.push(ring, log, flame);
      visual.flameMeshes.push(flame);
    } else if (structure.kind === "storage-box") {
      root.computeWorldMatrix(true);
      const crate = CreateBox(
        `ark-fb-box-body-${structure.id}`,
        { width: 1.3, height: 0.72, depth: 0.84 },
        this.scene,
      );
      crate.position.y = 0.36;
      crate.material = this.storageBoxWoodMat;
      registerPart(crate, true);

      const lid = CreateBox(
        `ark-fb-box-lid-${structure.id}`,
        { width: 1.36, height: 0.14, depth: 0.9 },
        this.scene,
      );
      lid.position.y = 0.78;
      lid.material = this.storageBoxWoodMat;
      registerPart(lid);

      const strap = CreateBox(
        `ark-fb-box-strap-${structure.id}`,
        { width: 0.18, height: 0.86, depth: 0.92 },
        this.scene,
      );
      strap.position.y = 0.43;
      strap.material = this.storageBoxIronMat;
      registerPart(strap);
    } else if (structure.kind === "wood-shelter") {
      // Lean procedural fallback (replaced immediately by compiled wood-shelter.glb when loaded)
      root.computeWorldMatrix(true);
      const deck = CreateBox(
        `ark-fb-wood-shelter-deck-${structure.id}`,
        { width: 3.9, height: 0.3, depth: 4.3 },
        this.scene,
      );
      deck.position.y = 0.15;
      deck.material = this.modularTrimMat;
      registerPart(deck);

      const walls = CreateBox(
        `ark-fb-wood-shelter-walls-${structure.id}`,
        { width: 3.6, height: 2.15, depth: 3.4 },
        this.scene,
      );
      walls.position.set(0, 1.38, -0.2);
      walls.material = this.modularTierMats.wood;
      registerPart(walls, true);

      const roof = CreateCylinder(
        `ark-fb-wood-shelter-roof-${structure.id}`,
        { height: 1.15, diameterTop: 0.35, diameterBottom: 5.1, tessellation: 4 },
        this.scene,
      );
      roof.position.set(0, 2.95, 0);
      roof.rotation.y = Math.PI * 0.25;
      roof.material = this.modularTrimMat;
      registerPart(roof, true);
    } else if (structure.kind === "mortar-pestle") {
      root.computeWorldMatrix(true);
      const bowl = CreateCylinder(
        `ark-fb-mortar-bowl-${structure.id}`,
        { height: 0.38, diameterTop: 0.62, diameterBottom: 0.44, tessellation: 10 },
        this.scene,
      );
      bowl.position.y = 0.19;
      bowl.material = this.stationFallbackStoneMat;
      registerPart(bowl, true);

      const pestle = CreateCylinder(
        `ark-fb-mortar-pestle-${structure.id}`,
        { height: 0.46, diameterTop: 0.1, diameterBottom: 0.12, tessellation: 7 },
        this.scene,
      );
      pestle.position.set(0.1, 0.38, 0.04);
      pestle.rotation.z = -0.45;
      pestle.material = this.modularTrimMat;
      registerPart(pestle);
    } else if (structure.kind === "refining-forge") {
      root.computeWorldMatrix(true);
      const kiln = CreateCylinder(
        `ark-fb-forge-kiln-${structure.id}`,
        { height: 2.1, diameterTop: 0.68, diameterBottom: 1.72, tessellation: 10 },
        this.scene,
      );
      kiln.position.y = 1.05;
      kiln.material = this.stationFallbackStoneMat;
      registerPart(kiln, true);

      const ember = CreateBox(
        `ark-fb-forge-ember-${structure.id}`,
        { width: 0.52, height: 0.44, depth: 0.4 },
        this.scene,
      );
      ember.position.set(0, 0.56, -0.62);
      ember.material = this.stationFallbackEmberMat;
      ember.isPickable = false;
      ember.setEnabled(structure.lit);
      ember.parent = root;
      visual.fallbackMeshes.push(ember);
      visual.flameMeshes.push(ember);
    } else if (structure.kind === "smithy") {
      root.computeWorldMatrix(true);
      const bench = CreateBox(
        `ark-fb-smithy-bench-${structure.id}`,
        { width: 1.66, height: 0.88, depth: 0.9 },
        this.scene,
      );
      bench.position.y = 0.44;
      bench.material = this.modularTierMats.wood;
      registerPart(bench, true);

      const anvil = CreateBox(
        `ark-fb-smithy-anvil-${structure.id}`,
        { width: 0.56, height: 0.36, depth: 0.28 },
        this.scene,
      );
      anvil.position.set(0.38, 1.06, 0);
      anvil.material = this.stationFallbackMetalMat;
      registerPart(anvil);
    } else if (structure.kind === "foundation") {
      const tierMat = this.modularTierMats[structure.tier];
      root.computeWorldMatrix(true);
      const slab = CreateBox(
        `ark-mod-foundation-slab-${structure.id}`,
        { width: SNAP_GRID_SIZE, height: 0.36, depth: SNAP_GRID_SIZE },
        this.scene,
      );
      slab.position.y = 0.18;
      slab.material = tierMat;
      registerPart(slab, true);

      const trim = CreateBox(
        `ark-mod-foundation-trim-${structure.id}`,
        { width: SNAP_GRID_SIZE + 0.06, height: 0.12, depth: SNAP_GRID_SIZE + 0.06 },
        this.scene,
      );
      trim.position.y = 0.06;
      trim.material = this.modularTrimMat;
      registerPart(trim);
    } else if (structure.kind === "wall") {
      const tierMat = this.modularTierMats[structure.tier];
      root.computeWorldMatrix(true);
      const panel = CreateBox(
        `ark-mod-wall-panel-${structure.id}`,
        { width: SNAP_GRID_SIZE, height: 2.86, depth: 0.22 },
        this.scene,
      );
      panel.position.y = 1.43;
      panel.material = tierMat;
      registerPart(panel, true);

      const cap = CreateBox(
        `ark-mod-wall-cap-${structure.id}`,
        { width: SNAP_GRID_SIZE + 0.04, height: 0.14, depth: 0.28 },
        this.scene,
      );
      cap.position.y = 2.84;
      cap.material = this.modularTrimMat;
      registerPart(cap);
    } else if (structure.kind === "doorframe") {
      const tierMat = this.modularTierMats[structure.tier];
      root.computeWorldMatrix(true);

      const frameParts: Mesh[] = [];
      const leftPier = CreateBox(
        `ark-mod-df-l-${structure.id}`,
        { width: 1.0, height: 2.86, depth: 0.22 },
        this.scene,
      );
      leftPier.position.set(-1.1, 1.43, 0);
      leftPier.computeWorldMatrix(true);
      frameParts.push(leftPier);

      const rightPier = CreateBox(
        `ark-mod-df-r-${structure.id}`,
        { width: 1.0, height: 2.86, depth: 0.22 },
        this.scene,
      );
      rightPier.position.set(1.1, 1.43, 0);
      rightPier.computeWorldMatrix(true);
      frameParts.push(rightPier);

      const header = CreateBox(
        `ark-mod-df-h-${structure.id}`,
        { width: 1.24, height: 0.72, depth: 0.22 },
        this.scene,
      );
      header.position.set(0, 2.5, 0);
      header.computeWorldMatrix(true);
      frameParts.push(header);

      const mergedFrame = Mesh.MergeMeshes(frameParts, true, true, undefined, false, false);
      if (mergedFrame) {
        mergedFrame.name = `ark-mod-doorframe-body-${structure.id}`;
        mergedFrame.material = tierMat;
        registerPart(mergedFrame, true);
      }

      // Hinged pivoting wooden door leaf synced to structure.doorOpen
      const doorPivot = new TransformNode(`ark-mod-door-pivot-${structure.id}`, this.scene);
      doorPivot.position.set(-0.58, 0, 0);
      doorPivot.rotation.y = structure.doorOpen ? DOOR_OPEN_ANGLE_RAD : 0;
      doorPivot.parent = root;
      visual.doorPivot = doorPivot;

      const doorLeaf = CreateBox(
        `ark-mod-door-leaf-${structure.id}`,
        { width: 1.14, height: 2.08, depth: 0.1 },
        this.scene,
      );
      doorLeaf.position.set(0.57, 1.06, 0);
      doorLeaf.material = this.modularDoorMat;
      doorLeaf.isPickable = false;
      doorLeaf.receiveShadows = true;
      doorLeaf.parent = doorPivot;
      visual.fallbackMeshes.push(doorLeaf);
    } else if (structure.kind === "roof") {
      const tierMat = this.modularTierMats[structure.tier];
      root.computeWorldMatrix(true);
      const slab = CreateBox(
        `ark-mod-roof-slab-${structure.id}`,
        { width: SNAP_GRID_SIZE + 0.1, height: 0.22, depth: SNAP_GRID_SIZE + 0.1 },
        this.scene,
      );
      slab.position.y = 0.11;
      slab.material = tierMat;
      registerPart(slab, true);

      const beam = CreateBox(
        `ark-mod-roof-beam-${structure.id}`,
        { width: SNAP_GRID_SIZE, height: 0.14, depth: 0.22 },
        this.scene,
      );
      beam.position.y = -0.04;
      beam.material = this.modularTrimMat;
      registerPart(beam);
    } else {
      // Thatch Hut lean fallback
      root.computeWorldMatrix(true);
      const base = CreateBox(
        `ark-fb-hut-base-${structure.id}`,
        { width: 3.5, height: 0.32, depth: 3.6 },
        this.scene,
      );
      base.position.y = 0.16;
      base.material = this.hutFallbackTimberMat;
      registerPart(base);

      const walls = CreateBox(
        `ark-fb-hut-walls-${structure.id}`,
        { width: 3.3, height: 2.1, depth: 3.4 },
        this.scene,
      );
      walls.position.y = 1.35;
      walls.material = this.hutFallbackThatchMat;
      registerPart(walls, true);

      const roof = CreateCylinder(
        `ark-fb-hut-roof-${structure.id}`,
        { height: 1.15, diameterTop: 0.25, diameterBottom: 4.5, tessellation: 4 },
        this.scene,
      );
      roof.position.y = 2.9;
      roof.rotation.y = Math.PI * 0.25;
      roof.material = this.hutFallbackThatchMat;
      registerPart(roof, true);
    }

    return visual;
  }

  private syncStructuresAndCampfireLight(
    structures: readonly StructureSnapshot[],
    player: ArkSnapshot["player"],
    elapsedSeconds: number,
  ): void {
    this.seenStructureIds.clear();

    let nearestFireDistSq = CAMPFIRE_LIGHT_RANGE_SQ;
    let nearestFireX = 0;
    let nearestFireY = 0;
    let nearestFireZ = 0;
    let hasNearbyFire = false;
    let nearestCampfireDistSq = CAMPFIRE_LIGHT_RANGE_SQ;
    let nearestCampfireX = 0;
    let nearestCampfireY = 0;
    let nearestCampfireZ = 0;
    let hasNearbyCampfire = false;

    for (let i = 0; i < structures.length; i += 1) {
      const st = structures[i];
      if (!st) continue;
      this.seenStructureIds.add(st.id);

      let visual = this.structureVisuals.get(st.id);
      if (!visual) {
        visual = this.createStructureVisual(st);
        this.structureVisuals.set(st.id, visual);
        this.propShadowsDirty = true;
      }

      if (st.kind === "campfire" || st.kind === "refining-forge") {
        if (st.lit !== visual.lastLit) {
          visual.lastLit = st.lit;
          for (const flame of visual.flameMeshes) {
            flame.setEnabled(st.lit);
          }
          visual.firePoolMesh?.setEnabled(st.lit);
        }
        if (st.lit) {
          const flicker =
            0.92 +
            Math.sin(elapsedSeconds * 14 + i * 2.1) * 0.1 +
            Math.sin(elapsedSeconds * 23 + i * 1.3) * 0.04;
          for (const flame of visual.flameMeshes) {
            flame.scaling.set(
              0.92 + (flicker - 0.92) * 0.45,
              flicker,
              0.92 + (flicker - 0.92) * 0.45,
            );
          }
          if (visual.firePoolMesh) {
            const poolScale = 0.95 + (flicker - 0.92) * 0.4;
            visual.firePoolMesh.scaling.set(poolScale, 1, poolScale);
          }
          const dx = st.x - player.x;
          const dz = st.z - player.z;
          const distSq = dx * dx + dz * dz;
          if (distSq < nearestFireDistSq) {
            nearestFireDistSq = distSq;
            nearestFireX = st.x;
            nearestFireY = st.y;
            nearestFireZ = st.z;
            hasNearbyFire = true;
          }
          if (st.kind === "campfire" && distSq < nearestCampfireDistSq) {
            nearestCampfireDistSq = distSq;
            nearestCampfireX = st.x;
            nearestCampfireY = st.y;
            nearestCampfireZ = st.z;
            hasNearbyCampfire = true;
          }
        }
      } else if (st.kind === "doorframe" && visual.doorPivot) {
        const targetAngle = st.doorOpen ? DOOR_OPEN_ANGLE_RAD : 0;
        if (st.doorOpen !== visual.lastDoorOpen) {
          visual.lastDoorOpen = st.doorOpen;
        }
        const curr = visual.doorPivot.rotation.y;
        const delta = targetAngle - curr;
        if (Math.abs(delta) > 0.005) {
          visual.doorPivot.rotation.y = curr + delta * 0.25;
        } else if (curr !== targetAngle) {
          visual.doorPivot.rotation.y = targetAngle;
        }
      }
    }

    // Reconcile demolished structures cleanly
    for (const [id, visual] of this.structureVisuals) {
      if (!this.seenStructureIds.has(id)) {
        this.disposeStructureVisual(visual);
        this.structureVisuals.delete(id);
        this.propShadowsDirty = true;
      }
    }

    const nightWeight = clamp01(1 - this.lastSunVisible);
    const fireLightActive = hasNearbyFire && !player.underwater;
    if (fireLightActive) {
      if (!this.campfireLight.isEnabled()) {
        this.campfireLight.setEnabled(true);
        this.pointLightToggleGeneration += 1;
        this.catalog.resyncContainerLights(this.campfireLight);
      }
      this.campfireLight.position.set(nearestFireX, nearestFireY + 1.35, nearestFireZ);
      const baseIntensity = lerp(
        CAMPFIRE_DAY_BASE_INTENSITY,
        CAMPFIRE_NIGHT_BASE_INTENSITY,
        nightWeight,
      );
      const flickerAmp = lerp(0.22, 0.72, nightWeight);
      const rawIntensity =
        baseIntensity +
        (Math.sin(elapsedSeconds * 13.5) * 0.08 + Math.sin(elapsedSeconds * 21.3) * 0.05) *
          flickerAmp;
      this.campfireLight.intensity = Math.min(1.18, rawIntensity);
      this.firePoolMat.alpha = lerp(0.45, 0.78, nightWeight);
    } else if (this.campfireLight.isEnabled()) {
      this.campfireLight.setEnabled(false);
      this.pointLightToggleGeneration += 1;
      this.catalog.resyncContainerLights(this.campfireLight);
    }

    const showCampParticles = hasNearbyCampfire && !player.underwater;
    if (showCampParticles !== this.lastCampfireParticlesEnabled) {
      this.campfireParticlesRoot.setEnabled(showCampParticles);
      this.lastCampfireParticlesEnabled = showCampParticles;
    }
    if (showCampParticles) {
      this.campfireParticlesRoot.position.set(nearestCampfireX, nearestCampfireY, nearestCampfireZ);
      for (let i = 0; i < CAMPFIRE_EMBER_COUNT; i += 1) {
        const life = (elapsedSeconds * 0.72 + i / CAMPFIRE_EMBER_COUNT) % 1;
        const angle = i * 1.7 + elapsedSeconds * 2.4;
        const rad = 0.08 + life * 0.34;
        const s = Math.max(0.2, 1 - life * 0.85);
        writeTrsToBuffer(
          this.campfireEmberMatrices,
          i,
          Math.cos(angle) * rad,
          0.36 + life * 2.15,
          Math.sin(angle) * rad,
          0,
          angle,
          0,
          s,
          s,
          s,
        );
      }
      this.campfireEmbersMesh.thinInstanceBufferUpdated("matrix");
      for (let i = 0; i < this.campfireSmokes.length; i += 1) {
        const smoke = this.campfireSmokes[i];
        if (!smoke) continue;
        const life = (elapsedSeconds * 0.32 + i / CAMPFIRE_SMOKE_COUNT) % 1;
        const driftX =
          life * 0.42 + Math.sin(elapsedSeconds * 0.95 + i * 1.9) * (0.08 + life * 0.16);
        const driftZ = Math.cos(elapsedSeconds * 0.75 + i * 1.5) * (0.08 + life * 0.16);
        smoke.position.set(driftX, 0.72 + life * 2.25, driftZ);
        const fadeEnv = Math.sin(life * Math.PI);
        const s = (0.42 + life * 0.78) * (0.45 + 0.55 * fadeEnv);
        smoke.scaling.set(s, s, 1);
      }
    }
  }

  private syncTorchLight(snapshot: ArkSnapshot, elapsedSeconds: number): void {
    const activeSlot = snapshot.hotbar[snapshot.player.selectedSlot];
    const holdingTorch =
      snapshot.mode !== "title" &&
      !snapshot.player.underwater &&
      snapshot.player.mountedDinoId === null &&
      activeSlot !== undefined &&
      activeSlot.unlocked &&
      activeSlot.itemId === "torch";

    if (holdingTorch) {
      if (!this.torchLight.isEnabled()) {
        this.torchLight.setEnabled(true);
        this.pointLightToggleGeneration += 1;
        this.catalog.resyncContainerLights(this.torchLight);
      }
      const sinYaw = Math.sin(snapshot.player.yaw);
      const cosYaw = Math.cos(snapshot.player.yaw);
      const tx = snapshot.player.x + sinYaw * 0.75 + cosYaw * 0.35;
      const ty = snapshot.player.y + PLAYER_EYE_HEIGHT - 0.12;
      const tz = snapshot.player.z + cosYaw * 0.75 - sinYaw * 0.35;
      this.torchLight.position.set(tx, ty, tz);
      const nightWeight = clamp01(1 - this.lastSunVisible);
      const baseIntensity = lerp(TORCH_DAY_BASE_INTENSITY, TORCH_NIGHT_BASE_INTENSITY, nightWeight);
      const flickerAmp = lerp(0.25, 1.0, nightWeight);
      const rawIntensity =
        baseIntensity +
        (Math.sin(elapsedSeconds * 16.2) * 0.09 + Math.sin(elapsedSeconds * 24.7) * 0.05) *
          flickerAmp;
      this.torchLight.intensity = Math.min(1.18, rawIntensity);
    } else if (this.torchLight.isEnabled()) {
      this.torchLight.setEnabled(false);
      this.pointLightToggleGeneration += 1;
      this.catalog.resyncContainerLights(this.torchLight);
    }
  }

  private createBeaconVisual(beacon: SupplyBeaconSnapshot): BeaconVisual {
    const root = new TransformNode(`ark-beacon-${beacon.id}`, this.scene);
    root.position.set(beacon.x, beacon.groundY, beacon.z);
    root.parent = this.worldRoot;

    const tierMat = this.beaconTierMats[beacon.tier];
    const beamMesh = CreateCylinder(
      `ark-beacon-beam-${beacon.id}`,
      { height: 110, diameterTop: 0.7, diameterBottom: 1.5, tessellation: 10 },
      this.scene,
    );
    beamMesh.position.y = 55;
    beamMesh.material = tierMat;
    beamMesh.isPickable = false;
    beamMesh.parent = root;

    const ringMesh = CreateTorus(
      `ark-beacon-ring-${beacon.id}`,
      { diameter: 3.4, thickness: 0.16, tessellation: 12 },
      this.scene,
    );
    ringMesh.position.y = 0.22;
    ringMesh.material = tierMat;
    ringMesh.isPickable = false;
    ringMesh.parent = root;

    const podAnchor = new TransformNode(`ark-beacon-pod-${beacon.id}`, this.scene);
    podAnchor.position.y = Math.max(0, beacon.currentY - beacon.groundY);
    podAnchor.parent = root;

    let instance: ModelInstance | null = null;
    const fallbackMeshes: Mesh[] = [];
    let usingCompiled = false;

    const compiled = this.catalog.instantiate("supply-beacon", {
      namePrefix: `ark-${beacon.id}`,
    });
    if (compiled) {
      compiled.root.parent = podAnchor;
      instance = compiled;
      usingCompiled = true;
    } else {
      const pod = CreateCylinder(
        `ark-fb-beacon-pod-${beacon.id}`,
        { height: 2.1, diameterTop: 1.2, diameterBottom: 1.45, tessellation: 8 },
        this.scene,
      );
      pod.position.y = 1.05;
      pod.material = this.beaconFallbackHullMat;
      pod.isPickable = false;
      pod.parent = podAnchor;
      fallbackMeshes.push(pod);
    }

    root.setEnabled(!beacon.looted);

    return {
      id: beacon.id,
      tier: beacon.tier,
      root,
      podAnchor,
      beamMesh,
      ringMesh,
      instance,
      fallbackMeshes,
      usingCompiled,
      lastLooted: beacon.looted,
    };
  }

  private syncBeacons(beacons: readonly SupplyBeaconSnapshot[], elapsedSeconds: number): void {
    for (let i = 0; i < beacons.length; i += 1) {
      const beacon = beacons[i];
      if (!beacon) continue;

      let visual = this.beaconVisuals.get(beacon.id);
      if (!visual) {
        visual = this.createBeaconVisual(beacon);
        this.beaconVisuals.set(beacon.id, visual);
      }

      // Refresh tier beam/ring materials when Sandbox mode recycles a beacon pad with a new tier
      if (beacon.tier !== visual.tier) {
        visual.tier = beacon.tier;
        const nextTierMat = this.beaconTierMats[beacon.tier];
        visual.beamMesh.material = nextTierMat;
        visual.ringMesh.material = nextTierMat;
      }

      if (
        visual.root.position.x !== beacon.x ||
        visual.root.position.y !== beacon.groundY ||
        visual.root.position.z !== beacon.z
      ) {
        visual.root.position.set(beacon.x, beacon.groundY, beacon.z);
      }

      if (beacon.looted !== visual.lastLooted) {
        visual.root.setEnabled(!beacon.looted);
        visual.lastLooted = beacon.looted;
      }

      if (!beacon.looted) {
        visual.podAnchor.position.y = Math.max(0, beacon.currentY - beacon.groundY);
        visual.podAnchor.rotation.y = elapsedSeconds * (beacon.landed ? 0.35 : 0.9);
        const ringScale = 1 + Math.sin(elapsedSeconds * 3.2 + i) * 0.1;
        visual.ringMesh.scaling.set(ringScale, 1, ringScale);
      }
    }
  }

  private upgradeExplorerNoteVisual(visual: ExplorerNoteVisual): void {
    const compiled = this.catalog.instantiate("explorer-note", {
      namePrefix: `ark-${visual.id}`,
    });
    if (!compiled) {
      return;
    }
    for (const fb of visual.fallbackMeshes) {
      fb.dispose();
    }
    visual.fallbackMeshes = [];
    visual.glyphMeshes = [];
    compiled.root.parent = visual.root;
    compiled.root.position.set(0, 0, 0);
    visual.instance = compiled;
    visual.usingCompiled = true;

    for (const mesh of compiled.root.getChildMeshes(false)) {
      if (mesh.name.includes("NoteCyanGlyph")) {
        visual.glyphMeshes.push(mesh);
        mesh.setEnabled(!visual.lastDiscovered);
      }
    }
  }

  private createExplorerNoteVisual(note: ExplorerNoteSnapshot): ExplorerNoteVisual {
    const root = new TransformNode(`ark-note-${note.id}`, this.scene);
    root.position.set(note.x, note.y, note.z);
    root.rotation.y = note.yaw;
    root.parent = this.worldRoot;

    const auraMesh = CreateCylinder(
      `ark-note-aura-${note.id}`,
      { height: 3.4, diameterTop: 0.22, diameterBottom: 0.65, tessellation: 8 },
      this.scene,
    );
    auraMesh.position.y = 1.9;
    auraMesh.material = this.explorerNoteAuraMat;
    auraMesh.isPickable = false;
    auraMesh.setEnabled(!note.discovered);
    auraMesh.parent = root;

    const visual: ExplorerNoteVisual = {
      id: note.id,
      root,
      auraMesh,
      instance: null,
      fallbackMeshes: [],
      glyphMeshes: [],
      usingCompiled: false,
      lastDiscovered: note.discovered,
    };

    if (this.catalog.isLoaded("explorer-note")) {
      this.upgradeExplorerNoteVisual(visual);
      return visual;
    }

    const chest = CreateBox(
      `ark-fb-note-chest-${note.id}`,
      { width: 0.96, height: 0.62, depth: 0.64 },
      this.scene,
    );
    chest.position.y = 0.31;
    chest.material = this.explorerNoteFallbackStoneMat;
    chest.isPickable = false;
    chest.parent = root;

    const glyph = CreateIcoSphere(
      `ark-fb-note-glyph-${note.id}`,
      { radius: 0.16, subdivisions: 0, flat: true },
      this.scene,
    );
    glyph.position.y = 0.92;
    glyph.material = this.explorerNoteAuraMat;
    glyph.isPickable = false;
    glyph.setEnabled(!note.discovered);
    glyph.parent = root;

    visual.fallbackMeshes.push(chest, glyph);
    visual.glyphMeshes.push(glyph);
    return visual;
  }

  private syncExplorerNotes(notes: readonly ExplorerNoteSnapshot[], elapsedSeconds: number): void {
    for (let i = 0; i < notes.length; i += 1) {
      const note = notes[i];
      if (!note) continue;
      let visual = this.explorerNoteVisuals.get(note.id);
      if (!visual) {
        visual = this.createExplorerNoteVisual(note);
        this.explorerNoteVisuals.set(note.id, visual);
      }
      if (note.discovered !== visual.lastDiscovered) {
        visual.lastDiscovered = note.discovered;
        visual.auraMesh.setEnabled(!note.discovered);
        for (const g of visual.glyphMeshes) {
          g.setEnabled(!note.discovered);
        }
      }
      if (!note.discovered) {
        const pulse = 0.92 + Math.sin(elapsedSeconds * 2.8 + i * 1.4) * 0.12;
        visual.auraMesh.scaling.set(pulse, 1, pulse);
      }
    }
  }

  private syncArtifactCave(cave: ArtifactCaveSnapshot, elapsedSeconds: number): void {
    if (cave.artifactReady !== this.lastArtifactCaveReady) {
      this.lastArtifactCaveReady = cave.artifactReady;
      this.artifactCaveCrystal.setEnabled(cave.artifactReady);
    }
    if (cave.artifactReady) {
      this.artifactCaveCrystal.position.set(
        cave.pedestalX,
        cave.pedestalY + 1.58 + Math.sin(elapsedSeconds * 2.4) * 0.16,
        cave.pedestalZ,
      );
      this.artifactCaveCrystal.rotation.y = elapsedSeconds * 1.6;
    }
  }

  private syncPlacementGhost(snapshot: ArkSnapshot): void {
    const kind = snapshot.player.placementKind;
    const pos = snapshot.player.placementPos;
    const active = kind !== null && pos !== null && snapshot.mode === "playing";

    if (!active) {
      if (this.lastPlacementKind !== null) {
        this.placementGhosts[this.lastPlacementKind].setEnabled(false);
        this.placementRoot.setEnabled(false);
        this.lastPlacementKind = null;
        this.lastPlacementColorMode = null;
        this.lastPlacementYawInputX = Number.NaN;
        this.lastPlacementYawInputZ = Number.NaN;
        this.lastPlacementYawRaw = Number.NaN;
        this.lastPlacementStructuresRef = null;
      }
      return;
    }

    const kindChanged = this.lastPlacementKind !== kind;
    if (kindChanged) {
      this.placementRoot.setEnabled(true);
      const prevKind = this.lastPlacementKind;
      if (prevKind) {
        this.placementGhosts[prevKind].setEnabled(false);
      }
      this.placementGhosts[kind].setEnabled(true);
      this.lastPlacementKind = kind;
    }

    const colorMode: "invalid" | "valid" | "snapped" = !snapshot.player.placementValid
      ? "invalid"
      : snapshot.player.placementSnapped
        ? "snapped"
        : "valid";
    if (this.lastPlacementColorMode !== colorMode) {
      this.placementGhostMat.emissiveColor.copyFrom(
        colorMode === "invalid"
          ? COLOR_GHOST_INVALID
          : colorMode === "snapped"
            ? COLOR_GHOST_SNAPPED
            : COLOR_GHOST_VALID,
      );
      this.lastPlacementColorMode = colorMode;
    }

    this.placementRoot.position.set(pos.x, pos.y, pos.z);
    const rawYaw = snapshot.player.yaw + Math.PI + snapshot.player.placementYawOffset;
    if (isModularStructureKind(kind)) {
      if (
        kindChanged ||
        pos.x !== this.lastPlacementYawInputX ||
        pos.z !== this.lastPlacementYawInputZ ||
        rawYaw !== this.lastPlacementYawRaw ||
        snapshot.structures !== this.lastPlacementStructuresRef
      ) {
        this.lastPlacementYawInputX = pos.x;
        this.lastPlacementYawInputZ = pos.z;
        this.lastPlacementYawRaw = rawYaw;
        this.lastPlacementStructuresRef = snapshot.structures;
        const snap = computeModularSnapPose(
          kind,
          pos.x,
          pos.z,
          rawYaw,
          snapshot.structures,
          sampleTerrainHeight,
        );
        this.lastPlacementResolvedYaw = snap.yaw;
      }
      this.placementRoot.rotation.y = this.lastPlacementResolvedYaw;
    } else {
      this.placementRoot.rotation.y = rawYaw;
    }
  }

  dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;

    this.resetDynamicWorld(-1);

    this.staticShadowCasters.clear();
    this.shadowCasters.clear();
    this.activeDynamicShadowCasters.clear();
    if (this.shadowGenerator) {
      this.shadowGenerator.dispose();
      this.shadowGenerator = null;
    }

    this.obeliskInstance?.dispose();
    this.obeliskInstance = null;
    for (const fb of this.obeliskFallbacks) {
      fb.dispose();
    }
    this.obeliskFallbacks = [];
    for (const mat of this.fallbackMaterials) {
      mat.dispose();
    }
    this.fallbackMaterials.length = 0;

    // Dispose any remaining procedural fallback prototypes & materials not already purged on .glb upgrade
    const remainingFallbackProtos: (Mesh | null)[] = [
      this.boulderProto,
      this.bushFoliageProto,
      this.bushBerryProto,
    ];
    for (const proto of remainingFallbackProtos) {
      proto?.dispose();
    }
    this.boulderProto = null;
    this.bushFoliageProto = null;
    this.bushBerryProto = null;

    const remainingFallbackMats: (StandardMaterial | null)[] = [
      this.boulderFallbackMat,
      this.bushFallbackMat,
      this.berryFallbackMat,
      this.palmFallbackTrunkMat,
      this.palmFallbackCrownMat,
      this.jungleFallbackTrunkMat,
      this.jungleFallbackCrownMat,
      this.campfireFallbackStoneMat,
      this.campfireFallbackWoodMat,
      this.campfireFlameMat,
      this.hutFallbackTimberMat,
      this.hutFallbackThatchMat,
      this.storageBoxWoodMat,
      this.storageBoxIronMat,
      this.beaconFallbackHullMat,
      this.stationFallbackStoneMat,
      this.stationFallbackMetalMat,
      this.stationFallbackEmberMat,
      this.explorerNoteFallbackStoneMat,
    ];
    for (const mat of remainingFallbackMats) {
      mat?.dispose();
    }
    this.boulderFallbackMat = null;
    this.bushFallbackMat = null;
    this.berryFallbackMat = null;
    this.palmFallbackTrunkMat = null;
    this.palmFallbackCrownMat = null;
    this.jungleFallbackTrunkMat = null;
    this.jungleFallbackCrownMat = null;
    this.campfireFallbackStoneMat = null;
    this.campfireFallbackWoodMat = null;
    this.campfireFlameMat = null;
    this.hutFallbackTimberMat = null;
    this.hutFallbackThatchMat = null;
    this.storageBoxWoodMat = null;
    this.storageBoxIronMat = null;
    this.beaconFallbackHullMat = null;
    this.stationFallbackStoneMat = null;
    this.stationFallbackMetalMat = null;
    this.stationFallbackEmberMat = null;
    this.explorerNoteFallbackStoneMat = null;

    this.rainLayerB.dispose();
    for (const smoke of this.campfireSmokes) {
      smoke.dispose();
    }
    this.campfireSmokes.length = 0;

    for (const p of this.pteranodons) {
      p.body.dispose();
      p.leftWing.dispose();
      p.rightWing.dispose();
      p.root.dispose();
    }
    this.pteranodons.length = 0;

    for (const mesh of this.staticMeshes) {
      mesh.dispose();
    }
    this.staticMeshes.length = 0;
    this.obeliskRingMeshes.length = 0;
    this.volcanoSmokePuffs.length = 0;

    for (const mat of this.materials) {
      mat.dispose();
    }
    this.materials.length = 0;

    if (this.scene.environmentTexture === this.environmentTex) {
      this.scene.environmentTexture = null;
    }
    this.environmentTex.dispose();

    for (const tex of this.textures) {
      tex.dispose();
    }
    this.textures.length = 0;

    this.hemiLight.dispose();
    this.sunLight.dispose();
    this.campfireLight.dispose();
    this.torchLight.dispose();

    this.underwaterBubblesRoot.dispose();
    this.rainRoot.dispose();
    this.campfireParticlesRoot.dispose();
    this.obeliskRoot.dispose();
    this.deathBeaconRoot.dispose();
    this.placementRoot.dispose();
    this.worldRoot.dispose();
  }
}
