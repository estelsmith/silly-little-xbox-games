import type { UniversalCamera } from "@babylonjs/core/Cameras/universalCamera";
import { DirectionalLight } from "@babylonjs/core/Lights/directionalLight";
import { HemisphericLight } from "@babylonjs/core/Lights/hemisphericLight";
import { PointLight } from "@babylonjs/core/Lights/pointLight";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { DynamicTexture } from "@babylonjs/core/Materials/Textures/dynamicTexture";
import { Texture } from "@babylonjs/core/Materials/Textures/texture";
import { Color3, Color4 } from "@babylonjs/core/Maths/math.color";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { CreateBox } from "@babylonjs/core/Meshes/Builders/boxBuilder";
import { CreateCylinder } from "@babylonjs/core/Meshes/Builders/cylinderBuilder";
import { CreateDisc } from "@babylonjs/core/Meshes/Builders/discBuilder";
import { CreateGround } from "@babylonjs/core/Meshes/Builders/groundBuilder";
import { CreatePlane } from "@babylonjs/core/Meshes/Builders/planeBuilder";
import { CreateSphere } from "@babylonjs/core/Meshes/Builders/sphereBuilder";
import { CreateTorus } from "@babylonjs/core/Meshes/Builders/torusBuilder";
import "@babylonjs/core/Meshes/instancedMesh";
import type { InstancedMesh } from "@babylonjs/core/Meshes/instancedMesh";
import type { Mesh } from "@babylonjs/core/Meshes/mesh";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import { Scene } from "@babylonjs/core/scene";
import {
  ARENA_HALF_SIZE,
  ARENA_OBSTACLES,
  BASE_FOV_RAD,
  BRAZIER_PLACEMENTS,
  PALETTE,
  PLAYER_EYE_HEIGHT,
} from "./constants.ts";
import type {
  ArenaObstacle,
  EnemyState,
  PickupState,
  PlayerState,
  ProjectileState,
  SimEvent,
  SimSnapshot,
  ThrownShieldState,
  Vec3,
} from "./types.ts";

const MAX_SIMULTANEOUS_LIGHTS = 4;
const DISTANT_MAX_LIGHTS = 2;
const WALL_HEIGHT = 6.6;
const WALL_THICKNESS = 1.6;
const MAX_IMP_POOL = 12;
const MAX_KNIGHT_POOL = 6;
const MAX_PROJECTILE_POOL = 48;
const MAX_PICKUP_POOL = 32;
const MAX_VFX_PARTICLES = 48;
const MAX_TRACERS = 9;
const MAX_SHOCKWAVES = 4;
const RAIN_STREAK_COUNT = 24;
const EMBER_STREAK_COUNT = 20;

const PARRY_GREEN_LIGHT = Color3.FromHexString("#4BFF88");
const MUZZLE_AMBER_LIGHT = Color3.FromHexString("#FFB84D");
const THROWN_SHIELD_LIGHT = Color3.FromHexString("#66E8C4");
const HEAVY_LAND_LIGHT = Color3.FromHexString("#FF7A2A");
const FOG_STORM_COLOR = Color3.FromHexString("#2A2F36");

interface BrazierFlameRig {
  readonly inner: InstancedMesh;
  readonly outer: InstancedMesh;
  readonly baseY: number;
  readonly phase: number;
}

interface BannerRig {
  readonly cloth: InstancedMesh;
  readonly baseRotX: number;
  readonly phase: number;
}

interface ImpRig {
  readonly root: TransformNode;
  readonly shadow: Mesh;
  readonly torso: Mesh;
  readonly head: Mesh;
  readonly leftArm: Mesh;
  readonly rightArm: Mesh;
  readonly leftLeg: Mesh;
  readonly rightLeg: Mesh;
  readonly telegraphOrb: Mesh;
  readonly telegraphHalo: Mesh;
  readonly burnFlame: Mesh;
  readonly dazeRing: Mesh;
  inUse: boolean;
  hitFlashActive: boolean;
  lastTelegraph: "none" | "green" | "red";
}

interface KnightRig {
  readonly root: TransformNode;
  readonly shadow: Mesh;
  readonly torso: Mesh;
  readonly leftShoulder: Mesh;
  readonly rightShoulder: Mesh;
  readonly head: Mesh;
  readonly leftArm: Mesh;
  readonly rightArm: Mesh;
  readonly leftLeg: Mesh;
  readonly rightLeg: Mesh;
  readonly meleeAura: Mesh;
  readonly burnFlame: Mesh;
  readonly dazeRing: Mesh;
  inUse: boolean;
  hitFlashActive: boolean;
}

interface ProjectileRig {
  readonly root: TransformNode;
  readonly core: Mesh;
  readonly halo: Mesh;
  readonly runeRing: Mesh;
  inUse: boolean;
  kindKey: string;
}

interface PickupRig {
  readonly root: TransformNode;
  readonly ring: Mesh;
  readonly healthGroup: TransformNode;
  readonly armorMesh: Mesh;
  readonly shellsGroup: TransformNode;
  inUse: boolean;
  lastKind: string;
}

type VfxParticleKind = "parry" | "spark" | "blood" | "fire" | "daze";

interface VfxParticleSlot {
  readonly mesh: Mesh;
  active: boolean;
  age: number;
  life: number;
  vx: number;
  vy: number;
  vz: number;
  gravity: number;
  baseScale: number;
  kind: VfxParticleKind;
}

interface TracerSlot {
  readonly mesh: Mesh;
  active: boolean;
  age: number;
  life: number;
}

type ShockwaveStyle = "parry" | "landing" | "embed";

interface ShockwaveSlot {
  readonly mesh: Mesh;
  active: boolean;
  age: number;
  life: number;
  startScale: number;
  endScale: number;
  style: ShockwaveStyle;
}

interface AtmosphereStreak {
  readonly mesh: InstancedMesh;
  readonly angleOffset: number;
  readonly radius: number;
  readonly speed: number;
  readonly heightOffset: number;
  readonly isRain: boolean;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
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
    readonly backFaceCulling?: boolean;
  },
): StandardMaterial {
  const mat = new StandardMaterial(name, scene);
  mat.diffuseColor = Color3.FromHexString(diffuseHex);
  mat.specularColor = Color3.FromHexString(options?.specularHex ?? "#1E1D1C");
  mat.specularPower = options?.specularPower ?? 24;
  mat.maxSimultaneousLights = options?.maxLights ?? MAX_SIMULTANEOUS_LIGHTS;
  if (options?.emissiveHex !== undefined) {
    mat.emissiveColor = Color3.FromHexString(options.emissiveHex);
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

function deterministicHash(seed: number): number {
  const x = Math.sin(seed * 127.1 + 311.7) * 43758.5453123;
  return x - Math.floor(x);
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

      // Wet rain specular highlight edge
      ctx.fillStyle = `rgba(110, 124, 138, ${(0.06 + h * 0.08).toFixed(3)})`;
      ctx.fillRect(x + 4, y + 4, tileW - 8, 5);
    }
  }

  // Fine stone grit & wet puddle dark patches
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

  // Vertical rain-weathering streaks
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

  // Ochre gothic trim borders
  ctx.fillStyle = "#A37838";
  ctx.fillRect(6, 6, 8, 244);
  ctx.fillRect(114, 6, 8, 244);
  ctx.fillRect(6, 6, 116, 10);

  // Stylized Sentinel sigil chevron
  ctx.strokeStyle = "#D4A455";
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.moveTo(64, 48);
  ctx.lineTo(92, 108);
  ctx.lineTo(64, 178);
  ctx.lineTo(36, 108);
  ctx.closePath();
  ctx.stroke();

  // Central vertical blade bar
  ctx.fillStyle = "#D4A455";
  ctx.fillRect(60, 42, 8, 148);

  // Tattered soot bottom darkening
  ctx.fillStyle = "rgba(18, 10, 10, 0.55)";
  ctx.fillRect(0, 212, 128, 44);

  tex.update(true);
  return tex;
}

export class HellbreakerWorldRenderer {
  private readonly scene: Scene;
  private readonly camera: UniversalCamera;

  private readonly disposables: { dispose(): void }[] = [];
  private readonly materials: StandardMaterial[] = [];
  private readonly textures: DynamicTexture[] = [];

  // Strictly <= 4 lights total (2 always-on + 2 pooled enabled only on demand)
  private readonly stormLight: HemisphericLight;
  private readonly riftKeyLight: DirectionalLight;
  private readonly actionLight: PointLight;
  private readonly accentLight: PointLight;
  private actionLightTimer = 0;
  private accentLightTimer = 0;

  // Materials referenced dynamically during sync
  private readonly matImpSkin: StandardMaterial;
  private readonly matKnightArmor: StandardMaterial;
  private readonly matHitFlash: StandardMaterial;
  private readonly matParryCore: StandardMaterial;
  private readonly matParryHalo: StandardMaterial;
  private readonly matRedCore: StandardMaterial;
  private readonly matRedHalo: StandardMaterial;
  private readonly matReflectedCore: StandardMaterial;
  private readonly matDazeViolet: StandardMaterial;
  private readonly matSparkAmber: StandardMaterial;
  private readonly matBloodDark: StandardMaterial;
  private readonly matFireOrange: StandardMaterial;
  private readonly matShieldPlate: StandardMaterial;
  private readonly matShieldBroken: StandardMaterial;
  private readonly matParryRing: StandardMaterial;
  private readonly matLandingRing: StandardMaterial;
  private readonly matEmbedRing: StandardMaterial;
  private readonly matPickupHealth: StandardMaterial;
  private readonly matPickupArmor: StandardMaterial;
  private readonly matPickupShells: StandardMaterial;

  // Animated environment elements
  private readonly brazierFlames: BrazierFlameRig[] = [];
  private readonly banners: BannerRig[] = [];
  private readonly riftCoreMesh: Mesh;
  private readonly riftRuneRing: Mesh;
  private readonly atmosphereStreaks: AtmosphereStreak[] = [];

  // Camera-parented dual-hand viewmodels
  private readonly viewmodelRoot: TransformNode;
  private readonly shieldVmRoot: TransformNode;
  private readonly shieldVmPlate: Mesh;
  private readonly shieldSawRing: TransformNode;
  private readonly shieldParryGlow: Mesh;
  private readonly shotgunVmRoot: TransformNode;
  private readonly muzzleFlashRoot: TransformNode;
  private readonly gauntletVmRoot: TransformNode;
  private shieldSpinAngle = 0;
  private shieldShowingBroken = false;

  // In-world spinning thrown shield
  private readonly thrownShieldRoot: TransformNode;
  private readonly thrownShieldBladeRing: TransformNode;
  private readonly thrownShieldAura: Mesh;

  // Entity pools (zero per-frame allocations)
  private readonly impPool: ImpRig[] = [];
  private readonly knightPool: KnightRig[] = [];
  private readonly projectilePool: ProjectileRig[] = [];
  private readonly pickupPool: PickupRig[] = [];

  // VFX pools (flushed on worldRevision)
  private readonly vfxParticles: VfxParticleSlot[] = [];
  private readonly tracers: TracerSlot[] = [];
  private readonly shockwaves: ShockwaveSlot[] = [];
  private vfxParticleCursor = 0;
  private tracerCursor = 0;
  private shockwaveCursor = 0;
  private vfxSeedCounter = 1;
  private embedSparkAccum = 0;

  // Scratch vectors (zero per-frame Vector3 allocations)
  private readonly tmpVecA = new Vector3();
  private readonly tmpVecB = new Vector3();
  private readonly tmpVecC = new Vector3();
  private readonly tmpLookTarget = new Vector3();

  private lastWorldRevision = -1;
  private disposed = false;

