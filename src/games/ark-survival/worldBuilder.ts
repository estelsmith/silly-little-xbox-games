import "@babylonjs/core/Meshes/instancedMesh";
import { DirectionalLight } from "@babylonjs/core/Lights/directionalLight";
import { HemisphericLight } from "@babylonjs/core/Lights/hemisphericLight";
import { PointLight } from "@babylonjs/core/Lights/pointLight";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { RawTexture } from "@babylonjs/core/Materials/Textures/rawTexture";
import { Color3, Color4 } from "@babylonjs/core/Maths/math.color";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import type { AbstractMesh } from "@babylonjs/core/Meshes/abstractMesh";
import { CreateBox } from "@babylonjs/core/Meshes/Builders/boxBuilder";
import { CreateCylinder } from "@babylonjs/core/Meshes/Builders/cylinderBuilder";
import { CreateGround } from "@babylonjs/core/Meshes/Builders/groundBuilder";
import { CreateIcoSphere } from "@babylonjs/core/Meshes/Builders/icoSphereBuilder";
import { CreateSphere } from "@babylonjs/core/Meshes/Builders/sphereBuilder";
import { CreateTorus } from "@babylonjs/core/Meshes/Builders/torusBuilder";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { VertexData } from "@babylonjs/core/Meshes/mesh.vertexData";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import { Scene } from "@babylonjs/core/scene";
import type { ModelInstance } from "../../shared/modelAssets.ts";
import {
  DAY_MINUTES,
  ISLAND_HALF_SIZE,
  OBELISK_PLATEAU_Y,
  OBELISK_POS,
  PLAYER_EYE_HEIGHT,
  SUPPLY_BEACON_COLORS,
  WATER_Y,
} from "./constants.ts";
import type { ArkModelCatalog } from "./modelCatalog.ts";
import type {
  ArkSnapshot,
  BeaconTier,
  ResourceNodeKind,
  ResourceNodeSnapshot,
  StructureKind,
  StructureSnapshot,
  SupplyBeaconSnapshot,
} from "./types.ts";
import { sampleBiome, sampleRiverCenterZ, sampleTerrainHeight } from "./worldData.ts";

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
  readonly cloudTint: Color3;
  readonly waterTint: Color3;
  readonly sunVisible: number;
  readonly moonVisible: number;
}