  constructor(scene: Scene, camera: UniversalCamera) {
    this.scene = scene;
    this.camera = camera;

    // Disable default Babylon camera inputs; camera is driven deterministically from snapshot
    if (typeof camera.inputs.clear === "function") {
      camera.inputs.clear();
    }
    camera.minZ = 0.08;
    camera.maxZ = 180;
    camera.fov = BASE_FOV_RAD;

    // Storm-slate sky & FogExp2 atmospheric depth
    scene.clearColor = new Color4(0.165, 0.184, 0.212, 1);
    scene.fogMode = Scene.FOGMODE_EXP2;
    scene.fogDensity = 0.017;
    scene.fogColor = FOG_STORM_COLOR.clone();
    scene.ambientColor = new Color3(0.08, 0.09, 0.11);

    // 4-light strict budget: 2 always-on directional/hemispheric + 2 pooled point lights (disabled when idle)
    this.stormLight = new HemisphericLight("hb-storm-hemi", new Vector3(0.15, 1, 0.2), scene);
    this.stormLight.diffuse = Color3.FromHexString("#6B7B8C");
    this.stormLight.groundColor = Color3.FromHexString("#1F1B1A");
    this.stormLight.specular = Color3.FromHexString("#384452");
    this.stormLight.intensity = 0.72;

    this.riftKeyLight = new DirectionalLight(
      "hb-rift-dir",
      new Vector3(0.26, -0.78, 0.56).normalize(),
      scene,
    );
    this.riftKeyLight.diffuse = Color3.FromHexString("#FF9447");
    this.riftKeyLight.specular = Color3.FromHexString("#FFD18C");
    this.riftKeyLight.intensity = 1.15;

    this.actionLight = new PointLight("hb-action-point", new Vector3(0, 2, 0), scene);
    this.actionLight.range = 16;
    this.actionLight.intensity = 0;
    this.actionLight.setEnabled(false);

    this.accentLight = new PointLight("hb-accent-point", new Vector3(0, 2, 0), scene);
    this.accentLight.range = 12;
    this.accentLight.intensity = 0;
    this.accentLight.setEnabled(false);

    this.disposables.push(this.stormLight, this.riftKeyLight, this.actionLight, this.accentLight);

    // Shared materials (lit materials strictly cap maxSimultaneousLights; emissives disableLighting = true)
    const useTextures = canCreateProceduralTexture(scene);
    const basaltMat = this.registerMaterial(
      createLitMaterial("hb-mat-basalt", scene, PALETTE.wetBasalt, {
        maxLights: MAX_SIMULTANEOUS_LIGHTS,
        specularHex: "#55453B",
        specularPower: 28,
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
        specularPower: 20,
      }),
    );
    const darkIronMat = this.registerMaterial(
      createLitMaterial("hb-mat-iron", scene, PALETTE.gunmetal, {
        maxLights: MAX_SIMULTANEOUS_LIGHTS,
        specularHex: "#7A828A",
        specularPower: 42,
      }),
    );
    const bronzeMat = this.registerMaterial(
      createLitMaterial("hb-mat-bronze", scene, PALETTE.bronze, {
        maxLights: MAX_SIMULTANEOUS_LIGHTS,
        specularHex: "#BA8A58",
        specularPower: 38,
      }),
    );
    const steelBladeMat = this.registerMaterial(
      createLitMaterial("hb-mat-steel", scene, "#A6B0B6", {
        maxLights: MAX_SIMULTANEOUS_LIGHTS,
        specularHex: "#E8EFF4",
        specularPower: 64,
      }),
    );
    const slayerMarkMat = this.registerMaterial(
      createUnlitMaterial("hb-mat-slayer-mark", scene, PALETTE.slayerMark, 1),
    );
    const bannerMat = this.registerMaterial(
      createLitMaterial("hb-mat-banner", scene, "#7B221D", {
        maxLights: DISTANT_MAX_LIGHTS,
        specularHex: "#221816",
        backFaceCulling: false,
      }),
    );

    if (useTextures) {
      const basaltTex = buildBasaltTexture(scene);
      const wallTex = buildStoneWallTexture(scene);
      const bannerTex = buildBannerTexture(scene);
      this.textures.push(basaltTex, wallTex, bannerTex);
      basaltMat.diffuseTexture = basaltTex;
      basaltMat.diffuseColor = Color3.White();
      wallMat.diffuseTexture = wallTex;
      wallMat.diffuseColor = Color3.White();
      pillarMat.diffuseTexture = wallTex;
      pillarMat.diffuseColor = Color3.FromHexString("#D8D2CC");
      bannerMat.diffuseTexture = bannerTex;
      bannerMat.diffuseColor = Color3.White();
    }

    this.matShieldPlate = this.registerMaterial(
      createLitMaterial("hb-mat-shield-plate", scene, PALETTE.slayerOlive, {
        maxLights: MAX_SIMULTANEOUS_LIGHTS,
        specularHex: "#6F7858",
        specularPower: 32,
      }),
    );
    this.matShieldBroken = this.registerMaterial(
      createLitMaterial("hb-mat-shield-broken", scene, "#4A201E", {
        maxLights: MAX_SIMULTANEOUS_LIGHTS,
        emissiveHex: "#4D1210",
        specularHex: "#301818",
      }),
    );
    this.matImpSkin = this.registerMaterial(
      createLitMaterial("hb-mat-imp-skin", scene, "#5B2521", {
        maxLights: MAX_SIMULTANEOUS_LIGHTS,
        specularHex: "#6D3A30",
        specularPower: 22,
      }),
    );
    this.matKnightArmor = this.registerMaterial(
      createLitMaterial("hb-mat-knight-armor", scene, "#262326", {
        maxLights: MAX_SIMULTANEOUS_LIGHTS,
        specularHex: "#6A5C52",
        specularPower: 40,
      }),
    );
    this.matHitFlash = this.registerMaterial(
      createLitMaterial("hb-mat-hit-flash", scene, "#3A3532", {
        maxLights: MAX_SIMULTANEOUS_LIGHTS,
        specularHex: "#D89A6C",
        specularPower: 36,
        emissiveHex: "#A84A24",
      }),
    );
    this.matParryCore = this.registerMaterial(
      createUnlitMaterial("hb-mat-parry-core", scene, PALETTE.parryGreenCore, 1),
    );
    this.matParryHalo = this.registerMaterial(
      createUnlitMaterial("hb-mat-parry-halo", scene, PALETTE.parryGreenHalo, 0.58),
    );
    this.matReflectedCore = this.registerMaterial(
      createUnlitMaterial("hb-mat-reflected-core", scene, "#D4FFE2", 1),
    );
    this.matRedCore = this.registerMaterial(
      createUnlitMaterial("hb-mat-red-core", scene, PALETTE.redFireCore, 1),
    );
    this.matRedHalo = this.registerMaterial(
      createUnlitMaterial("hb-mat-red-halo", scene, PALETTE.redFireHalo, 0.62),
    );
    this.matDazeViolet = this.registerMaterial(
      createUnlitMaterial("hb-mat-daze-violet", scene, PALETTE.dazeViolet, 0.88),
    );
    this.matSparkAmber = this.registerMaterial(
      createUnlitMaterial("hb-mat-spark-amber", scene, PALETTE.hellRiftCore, 1),
    );
    this.matBloodDark = this.registerMaterial(
      createUnlitMaterial("hb-mat-blood-dark", scene, PALETTE.bloodDark, 0.94),
    );
    this.matFireOrange = this.registerMaterial(
      createUnlitMaterial("hb-mat-fire-orange", scene, PALETTE.hellRiftGlow, 0.92),
    );
    this.matParryRing = this.registerMaterial(
      createUnlitMaterial("hb-mat-parry-ring", scene, PALETTE.parryGreenCore, 0.85, false),
    );
    this.matLandingRing = this.registerMaterial(
      createUnlitMaterial("hb-mat-landing-ring", scene, "#FF9447", 0.78, false),
    );
    this.matEmbedRing = this.registerMaterial(
      createUnlitMaterial("hb-mat-embed-ring", scene, PALETTE.shieldCyan, 0.85, false),
    );

    const hornMat = this.registerMaterial(
      createLitMaterial("hb-mat-horn", scene, "#C2AF93", {
        maxLights: MAX_SIMULTANEOUS_LIGHTS,
        specularHex: "#6E6352",
      }),
    );
    const knightVisorMat = this.registerMaterial(
      createUnlitMaterial("hb-mat-knight-visor", scene, PALETTE.knightVisor, 1),
    );
    const shadowMat = this.registerMaterial(
      createUnlitMaterial("hb-mat-contact-shadow", scene, "#090808", 0.62),
    );
    const riftCoreMat = this.registerMaterial(
      createUnlitMaterial("hb-mat-rift-core", scene, PALETTE.hellRiftCore, 0.96, false),
    );
    const riftGlowMat = this.registerMaterial(
      createUnlitMaterial("hb-mat-rift-glow", scene, PALETTE.hellRiftGlow, 0.68, false),
    );
    const riftCrimsonMat = this.registerMaterial(
      createUnlitMaterial("hb-mat-rift-crimson", scene, "#A61C14", 0.48, false),
    );
    const spireMat = this.registerMaterial(
      createLitMaterial("hb-mat-spire", scene, "#1B1B1E", {
        maxLights: DISTANT_MAX_LIGHTS,
        specularHex: "#201818",
      }),
    );
    const rainMat = this.registerMaterial(
      createUnlitMaterial("hb-mat-rain", scene, "#9CB3C7", 0.16, false),
    );
    const emberMat = this.registerMaterial(
      createUnlitMaterial("hb-mat-ember", scene, "#FF8533", 0.85, false),
    );
    this.matPickupHealth = this.registerMaterial(
      createUnlitMaterial("hb-mat-pickup-health", scene, PALETTE.healthBlue, 1),
    );
    this.matPickupArmor = this.registerMaterial(
      createUnlitMaterial("hb-mat-pickup-armor", scene, PALETTE.armorGreen, 1),
    );
    this.matPickupShells = this.registerMaterial(
      createUnlitMaterial("hb-mat-pickup-shells", scene, "#FFB84D", 1),
    );

    // 1. Build static Sentinel Courtyard architecture (frozen & unindexed)
    this.buildCourtyardArena(basaltMat, wallMat, pillarMat, bronzeMat, darkIronMat, bannerMat);

    // 2. Build blazing Hell Rift & Gothic Citadel skybox landmark
    const riftMeshes = this.buildHellRiftSkyLandmark(
      spireMat,
      riftCoreMat,
      riftGlowMat,
      riftCrimsonMat,
    );
    this.riftCoreMesh = riftMeshes.core;
    this.riftRuneRing = riftMeshes.runeRing;

    // 3. Build instanced flaming braziers at BRAZIER_PLACEMENTS
    this.buildBraziers(pillarMat, bronzeMat, riftCoreMat, this.matFireOrange);

    // 4. Build atmospheric rain & rising ember streaks
    this.buildAtmosphereStreaks(rainMat, emberMat);

    // 5. Build dual-hand first-person viewmodels parented to camera
    this.viewmodelRoot = new TransformNode("hb-vm-root", scene);
    this.viewmodelRoot.parent = camera;
    this.disposables.push(this.viewmodelRoot);

    const shieldVm = this.buildShieldViewmodel(
      bronzeMat,
      steelBladeMat,
      slayerMarkMat,
      this.matParryCore,
    );
    this.shieldVmRoot = shieldVm.root;
    this.shieldVmPlate = shieldVm.plate;
    this.shieldSawRing = shieldVm.sawRing;
    this.shieldParryGlow = shieldVm.parryGlow;

    const shotgunVm = this.buildShotgunViewmodel(
      darkIronMat,
      bronzeMat,
      steelBladeMat,
      riftCoreMat,
      this.matFireOrange,
    );
    this.shotgunVmRoot = shotgunVm.root;
    this.muzzleFlashRoot = shotgunVm.muzzleFlashRoot;

    this.gauntletVmRoot = this.buildGauntletViewmodel(darkIronMat, bronzeMat, this.matFireOrange);

    // 6. Build in-world thrown Shield Saw mesh
    const thrown = this.buildThrownShield(
      bronzeMat,
      steelBladeMat,
      slayerMarkMat,
      this.matEmbedRing,
    );
    this.thrownShieldRoot = thrown.root;
    this.thrownShieldBladeRing = thrown.bladeRing;
    this.thrownShieldAura = thrown.aura;

    // 7. Pre-allocate enemy, projectile, pickup, and VFX pools
    this.buildImpPool(hornMat, shadowMat);
    this.buildKnightPool(darkIronMat, steelBladeMat, knightVisorMat, shadowMat);
    this.buildProjectilePool();
    this.buildPickupPool(this.matPickupHealth, this.matPickupArmor, this.matPickupShells);
    this.buildVfxPools();
  }

  public getActiveLightCount(): number {
    let count = 0;
    if (this.stormLight.isEnabled()) {
      count += 1;
    }
    if (this.riftKeyLight.isEnabled()) {
      count += 1;
    }
    if (this.actionLight.isEnabled()) {
      count += 1;
    }
    if (this.accentLight.isEnabled()) {
      count += 1;
    }
    return count;
  }

  public getWorldRevision(): number {
    return this.lastWorldRevision;
  }

  public sync(snapshot: SimSnapshot, events: readonly SimEvent[], dtSec: number): void {
    if (this.disposed) {
      return;
    }

    const safeDt = Number.isFinite(dtSec) && dtSec > 0 ? Math.min(dtSec, 0.1) : 0;

    if (snapshot.worldRevision !== this.lastWorldRevision) {
      this.flushVfxPools();
      this.lastWorldRevision = snapshot.worldRevision;
    }

    this.updateCamera(snapshot);
    this.updateEnvironment(snapshot.visualClockSec);
    this.updateAtmosphere(snapshot.visualClockSec);
    this.updateViewmodels(snapshot, safeDt);
    this.updateThrownShield(snapshot.thrownShield, snapshot.enemies, safeDt);
    this.syncEnemies(snapshot.enemies, snapshot.visualClockSec);
    this.syncProjectiles(snapshot.projectiles, snapshot.visualClockSec);
    this.syncPickups(snapshot.pickups, snapshot.visualClockSec);
    this.consumeSimEvents(events);
    this.updateVfxPools(safeDt);
    this.updatePooledLights(snapshot, safeDt);
  }