const LIGHTING_KEYFRAMES: readonly LightingKeyframe[] = [
  {
    // 00:00 Midnight — moonlit indigo (atmospheric yet readable on 10-foot TV)
    minute: 0,
    skyZenith: Color3.FromHexString("#0b1629"),
    skyHorizon: Color3.FromHexString("#1a3152"),
    fog: Color3.FromHexString("#142642"),
    fogStart: 42,
    fogEnd: 175,
    hemiDiffuse: Color3.FromHexString("#4a6ea8"),
    hemiGround: Color3.FromHexString("#1a2638"),
    hemiIntensity: 0.44,
    sunDir: new Vector3(0.32, -0.78, -0.54).normalize(),
    sunColor: Color3.FromHexString("#8db6f2"),
    sunIntensity: 0.38,
    cloudTint: Color3.FromHexString("#263b5c"),
    waterTint: Color3.FromHexString("#12394f"),
    sunVisible: 0,
    moonVisible: 1,
  },
  {
    // 05:30 Pre-Dawn — violet-coral transition
    minute: 330,
    skyZenith: Color3.FromHexString("#2a3d6b"),
    skyHorizon: Color3.FromHexString("#d98b6c"),
    fog: Color3.FromHexString("#9c7874"),
    fogStart: 48,
    fogEnd: 195,
    hemiDiffuse: Color3.FromHexString("#d8a694"),
    hemiGround: Color3.FromHexString("#3e3844"),
    hemiIntensity: 0.56,
    sunDir: new Vector3(-0.82, -0.28, -0.5).normalize(),
    sunColor: Color3.FromHexString("#ffac78"),
    sunIntensity: 0.62,
    cloudTint: Color3.FromHexString("#f2b699"),
    waterTint: Color3.FromHexString("#2b7688"),
    sunVisible: 0.55,
    moonVisible: 0.35,
  },
  {
    // 08:30 Tropical Morning — vivid ARK cerulean & golden beach sunlight
    minute: 510,
    skyZenith: Color3.FromHexString("#2b79d1"),
    skyHorizon: Color3.FromHexString("#9ed4f7"),
    fog: Color3.FromHexString("#96cdf0"),
    fogStart: 68,
    fogEnd: 245,
    hemiDiffuse: Color3.FromHexString("#e8f4ff"),
    hemiGround: Color3.FromHexString("#5b6b52"),
    hemiIntensity: 0.82,
    sunDir: new Vector3(-0.54, -0.72, -0.44).normalize(),
    sunColor: Color3.FromHexString("#fff4d8"),
    sunIntensity: 1.05,
    cloudTint: Color3.FromHexString("#f7fbff"),
    waterTint: Color3.FromHexString("#35a8b8"),
    sunVisible: 1,
    moonVisible: 0,
  },
  {
    // 13:00 High Noon — crisp vibrant sunlit turquoise island
    minute: 780,
    skyZenith: Color3.FromHexString("#2270cc"),
    skyHorizon: Color3.FromHexString("#a4daf9"),
    fog: Color3.FromHexString("#9fd4f2"),
    fogStart: 74,
    fogEnd: 255,
    hemiDiffuse: Color3.FromHexString("#f2f8ff"),
    hemiGround: Color3.FromHexString("#627354"),
    hemiIntensity: 0.88,
    sunDir: new Vector3(-0.22, -0.92, -0.32).normalize(),
    sunColor: Color3.FromHexString("#fff9eb"),
    sunIntensity: 1.1,
    cloudTint: Color3.FromHexString("#ffffff"),
    waterTint: Color3.FromHexString("#38b6c7"),
    sunVisible: 1,
    moonVisible: 0,
  },
  {
    // 18:15 Sunset Dusk — rich tropical amber & orange horizon
    minute: 1095,
    skyZenith: Color3.FromHexString("#344e85"),
    skyHorizon: Color3.FromHexString("#ff9b54"),
    fog: Color3.FromHexString("#d98b5b"),
    fogStart: 50,
    fogEnd: 195,
    hemiDiffuse: Color3.FromHexString("#f5b687"),
    hemiGround: Color3.FromHexString("#473938"),
    hemiIntensity: 0.58,
    sunDir: new Vector3(0.84, -0.26, -0.47).normalize(),
    sunColor: Color3.FromHexString("#ff8f4a"),
    sunIntensity: 0.78,
    cloudTint: Color3.FromHexString("#ffbe8c"),
    waterTint: Color3.FromHexString("#3b7382"),
    sunVisible: 0.75,
    moonVisible: 0.25,
  },
  {
    // 20:30 Nightfall — moonlit indigo settles over the Island
    minute: 1230,
    skyZenith: Color3.FromHexString("#0e1c33"),
    skyHorizon: Color3.FromHexString("#1c3454"),
    fog: Color3.FromHexString("#162a47"),
    fogStart: 42,
    fogEnd: 175,
    hemiDiffuse: Color3.FromHexString("#4e72ab"),
    hemiGround: Color3.FromHexString("#1c293d"),
    hemiIntensity: 0.45,
    sunDir: new Vector3(0.35, -0.76, -0.54).normalize(),
    sunColor: Color3.FromHexString("#90b8f5"),
    sunIntensity: 0.39,
    cloudTint: Color3.FromHexString("#283e60"),
    waterTint: Color3.FromHexString("#133d54"),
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
const SCRATCH_WATER = new Color3();
const SCRATCH_SUN_DIR = new Vector3();

const COLOR_BLACK = new Color3(0, 0, 0);
const COLOR_LOW_SPEC = new Color3(0.07, 0.07, 0.07);
const COLOR_CAMPFIRE_LIGHT = Color3.FromHexString("#ff8d3b");
const COLOR_TORCH_LIGHT = Color3.FromHexString("#ffaa44");
const COLOR_GHOST_VALID = Color3.FromHexString("#3be87a");
const COLOR_GHOST_INVALID = Color3.FromHexString("#ff4b4b");

const TERRAIN_SUBDIVISIONS = 96;
const CAMPFIRE_LIGHT_RANGE_SQ = 30 * 30;

interface ResourceNodeVisual {
  readonly id: string;
  readonly kind: ResourceNodeKind;
  readonly root: TransformNode;
  readonly baseX: number;
  readonly baseY: number;
  readonly baseZ: number;
  readonly baseYaw: number;
  readonly baseScale: number;
  instance: ModelInstance | null;
  meshes: AbstractMesh[];
  usingCompiled: boolean;
  lastDepleted: boolean;
  lastShakeZero: boolean;
}

interface StructureVisual {
  readonly id: string;
  readonly kind: StructureKind;
  readonly root: TransformNode;
  instance: ModelInstance | null;
  fallbackMeshes: Mesh[];
  flameMeshes: AbstractMesh[];
  usingCompiled: boolean;
  lastLit: boolean;
}

interface BeaconVisual {
  readonly id: string;
  readonly tier: BeaconTier;
  readonly root: TransformNode;
  readonly podAnchor: TransformNode;
  readonly beamMesh: Mesh;
  readonly ringMesh: Mesh;
  instance: ModelInstance | null;
  fallbackMeshes: Mesh[];
  usingCompiled: boolean;
  lastLooted: boolean;
}

function clamp01(value: number): number {
  return Math.max(0, Math.min(1, value));
}

function hashFacet(ix: number, iz: number, tri: number): number {
  const n = Math.sin(ix * 12.9898 + iz * 78.233 + tri * 37.719) * 43758.5453;
  return n - Math.floor(n);
}

function sampleTerrainFacetColor(
  cx: number,
  cz: number,
  cy: number,
  ny: number,
  jitter: number,
  outRgb: [number, number, number],
): void {
  const biome = sampleBiome(cx, cz);
  const riverDist = Math.abs(cz - sampleRiverCenterZ(cx));
  const obeliskDist = Math.hypot(cx - OBELISK_POS.x, cz - OBELISK_POS.z);

  let r: number;
  let g: number;
  let b: number;

  if (cy < -0.55) {
    // Deep turquoise coastal seabed
    r = 0.14;
    g = 0.44;
    b = 0.5;
  } else if (cy < 0.34) {
    // Wet golden beach sand or smooth river stones
    if (biome === "emerald-jungle" && riverDist < 12) {
      r = 0.48;
      g = 0.54;
      b = 0.43;
    } else {
      r = 0.78;
      g = 0.69;
      b = 0.49;
    }
  } else if (obeliskDist < 15.5 || (biome === "obelisk-plateau" && cy > 13.4)) {
    // Ancient basalt Obelisk terrace with subtle ceremonial teal-stone inner ring
    const onRing = obeliskDist > 6.2 && obeliskDist < 8.4;
    r = onRing ? 0.25 : 0.31;
    g = onRing ? 0.39 : 0.34;
    b = onRing ? 0.44 : 0.33;
  } else if (ny < 0.91 && cy > 3.2) {
    // Steep coastal/ridge basalt cliff rock
    r = 0.32;
    g = 0.35;
    b = 0.34;
  } else if (biome === "south-beach" || cy < 1.95) {
    // Sun-drenched golden South Beach sand
    r = 0.9;
    g = 0.81;
    b = 0.6;
  } else if (biome === "emerald-jungle") {
    // Lush vibrant tropical jungle turf & riverside moss
    const nearRiver = riverDist < 14;
    r = nearRiver ? 0.27 : 0.33;
    g = nearRiver ? 0.54 : 0.57;
    b = nearRiver ? 0.27 : 0.24;
  } else {
    // Sunlit yellow-green ARK Highland Meadow (matches Ref #1!)
    r = 0.49;
    g = 0.56;
    b = 0.22;
  }

  const delta = (jitter - 0.5) * 0.055;
  outRgb[0] = clamp01(r + delta);
  outRgb[1] = clamp01(g + delta);
  outRgb[2] = clamp01(b + delta * 0.8);
}

/**
 * Builds and synchronizes the 3D Island world, 24-hour Day–Night lighting rig,
 * Alien Obelisk landmark, instanced resource nodes, placed structures, and beacons.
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

  // Tracked disposables
  private readonly materials: StandardMaterial[] = [];
  private readonly staticMeshes: Mesh[] = [];
  private readonly fallbackMaterials: StandardMaterial[] = [];

  // Shared environment materials
  private readonly skyDomeMat: StandardMaterial;
  private readonly horizonBandMat: StandardMaterial;
  private readonly horizonOpacityTex: RawTexture;
  private readonly cloudMat: StandardMaterial;
  private readonly waterMat: StandardMaterial;
  private readonly sunDiscMesh: Mesh;
  private readonly moonDiscMesh: Mesh;
  private readonly obeliskRingMeshes: Mesh[] = [];
  private readonly obeliskTerminalRing: Mesh;

  // Alien Obelisk visual slot
  private readonly obeliskRoot: TransformNode;
  private obeliskInstance: ModelInstance | null = null;
  private obeliskFallbacks: Mesh[] = [];
  private obeliskUsingCompiled = false;

  // Prototype meshes for instanced resource nodes (zero per-node mesh/mat bloat)
  private readonly boulderProto: Mesh;
  private readonly bushFoliageProto: Mesh;
  private readonly bushBerryProto: Mesh;
  private readonly beachStoneProto: Mesh;
  private readonly palmFallbackTrunkMat: StandardMaterial;
  private readonly palmFallbackCrownMat: StandardMaterial;
  private readonly campfireFallbackStoneMat: StandardMaterial;
  private readonly campfireFallbackWoodMat: StandardMaterial;
  private readonly campfireFlameMat: StandardMaterial;
  private readonly hutFallbackTimberMat: StandardMaterial;
  private readonly hutFallbackThatchMat: StandardMaterial;
  private readonly beaconFallbackHullMat: StandardMaterial;
  private readonly beaconTierMats: Readonly<Record<BeaconTier, StandardMaterial>>;

  // Dynamic world collections reconciled with ArkSnapshot
  private readonly nodeVisuals = new Map<string, ResourceNodeVisual>();
  private readonly structureVisuals = new Map<string, StructureVisual>();
  private readonly beaconVisuals = new Map<string, BeaconVisual>();

  // Death beacon & structure placement ghost
  private readonly deathBeaconRoot: TransformNode;
  private readonly deathBeaconDiamond: Mesh;
  private readonly placementRoot: TransformNode;
  private readonly placementGhostMat: StandardMaterial;
  private readonly placementCampfireGhost: Mesh;
  private readonly placementHutGhost: Mesh;

  private lastWorldRevision = -1;
  private lastLightingMinute = -1;
  private lastSunEnabled: boolean | null = null;
  private lastMoonEnabled: boolean | null = null;
  private lastDeathBeaconActive = false;
  private lastPlacementKind: StructureKind | null = null;
  private lastPlacementValid: boolean | null = null;
  private modelsUpgraded = false;
  private disposed = false;

  constructor(scene: Scene, catalog: ArkModelCatalog) {
    this.scene = scene;
    this.catalog = catalog;
    this.worldRoot = new TransformNode("ark-world-root", scene);

    // Fog & clear color initialized to tropical morning
    scene.fogMode = Scene.FOGMODE_LINEAR;
    scene.fogStart = 68;
    scene.fogEnd = 245;
    scene.fogColor = Color3.FromHexString("#96cdf0");
    scene.clearColor = new Color4(0.169, 0.475, 0.82, 1);

    // 1. Hemispheric Sky/Ground Light (always active)
    this.hemiLight = new HemisphericLight("ark-hemi", new Vector3(0.1, 1, 0.1), scene);
    this.hemiLight.intensity = 0.82;

    // 2. Directional Sun / Moon Light (always active)
    this.sunLight = new DirectionalLight(
      "ark-sun",
      new Vector3(-0.54, -0.72, -0.44).normalize(),
      scene,
    );
    this.sunLight.intensity = 1.05;

    // 3. Dynamic Campfire PointLight (disabled unless lit campfire within 30m)
    this.campfireLight = new PointLight("ark-campfire-light", new Vector3(0, 2, 0), scene);
    this.campfireLight.diffuse = COLOR_CAMPFIRE_LIGHT.clone();
    this.campfireLight.specular = COLOR_BLACK.clone();
    this.campfireLight.range = 24;
    this.campfireLight.intensity = 2.1;
    this.campfireLight.setEnabled(false);

    // 4. Dynamic Held Torch PointLight (disabled unless player holds Torch)
    this.torchLight = new PointLight("ark-torch-light", new Vector3(0, 2, 0), scene);
    this.torchLight.diffuse = COLOR_TORCH_LIGHT.clone();
    this.torchLight.specular = COLOR_BLACK.clone();
    this.torchLight.range = 16;
    this.torchLight.intensity = 1.45;
    this.torchLight.setEnabled(false);

    // Sky dome, horizon haze band, sun/moon discs, stylized cumulus clouds
    const sky = this.buildSkyAndClouds();
    this.skyDomeMat = sky.skyDomeMat;
    this.horizonBandMat = sky.horizonBandMat;
    this.horizonOpacityTex = sky.horizonOpacityTex;
    this.cloudMat = sky.cloudMat;
    this.sunDiscMesh = sky.sunDisc;
    this.moonDiscMesh = sky.moonDisc;

    // Static flat-shaded unindexed Island terrain + seabed + translucent turquoise water + distant peak
    this.buildIslandTerrain();
    this.waterMat = this.buildOceanAndSeabed();
    this.buildDistantVolcanicPeak();

    // Shared fallback/prototype materials
    this.palmFallbackTrunkMat = this.createLitMat("ark-palm-fb-trunk", "#7b5838", 2);
    this.palmFallbackCrownMat = this.createLitMat("ark-palm-fb-crown", "#3d822e", 2);
    this.campfireFallbackStoneMat = this.createLitMat("ark-camp-fb-stone", "#5b6268", 4);
    this.campfireFallbackWoodMat = this.createLitMat("ark-camp-fb-wood", "#4a3322", 4);
    this.campfireFlameMat = this.createEmissiveMat("ark-camp-flame", "#ff9a2e", false);
    this.hutFallbackTimberMat = this.createLitMat("ark-hut-fb-timber", "#6e4b2f", 4);
    this.hutFallbackThatchMat = this.createLitMat("ark-hut-fb-thatch", "#d8c382", 4);
    this.beaconFallbackHullMat = this.createLitMat("ark-beacon-fb-hull", "#25313d", 4);

    this.beaconTierMats = {
      white: this.createEmissiveMat("ark-beacon-white", SUPPLY_BEACON_COLORS.white, true, 0.28),
      green: this.createEmissiveMat("ark-beacon-green", SUPPLY_BEACON_COLORS.green, true, 0.3),
      blue: this.createEmissiveMat("ark-beacon-blue", SUPPLY_BEACON_COLORS.blue, true, 0.3),
      gold: this.createEmissiveMat("ark-beacon-gold", SUPPLY_BEACON_COLORS.gold, true, 0.32),
    };

    // Instanced resource prototypes (hidden source meshes; instances render cleanly)
    const protos = this.buildResourcePrototypes();
    this.boulderProto = protos.boulderProto;
    this.bushFoliageProto = protos.bushFoliageProto;
    this.bushBerryProto = protos.bushBerryProto;
    this.beachStoneProto = protos.beachStoneProto;

    // Towering Alien Obelisk landmark on northern plateau
    const obelisk = this.buildObeliskLandmark();
    this.obeliskRoot = obelisk.root;
    this.obeliskTerminalRing = obelisk.terminalRing;

    // Reusable Death Beacon shaft
    const death = this.buildDeathBeacon();
    this.deathBeaconRoot = death.root;
    this.deathBeaconDiamond = death.diamond;

    // Reusable Structure Placement Ghost
    const ghost = this.buildPlacementGhost();
    this.placementRoot = ghost.root;
    this.placementGhostMat = ghost.mat;
    this.placementCampfireGhost = ghost.campfireGhost;
    this.placementHutGhost = ghost.hutGhost;

    // Apply default morning lighting
    this.applyDayNightLighting(510);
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
   * Upgrades procedural fallback meshes (Obelisk, Palm Trees, Campfires, Thatch Huts,
   * Supply Beacons) to compiled `.glb` instances once `ArkModelCatalog` finishes loading.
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

    // 2. Upgrade Palm Trees
    if (this.catalog.isLoaded("palm-tree")) {
      for (const visual of this.nodeVisuals.values()) {
        if (visual.kind !== "palm-tree" || visual.usingCompiled) {
          continue;
        }
        const inst = this.catalog.instantiate("palm-tree", {
          namePrefix: `ark-${visual.id}`,
        });
        if (!inst) {
          continue;
        }
        for (const oldMesh of visual.meshes) {
          oldMesh.dispose();
        }
        visual.meshes = [];
        inst.root.parent = visual.root;
        inst.root.position.set(0, 0, 0);
        visual.instance = inst;
        visual.usingCompiled = true;
      }
    }

    // 3. Upgrade existing placed Structures
    for (const st of this.structureVisuals.values()) {
      if (st.usingCompiled || !this.catalog.isLoaded(st.kind)) {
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

    if (this.catalog.areModelsReady() && this.catalog.getLoadedCount() > 0) {
      this.modelsUpgraded = true;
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

    // 1. 24-hour Day–Night sky, fog & sun/moon lighting
    this.applyDayNightLighting(snapshot.timeMinutes);

    // 2. Animate Obelisk rotating cyan energy rings & terminal pulse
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

    // 3. Reconcile & update resource nodes
    this.syncResourceNodes(snapshot.nodes, elapsedSeconds);

    // 4. Reconcile & update placed structures + nearest campfire point light
    this.syncStructuresAndCampfireLight(snapshot.structures, snapshot.player, elapsedSeconds);

    // 5. Update held Torch point light (only enabled when holding Torch on foot)
    this.syncTorchLight(snapshot, elapsedSeconds);

    // 6. Reconcile & animate descending Supply Beacons
    this.syncBeacons(snapshot.beacons, elapsedSeconds);

    // 7. Update Death Beacon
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

    // 8. Update Structure Placement Ghost
    this.syncPlacementGhost(snapshot);
  }

  private createLitMat(
    name: string,
    hex: string,
    maxLights: number,
    freeze = true,
  ): StandardMaterial {
    const mat = new StandardMaterial(name, this.scene);
    mat.diffuseColor = Color3.FromHexString(hex);
    mat.specularColor = COLOR_LOW_SPEC.clone();
    mat.specularPower = 18;
    mat.maxSimultaneousLights = maxLights;
    if (freeze) {
      mat.freeze();
    }
    this.materials.push(mat);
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
    readonly horizonOpacityTex: RawTexture;
    readonly cloudMat: StandardMaterial;
    readonly sunDisc: Mesh;
    readonly moonDisc: Mesh;
  } {
    const skyDomeMat = this.createEmissiveMat("ark-sky-dome-mat", "#2b79d1", false, 1, false);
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
      const v = row / (gradRows - 1); // v=0 bottom (y=-30), v=1 top (y=+110)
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

    // Low-poly stylized cumulus cloud ring (10 puffy clusters)
    const cloudMat = this.createEmissiveMat("ark-cloud-mat", "#f7fbff", false, 1, false);
    const cloudProto = CreateIcoSphere(
      "ark-cloud-proto",
      { radius: 1, subdivisions: 1, flat: true },
      this.scene,
    );
    cloudProto.material = cloudMat;
    cloudProto.isPickable = false;
    cloudProto.setEnabled(false);
    cloudProto.parent = this.worldRoot;
    this.staticMeshes.push(cloudProto);

    const puffOffsets: readonly {
      readonly ox: number;
      readonly oy: number;
      readonly oz: number;
      readonly sx: number;
      readonly sy: number;
      readonly sz: number;
    }[] = [
      { ox: 0, oy: 0.6, oz: 0, sx: 11, sy: 4.5, sz: 7.5 },
      { ox: -7.5, oy: -0.4, oz: 1.5, sx: 7.5, sy: 3.4, sz: 5.8 },
      { ox: 8.2, oy: -0.2, oz: -1.2, sx: 8.4, sy: 3.6, sz: 6.2 },
    ];

    for (let i = 0; i < 10; i += 1) {
      const angle = (i / 10) * Math.PI * 2 + 0.25;
      const dist = 128 + (i % 3) * 18;
      const cx = Math.cos(angle) * dist;
      const cz = Math.sin(angle) * dist;
      const cy = 54 + (i % 4) * 7;
      for (let p = 0; p < puffOffsets.length; p += 1) {
        const puff = puffOffsets[p];
        if (!puff) continue;
        const inst = cloudProto.createInstance(`ark-cloud-${String(i)}-${String(p)}`);
        inst.position.set(cx + puff.ox, cy + puff.oy, cz + puff.oz);
        inst.scaling.set(puff.sx, puff.sy, puff.sz);
        inst.rotation.y = angle;
        inst.isPickable = false;
        inst.parent = this.worldRoot;
        inst.computeWorldMatrix(true);
        inst.freezeWorldMatrix();
      }
    }

    return { skyDomeMat, horizonBandMat, horizonOpacityTex, cloudMat, sunDisc, moonDisc };
  }

  private buildIslandTerrain(): void {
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
    const colors = new Float32Array(vertCount * 4);
    const rgb: [number, number, number] = [0, 0, 0];

    let pIdx = 0;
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
      ix: number,
      iz: number,
      tri: number,
    ): void => {
      // Face normal in Babylon left-handed coordinates (cross(e2, e1) points +Y for CCW-from-above)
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

      const cx = (x0 + x1 + x2) / 3;
      const cy = (y0 + y1 + y2) / 3;
      const cz = (z0 + z1 + z2) / 3;
      sampleTerrainFacetColor(cx, cz, cy, ny, hashFacet(ix, iz, tri), rgb);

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

      for (let v = 0; v < 3; v += 1) {
        colors[cIdx] = rgb[0];
        colors[cIdx + 1] = rgb[1];
        colors[cIdx + 2] = rgb[2];
        colors[cIdx + 3] = 1;
        cIdx += 4;
      }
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

        // Triangle 0 & 1 wound CCW-from-above (+Y front faces in Babylon LH coords, matching CreateGround)
        pushTriangle(x0, y00, z0, x1, y10, z0, x0, y01, z1, ix, iz, 0);
        pushTriangle(x1, y10, z0, x1, y11, z1, x0, y01, z1, ix, iz, 1);
      }
    }

    const terrain = new Mesh("ark-island-terrain", this.scene);
    const vertexData = new VertexData();
    vertexData.positions = positions;
    vertexData.normals = normals;
    vertexData.colors = colors;
    vertexData.applyToMesh(terrain, false);
    terrain.isUnIndexed = true;

    const terrainMat = new StandardMaterial("ark-terrain-mat", this.scene);
    terrainMat.diffuseColor = Color3.White();
    terrainMat.specularColor = COLOR_LOW_SPEC.clone();
    terrainMat.specularPower = 14;
    terrainMat.maxSimultaneousLights = 4;
    terrainMat.freeze();
    this.materials.push(terrainMat);

    terrain.material = terrainMat;
    terrain.isPickable = false;
    terrain.parent = this.worldRoot;
    terrain.computeWorldMatrix(true);
    terrain.freezeWorldMatrix();
    this.staticMeshes.push(terrain);
  }

  private buildOceanAndSeabed(): StandardMaterial {
    const seabedMat = this.createLitMat("ark-seabed-mat", "#145168", 2);
    const seabed = CreateGround(
      "ark-seabed",
      { width: 320, height: 320, subdivisions: 2, updatable: false },
      this.scene,
    );
    seabed.position.y = -2.65;
    seabed.material = seabedMat;
    seabed.isPickable = false;
    seabed.parent = this.worldRoot;
    seabed.computeWorldMatrix(true);
    seabed.freezeWorldMatrix();
    this.staticMeshes.push(seabed);

    const waterMat = new StandardMaterial("ark-water-mat", this.scene);
    waterMat.diffuseColor = Color3.FromHexString("#35a8b8");
    waterMat.emissiveColor = Color3.FromHexString("#0d3c47");
    waterMat.specularColor = Color3.FromHexString("#c8f0ff");
    waterMat.specularPower = 48;
    waterMat.alpha = 0.72;
    waterMat.maxSimultaneousLights = 2;
    this.materials.push(waterMat);

    const water = CreateGround(
      "ark-ocean-water",
      { width: 320, height: 320, subdivisions: 2, updatable: false },
      this.scene,
    );
    water.position.y = WATER_Y;
    water.material = waterMat;
    water.isPickable = false;
    water.parent = this.worldRoot;
    water.computeWorldMatrix(true);
    water.freezeWorldMatrix();
    this.staticMeshes.push(water);

    // Subtle sunlit shoreline foam ring tracing the outer tropical coast
    const foamMat = this.createEmissiveMat("ark-shore-foam-mat", "#e8fbff", true, 0.28);
    const foamRing = CreateTorus(
      "ark-shore-foam",
      { diameter: 184, thickness: 1.5, tessellation: 40 },
      this.scene,
    );
    foamRing.position.y = WATER_Y + 0.04;
    foamRing.scaling.y = 0.08;
    foamRing.material = foamMat;
    foamRing.isPickable = false;
    foamRing.parent = this.worldRoot;
    foamRing.computeWorldMatrix(true);
    foamRing.freezeWorldMatrix();
    this.staticMeshes.push(foamRing);

    return waterMat;
  }

  private buildDistantVolcanicPeak(): void {
    // Distant iconic ARK volcano silhouette on the northeast skyline (outside playable boundary)
    const peakMat = this.createLitMat("ark-volcano-mat", "#4d5963", 2);
    const peak = CreateCylinder(
      "ark-distant-volcano",
      { height: 42, diameterTop: 10, diameterBottom: 56, tessellation: 9 },
      this.scene,
    );
    peak.position.set(78, 18.5, 98);
    peak.material = peakMat;
    peak.isPickable = false;
    peak.parent = this.worldRoot;
    peak.computeWorldMatrix(true);
    peak.freezeWorldMatrix();
    this.staticMeshes.push(peak);

    const ridge = CreateCylinder(
      "ark-distant-ridge",
      { height: 24, diameterTop: 6, diameterBottom: 42, tessellation: 8 },
      this.scene,
    );
    ridge.position.set(-86, 9.5, 94);
    ridge.material = peakMat;
    ridge.isPickable = false;
    ridge.parent = this.worldRoot;
    ridge.computeWorldMatrix(true);
    ridge.freezeWorldMatrix();
    this.staticMeshes.push(ridge);
  }

  private buildResourcePrototypes(): {
    readonly boulderProto: Mesh;
    readonly bushFoliageProto: Mesh;
    readonly bushBerryProto: Mesh;
    readonly beachStoneProto: Mesh;
  } {
    const boulderMat = this.createLitMat("ark-boulder-mat", "#596066", 2);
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
    this.staticMeshes.push(boulderProto);

    const bushMat = this.createLitMat("ark-bush-mat", "#2f7832", 2);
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
    this.staticMeshes.push(bushFoliageProto);

    const berryMat = this.createEmissiveMat("ark-bush-berry-mat", "#c95eff", true);
    const bushBerryProto = CreateIcoSphere(
      "ark-bush-berry-proto",
      { radius: 0.14, subdivisions: 0, flat: true },
      this.scene,
    );
    bushBerryProto.material = berryMat;
    bushBerryProto.isPickable = false;
    bushBerryProto.setEnabled(false);
    bushBerryProto.parent = this.worldRoot;
    this.staticMeshes.push(bushBerryProto);

    const stoneMat = this.createLitMat("ark-beach-stone-mat", "#7d848a", 2);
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

    return { boulderProto, bushFoliageProto, bushBerryProto, beachStoneProto };
  }

  private buildObeliskLandmark(): { readonly root: TransformNode; readonly terminalRing: Mesh } {
    const root = new TransformNode("ark-obelisk-root", this.scene);
    root.position.set(OBELISK_POS.x, OBELISK_PLATEAU_Y, OBELISK_POS.z);
    root.parent = this.worldRoot;

    // Towering translucent cyan vertical sky beam (visible from South Beach spawn!)
    const beamMat = this.createEmissiveMat("ark-obelisk-beam-mat", "#40d8ff", true, 0.24);
    const beam = CreateCylinder(
      "ark-obelisk-sky-beam",
      { height: 130, diameterTop: 1.5, diameterBottom: 2.8, tessellation: 12 },
      this.scene,
    );
    beam.position.y = 74;
    beam.material = beamMat;
    beam.isPickable = false;
    beam.parent = root;
    beam.computeWorldMatrix(true);
    beam.freezeWorldMatrix();
    this.staticMeshes.push(beam);

    // 3 slowly counter-rotating glowing cyan halo rings around the spire
    const ringMat = this.createEmissiveMat("ark-obelisk-ring-mat", "#4be2ff", true);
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

    // Try compiled .glb first, else build clean procedural obsidian spire fallback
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
      obsidianMat.diffuseColor = Color3.FromHexString("#1e2730");
      obsidianMat.specularColor = Color3.FromHexString("#6aa8c4");
      obsidianMat.specularPower = 36;
      obsidianMat.maxSimultaneousLights = 4;
      obsidianMat.freeze();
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

    root.setEnabled(false);
    return { root, diamond };
  }

  private buildPlacementGhost(): {
    readonly root: TransformNode;
    readonly mat: StandardMaterial;
    readonly campfireGhost: Mesh;
    readonly hutGhost: Mesh;
  } {
    const root = new TransformNode("ark-placement-ghost-root", this.scene);
    root.parent = this.worldRoot;

    const mat = this.createEmissiveMat("ark-placement-ghost-mat", "#3be87a", false, 0.42);
    const campfireGhost = CreateCylinder(
      "ark-placement-ghost-campfire",
      { height: 0.7, diameterTop: 0.85, diameterBottom: 1.1, tessellation: 10 },
      this.scene,
    );
    campfireGhost.position.y = 0.35;
    campfireGhost.material = mat;
    campfireGhost.isPickable = false;
    campfireGhost.parent = root;
    this.staticMeshes.push(campfireGhost);

    const hutGhost = CreateBox(
      "ark-placement-ghost-hut",
      { width: 3.5, height: 3.1, depth: 3.6 },
      this.scene,
    );
    hutGhost.position.y = 1.55;
    hutGhost.material = mat;
    hutGhost.isPickable = false;
    hutGhost.parent = root;
    this.staticMeshes.push(hutGhost);

    root.setEnabled(false);
    return { root, mat, campfireGhost, hutGhost };
  }

  private applyDayNightLighting(timeMinutes: number): void {
    const wrapped = ((timeMinutes % DAY_MINUTES) + DAY_MINUTES) % DAY_MINUTES;
    if (Math.abs(wrapped - this.lastLightingMinute) < 0.05) {
      return;
    }
    this.lastLightingMinute = wrapped;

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

    this.scene.clearColor.set(SCRATCH_ZENITH.r, SCRATCH_ZENITH.g, SCRATCH_ZENITH.b, 1);
    this.scene.fogColor.copyFrom(SCRATCH_FOG);
    this.scene.fogStart = a.fogStart + (b.fogStart - a.fogStart) * t;
    this.scene.fogEnd = a.fogEnd + (b.fogEnd - a.fogEnd) * t;

    this.skyDomeMat.emissiveColor.copyFrom(SCRATCH_ZENITH);
    this.horizonBandMat.emissiveColor.copyFrom(SCRATCH_HORIZON);
    this.cloudMat.emissiveColor.copyFrom(SCRATCH_CLOUD);
    this.waterMat.diffuseColor.copyFrom(SCRATCH_WATER);

    this.hemiLight.diffuse.copyFrom(SCRATCH_HEMI_DIFF);
    this.hemiLight.groundColor.copyFrom(SCRATCH_HEMI_GND);
    this.hemiLight.intensity = a.hemiIntensity + (b.hemiIntensity - a.hemiIntensity) * t;

    this.sunLight.direction.copyFrom(SCRATCH_SUN_DIR);
    this.sunLight.diffuse.copyFrom(SCRATCH_SUN_COL);
    this.sunLight.specular.copyFrom(SCRATCH_SUN_COL);
    this.sunLight.intensity = a.sunIntensity + (b.sunIntensity - a.sunIntensity) * t;

    // Position sun & moon opposite directional light vector
    const sunVis = a.sunVisible + (b.sunVisible - a.sunVisible) * t;
    const moonVis = a.moonVisible + (b.moonVisible - a.moonVisible) * t;
    const sunEnabled = sunVis > 0.05;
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
  }

  private resetDynamicWorld(worldRevision: number): void {
    this.lastWorldRevision = worldRevision;
    for (const node of this.nodeVisuals.values()) {
      node.instance?.dispose();
      for (const m of node.meshes) {
        m.dispose();
      }
      node.root.dispose();
    }
    this.nodeVisuals.clear();

    for (const st of this.structureVisuals.values()) {
      st.instance?.dispose();
      for (const m of st.fallbackMeshes) {
        m.dispose();
      }
      st.root.dispose();
    }
    this.structureVisuals.clear();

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
  }

  private createResourceNodeVisual(node: ResourceNodeSnapshot): ResourceNodeVisual {
    const root = new TransformNode(`ark-node-${node.id}`, this.scene);
    root.position.set(node.x, node.y, node.z);
    root.rotation.y = node.yaw;
    root.scaling.set(node.scale, node.scale, node.scale);
    root.parent = this.worldRoot;

    const meshes: AbstractMesh[] = [];
    let instance: ModelInstance | null = null;
    let usingCompiled = false;

    if (node.kind === "palm-tree") {
      const compiled = this.catalog.instantiate("palm-tree", { namePrefix: `ark-${node.id}` });
      if (compiled) {
        compiled.root.parent = root;
        instance = compiled;
        usingCompiled = true;
      } else {
        const trunk = CreateCylinder(
          `ark-fb-palm-trunk-${node.id}`,
          { height: 5.8, diameterTop: 0.34, diameterBottom: 0.56, tessellation: 6 },
          this.scene,
        );
        trunk.position.y = 2.9;
        trunk.rotation.z = 0.08;
        trunk.material = this.palmFallbackTrunkMat;
        trunk.isPickable = false;
        trunk.parent = root;

        const crown = CreateIcoSphere(
          `ark-fb-palm-crown-${node.id}`,
          { radius: 1.85, subdivisions: 1, flat: true },
          this.scene,
        );
        crown.position.set(-0.22, 6.0, 0);
        crown.scaling.set(1.25, 0.55, 1.25);
        crown.material = this.palmFallbackCrownMat;
        crown.isPickable = false;
        crown.parent = root;
        meshes.push(trunk, crown);
      }
    } else if (node.kind === "boulder") {
      const inst = this.boulderProto.createInstance(`ark-boulder-${node.id}`);
      inst.position.y = 0.58;
      inst.isPickable = false;
      inst.parent = root;
      meshes.push(inst);
    } else if (node.kind === "berry-bush") {
      const bush = this.bushFoliageProto.createInstance(`ark-bush-${node.id}`);
      bush.position.y = 0.44;
      bush.isPickable = false;
      bush.parent = root;
      meshes.push(bush);

      // 3 bright berry pips peeking through the foliage
      const pipCoords: readonly [number, number, number][] = [
        [0.42, 0.68, 0.32],
        [-0.38, 0.72, 0.25],
        [0.08, 0.82, -0.36],
      ];
      for (let i = 0; i < pipCoords.length; i += 1) {
        const coord = pipCoords[i];
        if (!coord) continue;
        const pip = this.bushBerryProto.createInstance(`ark-berry-${node.id}-${String(i)}`);
        pip.position.set(coord[0], coord[1], coord[2]);
        pip.isPickable = false;
        pip.parent = root;
        meshes.push(pip);
      }
    } else {
      const stone = this.beachStoneProto.createInstance(`ark-stone-${node.id}`);
      stone.position.y = 0.16;
      stone.isPickable = false;
      stone.parent = root;
      meshes.push(stone);
    }

    root.setEnabled(!node.depleted);

    return {
      id: node.id,
      kind: node.kind,
      root,
      baseX: node.x,
      baseY: node.y,
      baseZ: node.z,
      baseYaw: node.yaw,
      baseScale: node.scale,
      instance,
      meshes,
      usingCompiled,
      lastDepleted: node.depleted,
      lastShakeZero: node.hitShake <= 0.001,
    };
  }

  private syncResourceNodes(nodes: readonly ResourceNodeSnapshot[], elapsedSeconds: number): void {
    for (let i = 0; i < nodes.length; i += 1) {
      const node = nodes[i];
      if (!node) continue;

      let visual = this.nodeVisuals.get(node.id);
      if (!visual) {
        visual = this.createResourceNodeVisual(node);
        this.nodeVisuals.set(node.id, visual);
      }

      if (node.depleted !== visual.lastDepleted) {
        visual.root.setEnabled(!node.depleted);
        visual.lastDepleted = node.depleted;
      }

      if (!node.depleted) {
        if (node.hitShake > 0.001) {
          const wobble = Math.sin(elapsedSeconds * 46) * node.hitShake * 0.15;
          visual.root.rotation.z = wobble;
          visual.lastShakeZero = false;
        } else if (!visual.lastShakeZero) {
          visual.root.rotation.z = 0;
          visual.lastShakeZero = true;
        }
      }
    }
  }

  private upgradeStructureVisual(visual: StructureVisual): void {
    const compiled = this.catalog.instantiate(visual.kind, { namePrefix: `ark-${visual.id}` });
    if (!compiled) {
      return;
    }
    for (const fb of visual.fallbackMeshes) {
      fb.dispose();
    }
    visual.fallbackMeshes = [];
    visual.flameMeshes = [];
    compiled.root.parent = visual.root;
    compiled.root.position.set(0, 0, 0);
    visual.instance = compiled;
    visual.usingCompiled = true;

    if (visual.kind === "campfire") {
      for (const mesh of compiled.root.getChildMeshes(false)) {
        if (mesh.name.includes("CampfireFlame")) {
          visual.flameMeshes.push(mesh);
          mesh.setEnabled(visual.lastLit);
        }
      }
    } else {
      visual.root.computeWorldMatrix(true);
      compiled.freeze();
    }
  }

  private createStructureVisual(structure: StructureSnapshot): StructureVisual {
    const root = new TransformNode(`ark-struct-${structure.id}`, this.scene);
    root.position.set(structure.x, structure.y, structure.z);
    root.rotation.y = structure.yaw;
    root.parent = this.worldRoot;

    const visual: StructureVisual = {
      id: structure.id,
      kind: structure.kind,
      root,
      instance: null,
      fallbackMeshes: [],
      flameMeshes: [],
      usingCompiled: false,
      lastLit: structure.lit,
    };

    if (this.catalog.isLoaded(structure.kind)) {
      this.upgradeStructureVisual(visual);
      return visual;
    }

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
    } else {
      const base = CreateBox(
        `ark-fb-hut-base-${structure.id}`,
        { width: 3.5, height: 0.32, depth: 3.6 },
        this.scene,
      );
      base.position.y = 0.16;
      base.material = this.hutFallbackTimberMat;
      base.isPickable = false;
      base.parent = root;

      const walls = CreateBox(
        `ark-fb-hut-walls-${structure.id}`,
        { width: 3.3, height: 2.1, depth: 3.4 },
        this.scene,
      );
      walls.position.y = 1.35;
      walls.material = this.hutFallbackThatchMat;
      walls.isPickable = false;
      walls.parent = root;

      const roof = CreateCylinder(
        `ark-fb-hut-roof-${structure.id}`,
        { height: 1.15, diameterTop: 0.25, diameterBottom: 4.5, tessellation: 4 },
        this.scene,
      );
      roof.position.y = 2.9;
      roof.rotation.y = Math.PI * 0.25;
      roof.material = this.hutFallbackThatchMat;
      roof.isPickable = false;
      roof.parent = root;

      visual.fallbackMeshes.push(base, walls, roof);
    }

    return visual;
  }

  private syncStructuresAndCampfireLight(
    structures: readonly StructureSnapshot[],
    player: ArkSnapshot["player"],
    elapsedSeconds: number,
  ): void {
    // Track nearest lit campfire within 30m for our single dynamic campfire PointLight
    let nearestFireDistSq = CAMPFIRE_LIGHT_RANGE_SQ;
    let nearestFireX = 0;
    let nearestFireY = 0;
    let nearestFireZ = 0;
    let hasNearbyFire = false;

    for (let i = 0; i < structures.length; i += 1) {
      const st = structures[i];
      if (!st) continue;

      let visual = this.structureVisuals.get(st.id);
      if (!visual) {
        visual = this.createStructureVisual(st);
        this.structureVisuals.set(st.id, visual);
      }

      if (st.kind === "campfire") {
        if (st.lit !== visual.lastLit) {
          visual.lastLit = st.lit;
          for (const flame of visual.flameMeshes) {
            flame.setEnabled(st.lit);
          }
        }
        if (st.lit) {
          const flicker = 0.9 + Math.sin(elapsedSeconds * 14 + i * 2.1) * 0.14;
          for (const flame of visual.flameMeshes) {
            flame.scaling.set(0.92 + (flicker - 0.9) * 0.5, flicker, 0.92 + (flicker - 0.9) * 0.5);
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
        }
      }
    }

    if (hasNearbyFire) {
      if (!this.campfireLight.isEnabled()) {
        this.campfireLight.setEnabled(true);
      }
      this.campfireLight.position.set(nearestFireX, nearestFireY + 0.9, nearestFireZ);
      this.campfireLight.intensity = 2.0 + Math.sin(elapsedSeconds * 13.5) * 0.25;
    } else if (this.campfireLight.isEnabled()) {
      this.campfireLight.setEnabled(false);
    }
  }

  private syncTorchLight(snapshot: ArkSnapshot, elapsedSeconds: number): void {
    const activeSlot = snapshot.hotbar[snapshot.player.selectedSlot];
    const holdingTorch =
      snapshot.mode !== "title" &&
      snapshot.player.mountedDinoId === null &&
      activeSlot !== undefined &&
      activeSlot.unlocked &&
      activeSlot.itemId === "torch";

    if (holdingTorch) {
      if (!this.torchLight.isEnabled()) {
        this.torchLight.setEnabled(true);
      }
      const sinYaw = Math.sin(snapshot.player.yaw);
      const cosYaw = Math.cos(snapshot.player.yaw);
      const tx = snapshot.player.x + sinYaw * 0.75 + cosYaw * 0.35;
      const ty = snapshot.player.y + PLAYER_EYE_HEIGHT - 0.12;
      const tz = snapshot.player.z + cosYaw * 0.75 - sinYaw * 0.35;
      this.torchLight.position.set(tx, ty, tz);
      this.torchLight.intensity = 1.45 + Math.sin(elapsedSeconds * 16.2) * 0.2;
    } else if (this.torchLight.isEnabled()) {
      this.torchLight.setEnabled(false);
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

  private syncPlacementGhost(snapshot: ArkSnapshot): void {
    const kind = snapshot.player.placementKind;
    const pos = snapshot.player.placementPos;
    const active = kind !== null && pos !== null && snapshot.mode === "playing";

    if (!active) {
      if (this.lastPlacementKind !== null) {
        this.placementRoot.setEnabled(false);
        this.lastPlacementKind = null;
        this.lastPlacementValid = null;
      }
      return;
    }

    if (this.lastPlacementKind !== kind) {
      this.placementRoot.setEnabled(true);
      this.placementCampfireGhost.setEnabled(kind === "campfire");
      this.placementHutGhost.setEnabled(kind === "thatch-hut");
      this.lastPlacementKind = kind;
    }

    if (this.lastPlacementValid !== snapshot.player.placementValid) {
      this.placementGhostMat.emissiveColor.copyFrom(
        snapshot.player.placementValid ? COLOR_GHOST_VALID : COLOR_GHOST_INVALID,
      );
      this.lastPlacementValid = snapshot.player.placementValid;
    }

    this.placementRoot.position.set(pos.x, pos.y, pos.z);
    this.placementRoot.rotation.y = snapshot.player.yaw + Math.PI;
  }

  dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;

    this.resetDynamicWorld(-1);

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

    for (const mesh of this.staticMeshes) {
      mesh.dispose();
    }
    this.staticMeshes.length = 0;
    this.obeliskRingMeshes.length = 0;

    for (const mat of this.materials) {
      mat.dispose();
    }
    this.materials.length = 0;
    this.horizonOpacityTex.dispose();

    this.hemiLight.dispose();
    this.sunLight.dispose();
    this.campfireLight.dispose();
    this.torchLight.dispose();

    this.obeliskRoot.dispose();
    this.deathBeaconRoot.dispose();
    this.placementRoot.dispose();
    this.worldRoot.dispose();
  }
}