  public dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;

    for (let i = this.disposables.length - 1; i >= 0; i -= 1) {
      const item = this.disposables[i];
      if (item !== undefined) {
        item.dispose();
      }
    }
    this.disposables.length = 0;

    for (let i = 0; i < this.textures.length; i += 1) {
      const tex = this.textures[i];
      if (tex !== undefined) {
        tex.dispose();
      }
    }
    this.textures.length = 0;

    for (let i = 0; i < this.materials.length; i += 1) {
      const mat = this.materials[i];
      if (mat !== undefined) {
        mat.dispose();
      }
    }
    this.materials.length = 0;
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

  private buildCourtyardArena(
    basaltMat: StandardMaterial,
    wallMat: StandardMaterial,
    pillarMat: StandardMaterial,
    bronzeMat: StandardMaterial,
    darkIronMat: StandardMaterial,
    bannerMat: StandardMaterial,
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
        { width: 160, height: 160, subdivisions: 1, updatable: false },
        this.scene,
      ),
    );
    outerSkirt.position.y = -0.18;
    outerSkirt.material = outerSkirtMat;
    freezeStaticMesh(outerSkirt, true);

    // Central Sentinel courtyard stone medallion ring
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
      if (spec === undefined) {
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

    // Instanced crenellation merlons & gothic buttresses around perimeter battlements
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

    const archHeaderProto = this.trackMesh(
      CreateBox("hb-arch-header-proto", { width: 4.8, height: 0.75, depth: 0.8 }, this.scene),
    );
    archHeaderProto.material = darkIronMat;
    archHeaderProto.setEnabled(false);

    const merlonOffset = ARENA_HALF_SIZE + WALL_THICKNESS * 0.5;
    const buttressOffset = ARENA_HALF_SIZE - 0.15;

    for (let idx = -5; idx <= 5; idx += 1) {
      const coord = idx * 4.4;
      const merlonY = WALL_HEIGHT + 0.62;

      const mN = merlonProto.createInstance(`hb-merlon-n-${String(idx)}`);
      mN.position.set(coord, merlonY, -merlonOffset);
      mN.freezeWorldMatrix();
      this.disposables.push(mN);

      const mS = merlonProto.createInstance(`hb-merlon-s-${String(idx)}`);
      mS.position.set(coord, merlonY, merlonOffset);
      mS.freezeWorldMatrix();
      this.disposables.push(mS);

      const mW = merlonProto.createInstance(`hb-merlon-w-${String(idx)}`);
      mW.position.set(-merlonOffset, merlonY, coord);
      mW.rotation.y = Math.PI * 0.5;
      mW.freezeWorldMatrix();
      this.disposables.push(mW);

      const mE = merlonProto.createInstance(`hb-merlon-e-${String(idx)}`);
      mE.position.set(merlonOffset, merlonY, coord);
      mE.rotation.y = Math.PI * 0.5;
      mE.freezeWorldMatrix();
      this.disposables.push(mE);

      if (idx % 2 === 0) {
        const bN = buttressProto.createInstance(`hb-buttress-n-${String(idx)}`);
        bN.position.set(coord, WALL_HEIGHT * 0.5, -buttressOffset);
        bN.freezeWorldMatrix();
        this.disposables.push(bN);

        const bS = buttressProto.createInstance(`hb-buttress-s-${String(idx)}`);
        bS.position.set(coord, WALL_HEIGHT * 0.5, buttressOffset);
        bS.freezeWorldMatrix();
        this.disposables.push(bS);

        const bW = buttressProto.createInstance(`hb-buttress-w-${String(idx)}`);
        bW.position.set(-buttressOffset, WALL_HEIGHT * 0.5, coord);
        bW.rotation.y = Math.PI * 0.5;
        bW.freezeWorldMatrix();
        this.disposables.push(bW);

        const bE = buttressProto.createInstance(`hb-buttress-e-${String(idx)}`);
        bE.position.set(buttressOffset, WALL_HEIGHT * 0.5, coord);
        bE.rotation.y = Math.PI * 0.5;
        bE.freezeWorldMatrix();
        this.disposables.push(bE);

        // Gothic pointed iron arch trim between wall buttresses
        const aN = archHeaderProto.createInstance(`hb-arch-n-${String(idx)}`);
        aN.position.set(coord, WALL_HEIGHT - 1.2, -buttressOffset + 0.15);
        aN.freezeWorldMatrix();
        this.disposables.push(aN);

        const aS = archHeaderProto.createInstance(`hb-arch-s-${String(idx)}`);
        aS.position.set(coord, WALL_HEIGHT - 1.2, buttressOffset - 0.15);
        aS.freezeWorldMatrix();
        this.disposables.push(aS);
      }
    }

    // 1:1 ARENA_OBSTACLES (4 gothic pillars + 4 barricades)
    for (let i = 0; i < ARENA_OBSTACLES.length; i += 1) {
      const obs = ARENA_OBSTACLES[i];
      if (obs === undefined) {
        continue;
      }
      this.buildObstacleMesh(obs, pillarMat, bronzeMat, darkIronMat);
    }

    // Instanced tattered crimson & ochre war banners around courtyard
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

    const bannerCoords: readonly {
      readonly x: number;
      readonly z: number;
      readonly yaw: number;
    }[] = [
      { x: -16, z: -22.6, yaw: 0 },
      { x: -5.5, z: -22.6, yaw: 0 },
      { x: 5.5, z: -22.6, yaw: 0 },
      { x: 16, z: -22.6, yaw: 0 },
      { x: -22.6, z: -14, yaw: Math.PI * 0.5 },
      { x: 22.6, z: -14, yaw: -Math.PI * 0.5 },
      { x: -22.6, z: 14, yaw: Math.PI * 0.5 },
      { x: 22.6, z: 14, yaw: -Math.PI * 0.5 },
    ];

    for (let i = 0; i < bannerCoords.length; i += 1) {
      const b = bannerCoords[i];
      if (b === undefined) {
        continue;
      }
      const pole = bannerPoleProto.createInstance(`hb-banner-pole-${String(i)}`);
      pole.position.set(b.x, 3.2, b.z);
      pole.freezeWorldMatrix();
      this.disposables.push(pole);

      const cloth = bannerClothProto.createInstance(`hb-banner-cloth-${String(i)}`);
      cloth.position.set(b.x, 4.1, b.z);
      cloth.rotation.y = b.yaw;
      this.disposables.push(cloth);
      this.banners.push({ cloth, baseRotX: 0.04, phase: i * 0.9 });
    }
  }

  private buildObstacleMesh(
    obs: ArenaObstacle,
    pillarMat: StandardMaterial,
    bronzeMat: StandardMaterial,
    darkIronMat: StandardMaterial,
  ): void {
    const w = obs.halfW * 2;
    const d = obs.halfD * 2;

    if (obs.kind === "pillar") {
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
      return;
    }

    // Low gothic iron-ribbed barricade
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

    const cap = this.trackMesh(
      CreateBox(
        `hb-${obs.id}-cap`,
        { width: w + 0.14, height: 0.22, depth: d + 0.14, updatable: false },
        this.scene,
      ),
    );
    cap.position.set(obs.x, obs.height + 0.04, obs.z);
    cap.material = darkIronMat;
    freezeStaticMesh(cap, true);
  }

  private buildHellRiftSkyLandmark(
    spireMat: StandardMaterial,
    riftCoreMat: StandardMaterial,
    riftGlowMat: StandardMaterial,
    riftCrimsonMat: StandardMaterial,
  ): { readonly core: Mesh; readonly runeRing: Mesh } {
    const riftZ = -46;

    // Towering flanking gothic citadel spires along North & side horizons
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
      if (s === undefined) {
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

    // Blazing crimson-orange Hell Rift tear in the storm sky
    const outerAura = this.trackMesh(
      CreatePlane("hb-rift-aura", { width: 14, height: 30, updatable: false }, this.scene),
    );
    outerAura.position.set(0, 17, riftZ - 1.5);
    outerAura.material = riftCrimsonMat;
    freezeStaticMesh(outerAura, true);

    const midGlow = this.trackMesh(
      CreatePlane("hb-rift-glow", { width: 6.5, height: 26, updatable: false }, this.scene),
    );
    midGlow.position.set(0, 17, riftZ - 0.8);
    midGlow.rotation.z = 0.05;
    midGlow.material = riftGlowMat;
    freezeStaticMesh(midGlow, true);

    const core = this.trackMesh(
      CreatePlane("hb-rift-core", { width: 2.3, height: 22 }, this.scene),
    );
    core.position.set(0, 17, riftZ);
    core.material = riftCoreMat;

    // Rotating Hell Rune Halo + pentagram star struts around the rift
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
    }

    return { core, runeRing };
  }

  private buildBraziers(
    pillarMat: StandardMaterial,
    bronzeMat: StandardMaterial,
    coreMat: StandardMaterial,
    outerMat: StandardMaterial,
  ): void {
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
      if (b === undefined) {
        continue;
      }
      const pedH = Math.max(1.2, b.height - 0.35);
      const ped = pedestalProto.createInstance(`hb-brazier-ped-${String(i)}`);
      ped.isPickable = false;
      ped.position.set(b.x, pedH * 0.5, b.z);
      ped.scaling.y = pedH / 2.0;
      ped.freezeWorldMatrix();
      this.disposables.push(ped);

      const bowl = bowlProto.createInstance(`hb-brazier-bowl-${String(i)}`);
      bowl.isPickable = false;
      bowl.position.set(b.x, b.height, b.z);
      bowl.freezeWorldMatrix();
      this.disposables.push(bowl);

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
  }

  private buildAtmosphereStreaks(rainMat: StandardMaterial, emberMat: StandardMaterial): void {
    const rainProto = this.trackMesh(
      CreateBox("hb-rain-proto", { width: 0.014, height: 1.45, depth: 0.014 }, this.scene),
    );
    rainProto.material = rainMat;
    rainProto.setEnabled(false);

    for (let i = 0; i < RAIN_STREAK_COUNT; i += 1) {
      const mesh = rainProto.createInstance(`hb-rain-${String(i)}`);
      mesh.isPickable = false;
      mesh.rotation.z = 0.14;
      this.disposables.push(mesh);
      this.atmosphereStreaks.push({
        mesh,
        angleOffset: (i / RAIN_STREAK_COUNT) * Math.PI * 2,
        radius: 5.0 + deterministicHash(i * 5 + 1) * 11.5,
        speed: 13 + deterministicHash(i * 5 + 2) * 5,
        heightOffset: deterministicHash(i * 5 + 3) * 14,
        isRain: true,
      });
    }

    const emberProto = this.trackMesh(
      CreateBox("hb-ember-proto", { width: 0.075, height: 0.075, depth: 0.075 }, this.scene),
    );
    emberProto.material = emberMat;
    emberProto.setEnabled(false);

    for (let i = 0; i < EMBER_STREAK_COUNT; i += 1) {
      const mesh = emberProto.createInstance(`hb-ember-${String(i)}`);
      mesh.isPickable = false;
      this.disposables.push(mesh);
      this.atmosphereStreaks.push({
        mesh,
        angleOffset: (i / EMBER_STREAK_COUNT) * Math.PI * 2 + 0.3,
        radius: 4.5 + deterministicHash(i * 11 + 4) * 13.0,
        speed: 1.4 + deterministicHash(i * 11 + 5) * 1.8,
        heightOffset: deterministicHash(i * 11 + 6) * 8,
        isRain: false,
      });
    }
  }

  private buildShieldViewmodel(
    bronzeMat: StandardMaterial,
    steelBladeMat: StandardMaterial,
    slayerMarkMat: StandardMaterial,
    parryMat: StandardMaterial,
  ): {
    readonly root: TransformNode;
    readonly plate: Mesh;
    readonly sawRing: TransformNode;
    readonly parryGlow: Mesh;
  } {
    const root = new TransformNode("hb-vm-shield-root", this.scene);
    root.parent = this.viewmodelRoot;
    root.position.set(-0.5, -0.4, 0.8);
    this.disposables.push(root);

    // Olive-iron domed plate facing forward/slightly inward
    const plate = this.trackMesh(
      CreateCylinder(
        "hb-vm-shield-plate",
        { height: 0.06, diameter: 0.56, tessellation: 20 },
        this.scene,
      ),
    );
    plate.parent = root;
    plate.rotation.x = Math.PI * 0.5;
    plate.material = this.matShieldPlate;

    // Bronze hammered outer rim
    const rim = this.trackMesh(
      CreateTorus(
        "hb-vm-shield-rim",
        { diameter: 0.57, thickness: 0.052, tessellation: 24 },
        this.scene,
      ),
    );
    rim.parent = root;
    rim.rotation.x = Math.PI * 0.5;
    rim.material = bronzeMat;

    // Center domed iron boss
    const boss = this.trackMesh(
      CreateSphere("hb-vm-shield-boss", { diameter: 0.16, segments: 10 }, this.scene),
    );
    boss.parent = root;
    boss.scaling.z = 0.45;
    boss.position.z = -0.025;
    boss.material = bronzeMat;

    // Crimson Slayer's Mark bars on inner/outer face
    const markV = this.trackMesh(
      CreateBox("hb-vm-shield-mark-v", { width: 0.045, height: 0.32, depth: 0.075 }, this.scene),
    );
    markV.parent = root;
    markV.material = slayerMarkMat;

    const markH = this.trackMesh(
      CreateBox("hb-vm-shield-mark-h", { width: 0.22, height: 0.045, depth: 0.075 }, this.scene),
    );
    markH.parent = root;
    markH.position.y = 0.06;
    markH.material = slayerMarkMat;

    // Rotating serrated steel saw-teeth ring
    const sawRing = new TransformNode("hb-vm-shield-saw-ring", this.scene);
    sawRing.parent = root;
    this.disposables.push(sawRing);

    const toothCount = 10;
    for (let i = 0; i < toothCount; i += 1) {
      const angle = (i / toothCount) * Math.PI * 2;
      const tooth = this.trackMesh(
        CreateBox(
          `hb-vm-saw-tooth-${String(i)}`,
          { width: 0.075, height: 0.095, depth: 0.022 },
          this.scene,
        ),
      );
      tooth.parent = sawRing;
      tooth.position.set(Math.cos(angle) * 0.315, Math.sin(angle) * 0.315, 0);
      tooth.rotation.z = angle - 0.38;
      tooth.material = steelBladeMat;
    }

    // Emerald parry flash ring around shield rim (slimmed to keep center reticle & HUD clear)
    const parryGlow = this.trackMesh(
      CreateTorus(
        "hb-vm-shield-parry-glow",
        { diameter: 0.58, thickness: 0.024, tessellation: 24 },
        this.scene,
      ),
    );
    parryGlow.parent = root;
    parryGlow.rotation.x = Math.PI * 0.5;
    parryGlow.material = parryMat;
    parryGlow.setEnabled(false);

    return { root, plate, sawRing, parryGlow };
  }

  private buildShotgunViewmodel(
    darkIronMat: StandardMaterial,
    bronzeMat: StandardMaterial,
    steelBladeMat: StandardMaterial,
    coreMat: StandardMaterial,
    outerMat: StandardMaterial,
  ): { readonly root: TransformNode; readonly muzzleFlashRoot: TransformNode } {
    const root = new TransformNode("hb-vm-shotgun-root", this.scene);
    root.parent = this.viewmodelRoot;
    root.position.set(0.32, -0.28, 0.62);
    this.disposables.push(root);

    // Chunky gothic gunmetal receiver
    const receiver = this.trackMesh(
      CreateBox("hb-vm-sg-receiver", { width: 0.145, height: 0.145, depth: 0.44 }, this.scene),
    );
    receiver.parent = root;
    receiver.material = darkIronMat;

    // Dual upper/lower heavy barrels
    const topBarrel = this.trackMesh(
      CreateCylinder(
        "hb-vm-sg-barrel-top",
        { height: 0.52, diameter: 0.068, tessellation: 10 },
        this.scene,
      ),
    );
    topBarrel.parent = root;
    topBarrel.rotation.x = Math.PI * 0.5;
    topBarrel.position.set(0, 0.042, 0.36);
    topBarrel.material = darkIronMat;

    const underTube = this.trackMesh(
      CreateCylinder(
        "hb-vm-sg-barrel-bot",
        { height: 0.46, diameter: 0.056, tessellation: 10 },
        this.scene,
      ),
    );
    underTube.parent = root;
    underTube.rotation.x = Math.PI * 0.5;
    underTube.position.set(0, -0.025, 0.32);
    underTube.material = bronzeMat;

    // Ornate bronze side rails & ribbed iron shroud
    const railL = this.trackMesh(
      CreateBox("hb-vm-sg-rail-l", { width: 0.028, height: 0.055, depth: 0.48 }, this.scene),
    );
    railL.parent = root;
    railL.position.set(-0.072, 0.032, 0.14);
    railL.material = bronzeMat;

    const railR = this.trackMesh(
      CreateBox("hb-vm-sg-rail-r", { width: 0.028, height: 0.055, depth: 0.48 }, this.scene),
    );
    railR.parent = root;
    railR.position.set(0.072, 0.032, 0.14);
    railR.material = bronzeMat;

    const topCrest = this.trackMesh(
      CreateBox("hb-vm-sg-crest", { width: 0.055, height: 0.022, depth: 0.36 }, this.scene),
    );
    topCrest.parent = root;
    topCrest.position.set(0, 0.085, 0.02);
    topCrest.material = steelBladeMat;

    const pumpGrip = this.trackMesh(
      CreateBox("hb-vm-sg-pump", { width: 0.125, height: 0.082, depth: 0.22 }, this.scene),
    );
    pumpGrip.parent = root;
    pumpGrip.position.set(0, -0.055, 0.28);
    pumpGrip.material = bronzeMat;

    // Muzzle flash star anchored at barrel tip
    const muzzleFlashRoot = new TransformNode("hb-vm-muzzle-flash", this.scene);
    muzzleFlashRoot.parent = root;
    muzzleFlashRoot.position.set(0, 0.04, 0.66);
    this.disposables.push(muzzleFlashRoot);

    for (let i = 0; i < 3; i += 1) {
      const fin = this.trackMesh(
        CreatePlane(`hb-vm-mf-fin-${String(i)}`, { width: 0.34, height: 0.12 }, this.scene),
      );
      fin.parent = muzzleFlashRoot;
      fin.rotation.z = (i / 3) * Math.PI;
      fin.material = i === 0 ? coreMat : outerMat;
    }
    muzzleFlashRoot.setEnabled(false);

    return { root, muzzleFlashRoot };
  }

  private buildGauntletViewmodel(
    darkIronMat: StandardMaterial,
    bronzeMat: StandardMaterial,
    glowMat: StandardMaterial,
  ): TransformNode {
    const root = new TransformNode("hb-vm-gauntlet-root", this.scene);
    root.parent = this.viewmodelRoot;
    root.position.set(0.18, -0.35, 0.55);
    this.disposables.push(root);

    const forearm = this.trackMesh(
      CreateBox("hb-vm-gauntlet-arm", { width: 0.16, height: 0.14, depth: 0.32 }, this.scene),
    );
    forearm.parent = root;
    forearm.material = darkIronMat;

    const fist = this.trackMesh(
      CreateBox("hb-vm-gauntlet-fist", { width: 0.19, height: 0.17, depth: 0.18 }, this.scene),
    );
    fist.parent = root;
    fist.position.set(0, 0.02, 0.2);
    fist.material = bronzeMat;

    const knuckleBar = this.trackMesh(
      CreateBox("hb-vm-gauntlet-knuckles", { width: 0.21, height: 0.06, depth: 0.06 }, this.scene),
    );
    knuckleBar.parent = root;
    knuckleBar.position.set(0, 0.04, 0.29);
    knuckleBar.material = glowMat;

    root.setEnabled(false);
    return root;
  }

  private buildThrownShield(
    bronzeMat: StandardMaterial,
    steelBladeMat: StandardMaterial,
    slayerMarkMat: StandardMaterial,
    auraMat: StandardMaterial,
  ): {
    readonly root: TransformNode;
    readonly bladeRing: TransformNode;
    readonly aura: Mesh;
  } {
    const root = new TransformNode("hb-thrown-shield-root", this.scene);
    this.disposables.push(root);

    const plate = this.trackMesh(
      CreateCylinder(
        "hb-thrown-shield-plate",
        { height: 0.08, diameter: 0.96, tessellation: 20 },
        this.scene,
      ),
    );
    plate.parent = root;
    plate.material = this.matShieldPlate;

    const rim = this.trackMesh(
      CreateTorus(
        "hb-thrown-shield-rim",
        { diameter: 0.98, thickness: 0.08, tessellation: 20 },
        this.scene,
      ),
    );
    rim.parent = root;
    rim.material = bronzeMat;

    const mark = this.trackMesh(
      CreateBox("hb-thrown-shield-mark", { width: 0.12, height: 0.1, depth: 0.52 }, this.scene),
    );
    mark.parent = root;
    mark.material = slayerMarkMat;

    const markBar = this.trackMesh(
      CreateBox("hb-thrown-shield-mark-bar", { width: 0.36, height: 0.1, depth: 0.12 }, this.scene),
    );
    markBar.parent = root;
    markBar.position.z = -0.1;
    markBar.material = slayerMarkMat;

    const bladeRing = new TransformNode("hb-thrown-shield-blades", this.scene);
    bladeRing.parent = root;
    this.disposables.push(bladeRing);

    for (let i = 0; i < 8; i += 1) {
      const a = (i / 8) * Math.PI * 2;
      const tooth = this.trackMesh(
        CreateBox(
          `hb-thrown-tooth-${String(i)}`,
          { width: 0.14, height: 0.04, depth: 0.18 },
          this.scene,
        ),
      );
      tooth.parent = bladeRing;
      tooth.position.set(Math.cos(a) * 0.56, 0, Math.sin(a) * 0.56);
      tooth.rotation.y = -a + 0.4;
      tooth.material = steelBladeMat;
    }

    const aura = this.trackMesh(
      CreateTorus(
        "hb-thrown-shield-aura",
        { diameter: 1.24, thickness: 0.06, tessellation: 20 },
        this.scene,
      ),
    );
    aura.parent = root;
    aura.material = auraMat;

    root.setEnabled(false);
    return { root, bladeRing, aura };
  }

  private buildImpPool(hornMat: StandardMaterial, shadowMat: StandardMaterial): void {
    for (let i = 0; i < MAX_IMP_POOL; i += 1) {
      const root = new TransformNode(`hb-imp-${String(i)}`, this.scene);
      this.disposables.push(root);

      const shadow = this.trackMesh(
        CreateDisc(`hb-imp-shadow-${String(i)}`, { radius: 0.72, tessellation: 14 }, this.scene),
      );
      shadow.parent = root;
      shadow.rotation.x = Math.PI * 0.5;
      shadow.position.y = 0.025;
      shadow.material = shadowMat;

      const torso = this.trackMesh(
        CreateBox(
          `hb-imp-torso-${String(i)}`,
          { width: 0.68, height: 0.86, depth: 0.46 },
          this.scene,
        ),
      );
      torso.parent = root;
      torso.position.set(0, 1.05, 0.06);
      torso.rotation.x = 0.24;
      torso.material = this.matImpSkin;

      const head = this.trackMesh(
        CreateSphere(`hb-imp-head-${String(i)}`, { diameter: 0.44, segments: 8 }, this.scene),
      );
      head.parent = root;
      head.position.set(0, 1.56, 0.2);
      head.material = this.matImpSkin;

      // Swept bone horns & glowing molten maw
      const hornL = this.trackMesh(
        CreateCylinder(
          `hb-imp-horn-l-${String(i)}`,
          { height: 0.34, diameterBottom: 0.09, diameterTop: 0.01, tessellation: 6 },
          this.scene,
        ),
      );
      hornL.parent = head;
      hornL.position.set(-0.18, 0.2, -0.05);
      hornL.rotation.set(-0.4, 0, 0.45);
      hornL.material = hornMat;

      const hornR = this.trackMesh(
        CreateCylinder(
          `hb-imp-horn-r-${String(i)}`,
          { height: 0.34, diameterBottom: 0.09, diameterTop: 0.01, tessellation: 6 },
          this.scene,
        ),
      );
      hornR.parent = head;
      hornR.position.set(0.18, 0.2, -0.05);
      hornR.rotation.set(-0.4, 0, -0.45);
      hornR.material = hornMat;

      const maw = this.trackMesh(
        CreateBox(`hb-imp-maw-${String(i)}`, { width: 0.24, height: 0.1, depth: 0.1 }, this.scene),
      );
      maw.parent = head;
      maw.position.set(0, -0.06, 0.2);
      maw.material = this.matRedCore;

      const leftArm = this.trackMesh(
        CreateBox(
          `hb-imp-arm-l-${String(i)}`,
          { width: 0.2, height: 0.72, depth: 0.2 },
          this.scene,
        ),
      );
      leftArm.parent = root;
      leftArm.position.set(-0.48, 1.12, 0.16);
      leftArm.material = this.matImpSkin;

      const rightArm = this.trackMesh(
        CreateBox(
          `hb-imp-arm-r-${String(i)}`,
          { width: 0.2, height: 0.72, depth: 0.2 },
          this.scene,
        ),
      );
      rightArm.parent = root;
      rightArm.position.set(0.48, 1.12, 0.16);
      rightArm.material = this.matImpSkin;

      const leftLeg = this.trackMesh(
        CreateBox(
          `hb-imp-leg-l-${String(i)}`,
          { width: 0.22, height: 0.72, depth: 0.24 },
          this.scene,
        ),
      );
      leftLeg.parent = root;
      leftLeg.position.set(-0.2, 0.36, 0);
      leftLeg.material = this.matImpSkin;

      const rightLeg = this.trackMesh(
        CreateBox(
          `hb-imp-leg-r-${String(i)}`,
          { width: 0.22, height: 0.72, depth: 0.24 },
          this.scene,
        ),
      );
      rightLeg.parent = root;
      rightLeg.position.set(0.2, 0.36, 0);
      rightLeg.material = this.matImpSkin;

      // Emissive windup telegraph orb above claws
      const telegraphOrb = this.trackMesh(
        CreateSphere(`hb-imp-tele-${String(i)}`, { diameter: 0.42, segments: 8 }, this.scene),
      );
      telegraphOrb.parent = root;
      telegraphOrb.position.set(0, 1.48, 0.62);
      telegraphOrb.material = this.matParryCore;
      telegraphOrb.setEnabled(false);

      const telegraphHalo = this.trackMesh(
        CreateTorus(
          `hb-imp-tele-halo-${String(i)}`,
          { diameter: 0.66, thickness: 0.05, tessellation: 16 },
          this.scene,
        ),
      );
      telegraphHalo.parent = telegraphOrb;
      telegraphHalo.material = this.matParryHalo;

      const burnFlame = this.trackMesh(
        CreateCylinder(
          `hb-imp-burn-${String(i)}`,
          { height: 0.75, diameterBottom: 0.55, diameterTop: 0.08, tessellation: 6 },
          this.scene,
        ),
      );
      burnFlame.parent = root;
      burnFlame.position.set(0, 1.42, 0);
      burnFlame.material = this.matFireOrange;
      burnFlame.setEnabled(false);

      const dazeRing = this.trackMesh(
        CreateTorus(
          `hb-imp-daze-${String(i)}`,
          { diameter: 0.85, thickness: 0.06, tessellation: 16 },
          this.scene,
        ),
      );
      dazeRing.parent = root;
      dazeRing.position.set(0, 2.02, 0);
      dazeRing.material = this.matDazeViolet;
      dazeRing.setEnabled(false);

      root.setEnabled(false);
      this.impPool.push({
        root,
        shadow,
        torso,
        head,
        leftArm,
        rightArm,
        leftLeg,
        rightLeg,
        telegraphOrb,
        telegraphHalo,
        burnFlame,
        dazeRing,
        inUse: false,
        hitFlashActive: false,
        lastTelegraph: "none",
      });
    }
  }

  private buildKnightPool(
    darkIronMat: StandardMaterial,
    steelMat: StandardMaterial,
    visorMat: StandardMaterial,
    shadowMat: StandardMaterial,
  ): void {
    for (let i = 0; i < MAX_KNIGHT_POOL; i += 1) {
      const root = new TransformNode(`hb-knight-${String(i)}`, this.scene);
      this.disposables.push(root);

      const shadow = this.trackMesh(
        CreateDisc(`hb-knight-shadow-${String(i)}`, { radius: 1.15, tessellation: 16 }, this.scene),
      );
      shadow.parent = root;
      shadow.rotation.x = Math.PI * 0.5;
      shadow.position.y = 0.025;
      shadow.material = shadowMat;

      // Massive broad obsidian-iron torso
      const torso = this.trackMesh(
        CreateBox(
          `hb-knight-torso-${String(i)}`,
          { width: 1.38, height: 1.24, depth: 0.86 },
          this.scene,
        ),
      );
      torso.parent = root;
      torso.position.set(0, 1.56, 0);
      torso.rotation.x = 0.12;
      torso.material = this.matKnightArmor;

      // Heavy spiked shoulder pauldrons
      const leftShoulder = this.trackMesh(
        CreateSphere(`hb-knight-sh-l-${String(i)}`, { diameter: 0.74, segments: 8 }, this.scene),
      );
      leftShoulder.parent = root;
      leftShoulder.position.set(-0.88, 2.04, 0.06);
      leftShoulder.material = this.matKnightArmor;

      const rightShoulder = this.trackMesh(
        CreateSphere(`hb-knight-sh-r-${String(i)}`, { diameter: 0.74, segments: 8 }, this.scene),
      );
      rightShoulder.parent = root;
      rightShoulder.position.set(0.88, 2.04, 0.06);
      rightShoulder.material = this.matKnightArmor;

      for (let s = 0; s < 2; s += 1) {
        const sign = s === 0 ? -1 : 1;
        const spike = this.trackMesh(
          CreateCylinder(
            `hb-knight-spike-${String(i)}-${String(s)}`,
            { height: 0.48, diameterBottom: 0.14, diameterTop: 0.01, tessellation: 6 },
            this.scene,
          ),
        );
        spike.parent = s === 0 ? leftShoulder : rightShoulder;
        spike.position.set(sign * 0.24, 0.3, 0);
        spike.rotation.z = -sign * 0.55;
        spike.material = steelMat;
      }

      // Armored helmet with unmistakable glowing golden cross visor (#FFD166)
      const head = this.trackMesh(
        CreateBox(
          `hb-knight-head-${String(i)}`,
          { width: 0.62, height: 0.68, depth: 0.62 },
          this.scene,
        ),
      );
      head.parent = root;
      head.position.set(0, 2.34, 0.16);
      head.material = darkIronMat;

      const visorV = this.trackMesh(
        CreateBox(
          `hb-knight-visor-v-${String(i)}`,
          { width: 0.09, height: 0.44, depth: 0.06 },
          this.scene,
        ),
      );
      visorV.parent = head;
      visorV.position.set(0, 0.02, 0.31);
      visorV.material = visorMat;

      const visorH = this.trackMesh(
        CreateBox(
          `hb-knight-visor-h-${String(i)}`,
          { width: 0.38, height: 0.09, depth: 0.06 },
          this.scene,
        ),
      );
      visorH.parent = head;
      visorH.position.set(0, 0.08, 0.31);
      visorH.material = visorMat;

      // Heavy clawed gauntlets
      const leftArm = this.trackMesh(
        CreateBox(
          `hb-knight-arm-l-${String(i)}`,
          { width: 0.38, height: 1.08, depth: 0.4 },
          this.scene,
        ),
      );
      leftArm.parent = root;
      leftArm.position.set(-0.92, 1.38, 0.24);
      leftArm.material = this.matKnightArmor;

      const rightArm = this.trackMesh(
        CreateBox(
          `hb-knight-arm-r-${String(i)}`,
          { width: 0.38, height: 1.08, depth: 0.4 },
          this.scene,
        ),
      );
      rightArm.parent = root;
      rightArm.position.set(0.92, 1.38, 0.24);
      rightArm.material = this.matKnightArmor;

      const leftLeg = this.trackMesh(
        CreateBox(
          `hb-knight-leg-l-${String(i)}`,
          { width: 0.42, height: 0.96, depth: 0.44 },
          this.scene,
        ),
      );
      leftLeg.parent = root;
      leftLeg.position.set(-0.36, 0.48, 0);
      leftLeg.material = this.matKnightArmor;

      const rightLeg = this.trackMesh(
        CreateBox(
          `hb-knight-leg-r-${String(i)}`,
          { width: 0.42, height: 0.96, depth: 0.44 },
          this.scene,
        ),
      );
      rightLeg.parent = root;
      rightLeg.position.set(0.36, 0.48, 0);
      rightLeg.material = this.matKnightArmor;

      // Green Hell Surge melee parry telegraph ring
      const meleeAura = this.trackMesh(
        CreateTorus(
          `hb-knight-parry-aura-${String(i)}`,
          { diameter: 1.85, thickness: 0.12, tessellation: 20 },
          this.scene,
        ),
      );
      meleeAura.parent = root;
      meleeAura.position.set(0, 1.72, 0.55);
      meleeAura.rotation.x = Math.PI * 0.5;
      meleeAura.material = this.matParryCore;
      meleeAura.setEnabled(false);

      const burnFlame = this.trackMesh(
        CreateCylinder(
          `hb-knight-burn-${String(i)}`,
          { height: 1.15, diameterBottom: 0.95, diameterTop: 0.14, tessellation: 6 },
          this.scene,
        ),
      );
      burnFlame.parent = root;
      burnFlame.position.set(0, 2.0, 0);
      burnFlame.material = this.matFireOrange;
      burnFlame.setEnabled(false);

      // Violet daze halo when embedded/staggered
      const dazeRing = this.trackMesh(
        CreateTorus(
          `hb-knight-daze-${String(i)}`,
          { diameter: 1.25, thickness: 0.08, tessellation: 18 },
          this.scene,
        ),
      );
      dazeRing.parent = root;
      dazeRing.position.set(0, 2.86, 0);
      dazeRing.material = this.matDazeViolet;
      dazeRing.setEnabled(false);

      root.setEnabled(false);
      this.knightPool.push({
        root,
        shadow,
        torso,
        leftShoulder,
        rightShoulder,
        head,
        leftArm,
        rightArm,
        leftLeg,
        rightLeg,
        meleeAura,
        burnFlame,
        dazeRing,
        inUse: false,
        hitFlashActive: false,
      });
    }
  }

  private buildProjectilePool(): void {
    for (let i = 0; i < MAX_PROJECTILE_POOL; i += 1) {
      const root = new TransformNode(`hb-proj-${String(i)}`, this.scene);
      this.disposables.push(root);

      const core = this.trackMesh(
        CreateSphere(`hb-proj-core-${String(i)}`, { diameter: 0.52, segments: 8 }, this.scene),
      );
      core.parent = root;
      core.material = this.matParryCore;

      const halo = this.trackMesh(
        CreateSphere(`hb-proj-halo-${String(i)}`, { diameter: 0.86, segments: 8 }, this.scene),
      );
      halo.parent = root;
      halo.material = this.matParryHalo;

      const runeRing = this.trackMesh(
        CreateTorus(
          `hb-proj-ring-${String(i)}`,
          { diameter: 1.08, thickness: 0.06, tessellation: 16 },
          this.scene,
        ),
      );
      runeRing.parent = root;
      runeRing.material = this.matParryCore;

      root.setEnabled(false);
      this.projectilePool.push({
        root,
        core,
        halo,
        runeRing,
        inUse: false,
        kindKey: "green-surge",
      });
    }
  }

  private buildPickupPool(
    healthMat: StandardMaterial,
    armorMat: StandardMaterial,
    shellsMat: StandardMaterial,
  ): void {
    for (let i = 0; i < MAX_PICKUP_POOL; i += 1) {
      const root = new TransformNode(`hb-pickup-${String(i)}`, this.scene);
      this.disposables.push(root);

      const ring = this.trackMesh(
        CreateTorus(
          `hb-pickup-ring-${String(i)}`,
          { diameter: 0.9, thickness: 0.05, tessellation: 14 },
          this.scene,
        ),
      );
      ring.parent = root;
      ring.position.y = 0.06;
      ring.material = healthMat;

      // Health cross group
      const healthGroup = new TransformNode(`hb-pickup-health-${String(i)}`, this.scene);
      healthGroup.parent = root;
      this.disposables.push(healthGroup);

      const crossV = this.trackMesh(
        CreateBox(
          `hb-pickup-hv-${String(i)}`,
          { width: 0.18, height: 0.54, depth: 0.16 },
          this.scene,
        ),
      );
      crossV.parent = healthGroup;
      crossV.material = healthMat;

      const crossH = this.trackMesh(
        CreateBox(
          `hb-pickup-hh-${String(i)}`,
          { width: 0.54, height: 0.18, depth: 0.16 },
          this.scene,
        ),
      );
      crossH.parent = healthGroup;
      crossH.material = healthMat;

      // Armor chevron plate
      const armorMesh = this.trackMesh(
        CreateCylinder(
          `hb-pickup-armor-${String(i)}`,
          { height: 0.52, diameterTop: 0.58, diameterBottom: 0.28, tessellation: 4 },
          this.scene,
        ),
      );
      armorMesh.parent = root;
      armorMesh.material = armorMat;
      armorMesh.setEnabled(false);

      // Shotgun shells group
      const shellsGroup = new TransformNode(`hb-pickup-shells-${String(i)}`, this.scene);
      shellsGroup.parent = root;
      this.disposables.push(shellsGroup);

      const shellA = this.trackMesh(
        CreateCylinder(
          `hb-pickup-sa-${String(i)}`,
          { height: 0.44, diameter: 0.18, tessellation: 8 },
          this.scene,
        ),
      );
      shellA.parent = shellsGroup;
      shellA.position.x = -0.12;
      shellA.material = shellsMat;

      const shellB = this.trackMesh(
        CreateCylinder(
          `hb-pickup-sb-${String(i)}`,
          { height: 0.44, diameter: 0.18, tessellation: 8 },
          this.scene,
        ),
      );
      shellB.parent = shellsGroup;
      shellB.position.x = 0.12;
      shellB.material = shellsMat;
      shellsGroup.setEnabled(false);

      root.setEnabled(false);
      this.pickupPool.push({
        root,
        ring,
        healthGroup,
        armorMesh,
        shellsGroup,
        inUse: false,
        lastKind: "health",
      });
    }
  }

  private buildVfxPools(): void {
    for (let i = 0; i < MAX_VFX_PARTICLES; i += 1) {
      const mesh = this.trackMesh(CreateBox(`hb-vfx-p-${String(i)}`, { size: 0.18 }, this.scene));
      mesh.material = this.matSparkAmber;
      mesh.setEnabled(false);
      this.vfxParticles.push({
        mesh,
        active: false,
        age: 0,
        life: 0.4,
        vx: 0,
        vy: 0,
        vz: 0,
        gravity: -16,
        baseScale: 1,
        kind: "spark",
      });
    }

    for (let i = 0; i < MAX_TRACERS; i += 1) {
      const mesh = this.trackMesh(
        CreateBox(
          `hb-vfx-tracer-${String(i)}`,
          { width: 0.045, height: 0.045, depth: 1.0 },
          this.scene,
        ),
      );
      mesh.material = this.matSparkAmber;
      mesh.setEnabled(false);
      this.tracers.push({ mesh, active: false, age: 0, life: 0.1 });
    }

    for (let i = 0; i < MAX_SHOCKWAVES; i += 1) {
      const mesh = this.trackMesh(
        CreateTorus(
          `hb-vfx-ring-${String(i)}`,
          { diameter: 1.0, thickness: 0.11, tessellation: 24 },
          this.scene,
        ),
      );
      mesh.material = this.matParryRing;
      mesh.setEnabled(false);
      this.shockwaves.push({
        mesh,
        active: false,
        age: 0,
        life: 0.35,
        startScale: 0.6,
        endScale: 4.0,
        style: "parry",
      });
    }
  }

  private flushVfxPools(): void {
    for (let i = 0; i < this.vfxParticles.length; i += 1) {
      const slot = this.vfxParticles[i];
      if (slot !== undefined) {
        slot.active = false;
        slot.age = 0;
        slot.mesh.setEnabled(false);
      }
    }
    for (let i = 0; i < this.tracers.length; i += 1) {
      const slot = this.tracers[i];
      if (slot !== undefined) {
        slot.active = false;
        slot.age = 0;
        slot.mesh.setEnabled(false);
      }
    }
    for (let i = 0; i < this.shockwaves.length; i += 1) {
      const slot = this.shockwaves[i];
      if (slot !== undefined) {
        slot.active = false;
        slot.age = 0;
        slot.mesh.setEnabled(false);
      }
    }
    this.actionLightTimer = 0;
    this.accentLightTimer = 0;
    this.actionLight.intensity = 0;
    this.actionLight.setEnabled(false);
    this.accentLight.intensity = 0;
    this.accentLight.setEnabled(false);
    this.embedSparkAccum = 0.055;
    this.shieldSpinAngle = 0;
    this.vfxSeedCounter = 1;
  }

  private updateCamera(snapshot: SimSnapshot): void {
    this.camera.upVector.set(0, 1, 0);

    if (snapshot.mode === "title") {
      // Deterministic slow scenic diorama orbit inside the unobstructed central courtyard avenue
      // framing the blazing Hell Rift, gothic arches, flanking braziers & wet basalt medallion
      const angle = snapshot.visualClockSec * 0.14;
      const camX = 0.5 + Math.sin(angle) * 2.0;
      const camY = 4.4 + Math.sin(angle * 0.7) * 0.35;
      const camZ = 13.8 + Math.cos(angle) * 0.7;
      this.camera.position.set(camX, camY, camZ);
      this.tmpLookTarget.set(3.2, 4.6, -16);
      this.camera.setTarget(this.tmpLookTarget);
      this.camera.fov = BASE_FOV_RAD;
      return;
    }

    const p: PlayerState = snapshot.player;
    const strideAmp = p.grounded ? clamp(p.moveSpeedNorm, 0, 1) * (p.sprinting ? 1.3 : 1.0) : 0;
    const bobY = Math.sin(p.stridePhase * 2) * 0.055 * strideAmp;
    const bobX = Math.cos(p.stridePhase) * 0.032 * strideAmp;
    const rightX = Math.cos(p.yaw);
    const rightZ = -Math.sin(p.yaw);

    const shake = p.screenShake;
    const shakePitch = shake > 0 ? Math.sin(snapshot.visualClockSec * 52) * shake * 0.045 : 0;
    const shakeYaw = shake > 0 ? Math.cos(snapshot.visualClockSec * 47) * shake * 0.038 : 0;
    const shakeRoll = shake > 0 ? Math.sin(snapshot.visualClockSec * 61) * shake * 0.024 : 0;

    this.camera.position.set(
      p.x + rightX * bobX,
      p.y + PLAYER_EYE_HEIGHT + bobY,
      p.z + rightZ * bobX,
    );
    this.camera.rotation.set(
      p.pitch - p.shotgunRecoil * 0.035 + shakePitch,
      p.yaw + shakeYaw,
      shakeRoll,
    );
    this.camera.fov = p.cameraFovRad > 0.2 ? p.cameraFovRad : BASE_FOV_RAD;
  }

  private updateEnvironment(clock: number): void {
    // Blazing Hell Rift pulse & slow rune rotation
    const riftPulse = 1 + Math.sin(clock * 3.2) * 0.08;
    this.riftCoreMesh.scaling.x = riftPulse;
    this.riftRuneRing.rotation.y = clock * 0.18;

    // Flickering courtyard brazier flames
    for (let i = 0; i < this.brazierFlames.length; i += 1) {
      const f = this.brazierFlames[i];
      if (f === undefined) {
        continue;
      }
      const flickerA = 0.88 + Math.sin(clock * 11.5 + f.phase) * 0.14;
      const flickerB = 0.92 + Math.cos(clock * 15.2 + f.phase * 1.3) * 0.12;
      f.outer.scaling.set(flickerB, flickerA, flickerB);
      f.outer.position.y = f.baseY + (flickerA - 1) * 0.35;
      f.inner.scaling.set(flickerA, flickerB, flickerA);
    }

    // Subtle wind sway on war banners
    for (let i = 0; i < this.banners.length; i += 1) {
      const b = this.banners[i];
      if (b === undefined) {
        continue;
      }
      b.cloth.rotation.x = b.baseRotX + Math.sin(clock * 2.1 + b.phase) * 0.08;
    }
  }

  private updateAtmosphere(clock: number): void {
    const camX = this.camera.position.x;
    const camZ = this.camera.position.z;

    for (let i = 0; i < this.atmosphereStreaks.length; i += 1) {
      const s = this.atmosphereStreaks[i];
      if (s === undefined) {
        continue;
      }
      const angle = s.angleOffset + (s.isRain ? 0 : clock * 0.16);
      const wx = camX + Math.cos(angle) * s.radius;
      const wz = camZ + Math.sin(angle) * s.radius;

      if (s.isRain) {
        const rawY = 14 - ((clock * s.speed + s.heightOffset) % 14);
        s.mesh.position.set(wx, rawY, wz);
      } else {
        const rawY = 0.3 + ((clock * s.speed + s.heightOffset) % 8.5);
        s.mesh.position.set(wx + Math.sin(clock * 2 + i) * 0.35, rawY, wz);
        s.mesh.rotation.y = clock * 2.4 + i;
      }
    }
  }

  private updateViewmodels(snapshot: SimSnapshot, dtSec: number): void {
    const showVm = snapshot.mode !== "title";
    if (this.viewmodelRoot.isEnabled() !== showVm) {
      this.viewmodelRoot.setEnabled(showVm);
    }
    if (!showVm) {
      return;
    }

    const p = snapshot.player;
    const strideWeight = p.grounded ? clamp(p.moveSpeedNorm, 0, 1) : 0.15;
    const swayX = Math.cos(p.stridePhase) * 0.022 * strideWeight;
    const swayY = Math.abs(Math.sin(p.stridePhase)) * -0.026 * strideWeight;

    // Left Hand: Shield Saw
    const shieldInHand = !snapshot.thrownShield.active;
    if (this.shieldVmRoot.isEnabled() !== shieldInHand) {
      this.shieldVmRoot.setEnabled(shieldInHand);
    }

    if (shieldInHand) {
      const raise = clamp(p.shieldRaiseProgress, 0, 1);
      const broken = p.shieldState === "guard-broken";
      if (broken !== this.shieldShowingBroken) {
        this.shieldShowingBroken = broken;
        this.shieldVmPlate.material = broken ? this.matShieldBroken : this.matShieldPlate;
      }

      const brokenDrop = broken ? -0.14 : 0;
      const brokenJitter = broken ? Math.sin(snapshot.visualClockSec * 42) * 0.015 : 0;

      this.shieldVmRoot.position.set(
        lerp(-0.5, -0.35, raise) + swayX * (1 - raise * 0.65) + brokenJitter,
        lerp(-0.4, -0.25, raise) + swayY * (1 - raise * 0.65) + brokenDrop,
        lerp(0.8, 0.78, raise),
      );
      this.shieldVmRoot.rotation.set(
        lerp(0.18, 0.12, raise),
        lerp(0.62, 0.44, raise),
        lerp(-0.22, -0.08, raise),
      );

      const spinRate = p.parryFlashTimer > 0 ? 18 : raise > 0.4 ? 11 : 4.5;
      this.shieldSpinAngle += dtSec * spinRate;
      this.shieldSawRing.rotation.z = this.shieldSpinAngle;

      const showParryGlow = p.parryFlashTimer > 0 || p.parryWindowTimer > 0;
      if (this.shieldParryGlow.isEnabled() !== showParryGlow) {
        this.shieldParryGlow.setEnabled(showParryGlow);
      }
      if (showParryGlow) {
        const pulse = p.parryFlashTimer > 0 ? 1.06 : 1.01;
        this.shieldParryGlow.scaling.set(pulse, pulse, pulse);
      }
    }

    // Right Hand: Combat Shotgun
    const meleeActive = p.meleeAnimTimer > 0;
    const meleeLower = meleeActive ? -0.22 : 0;
    const recoil = clamp(p.shotgunRecoil, 0, 1);

    this.shotgunVmRoot.position.set(
      0.32 - swayX * 0.9,
      -0.28 + swayY - recoil * 0.045 + meleeLower,
      0.62 - recoil * 0.13,
    );
    this.shotgunVmRoot.rotation.set(-recoil * 0.28 + (meleeActive ? 0.35 : 0), -0.06, swayX * 0.8);

    const flashVisible = p.muzzleFlashTimer > 0;
    if (this.muzzleFlashRoot.isEnabled() !== flashVisible) {
      this.muzzleFlashRoot.setEnabled(flashVisible);
    }
    if (flashVisible) {
      const fScale = 0.85 + clamp(p.muzzleFlashTimer * 12, 0, 0.7);
      this.muzzleFlashRoot.scaling.set(fScale, fScale, fScale);
      this.muzzleFlashRoot.rotation.z = snapshot.visualClockSec * 27;
    }

    // Power Gauntlet Melee Sweep
    if (this.gauntletVmRoot.isEnabled() !== meleeActive) {
      this.gauntletVmRoot.setEnabled(meleeActive);
    }
    if (meleeActive) {
      const dur = p.meleeAnimDuration > 0.01 ? p.meleeAnimDuration : 0.28;
      const progress = clamp(1 - p.meleeAnimTimer / dur, 0, 1);
      const punchCurve = Math.sin(progress * Math.PI);
      const sweepDir = p.meleeComboStep === 2 ? -1 : 1;
      const slamY =
        p.meleeComboStep === 3 ? lerp(0.18, -0.26, progress) : -0.18 + punchCurve * 0.12;

      this.gauntletVmRoot.position.set(
        sweepDir * lerp(0.38, -0.24, progress),
        slamY,
        0.48 + punchCurve * 0.38,
      );
      this.gauntletVmRoot.rotation.set(
        p.meleeComboStep === 3 ? lerp(-0.5, 0.5, progress) : -0.18,
        sweepDir * lerp(-0.6, 0.65, progress),
        sweepDir * 0.3,
      );
    }
  }

  private updateThrownShield(
    thrown: ThrownShieldState,
    enemies: readonly EnemyState[],
    dtSec: number,
  ): void {
    if (this.thrownShieldRoot.isEnabled() !== thrown.active) {
      this.thrownShieldRoot.setEnabled(thrown.active);
    }
    if (!thrown.active) {
      this.embedSparkAccum = 0.055;
      return;
    }

    if (thrown.embeddedEnemyId !== null) {
      let host: EnemyState | undefined;
      for (let i = 0; i < enemies.length; i += 1) {
        const candidate = enemies[i];
        if (candidate !== undefined && candidate.id === thrown.embeddedEnemyId) {
          host = candidate;
          break;
        }
      }

      const hostYaw = host !== undefined ? host.yaw : 0;
      const forwardX = Math.sin(hostYaw);
      const forwardZ = Math.cos(hostYaw);
      const embedX = host !== undefined ? host.x + forwardX * 0.68 : thrown.x;
      const embedY = host !== undefined ? host.y + host.height * 0.56 : thrown.y;
      const embedZ = host !== undefined ? host.z + forwardZ * 0.68 : thrown.z;

      // Embedded sawblade protruding from the Knight's front chest armor at a fierce slash angle
      this.thrownShieldRoot.position.set(embedX, embedY, embedZ);
      this.thrownShieldRoot.rotation.set(0.95, hostYaw, 0.42);
      this.thrownShieldBladeRing.rotation.y = thrown.spinAngle * 2.4;

      // Continuous orange-gold saw-grind sparks spraying from the chest contact point
      if (dtSec > 0) {
        this.embedSparkAccum += dtSec;
        if (this.embedSparkAccum >= 0.055) {
          this.embedSparkAccum = 0;
          const contactX = host !== undefined ? host.x + forwardX * 0.54 : embedX;
          const contactY = embedY + 0.06;
          const contactZ = host !== undefined ? host.z + forwardZ * 0.54 : embedZ;
          this.spawnParticleBurst(contactX, contactY, contactZ, 3, "spark", 6.5);
        }
      }
    } else {
      // Flying flat disc slicing through the courtyard
      this.embedSparkAccum = 0.055;
      this.thrownShieldRoot.position.set(thrown.x, thrown.y, thrown.z);
      this.thrownShieldRoot.rotation.set(0.08, thrown.spinAngle, 0);
      this.thrownShieldBladeRing.rotation.y = thrown.spinAngle * 1.8;
    }

    const auraScale = thrown.recalling ? 1.15 : 1.0;
    this.thrownShieldAura.scaling.set(auraScale, auraScale, auraScale);
  }

  private syncEnemies(enemies: readonly EnemyState[], clock: number): void {
    let impIdx = 0;
    let knightIdx = 0;

    for (let i = 0; i < enemies.length; i += 1) {
      const e = enemies[i];
      if (e === undefined || e.aiState === "dead") {
        continue;
      }

      if (e.kind === "imp-stalker") {
        const rig = this.impPool[impIdx];
        if (rig !== undefined) {
          impIdx += 1;
          this.syncImpRig(rig, e, clock);
        }
      } else {
        const rig = this.knightPool[knightIdx];
        if (rig !== undefined) {
          knightIdx += 1;
          this.syncKnightRig(rig, e, clock);
        }
      }
    }

    for (let i = impIdx; i < this.impPool.length; i += 1) {
      const rig = this.impPool[i];
      if (rig !== undefined && rig.inUse) {
        rig.inUse = false;
        rig.root.setEnabled(false);
      }
    }
    for (let i = knightIdx; i < this.knightPool.length; i += 1) {
      const rig = this.knightPool[i];
      if (rig !== undefined && rig.inUse) {
        rig.inUse = false;
        rig.root.setEnabled(false);
      }
    }
  }

  private syncImpRig(rig: ImpRig, e: EnemyState, clock: number): void {
    if (!rig.inUse) {
      rig.inUse = true;
      rig.root.setEnabled(true);
    }

    rig.root.position.set(e.x, e.y, e.z);
    rig.root.rotation.y = e.yaw;
    rig.shadow.position.y = Math.max(0.025, 0.025 - e.y);

    const stride = Math.sin(e.walkPhase) * 0.42;
    rig.leftLeg.rotation.x = stride;
    rig.rightLeg.rotation.x = -stride;

    const winding = e.aiState === "windup-green" || e.aiState === "windup-red";
    const armRaise = winding ? -1.45 : -0.35 + stride * 0.5;
    rig.leftArm.rotation.x = armRaise;
    rig.rightArm.rotation.x = winding ? -1.45 : -0.35 - stride * 0.5;

    const flash = e.hitFlashTimer > 0;
    if (flash !== rig.hitFlashActive) {
      rig.hitFlashActive = flash;
      const mat = flash ? this.matHitFlash : this.matImpSkin;
      rig.torso.material = mat;
      rig.head.material = mat;
      rig.leftArm.material = mat;
      rig.rightArm.material = mat;
    }

    const teleKind =
      e.aiState === "windup-green" ? "green" : e.aiState === "windup-red" ? "red" : "none";
    if (teleKind !== rig.lastTelegraph) {
      rig.lastTelegraph = teleKind;
      const showTele = teleKind !== "none";
      rig.telegraphOrb.setEnabled(showTele);
      if (teleKind === "green") {
        rig.telegraphOrb.material = this.matParryCore;
        rig.telegraphHalo.material = this.matParryHalo;
      } else if (teleKind === "red") {
        rig.telegraphOrb.material = this.matRedCore;
        rig.telegraphHalo.material = this.matRedHalo;
      }
    }
    if (teleKind !== "none") {
      const pulse = 0.9 + Math.sin(clock * 22) * 0.22;
      rig.telegraphOrb.scaling.set(pulse, pulse, pulse);
      rig.telegraphHalo.rotation.y = clock * 5.5;
      rig.telegraphHalo.rotation.x = clock * 3.2;
    }

    const burning = e.burningTimer > 0;
    if (rig.burnFlame.isEnabled() !== burning) {
      rig.burnFlame.setEnabled(burning);
    }
    if (burning) {
      const bScale = 0.85 + Math.sin(clock * 16 + e.id) * 0.18;
      rig.burnFlame.scaling.set(bScale, bScale * 1.1, bScale);
    }

    const dazed = e.aiState === "staggered" || e.aiState === "embedded";
    if (rig.dazeRing.isEnabled() !== dazed) {
      rig.dazeRing.setEnabled(dazed);
    }
    if (dazed) {
      rig.dazeRing.rotation.y = clock * 4.2;
      rig.dazeRing.rotation.x = Math.sin(clock * 3) * 0.22;
    }
  }

  private syncKnightRig(rig: KnightRig, e: EnemyState, clock: number): void {
    if (!rig.inUse) {
      rig.inUse = true;
      rig.root.setEnabled(true);
    }

    rig.root.position.set(e.x, e.y, e.z);
    rig.root.rotation.y = e.yaw;
    rig.shadow.position.y = Math.max(0.025, 0.025 - e.y);

    const stride = Math.sin(e.walkPhase) * 0.34;
    rig.leftLeg.rotation.x = stride;
    rig.rightLeg.rotation.x = -stride;

    const greenWindup = e.aiState === "windup-green";
    const attacking = e.aiState === "attack";
    const armPitch = greenWindup ? -1.85 : attacking ? 0.65 : -0.25 + stride * 0.4;
    rig.leftArm.rotation.x = armPitch;
    rig.rightArm.rotation.x = greenWindup ? -1.85 : attacking ? 0.65 : -0.25 - stride * 0.4;

    const flash = e.hitFlashTimer > 0;
    if (flash !== rig.hitFlashActive) {
      rig.hitFlashActive = flash;
      const mat = flash ? this.matHitFlash : this.matKnightArmor;
      rig.torso.material = mat;
      rig.leftShoulder.material = mat;
      rig.rightShoulder.material = mat;
      rig.leftArm.material = mat;
      rig.rightArm.material = mat;
    }

    if (rig.meleeAura.isEnabled() !== greenWindup) {
      rig.meleeAura.setEnabled(greenWindup);
    }
    if (greenWindup) {
      const pulse = 0.92 + Math.sin(clock * 24) * 0.2;
      rig.meleeAura.scaling.set(pulse, pulse, pulse);
      rig.meleeAura.rotation.z = clock * 5.0;
    }

    const burning = e.burningTimer > 0;
    if (rig.burnFlame.isEnabled() !== burning) {
      rig.burnFlame.setEnabled(burning);
    }
    if (burning) {
      const bScale = 0.9 + Math.sin(clock * 15 + e.id) * 0.16;
      rig.burnFlame.scaling.set(bScale, bScale * 1.15, bScale);
    }

    const dazed = e.aiState === "staggered" || e.aiState === "embedded";
    if (rig.dazeRing.isEnabled() !== dazed) {
      rig.dazeRing.setEnabled(dazed);
    }
    if (dazed) {
      rig.dazeRing.rotation.y = clock * 4.5;
      rig.dazeRing.rotation.x = Math.cos(clock * 3.5) * 0.25;
      rig.head.rotation.x = 0.22;
    } else {
      rig.head.rotation.x = 0;
    }
  }

  private syncProjectiles(projectiles: readonly ProjectileState[], clock: number): void {
    let idx = 0;
    for (let i = 0; i < projectiles.length; i += 1) {
      const proj = projectiles[i];
      if (proj === undefined) {
        continue;
      }
      const rig = this.projectilePool[idx];
      if (rig === undefined) {
        break;
      }
      idx += 1;

      if (!rig.inUse) {
        rig.inUse = true;
        rig.root.setEnabled(true);
      }

      rig.root.position.set(proj.x, proj.y, proj.z);

      if (rig.kindKey !== proj.kind) {
        rig.kindKey = proj.kind;
        if (proj.kind === "red-fire") {
          rig.core.material = this.matRedCore;
          rig.halo.material = this.matRedHalo;
          rig.runeRing.material = this.matRedHalo;
        } else if (proj.kind === "reflected-surge") {
          rig.core.material = this.matReflectedCore;
          rig.halo.material = this.matParryCore;
          rig.runeRing.material = this.matParryCore;
        } else {
          rig.core.material = this.matParryCore;
          rig.halo.material = this.matParryHalo;
          rig.runeRing.material = this.matParryCore;
        }
      }

      const scale =
        proj.kind === "reflected-surge" ? 1.35 : 1.0 + Math.sin(clock * 18 + proj.id) * 0.08;
      rig.root.scaling.set(scale, scale, scale);
      rig.runeRing.rotation.x = clock * 6.5 + proj.id;
      rig.runeRing.rotation.y = clock * 4.8;
    }

    for (let i = idx; i < this.projectilePool.length; i += 1) {
      const rig = this.projectilePool[i];
      if (rig !== undefined && rig.inUse) {
        rig.inUse = false;
        rig.root.setEnabled(false);
      }
    }
  }

  private syncPickups(pickups: readonly PickupState[], clock: number): void {
    let idx = 0;
    for (let i = 0; i < pickups.length; i += 1) {
      const p = pickups[i];
      if (p === undefined) {
        continue;
      }
      const rig = this.pickupPool[idx];
      if (rig === undefined) {
        break;
      }
      idx += 1;

      if (!rig.inUse) {
        rig.inUse = true;
        rig.root.setEnabled(true);
      }

      const bobY = 0.55 + Math.sin(clock * 3.8 + p.bobPhase) * 0.14;
      rig.root.position.set(p.x, p.y, p.z);

      if (rig.lastKind !== p.kind) {
        rig.lastKind = p.kind;
        rig.healthGroup.setEnabled(p.kind === "health");
        rig.armorMesh.setEnabled(p.kind === "armor");
        rig.shellsGroup.setEnabled(p.kind === "shells");
        if (p.kind === "health") {
          rig.ring.material = this.matPickupHealth;
        } else if (p.kind === "armor") {
          rig.ring.material = this.matPickupArmor;
        } else {
          rig.ring.material = this.matPickupShells;
        }
      }

      const spin = clock * 2.4 + p.bobPhase;
      if (p.kind === "health") {
        rig.healthGroup.position.y = bobY;
        rig.healthGroup.rotation.y = spin;
      } else if (p.kind === "armor") {
        rig.armorMesh.position.y = bobY;
        rig.armorMesh.rotation.y = spin;
      } else {
        rig.shellsGroup.position.y = bobY;
        rig.shellsGroup.rotation.y = spin;
      }
    }

    for (let i = idx; i < this.pickupPool.length; i += 1) {
      const rig = this.pickupPool[i];
      if (rig !== undefined && rig.inUse) {
        rig.inUse = false;
        rig.root.setEnabled(false);
      }
    }
  }

  private consumeSimEvents(events: readonly SimEvent[]): void {
    for (let i = 0; i < events.length; i += 1) {
      const ev = events[i];
      if (ev === undefined) {
        continue;
      }

      switch (ev.kind) {
        case "shotgun-fire":
          this.spawnShotgunTracers(ev.origin, ev.target);
          if (ev.hit) {
            this.spawnParticleBurst(ev.target.x, ev.target.y, ev.target.z, 5, "spark", 7);
          }
          this.triggerActionLight(ev.origin, MUZZLE_AMBER_LIGHT, 2.8, 0.08);
          break;
        case "shield-parry":
          this.spawnShockwave(ev.position.x, ev.position.y, ev.position.z, "parry");
          this.spawnParticleBurst(ev.position.x, ev.position.y, ev.position.z, 12, "parry", 11);
          this.triggerActionLight(ev.position, PARRY_GREEN_LIGHT, 4.2, 0.24);
          break;
        case "shield-block":
          this.spawnParticleBurst(
            this.camera.position.x + Math.sin(this.camera.rotation.y) * 1.1,
            this.camera.position.y - 0.1,
            this.camera.position.z + Math.cos(this.camera.rotation.y) * 1.1,
            ev.guardBroken ? 10 : 5,
            ev.guardBroken ? "fire" : "spark",
            7,
          );
          if (ev.guardBroken) {
            this.spawnShockwave(
              this.camera.position.x,
              this.camera.position.y - 0.3,
              this.camera.position.z,
              "landing",
            );
          }
          break;
        case "shield-embed": {
          const ex = this.thrownShieldRoot.isEnabled()
            ? this.thrownShieldRoot.position.x
            : ev.position.x;
          const ey = this.thrownShieldRoot.isEnabled()
            ? this.thrownShieldRoot.position.y
            : ev.position.y;
          const ez = this.thrownShieldRoot.isEnabled()
            ? this.thrownShieldRoot.position.z
            : ev.position.z;
          this.spawnShockwave(ex, ey, ez, "embed");
          this.spawnParticleBurst(ex, ey, ez, 8, "daze", 8.5);
          this.spawnParticleBurst(ex, ey, ez, 6, "spark", 7.5);
          break;
        }
        case "melee-swing":
          if (ev.hit) {
            this.spawnParticleBurst(
              ev.position.x,
              ev.position.y,
              ev.position.z,
              ev.comboStep === 3 ? 10 : 6,
              "spark",
              9,
            );
          }
          break;
        case "enemy-hit":
          this.spawnParticleBurst(
            ev.position.x,
            ev.position.y,
            ev.position.z,
            ev.killed ? 10 : 5,
            "blood",
            7.5,
          );
          if (ev.burningKill) {
            this.spawnParticleBurst(
              ev.position.x,
              ev.position.y + 0.3,
              ev.position.z,
              6,
              "fire",
              8,
            );
          }
          break;
        case "player-land":
          if (ev.heavy) {
            this.spawnShockwave(ev.position.x, 0.1, ev.position.z, "landing");
            this.spawnParticleBurst(ev.position.x, 0.25, ev.position.z, 8, "fire", 7.5);
            this.triggerAccentLight(ev.position, HEAVY_LAND_LIGHT, 2.5, 0.18);
          }
          break;
        default:
          break;
      }
    }
  }

  private spawnShotgunTracers(origin: Vec3, target: Vec3): void {
    this.tmpVecA.set(origin.x, origin.y, origin.z);
    this.tmpVecB.set(target.x, target.y, target.z);
    const dx = this.tmpVecB.x - this.tmpVecA.x;
    const dy = this.tmpVecB.y - this.tmpVecA.y;
    const dz = this.tmpVecB.z - this.tmpVecA.z;
    const dist = Math.max(0.5, Math.min(28, Math.hypot(dx, dy, dz)));

    for (let s = 0; s < 3; s += 1) {
      const slot = this.tracers[this.tracerCursor];
      this.tracerCursor = (this.tracerCursor + 1) % this.tracers.length;
      if (slot === undefined) {
        continue;
      }
      const spreadX = (s - 1) * 0.28;
      const spreadY = s === 1 ? 0.14 : -0.1;
      const midX = this.tmpVecA.x + (dx + spreadX) * 0.5;
      const midY = this.tmpVecA.y + (dy + spreadY) * 0.5;
      const midZ = this.tmpVecA.z + dz * 0.5;

      slot.mesh.position.set(midX, midY, midZ);
      this.tmpVecC.set(this.tmpVecB.x + spreadX, this.tmpVecB.y + spreadY, this.tmpVecB.z);
      slot.mesh.lookAt(this.tmpVecC);
      slot.mesh.scaling.set(1, 1, dist);
      slot.mesh.setEnabled(true);
      slot.active = true;
      slot.age = 0;
      slot.life = 0.095;
    }
  }

  private spawnParticleBurst(
    x: number,
    y: number,
    z: number,
    count: number,
    kind: VfxParticleKind,
    speed: number,
  ): void {
    const mat =
      kind === "parry"
        ? this.matParryCore
        : kind === "blood"
          ? this.matBloodDark
          : kind === "fire"
            ? this.matFireOrange
            : kind === "daze"
              ? this.matDazeViolet
              : this.matSparkAmber;

    for (let i = 0; i < count; i += 1) {
      const slot = this.vfxParticles[this.vfxParticleCursor];
      this.vfxParticleCursor = (this.vfxParticleCursor + 1) % this.vfxParticles.length;
      if (slot === undefined) {
        continue;
      }
      this.vfxSeedCounter += 1;
      const h1 = deterministicHash(this.vfxSeedCounter * 3 + 1);
      const h2 = deterministicHash(this.vfxSeedCounter * 3 + 2);
      const h3 = deterministicHash(this.vfxSeedCounter * 3 + 3);
      const theta = h1 * Math.PI * 2;
      const spd = speed * (0.45 + h2 * 0.75);

      slot.active = true;
      slot.age = 0;
      slot.life = 0.24 + h3 * 0.24;
      slot.vx = Math.cos(theta) * spd;
      slot.vy = 1.8 + h2 * speed * 0.65;
      slot.vz = Math.sin(theta) * spd;
      slot.gravity = kind === "parry" ? -6 : -18;
      slot.baseScale = kind === "blood" ? 1.15 : 0.9;
      if (slot.kind !== kind) {
        slot.kind = kind;
        slot.mesh.material = mat;
      }
      slot.mesh.position.set(x, y, z);
      slot.mesh.scaling.set(slot.baseScale, slot.baseScale, slot.baseScale);
      slot.mesh.setEnabled(true);
    }
  }

  private spawnShockwave(x: number, y: number, z: number, style: ShockwaveStyle): void {
    const slot = this.shockwaves[this.shockwaveCursor];
    this.shockwaveCursor = (this.shockwaveCursor + 1) % this.shockwaves.length;
    if (slot === undefined) {
      return;
    }

    slot.active = true;
    slot.age = 0;
    slot.life = style === "parry" ? 0.34 : 0.3;
    slot.startScale = 0.65;
    slot.endScale = style === "landing" ? 5.6 : 4.2;

    if (slot.style !== style) {
      slot.style = style;
      slot.mesh.material =
        style === "parry"
          ? this.matParryRing
          : style === "embed"
            ? this.matEmbedRing
            : this.matLandingRing;
    }

    slot.mesh.position.set(x, y, z);
    if (style === "landing") {
      slot.mesh.rotation.set(0, 0, 0);
    } else {
      slot.mesh.rotation.set(Math.PI * 0.5, this.camera.rotation.y, 0);
    }
    slot.mesh.scaling.set(slot.startScale, slot.startScale, slot.startScale);
    slot.mesh.setEnabled(true);
  }

  private updateVfxPools(dtSec: number): void {
    if (dtSec <= 0) {
      return;
    }

    for (let i = 0; i < this.vfxParticles.length; i += 1) {
      const p = this.vfxParticles[i];
      if (p === undefined || !p.active) {
        continue;
      }
      p.age += dtSec;
      if (p.age >= p.life) {
        p.active = false;
        p.mesh.setEnabled(false);
        continue;
      }
      p.vy += p.gravity * dtSec;
      p.mesh.position.x += p.vx * dtSec;
      p.mesh.position.y = Math.max(0.05, p.mesh.position.y + p.vy * dtSec);
      p.mesh.position.z += p.vz * dtSec;
      const t = 1 - p.age / p.life;
      const s = p.baseScale * t;
      p.mesh.scaling.set(s, s, s);
      p.mesh.rotation.x += dtSec * 8;
      p.mesh.rotation.y += dtSec * 6;
    }

    for (let i = 0; i < this.tracers.length; i += 1) {
      const tr = this.tracers[i];
      if (tr === undefined || !tr.active) {
        continue;
      }
      tr.age += dtSec;
      if (tr.age >= tr.life) {
        tr.active = false;
        tr.mesh.setEnabled(false);
      } else {
        const shrink = 1 - tr.age / tr.life;
        tr.mesh.scaling.x = shrink;
        tr.mesh.scaling.y = shrink;
      }
    }

    for (let i = 0; i < this.shockwaves.length; i += 1) {
      const sw = this.shockwaves[i];
      if (sw === undefined || !sw.active) {
        continue;
      }
      sw.age += dtSec;
      if (sw.age >= sw.life) {
        sw.active = false;
        sw.mesh.setEnabled(false);
      } else {
        const t = sw.age / sw.life;
        const scale = lerp(sw.startScale, sw.endScale, t);
        const thicknessScale = Math.max(0.15, 1 - t);
        sw.mesh.scaling.set(scale, thicknessScale, scale);
      }
    }
  }

  private triggerActionLight(pos: Vec3, color: Color3, intensity: number, duration: number): void {
    this.actionLight.position.set(pos.x, pos.y, pos.z);
    this.actionLight.diffuse.copyFrom(color);
    this.actionLight.specular.copyFrom(color);
    this.actionLight.intensity = intensity;
    this.actionLightTimer = Math.max(this.actionLightTimer, duration);
    if (!this.actionLight.isEnabled()) {
      this.actionLight.setEnabled(true);
    }
  }

  private triggerAccentLight(pos: Vec3, color: Color3, intensity: number, duration: number): void {
    this.accentLight.position.set(pos.x, pos.y + 0.5, pos.z);
    this.accentLight.diffuse.copyFrom(color);
    this.accentLight.specular.copyFrom(color);
    this.accentLight.intensity = intensity;
    this.accentLightTimer = Math.max(this.accentLightTimer, duration);
    if (!this.accentLight.isEnabled()) {
      this.accentLight.setEnabled(true);
    }
  }

  private updatePooledLights(snapshot: SimSnapshot, dtSec: number): void {
    // Pooled PointLight #1: muzzle flash / parry burst (disabled when idle)
    if (this.actionLightTimer > 0) {
      this.actionLightTimer = Math.max(0, this.actionLightTimer - dtSec);
      if (this.actionLightTimer <= 0) {
        this.actionLight.intensity = 0;
        this.actionLight.setEnabled(false);
      } else {
        this.actionLight.intensity = Math.max(0.4, this.actionLight.intensity * (1 - dtSec * 4));
      }
    } else if (snapshot.player.parryFlashTimer > 0) {
      this.actionLight.position.set(
        this.camera.position.x,
        this.camera.position.y,
        this.camera.position.z,
      );
      this.actionLight.diffuse.copyFrom(PARRY_GREEN_LIGHT);
      this.actionLight.specular.copyFrom(PARRY_GREEN_LIGHT);
      this.actionLight.intensity = 3.2;
      if (!this.actionLight.isEnabled()) {
        this.actionLight.setEnabled(true);
      }
    } else if (this.actionLight.isEnabled()) {
      this.actionLight.intensity = 0;
      this.actionLight.setEnabled(false);
    }

    // Pooled PointLight #2: thrown shield light or heavy-landing accent (disabled when idle)
    if (snapshot.thrownShield.active) {
      this.accentLight.position.set(
        this.thrownShieldRoot.position.x,
        this.thrownShieldRoot.position.y + 0.2,
        this.thrownShieldRoot.position.z,
      );
      this.accentLight.diffuse.copyFrom(THROWN_SHIELD_LIGHT);
      this.accentLight.specular.copyFrom(THROWN_SHIELD_LIGHT);
      this.accentLight.intensity = 2.2;
      if (!this.accentLight.isEnabled()) {
        this.accentLight.setEnabled(true);
      }
    } else if (this.accentLightTimer > 0) {
      this.accentLightTimer = Math.max(0, this.accentLightTimer - dtSec);
      if (this.accentLightTimer <= 0) {
        this.accentLight.intensity = 0;
        this.accentLight.setEnabled(false);
      }
    } else if (this.accentLight.isEnabled()) {
      this.accentLight.intensity = 0;
      this.accentLight.setEnabled(false);
    }
  }
}
